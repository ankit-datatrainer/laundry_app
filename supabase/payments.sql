-- =====================================================================
-- Crisply: payments (Stripe online payments and cash on delivery)
-- ---------------------------------------------------------------------
-- Run after schema.sql and admin.sql (setup.sql already includes all of
-- them). Safe to run again.
--
-- How money moves
--   Online (Stripe Checkout): the order waits in 'awaiting_payment' until
--     the customer finishes Stripe Checkout (card, Apple Pay, Google Pay,
--     Cash App Pay, Amazon Pay or Link). Stripe places a HOLD for the
--     estimate; the laundry only sees the order once the hold is in place.
--     When the price is final (after weigh-in, or once the laundry confirms
--     an itemised order) the "stripe" Edge Function captures the final
--     amount, releases the rest, and charges or refunds any difference
--     with the payment method saved at checkout.
--   Cash: the order goes to the laundry straight away and the driver
--     collects the final total at delivery.
--   Test cards: the original simulated cards (no real money). Admins turn
--     them off once Stripe is connected.
--
-- Stripe keys never reach the app. The secret key and webhook signing
-- secret are stored encrypted in Supabase Vault; only the Edge Function
-- (service role) can read them, through stripe_server_config().
-- =====================================================================

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'vault') then
    begin
      create extension if not exists supabase_vault;
    exception when others then
      raise notice 'Supabase Vault is not available (%). Turn it on under Database > Extensions.', sqlerrm;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Columns and tables
-- ---------------------------------------------------------------------

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('awaiting_payment', 'placed', 'confirmed', 'driver_to_pickup',
  'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered', 'cancelled', 'declined'));

alter table public.orders add column if not exists payment_mode text not null default 'demo';
alter table public.orders add column if not exists payment_status text not null default 'none';
alter table public.orders add column if not exists amount_held_cents int not null default 0;
alter table public.orders add column if not exists amount_paid_cents int not null default 0;
alter table public.orders add column if not exists amount_refunded_cents int not null default 0;
alter table public.orders add column if not exists balance_due_cents int not null default 0;
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists payment_expires_at timestamptz;
alter table public.orders add column if not exists dispute jsonb;
alter table public.orders drop constraint if exists orders_payment_mode_check;
alter table public.orders add constraint orders_payment_mode_check check (payment_mode in ('demo', 'stripe', 'cash'));
alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check check (payment_status in ('none', 'pending', 'failed', 'authorized',
  'paid', 'balance_due', 'partially_refunded', 'refunded', 'released', 'free', 'cash_due', 'cash_collected'));
create index if not exists orders_awaiting_payment_idx on public.orders(payment_expires_at) where status = 'awaiting_payment';

-- Stripe customer ids per mode, e.g. {"test": "cus_123", "live": "cus_456"}. Written by the Edge Function only.
alter table public.profiles add column if not exists stripe_customers jsonb not null default '{}';

-- One row of settings, managed from Admin > Payments.
create table if not exists public.payment_settings (
  id int primary key default 1 check (id = 1),
  stripe_enabled boolean not null default false,
  cash_enabled boolean not null default true,
  demo_enabled boolean not null default true,
  cash_max_cents int not null default 25000 check (cash_max_cents between 0 and 100000),
  methods jsonb not null default '{"card": true, "apple_pay": true, "google_pay": true, "cashapp": true, "amazon_pay": true, "link": true}',
  site_url text not null default '' check (site_url = '' or site_url ~ '^https?://[^ /]+$'),
  mode text not null default 'test' check (mode in ('test', 'live')),
  secret_key_hint text not null default '',
  account_id text not null default '',
  account_name text not null default '',
  account_country text not null default '',
  charges_enabled boolean not null default false,
  pmc_id text not null default '',
  webhook_endpoint_id text not null default '',
  webhook_url text not null default '',
  connected_at timestamptz,
  last_webhook_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (id) values (1) on conflict (id) do nothing;

-- Every attempt to collect money for an order: Stripe Checkout sessions and
-- PaymentIntents (holds, captures, balance charges) and cash collected at delivery.
create table if not exists public.payments (
  id text primary key default gen_random_uuid()::text,
  order_id text not null references public.orders(id) on delete cascade,
  customer_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('checkout', 'balance', 'cash')),
  provider text not null default 'stripe' check (provider in ('stripe', 'cash')),
  status text not null default 'open',
  amount_cents int not null check (amount_cents >= 0),
  capturable_cents int not null default 0,
  captured_cents int not null default 0,
  refunded_cents int not null default 0,
  -- Refunds the app issued itself to correct the price (weigh-in came in lower, order cancelled).
  -- Everything else in refunded_cents was a goodwill refund by support and is never charged again.
  auto_refunded_cents int not null default 0,
  currency text not null default 'usd',
  method_type text,
  method_label text,
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,
  stripe_payment_method_id text,
  checkout_url text,
  checkout_expires_at timestamptz,
  receipt_url text,
  failure_message text,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_order_idx on public.payments(order_id, created_at);
create index if not exists payments_created_idx on public.payments(created_at desc);

-- Stripe webhook deliveries (for the admin's "last webhook" health check).
create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  order_id text,
  livemode boolean not null default false,
  received_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Security rules
-- ---------------------------------------------------------------------

alter table public.payment_settings enable row level security;
alter table public.payments enable row level security;
alter table public.stripe_events enable row level security;
revoke all on public.payment_settings, public.payments, public.stripe_events from anon, authenticated;
grant select on public.payments to authenticated;

drop policy if exists "customers and admins read payments" on public.payments;
create policy "customers and admins read payments" on public.payments for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());

-- Laundries never see an order until it has been paid for (or is cash).
drop policy if exists "customers and laundries read their orders" on public.orders;
create policy "customers and laundries read their orders" on public.orders for select to authenticated
  using (customer_id = auth.uid() or (public.owns_laundry(laundry_id) and status <> 'awaiting_payment'));

-- ---------------------------------------------------------------------
-- Vault helpers (secrets are encrypted at rest; only these functions touch them)
-- ---------------------------------------------------------------------

create or replace function public.vault_read(p_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  begin
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 order by created_at desc limit 1' into v using p_name;
  exception when others then
    v := null;
  end;
  return nullif(v, '');
end $$;

create or replace function public.vault_write(p_name text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  execute 'select id from vault.secrets where name = $1 limit 1' into v_id using p_name;
  if coalesce(p_value, '') = '' then
    if v_id is not null then execute 'delete from vault.secrets where id = $1' using v_id; end if;
    return;
  end if;
  if v_id is null then
    perform vault.create_secret(p_value, p_name, 'Crisply payments (managed by the app)');
  else
    perform vault.update_secret(v_id, p_value, p_name, 'Crisply payments (managed by the app)');
  end if;
exception when undefined_table or invalid_schema_name or undefined_function then
  raise exception 'Supabase Vault is not turned on. Enable the supabase_vault extension in Database > Extensions, then try again.';
end $$;

-- ---------------------------------------------------------------------
-- Order payment summary
-- ---------------------------------------------------------------------

-- Recomputes the payment columns on an order from its payment rows. When an
-- online order is fully covered by a hold it is released to the laundry.
create or replace function public.refresh_order_payment(p_order_id text) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  v_due bigint;
  v_captured bigint;
  v_refunded bigint;
  v_auto bigint;
  v_held bigint;
  v_support bigint;
  v_kept bigint;
  v_target bigint;
  v_any boolean;
  v_failed boolean;
  v_status text;
  v_label text;
  v_balance bigint := 0;
  v_cash bigint;
  v_owner uuid;
  v_ended boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if o.id is null or o.payment_mode = 'demo' then return o; end if;
  v_ended := o.status in ('cancelled', 'declined');
  v_due := case when v_ended then 0 else greatest(0, coalesce((o.pricing->>'totalCents')::bigint, 0)) end;

  if o.payment_mode = 'cash' then
    select coalesce(sum(captured_cents), 0) into v_cash from payments where order_id = o.id and provider = 'cash';
    v_status := case when v_cash > 0 then 'cash_collected' when v_ended then 'none' else 'cash_due' end;
    update orders set payment_status = v_status, amount_paid_cents = v_cash, amount_held_cents = 0, amount_refunded_cents = 0,
      balance_due_cents = case when v_status = 'cash_due' then v_due else 0 end,
      paid_at = case when v_cash > 0 then coalesce(paid_at, now()) else paid_at end
    where id = o.id returning * into o;
    return o;
  end if;

  select coalesce(sum(captured_cents), 0), coalesce(sum(refunded_cents), 0), coalesce(sum(least(auto_refunded_cents, refunded_cents)), 0),
         coalesce(sum(case when status = 'requires_capture' then capturable_cents else 0 end), 0), count(*) > 0,
         coalesce(bool_or(status = 'requires_payment_method' and failure_message is not null), false)
    into v_captured, v_refunded, v_auto, v_held, v_any, v_failed
  from payments where order_id = o.id and provider = 'stripe';
  v_support := greatest(0, v_refunded - v_auto);
  v_kept := v_captured - v_refunded;
  v_target := greatest(0, v_due - v_support);
  select method_label into v_label from payments
  where order_id = o.id and provider = 'stripe' and method_label is not null and status in ('requires_capture', 'succeeded', 'processing')
  order by updated_at desc limit 1;

  -- Paid for: send it to the laundry.
  if o.status = 'awaiting_payment' and (v_due = 0 or (v_target > 0 and v_held + v_kept >= v_target)) then
    update orders set status = 'placed', payment_expires_at = null,
      timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'placed', 'at', now_ms()))
    where id = o.id returning * into o;
    perform notify(o.customer_id, 'order', 'Order placed', 'Payment confirmed. We sent order ' || o.number || ' to ' || o.laundry_name || '.', o.id);
    select owner_id into v_owner from laundries where id = o.laundry_id;
    perform notify(v_owner, 'partner', case when o.speed = 'express' then 'Express order request' else 'New order request' end,
      o.customer_name || ' requested a pickup. Tap to review.', o.id);
  end if;

  if o.status = 'awaiting_payment' then
    v_status := case when v_failed then 'failed' else 'pending' end;
  elsif v_ended then
    v_status := case when v_held > 0 then 'authorized' when v_kept > 0 then 'paid' when v_refunded > 0 then 'refunded'
                     when v_any then 'released' else 'none' end;
  elsif v_target = 0 and v_kept = 0 and v_held = 0 then
    v_status := case when v_refunded > 0 then 'refunded' else 'free' end;
  elsif v_kept >= v_target then
    v_status := case when v_support > 0 then 'partially_refunded' else 'paid' end;
  elsif v_held > 0 then
    v_status := 'authorized';
  elsif not o.estimated and o.status <> 'placed' then
    v_status := 'balance_due';
    v_balance := v_target - v_kept;
  else
    v_status := case when v_any then 'authorized' else 'pending' end;
  end if;

  update orders set payment_status = v_status, amount_held_cents = v_held, amount_paid_cents = greatest(0, v_kept),
    amount_refunded_cents = v_refunded, balance_due_cents = v_balance,
    payment_label = coalesce(v_label, payment_label),
    paid_at = case when v_kept > 0 then coalesce(paid_at, now()) else paid_at end
  where id = o.id returning * into o;
  return o;
end $$;

-- Keeps the summary current when an order's status or price changes, and books
-- the cash for a cash order when it is delivered.
create or replace function public.orders_payment_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_mode = 'demo' then return null; end if;
  if new.payment_mode = 'cash' and new.status = 'delivered' and old.status is distinct from 'delivered'
     and not exists (select 1 from payments where order_id = new.id and provider = 'cash') then
    insert into payments (order_id, customer_id, kind, provider, status, amount_cents, captured_cents, method_type, method_label)
    values (new.id, new.customer_id, 'cash', 'cash', 'collected', greatest(0, (new.pricing->>'totalCents')::int),
      greatest(0, (new.pricing->>'totalCents')::int), 'cash', 'Cash');
  end if;
  if new.status is distinct from old.status or new.pricing is distinct from old.pricing or new.estimated is distinct from old.estimated then
    perform refresh_order_payment(new.id);
  end if;
  return null;
end $$;
drop trigger if exists orders_payment_after_change on public.orders;
create trigger orders_payment_after_change after update of status, pricing, estimated on public.orders
  for each row execute function public.orders_payment_trigger();

-- ---------------------------------------------------------------------
-- Customer actions (replace the versions in schema.sql)
-- ---------------------------------------------------------------------

-- What the checkout screen may offer. No secrets.
create or replace function public.payment_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'stripe', s.stripe_enabled and s.secret_key_hint <> '',
    'cash', s.cash_enabled,
    'demo', s.demo_enabled,
    'cashMaxCents', s.cash_max_cents,
    'methods', s.methods,
    'mode', s.mode
  ) from payment_settings s where s.id = 1;
$$;

create or replace function public.place_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me profiles;
  v_laundry laundries;
  v_address addresses;
  v_payment payment_methods;
  v_set payment_settings;
  v_promo promos;
  v_svc services;
  v_lines jsonb := '[]';
  v_pricing jsonb;
  v_qty numeric;
  v_max numeric;
  v_order orders;
  v_mode text;
  v_status text;
  v_label text;
  v_pay_status text;
  v_total int;
  v_drivers jsonb := '[
    {"name":"Luis M.","vehicle":"White Toyota Sienna","plate":"KJR-4821","rating":4.9,"phone":"(718) 555-0131"},
    {"name":"Aisha N.","vehicle":"Blue Honda Odyssey","plate":"HVD-2207","rating":5.0,"phone":"(718) 555-0172"},
    {"name":"Ben O.","vehicle":"Cargo e-bike","plate":"Bike 14","rating":4.8,"phone":"(718) 555-0190"},
    {"name":"Grace H.","vehicle":"Silver Ford Transit","plate":"LMN-9034","rating":4.9,"phone":"(718) 555-0115"}]';
  v_windows text[] := array['07:00-09:00','09:00-11:00','11:00-13:00','13:00-15:00','15:00-17:00','17:00-19:00','19:00-21:00'];
  v_number text;
  l jsonb;
begin
  if v_uid is null then raise exception 'Please sign in to place an order.'; end if;
  select * into v_me from profiles where id = v_uid for update;
  if v_me.id is null then raise exception 'Your profile is missing. Please sign out and in again.'; end if;

  select * into v_laundry from laundries where id = p->>'laundryId';
  if v_laundry.id is null then raise exception 'This laundry is no longer available.'; end if;
  if not v_laundry.accepting_orders then raise exception '% is not accepting new orders right now.', v_laundry.name; end if;
  if v_laundry.owner_id = v_uid then raise exception 'You cannot order from your own laundry.'; end if;

  select * into v_address from addresses where id = p->>'addressId' and user_id = v_uid;
  if v_address.id is null then raise exception 'Please add a pickup address.'; end if;

  -- How the customer pays: 'stripe' (online), 'cash', or 'demo' (test cards, no real money).
  select * into v_set from payment_settings where id = 1;
  v_mode := lower(coalesce(nullif(p->>'paymentMode', ''), case when nullif(p->>'paymentId', '') is not null then 'demo' else '' end));
  if v_mode = 'stripe' then
    if not (v_set.stripe_enabled and v_set.secret_key_hint <> '') then
      raise exception 'Online payment is not available right now. Please choose another way to pay.';
    end if;
  elsif v_mode = 'cash' then
    if not v_set.cash_enabled then raise exception 'Cash payment is not available right now. Please pay online.'; end if;
  elsif v_mode = 'demo' then
    if not v_set.demo_enabled then raise exception 'Test cards are turned off. Please pay online or with cash.'; end if;
    select * into v_payment from payment_methods where id = p->>'paymentId' and user_id = v_uid;
    if v_payment.id is null then raise exception 'Please add a payment method.'; end if;
  else
    raise exception 'Please choose how you would like to pay.';
  end if;

  if coalesce(p->'pickup'->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p->'delivery'->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or not ((p->'pickup'->>'window') = any(v_windows)) or not ((p->'delivery'->>'window') = any(v_windows))
     or (p->'delivery'->>'date')::date < (p->'pickup'->>'date')::date then
    raise exception 'Please choose a valid pickup and delivery window.';
  end if;

  -- Prices always come from the database, never from the app.
  for l in select * from jsonb_array_elements(coalesce(p->'lines', '[]')) loop
    select * into v_svc from services where id = l->>'itemId' and laundry_id = v_laundry.id and available;
    if v_svc.id is null then continue; end if;
    v_qty := round((l->>'qty')::numeric, 1);
    v_max := case when v_svc.unit = 'lb' then 150 else 50 end;
    if v_qty <= 0 or v_qty > v_max then
      raise exception 'Please check the quantity for %.', v_svc.name;
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('itemId', v_svc.id, 'name', v_svc.name, 'category', v_svc.category,
      'unit', v_svc.unit, 'priceCents', v_svc.price_cents, 'qty', v_qty));
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Your basket is empty.'; end if;

  if nullif(p->>'promoCode', '') is not null then
    select * into v_promo from promos where code = upper(p->>'promoCode') and active;
    if v_promo.code is null then raise exception 'That promo code is not valid.'; end if;
    if v_promo.code = any(v_me.used_promos) then raise exception 'You have already used this promo code.'; end if;
    if v_promo.first_order_only and exists (select 1 from orders where customer_id = v_uid and status not in ('cancelled', 'declined')) then
      raise exception 'This promo code is for first orders only.';
    end if;
  end if;

  v_pricing := compute_pricing(v_laundry, v_lines, coalesce(p->>'speed', 'standard'), coalesce((p->>'tipCents')::int, 0),
    v_promo.code, case when coalesce((p->>'useCredit')::boolean, false) then v_me.credit_cents else 0 end, v_address.state);
  if (v_pricing->>'subtotalCents')::int < v_laundry.min_order_cents then
    raise exception '% has a % minimum order.', v_laundry.name, money(v_laundry.min_order_cents);
  end if;
  v_total := (v_pricing->>'totalCents')::int;

  if v_mode = 'cash' and v_total > v_set.cash_max_cents then
    raise exception 'Cash is available for orders up to %. Please pay online.', money(v_set.cash_max_cents);
  end if;
  if v_mode = 'stripe' and v_total > 0 and v_total < 50 then
    raise exception 'The amount to pay online must be at least $0.50.';
  end if;

  v_status := case when v_mode = 'stripe' and v_total > 0 then 'awaiting_payment' else 'placed' end;
  v_label := case v_mode
    when 'demo' then initcap(v_payment.brand) || ' •••• ' || v_payment.last4
    when 'cash' then 'Cash on delivery'
    else case when v_total > 0 then 'Card or wallet' else 'Covered by credit' end end;
  v_pay_status := case v_mode when 'demo' then 'none' when 'cash' then 'cash_due' else case when v_total > 0 then 'pending' else 'free' end end;

  loop
    v_number := 'CR-' || (10000 + floor(random() * 89999))::int;
    exit when not exists (select 1 from orders where number = v_number);
  end loop;

  insert into orders (number, customer_id, customer_name, customer_phone, laundry_id, laundry_name, lines, speed, pickup, delivery,
    address, care_prefs, pricing, estimated, promo_code, payment_label, status, timeline, driver, simulated,
    payment_mode, payment_status, balance_due_cents, payment_expires_at)
  values (
    v_number, v_uid, v_me.name, v_me.phone, v_laundry.id, v_laundry.name, v_lines,
    case when p->>'speed' = 'express' and v_laundry.express_available then 'express' else 'standard' end,
    jsonb_build_object('date', p->'pickup'->>'date', 'window', p->'pickup'->>'window'),
    jsonb_build_object('date', p->'delivery'->>'date', 'window', p->'delivery'->>'window'),
    jsonb_build_object('id', v_address.id, 'label', v_address.label, 'line1', v_address.line1, 'line2', v_address.line2,
      'city', v_address.city, 'state', v_address.state, 'zip', v_address.zip, 'instructions', v_address.instructions),
    coalesce(p->'carePrefs', v_me.care_prefs),
    v_pricing,
    exists (select 1 from jsonb_array_elements(v_lines) x where x->>'unit' = 'lb'),
    v_promo.code,
    v_label,
    v_status,
    jsonb_build_array(jsonb_build_object('status', v_status, 'at', now_ms())),
    v_drivers->(floor(random() * 4))::int,
    v_laundry.owner_id is null,
    v_mode,
    v_pay_status,
    case when v_mode = 'cash' then v_total else 0 end,
    case when v_status = 'awaiting_payment' then now() + interval '45 minutes' end
  ) returning * into v_order;

  update profiles set
    credit_cents = credit_cents - (v_pricing->>'creditCents')::int,
    used_promos = case when v_promo.code is null then used_promos else array_append(used_promos, v_promo.code) end
  where id = v_uid;

  -- Online orders reach the laundry once the payment hold is in place (refresh_order_payment).
  if v_status = 'placed' then
    perform notify(v_uid, 'order', 'Order placed', 'We sent order ' || v_number || ' to ' || v_laundry.name || '.', v_order.id);
    perform notify(v_laundry.owner_id, 'partner',
      case when v_order.speed = 'express' then 'Express order request' else 'New order request' end,
      v_me.name || ' requested a pickup. Tap to review.', v_order.id);
  end if;
  return to_jsonb(v_order);
end $$;

create or replace function public.cancel_order(p_order_id text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_owner uuid; v_was text;
begin
  select * into v_order from orders where id = p_order_id and customer_id = auth.uid() for update;
  if v_order.id is null then raise exception 'Order not found.'; end if;
  if v_order.status not in ('awaiting_payment', 'placed', 'confirmed') then
    raise exception 'This order is already under way and can no longer be cancelled.';
  end if;
  v_was := v_order.status;
  update orders set status = 'cancelled', cancel_reason = left(p_reason, 120), payment_expires_at = null,
    timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'cancelled', 'at', now_ms()))
  where id = p_order_id returning * into v_order;
  -- Credit always comes back. A promo code comes back too if the order never reached the laundry.
  update profiles set credit_cents = credit_cents + (v_order.pricing->>'creditCents')::int,
    used_promos = case when v_was = 'awaiting_payment' and v_order.promo_code is not null then array_remove(used_promos, v_order.promo_code) else used_promos end
  where id = v_order.customer_id;
  if v_was <> 'awaiting_payment' then
    perform notify(v_order.customer_id, 'order', 'Order cancelled',
      'Order ' || v_order.number || ' was cancelled. ' || case v_order.payment_mode
        when 'stripe' then 'The hold on your payment method is released.'
        when 'cash' then 'Nothing is due.'
        else 'Any authorisation hold will be released.' end, v_order.id);
    select owner_id into v_owner from laundries where id = v_order.laundry_id;
    perform notify(v_owner, 'partner', 'Order cancelled', v_order.customer_name || ' cancelled order ' || v_order.number || '.', v_order.id);
  end if;
  return to_jsonb(v_order);
end $$;

-- Online orders that were never paid for are cancelled after their checkout expires.
create or replace function public.expire_unpaid_orders(p_customer uuid) returns int
language plpgsql security definer set search_path = public as $$
declare o orders; n int := 0;
begin
  for o in
    select * from orders x where x.status = 'awaiting_payment' and x.payment_expires_at < now()
      and (p_customer is null or x.customer_id = p_customer)
      and not exists (select 1 from payments pm where pm.order_id = x.id and pm.status in ('requires_capture', 'succeeded', 'processing'))
    for update skip locked
  loop
    update orders set status = 'cancelled', cancel_reason = 'Payment was not completed', payment_expires_at = null,
      timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'cancelled', 'at', now_ms()))
    where id = o.id;
    update profiles set credit_cents = credit_cents + (o.pricing->>'creditCents')::int,
      used_promos = case when o.promo_code is null then used_promos else array_remove(used_promos, o.promo_code) end
    where id = o.customer_id;
    perform notify(o.customer_id, 'order', 'Order not placed',
      'Payment for order ' || o.number || ' was not completed, so it was not sent to ' || o.laundry_name || '. You were not charged.', o.id);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.expire_my_unpaid_orders() returns int
language sql security definer set search_path = public as $$
  select case when auth.uid() is null then 0 else expire_unpaid_orders(auth.uid()) end;
$$;

-- ---------------------------------------------------------------------
-- Functions for the "stripe" Edge Function (service role only)
-- ---------------------------------------------------------------------

create or replace function public.stripe_server_config() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s payment_settings;
begin
  select * into s from payment_settings where id = 1;
  return jsonb_build_object('settings', to_jsonb(s), 'secretKey', vault_read('crisply_stripe_secret_key'),
    'webhookSecret', vault_read('crisply_stripe_webhook_secret'));
end $$;

-- Saves the result of "Connect Stripe" in Admin > Payments.
create or replace function public.stripe_save_connection(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_first boolean;
begin
  if coalesce(p->>'secretKey', '') !~ '^(sk|rk)_(test|live)_' then raise exception 'Invalid Stripe secret key.'; end if;
  select connected_at is null into v_first from payment_settings where id = 1;
  perform vault_write('crisply_stripe_secret_key', p->>'secretKey');
  if p ? 'webhookSecret' then perform vault_write('crisply_stripe_webhook_secret', p->>'webhookSecret'); end if;
  update payment_settings set
    mode = case when p->>'secretKey' ~ '_live_' then 'live' else 'test' end,
    secret_key_hint = left(p->>'secretKey', 8) || '…' || right(p->>'secretKey', 4),
    account_id = coalesce(p->>'accountId', ''),
    account_name = left(coalesce(p->>'accountName', ''), 120),
    account_country = coalesce(p->>'accountCountry', ''),
    charges_enabled = coalesce((p->>'chargesEnabled')::boolean, false),
    pmc_id = coalesce(p->>'pmcId', ''),
    webhook_endpoint_id = coalesce(p->>'webhookEndpointId', webhook_endpoint_id),
    webhook_url = coalesce(p->>'webhookUrl', webhook_url),
    site_url = coalesce(nullif(p->>'siteUrl', ''), site_url),
    connected_at = now(),
    -- First connection: switch online payments on and the test cards off.
    stripe_enabled = case when v_first then true else stripe_enabled end,
    demo_enabled = case when v_first then false else demo_enabled end,
    updated_at = now()
  where id = 1;
end $$;

-- Updates the non-secret Stripe fields after "Save" or "Check connection".
create or replace function public.stripe_update_status(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  update payment_settings set
    pmc_id = coalesce(p->>'pmcId', pmc_id),
    charges_enabled = coalesce((p->>'chargesEnabled')::boolean, charges_enabled),
    account_name = coalesce(left(p->>'accountName', 120), account_name),
    webhook_endpoint_id = coalesce(p->>'webhookEndpointId', webhook_endpoint_id),
    webhook_url = coalesce(p->>'webhookUrl', webhook_url),
    updated_at = now()
  where id = 1;
  if p ? 'webhookSecret' then perform vault_write('crisply_stripe_webhook_secret', p->>'webhookSecret'); end if;
end $$;

create or replace function public.stripe_clear_connection() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform vault_write('crisply_stripe_secret_key', null);
  perform vault_write('crisply_stripe_webhook_secret', null);
  update payment_settings set stripe_enabled = false, secret_key_hint = '', account_id = '', account_name = '', account_country = '',
    charges_enabled = false, pmc_id = '', webhook_endpoint_id = '', webhook_url = '', connected_at = null,
    -- Never leave customers without a way to pay.
    demo_enabled = case when cash_enabled then demo_enabled else true end,
    updated_at = now()
  where id = 1;
end $$;

-- An order with everything the payment function needs, after checking who is asking.
-- p_user null means the webhook (system).
create or replace function public.stripe_order_context(p_order_id text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o orders; v_me profiles; v_owner uuid; v_role text; v_cust profiles; v_email text;
begin
  select * into o from orders where id = p_order_id;
  if o.id is null then raise exception 'Order not found.'; end if;
  select owner_id into v_owner from laundries where id = o.laundry_id;
  if p_user is null then
    v_role := 'system';
  else
    select * into v_me from profiles where id = p_user;
    v_role := case when v_me.role = 'admin' and not v_me.suspended then 'admin'
                   when o.customer_id = p_user then 'customer'
                   when v_owner = p_user and o.status <> 'awaiting_payment' then 'laundry' end;
    if v_role is null then raise exception 'Order not found.'; end if;
  end if;
  select * into v_cust from profiles where id = o.customer_id;
  select email into v_email from auth.users where id = o.customer_id;
  return jsonb_build_object(
    'role', v_role,
    'order', to_jsonb(o),
    'customer', jsonb_build_object('id', o.customer_id, 'name', coalesce(v_cust.name, o.customer_name),
      'email', coalesce(v_email, v_cust.email, ''), 'stripeCustomers', coalesce(v_cust.stripe_customers, '{}')),
    'payments', coalesce((select jsonb_agg(to_jsonb(pm) order by pm.created_at) from payments pm where pm.order_id = o.id), '[]')
  );
end $$;

create or replace function public.stripe_user_context(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'email', coalesce(u.email, p.email), 'role', p.role,
    'suspended', p.suspended, 'stripeCustomers', p.stripe_customers)
  from profiles p left join auth.users u on u.id = p.id where p.id = p_user;
$$;

create or replace function public.stripe_set_customer(p_user uuid, p_mode text, p_customer_id text) returns void
language sql security definer set search_path = public as $$
  update profiles set stripe_customers = stripe_customers || jsonb_build_object(p_mode, p_customer_id) where id = p_user;
$$;

-- Inserts or updates one payment row (absolute values from Stripe), then refreshes the order.
create or replace function public.stripe_record_payment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id text; v_order orders; v_exp timestamptz := nullif(p->>'checkoutExpiresAt', '')::timestamptz;
begin
  select id into v_id from payments
  where (nullif(p->>'id', '') is not null and id = p->>'id')
     or (nullif(p->>'checkoutSessionId', '') is not null and stripe_checkout_session_id = p->>'checkoutSessionId')
     or (nullif(p->>'paymentIntentId', '') is not null and stripe_payment_intent_id = p->>'paymentIntentId')
  order by created_at limit 1;

  if v_id is null then
    if not exists (select 1 from orders where id = p->>'orderId') then raise exception 'Order not found.'; end if;
    insert into payments (order_id, customer_id, kind, provider, status, amount_cents, capturable_cents, captured_cents, refunded_cents,
      auto_refunded_cents, method_type, method_label, stripe_checkout_session_id, stripe_payment_intent_id, stripe_payment_method_id,
      checkout_url, checkout_expires_at, receipt_url, failure_message, livemode)
    select p->>'orderId', o.customer_id, coalesce(p->>'kind', 'checkout'), 'stripe', coalesce(p->>'status', 'open'),
      coalesce((p->>'amountCents')::int, 0), coalesce((p->>'capturableCents')::int, 0), coalesce((p->>'capturedCents')::int, 0),
      coalesce((p->>'refundedCents')::int, 0), coalesce((p->>'autoRefundedCents')::int, 0), p->>'methodType', p->>'methodLabel',
      nullif(p->>'checkoutSessionId', ''), nullif(p->>'paymentIntentId', ''), p->>'paymentMethodId', p->>'checkoutUrl', v_exp,
      p->>'receiptUrl', p->>'failureMessage', coalesce((p->>'livemode')::boolean, false)
    from orders o where o.id = p->>'orderId'
    returning id into v_id;
  else
    update payments set
      status = coalesce(p->>'status', status),
      amount_cents = coalesce((p->>'amountCents')::int, amount_cents),
      capturable_cents = coalesce((p->>'capturableCents')::int, capturable_cents),
      captured_cents = coalesce((p->>'capturedCents')::int, captured_cents),
      refunded_cents = coalesce((p->>'refundedCents')::int, refunded_cents),
      auto_refunded_cents = coalesce((p->>'autoRefundedCents')::int, auto_refunded_cents),
      method_type = coalesce(p->>'methodType', method_type),
      method_label = coalesce(p->>'methodLabel', method_label),
      stripe_checkout_session_id = coalesce(nullif(p->>'checkoutSessionId', ''), stripe_checkout_session_id),
      stripe_payment_intent_id = coalesce(nullif(p->>'paymentIntentId', ''), stripe_payment_intent_id),
      stripe_payment_method_id = coalesce(p->>'paymentMethodId', stripe_payment_method_id),
      checkout_url = coalesce(p->>'checkoutUrl', checkout_url),
      checkout_expires_at = coalesce(v_exp, checkout_expires_at),
      receipt_url = coalesce(p->>'receiptUrl', receipt_url),
      failure_message = case when p ? 'failureMessage' then p->>'failureMessage' else failure_message end,
      livemode = coalesce((p->>'livemode')::boolean, livemode),
      updated_at = now()
    where id = v_id;
  end if;

  -- A new checkout keeps an unpaid order open until shortly after the checkout page expires.
  if v_exp is not null then
    update orders set payment_expires_at = greatest(coalesce(payment_expires_at, now()), v_exp + interval '5 minutes')
    where id = (select order_id from payments where id = v_id) and status = 'awaiting_payment';
  end if;

  v_order := refresh_order_payment((select order_id from payments where id = v_id));
  return jsonb_build_object('paymentId', v_id, 'order', to_jsonb(v_order));
end $$;

-- Cancels one unpaid online order right away (its Stripe Checkout expired).
create or replace function public.stripe_expire_order(p_order_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update orders set payment_expires_at = now() - interval '1 second'
  where id = p_order_id and status = 'awaiting_payment'
    and not exists (select 1 from payments pm where pm.order_id = p_order_id and pm.status in ('open', 'requires_capture', 'succeeded', 'processing'));
  perform expire_unpaid_orders((select customer_id from orders where id = p_order_id));
end $$;

create or replace function public.stripe_order_for_intent(p_payment_intent text) returns text
language sql stable security definer set search_path = public as $$
  select order_id from payments where stripe_payment_intent_id = p_payment_intent limit 1;
$$;

create or replace function public.stripe_record_event(p_id text, p_type text, p_order_id text, p_livemode boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into stripe_events (id, type, order_id, livemode) values (p_id, p_type, p_order_id, coalesce(p_livemode, false)) on conflict (id) do nothing;
  update payment_settings set last_webhook_at = now() where id = 1;
end $$;

create or replace function public.stripe_set_dispute(p_order_id text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; v_new boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if o.id is null then return; end if;
  v_new := o.dispute is null;
  update orders set dispute = p || jsonb_build_object('updatedAt', now_ms()) where id = p_order_id;
  if v_new then
    perform notify(u.id, 'system', 'Payment disputed', 'The customer disputed the payment for order ' || o.number || ' with their bank. Respond in the Stripe Dashboard.', o.id)
    from profiles u where u.role = 'admin' and not u.suspended;
  end if;
end $$;

-- Tells the customer about money movements the app made for them.
create or replace function public.stripe_notify(p_order_id text, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  select notify(o.customer_id, 'order', p_title, p_body, o.id) from orders o where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------

create or replace function public.admin_payment_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s payment_settings;
begin
  perform require_admin();
  select * into s from payment_settings where id = 1;
  return jsonb_build_object(
    'stripeEnabled', s.stripe_enabled, 'cashEnabled', s.cash_enabled, 'demoEnabled', s.demo_enabled, 'cashMaxCents', s.cash_max_cents,
    'methods', s.methods, 'siteUrl', s.site_url, 'mode', s.mode, 'connected', s.secret_key_hint <> '', 'secretKeyHint', s.secret_key_hint,
    'accountId', s.account_id, 'accountName', s.account_name, 'accountCountry', s.account_country, 'chargesEnabled', s.charges_enabled,
    'methodsSynced', s.pmc_id <> '', 'webhookUrl', s.webhook_url, 'webhookReady', s.webhook_endpoint_id <> '' and vault_read('crisply_stripe_webhook_secret') is not null,
    'connectedAt', case when s.connected_at is null then null else (extract(epoch from s.connected_at) * 1000)::bigint end,
    'lastWebhookAt', case when s.last_webhook_at is null then null else (extract(epoch from s.last_webhook_at) * 1000)::bigint end,
    'stats', jsonb_build_object(
      'heldCents', (select coalesce(sum(amount_held_cents), 0) from orders where payment_mode = 'stripe'),
      'collected30dCents', (select coalesce(sum(captured_cents - refunded_cents), 0) from payments where provider = 'stripe' and created_at > now() - interval '30 days'),
      'refunded30dCents', (select coalesce(sum(refunded_cents), 0) from payments where provider = 'stripe' and created_at > now() - interval '30 days'),
      'cash30dCents', (select coalesce(sum(captured_cents), 0) from payments where provider = 'cash' and created_at > now() - interval '30 days'),
      'cashDueCents', (select coalesce(sum(balance_due_cents), 0) from orders where payment_status = 'cash_due'),
      'awaitingPayment', (select count(*) from orders where status = 'awaiting_payment'),
      'balanceDue', (select count(*) from orders where payment_status = 'balance_due'),
      'failed', (select count(*) from orders where payment_status = 'failed'),
      'disputes', (select count(*) from orders where dispute is not null and coalesce(dispute->>'status', '') not in ('won', 'lost'))
    )
  );
end $$;

create or replace function public.admin_save_payment_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s payment_settings; v_methods jsonb; k text;
begin
  perform require_admin();
  select * into s from payment_settings where id = 1 for update;
  v_methods := s.methods;
  if p ? 'methods' then
    for k in select jsonb_object_keys(p->'methods') loop
      if k not in ('card', 'apple_pay', 'google_pay', 'cashapp', 'amazon_pay', 'link') then raise exception 'Unknown payment method %.', k; end if;
      v_methods := v_methods || jsonb_build_object(k, coalesce((p->'methods'->>k)::boolean, false));
    end loop;
  end if;
  if not exists (select 1 from jsonb_each_text(v_methods) where value = 'true') then
    raise exception 'Keep at least one online payment method on.';
  end if;
  s.stripe_enabled := coalesce((p->>'stripeEnabled')::boolean, s.stripe_enabled);
  s.cash_enabled := coalesce((p->>'cashEnabled')::boolean, s.cash_enabled);
  s.demo_enabled := coalesce((p->>'demoEnabled')::boolean, s.demo_enabled);
  s.cash_max_cents := coalesce((p->>'cashMaxCents')::int, s.cash_max_cents);
  s.site_url := coalesce(rtrim(nullif(trim(p->>'siteUrl'), ''), '/'), s.site_url);
  if s.stripe_enabled and s.secret_key_hint = '' then raise exception 'Connect your Stripe account first.'; end if;
  if not (s.stripe_enabled or s.cash_enabled or s.demo_enabled) then
    raise exception 'Keep at least one way to pay switched on, or customers cannot place orders.';
  end if;
  if s.cash_max_cents < 0 or s.cash_max_cents > 100000 then raise exception 'The cash limit must be between $0 and $1,000.'; end if;
  if s.site_url <> '' and s.site_url !~ '^https?://[^ /]+$' then raise exception 'Enter the website address like https://app.example.com'; end if;
  update payment_settings set stripe_enabled = s.stripe_enabled, cash_enabled = s.cash_enabled, demo_enabled = s.demo_enabled,
    cash_max_cents = s.cash_max_cents, methods = v_methods, site_url = s.site_url, updated_at = now()
  where id = 1;
  return admin_payment_settings();
end $$;

-- Recent payments across the platform, newest first.
create or replace function public.admin_payments(p_limit int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return coalesce((
    select jsonb_agg(x) from (
      select pm.id, pm.order_id as "orderId", o.number, o.customer_name as "customerName", o.laundry_name as "laundryName",
        pm.kind, pm.provider, pm.status, pm.amount_cents as "amountCents", pm.capturable_cents as "capturableCents",
        pm.captured_cents as "capturedCents", pm.refunded_cents as "refundedCents", pm.method_type as "methodType",
        pm.method_label as "methodLabel", pm.livemode, pm.receipt_url as "receiptUrl", pm.stripe_payment_intent_id as "paymentIntentId",
        pm.failure_message as "failureMessage", o.payment_status as "orderPaymentStatus", o.status as "orderStatus",
        (extract(epoch from pm.created_at) * 1000)::bigint as "createdAt"
      from payments pm join orders o on o.id = pm.order_id
      where pm.status not in ('open', 'expired')
      order by pm.created_at desc
      limit greatest(1, least(coalesce(p_limit, 100), 500))
    ) x
  ), '[]');
end $$;

-- Cancel any order that has not been delivered yet. The admin app then asks the payment
-- function to release the hold or refund what was collected.
create or replace function public.admin_cancel_order(p_id text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_o orders; v_owner uuid;
begin
  perform require_admin();
  select * into v_o from orders where id = p_id for update;
  if v_o.id is null then raise exception 'Order not found.'; end if;
  if v_o.status in ('delivered', 'cancelled', 'declined') then raise exception 'This order is already closed.'; end if;
  update orders set status = 'cancelled', cancel_reason = left(coalesce(nullif(trim(p_reason), ''), 'Cancelled by Crisply support'), 120),
    payment_expires_at = null, timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'cancelled', 'at', now_ms()))
  where id = p_id;
  update profiles set credit_cents = credit_cents + (v_o.pricing->>'creditCents')::int,
    used_promos = case when v_o.status = 'awaiting_payment' and v_o.promo_code is not null then array_remove(used_promos, v_o.promo_code) else used_promos end
  where id = v_o.customer_id;
  perform notify(v_o.customer_id, 'order', 'Order cancelled by support', 'Order ' || v_o.number || ' was cancelled by Crisply support. '
    || case v_o.payment_mode when 'stripe' then 'Any hold is released and any payment is refunded.' when 'cash' then 'Nothing is due.'
       else 'You will not be charged.' end, v_o.id);
  if v_o.status <> 'awaiting_payment' then
    select owner_id into v_owner from laundries where id = v_o.laundry_id;
    perform notify(v_owner, 'partner', 'Order cancelled by support', 'Crisply support cancelled order ' || v_o.number || '.', v_o.id);
  end if;
end $$;

-- Correct the cash record on a cash order (for example if the driver could not collect).
create or replace function public.admin_mark_cash(p_order_id text, p_collected boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  perform require_admin();
  select * into o from orders where id = p_order_id for update;
  if o.id is null or o.payment_mode <> 'cash' then raise exception 'This is not a cash order.'; end if;
  if p_collected then
    if not exists (select 1 from payments where order_id = o.id and provider = 'cash') then
      insert into payments (order_id, customer_id, kind, provider, status, amount_cents, captured_cents, method_type, method_label)
      values (o.id, o.customer_id, 'cash', 'cash', 'collected', greatest(0, (o.pricing->>'totalCents')::int),
        greatest(0, (o.pricing->>'totalCents')::int), 'cash', 'Cash');
    end if;
  else
    delete from payments where order_id = o.id and provider = 'cash';
  end if;
  perform refresh_order_payment(o.id);
end $$;

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

revoke execute on function public.vault_read(text), public.vault_write(text, text), public.refresh_order_payment(text),
  public.orders_payment_trigger(), public.expire_unpaid_orders(uuid), public.stripe_server_config(), public.stripe_save_connection(jsonb),
  public.stripe_update_status(jsonb), public.stripe_clear_connection(), public.stripe_order_context(text, uuid), public.stripe_user_context(uuid),
  public.stripe_set_customer(uuid, text, text), public.stripe_record_payment(jsonb), public.stripe_expire_order(text),
  public.stripe_order_for_intent(text), public.stripe_record_event(text, text, text, boolean), public.stripe_set_dispute(text, jsonb),
  public.stripe_notify(text, text, text)
  from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.stripe_server_config(), public.stripe_save_connection(jsonb), public.stripe_update_status(jsonb),
      public.stripe_clear_connection(), public.stripe_order_context(text, uuid), public.stripe_user_context(uuid),
      public.stripe_set_customer(uuid, text, text), public.stripe_record_payment(jsonb), public.stripe_expire_order(text),
      public.stripe_order_for_intent(text), public.stripe_record_event(text, text, text, boolean), public.stripe_set_dispute(text, jsonb),
      public.stripe_notify(text, text, text), public.expire_unpaid_orders(uuid)
      to service_role;
  end if;
end $$;

revoke execute on function public.payment_config(), public.expire_my_unpaid_orders(), public.admin_payment_settings(),
  public.admin_save_payment_settings(jsonb), public.admin_payments(int), public.admin_mark_cash(text, boolean)
  from public, anon;
grant execute on function public.payment_config() to anon, authenticated;
grant execute on function public.expire_my_unpaid_orders(), public.admin_payment_settings(), public.admin_save_payment_settings(jsonb),
  public.admin_payments(int), public.admin_mark_cash(text, boolean)
  to authenticated;
-- place_order and cancel_order keep the grants from schema.sql.

do $$
begin
  begin
    alter publication supabase_realtime add table public.payments;
  exception when duplicate_object or undefined_object then null;
  end;
end $$;
