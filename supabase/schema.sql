-- =====================================================================
-- Crisply: database schema, security rules and server functions
-- ---------------------------------------------------------------------
-- Run in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Use supabase/setup.sql (this file + demo laundries) for a first install.
-- Safe to run again: tables use IF NOT EXISTS, functions are replaced.
--
-- Money is stored in cents. Business numbers below are kept in sync with
-- src/config/brand.ts (service fee 5% min $0.99 max $4.99, partner
-- commission 15%, referral credit $10).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.laundries (
  id text primary key default gen_random_uuid()::text,
  owner_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(name) between 2 and 60),
  tagline text not null default '' check (char_length(tagline) <= 90),
  about text not null default '' check (char_length(about) <= 600),
  neighborhood text not null default '' check (char_length(neighborhood) <= 60),
  address text not null default '' check (char_length(address) <= 120),
  city text not null default '' check (char_length(city) <= 60),
  state text not null default 'NY' check (state ~ '^[A-Z]{2}$'),
  zip text not null default '' check (zip ~ '^[0-9]{5}$' or zip = ''),
  phone text not null default '' check (char_length(phone) <= 20),
  distance_mi numeric(5,1) not null default 1.0,
  rating numeric(3,2) not null default 0,
  review_count int not null default 0,
  price_level int not null default 2 check (price_level between 1 and 3),
  turnaround_hrs int not null default 24 check (turnaround_hrs between 4 and 168),
  express_available boolean not null default false,
  express_fee_cents int not null default 0 check (express_fee_cents between 0 and 10000),
  express_hrs int not null default 8 check (express_hrs between 2 and 72),
  min_order_cents int not null default 3000 check (min_order_cents between 0 and 50000),
  delivery_fee_cents int not null default 399 check (delivery_fee_cents between 0 and 5000),
  free_delivery_over_cents int not null default 4500 check (free_delivery_over_cents >= 0),
  tags text[] not null default '{}',
  eco boolean not null default false,
  accepting_orders boolean not null default true,
  hours jsonb not null default '[]',
  cover jsonb not null default '{"colors":["#1B5E8C","#7CC8E8"],"pattern":"bubbles","icon":"water"}',
  is_new boolean not null default true,
  featured boolean not null default false,
  years_in_business int not null default 0,
  orders_completed int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists laundries_owner_idx on public.laundries(owner_id);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '' check (char_length(name) <= 80),
  email text not null default '',
  phone text not null default '' check (char_length(phone) <= 20),
  role text not null default 'customer' check (role in ('customer', 'partner')),
  laundry_id text references public.laundries(id) on delete set null,
  default_address_id text,
  default_payment_id text,
  care_prefs jsonb not null default '{"detergent":"standard","waterTemp":"cold","dryHeat":"medium","softener":false,"finish":"fold","starch":"none","notes":""}',
  notif_prefs jsonb not null default '{"orderUpdates":true,"promotions":false,"reminders":true,"sms":false}',
  favorites text[] not null default '{}',
  credit_cents int not null default 0 check (credit_cents >= 0),
  referral_code text unique,
  referred_by text,
  referral_rewarded boolean not null default false,
  hidden_review_ids text[] not null default '{}',
  used_promos text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.services (
  id text primary key default gen_random_uuid()::text,
  laundry_id text not null references public.laundries(id) on delete cascade,
  category text not null check (category in ('wash_fold', 'dry_clean', 'iron', 'bedding', 'shoes', 'alterations')),
  name text not null check (char_length(name) between 2 and 60),
  description text check (char_length(description) <= 200),
  price_cents int not null check (price_cents between 1 and 100000),
  unit text not null check (unit in ('lb', 'item', 'pair')),
  popular boolean not null default false,
  available boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists services_laundry_idx on public.services(laundry_id);

create table if not exists public.addresses (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null default 'Home' check (char_length(label) <= 30),
  line1 text not null check (char_length(line1) between 3 and 120),
  line2 text check (char_length(line2) <= 60),
  city text not null check (char_length(city) <= 60),
  state text not null check (state ~ '^[A-Z]{2}$'),
  zip text not null check (zip ~ '^[0-9]{5}$'),
  instructions text check (char_length(instructions) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists addresses_user_idx on public.addresses(user_id);

-- Only a display summary of a card is ever stored. There is deliberately no column
-- that could hold a full card number or security code: cards are tokenised by the
-- payment processor in production.
create table if not exists public.payment_methods (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  brand text not null check (brand in ('visa', 'mastercard', 'amex', 'discover')),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  exp text not null check (exp ~ '^(0[1-9]|1[0-2])/[0-9]{2}$'),
  holder text not null default '' check (char_length(holder) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists payment_methods_user_idx on public.payment_methods(user_id);

create table if not exists public.orders (
  id text primary key default gen_random_uuid()::text,
  number text not null,
  customer_id uuid references auth.users(id) on delete set null,
  customer_name text not null default '',
  customer_phone text not null default '',
  laundry_id text references public.laundries(id) on delete set null,
  laundry_name text not null default '',
  lines jsonb not null,
  speed text not null default 'standard' check (speed in ('standard', 'express')),
  pickup jsonb not null,
  delivery jsonb not null,
  address jsonb not null,
  care_prefs jsonb not null,
  pricing jsonb not null,
  estimated boolean not null default false,
  actual_weight_lb numeric(6,1),
  promo_code text,
  payment_label text not null default '',
  status text not null default 'placed' check (status in ('placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered', 'cancelled', 'declined')),
  timeline jsonb not null default '[]',
  driver jsonb not null,
  rated boolean not null default false,
  simulated boolean not null default false,
  issue jsonb,
  cancel_reason text,
  created_at timestamptz not null default now()
);
create index if not exists orders_customer_idx on public.orders(customer_id, created_at desc);
create index if not exists orders_laundry_idx on public.orders(laundry_id, created_at desc);

create table if not exists public.reviews (
  id text primary key default gen_random_uuid()::text,
  laundry_id text not null references public.laundries(id) on delete cascade,
  order_id text references public.orders(id) on delete set null,
  user_id uuid references auth.users(id) on delete cascade,
  author text not null,
  rating int not null check (rating between 1 and 5),
  text text not null default '' check (char_length(text) <= 500),
  tags text[] not null default '{}',
  reply jsonb,
  created_at timestamptz not null default now()
);
create index if not exists reviews_laundry_idx on public.reviews(laundry_id, created_at desc);

create table if not exists public.review_reports (
  id bigint generated always as identity primary key,
  review_id text not null references public.reviews(id) on delete cascade,
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (review_id, reporter_id)
);

create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('order', 'promo', 'system', 'partner')),
  title text not null,
  body text not null,
  order_id text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);

create table if not exists public.promos (
  code text primary key,
  label text not null,
  kind text not null check (kind in ('percent', 'flat', 'free_delivery')),
  value numeric not null default 0,
  max_cents int,
  first_order_only boolean not null default false,
  active boolean not null default true
);

-- Estimated state sales-tax rates on laundry services. Placeholder values:
-- use a tax engine (for example Stripe Tax) before charging real customers.
create table if not exists public.tax_rates (
  state text primary key check (state ~ '^[A-Z]{2}$'),
  rate numeric(6,5) not null check (rate >= 0 and rate < 0.2)
);

-- ---------------------------------------------------------------------
-- Row level security and privileges
-- Clients can only read what belongs to them and can only change the
-- columns listed below. Everything that touches money or order status
-- goes through the SECURITY DEFINER functions further down.
-- ---------------------------------------------------------------------

alter table public.laundries enable row level security;
alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.addresses enable row level security;
alter table public.payment_methods enable row level security;
alter table public.orders enable row level security;
alter table public.reviews enable row level security;
alter table public.review_reports enable row level security;
alter table public.notifications enable row level security;
alter table public.promos enable row level security;
alter table public.tax_rates enable row level security;

revoke all on public.laundries, public.profiles, public.services, public.addresses, public.payment_methods,
  public.orders, public.reviews, public.review_reports, public.notifications, public.promos, public.tax_rates
  from anon, authenticated;

grant select on public.laundries, public.services, public.reviews, public.promos, public.tax_rates to anon, authenticated;
grant select on public.profiles, public.addresses, public.payment_methods, public.orders, public.notifications, public.review_reports to authenticated;
grant update (name, phone, care_prefs, notif_prefs, favorites, hidden_review_ids, default_address_id, default_payment_id) on public.profiles to authenticated;
grant update (name, tagline, about, neighborhood, address, city, state, zip, phone, price_level, turnaround_hrs, express_available,
  express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover)
  on public.laundries to authenticated;
grant insert, update, delete on public.services to authenticated;
grant insert, update, delete on public.addresses to authenticated;
grant insert, delete on public.payment_methods to authenticated;
grant update (read) on public.notifications to authenticated;
grant insert on public.review_reports to authenticated;

create or replace function public.owns_laundry(p_laundry_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from laundries where id = p_laundry_id and owner_id = auth.uid());
$$;

drop policy if exists "laundries readable by everyone" on public.laundries;
create policy "laundries readable by everyone" on public.laundries for select using (true);
drop policy if exists "owners update their laundry" on public.laundries;
create policy "owners update their laundry" on public.laundries for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "services readable by everyone" on public.services;
create policy "services readable by everyone" on public.services for select using (true);
drop policy if exists "owners add services" on public.services;
create policy "owners add services" on public.services for insert to authenticated with check (public.owns_laundry(laundry_id));
drop policy if exists "owners edit services" on public.services;
create policy "owners edit services" on public.services for update to authenticated
  using (public.owns_laundry(laundry_id)) with check (public.owns_laundry(laundry_id));
drop policy if exists "owners delete services" on public.services;
create policy "owners delete services" on public.services for delete to authenticated using (public.owns_laundry(laundry_id));

drop policy if exists "own addresses" on public.addresses;
create policy "own addresses" on public.addresses for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own payment methods" on public.payment_methods;
create policy "own payment methods" on public.payment_methods for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "customers and laundries read their orders" on public.orders;
create policy "customers and laundries read their orders" on public.orders for select to authenticated
  using (customer_id = auth.uid() or public.owns_laundry(laundry_id));

drop policy if exists "reviews readable by everyone" on public.reviews;
create policy "reviews readable by everyone" on public.reviews for select using (true);

drop policy if exists "report reviews" on public.review_reports;
create policy "report reviews" on public.review_reports for insert to authenticated with check (reporter_id = auth.uid());
drop policy if exists "read own reports" on public.review_reports;
create policy "read own reports" on public.review_reports for select to authenticated using (reporter_id = auth.uid());

drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "mark own notifications read" on public.notifications;
create policy "mark own notifications read" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "promos readable" on public.promos;
create policy "promos readable" on public.promos for select using (active);
drop policy if exists "tax rates readable" on public.tax_rates;
create policy "tax rates readable" on public.tax_rates for select using (true);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

create or replace function public.now_ms() returns bigint
language sql volatile set search_path = public as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

create or replace function public.notify(p_user uuid, p_kind text, p_title text, p_body text, p_order text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, title, body, order_id)
  select p_user, p_kind, p_title, p_body, p_order where p_user is not null;
$$;

create or replace function public.money(p_cents bigint) returns text
language sql immutable set search_path = public as $$
  select '$' || to_char(p_cents / 100.0, 'FM999,999,990.00');
$$;

-- Mirrors computePricing() in src/lib/pricing.ts. The server is the source of truth.
create or replace function public.compute_pricing(
  p_laundry public.laundries, p_lines jsonb, p_speed text, p_tip int, p_promo text, p_credit int, p_state text
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_subtotal bigint := 0;
  v_express int := 0;
  v_delivery int := 0;
  v_service int := 0;
  v_discount int := 0;
  v_rate numeric := 0;
  v_tax int := 0;
  v_before bigint;
  v_credit int := 0;
  v_tip int := greatest(0, least(coalesce(p_tip, 0), 10000));
  v_promo promos;
  l jsonb;
begin
  for l in select * from jsonb_array_elements(p_lines) loop
    v_subtotal := v_subtotal + round((l->>'priceCents')::numeric * (l->>'qty')::numeric);
  end loop;
  if p_speed = 'express' then v_express := p_laundry.express_fee_cents; end if;
  v_delivery := case when v_subtotal >= p_laundry.free_delivery_over_cents then 0 else p_laundry.delivery_fee_cents end;
  v_service := case when v_subtotal = 0 then 0 else least(499, greatest(99, round(v_subtotal * 0.05)))::int end;

  if p_promo is not null then
    select * into v_promo from promos where code = p_promo;
    if found then
      if v_promo.kind = 'percent' then
        v_discount := least(coalesce(v_promo.max_cents, 2147483647), round(v_subtotal * v_promo.value))::int;
      elsif v_promo.kind = 'flat' then
        v_discount := least(v_subtotal, v_promo.value)::int;
      elsif v_promo.kind = 'free_delivery' then
        v_discount := v_delivery;
      end if;
    end if;
  end if;

  select coalesce((select rate from tax_rates where state = p_state), 0) into v_rate;
  v_tax := round(greatest(0, v_subtotal + v_express - case when v_promo.kind = 'free_delivery' then 0 else v_discount end) * v_rate)::int;
  v_before := v_subtotal + v_express + v_delivery + v_service - v_discount + v_tax;
  v_credit := least(greatest(coalesce(p_credit, 0), 0), greatest(0, v_before))::int;

  return jsonb_build_object(
    'subtotalCents', v_subtotal, 'expressFeeCents', v_express, 'deliveryFeeCents', v_delivery,
    'serviceFeeCents', v_service, 'discountCents', v_discount, 'creditCents', v_credit,
    'taxCents', v_tax, 'tipCents', v_tip, 'totalCents', greatest(0, v_before - v_credit) + v_tip
  );
end $$;

-- Re-price an order once the load has been weighed. Returns the updated row (not saved).
create or replace function public.apply_weight(p_order public.orders, p_weight numeric) returns public.orders
language plpgsql stable security definer set search_path = public as $$
declare
  v_laundry laundries;
  v_est numeric;
  v_remaining numeric := p_weight;
  v_lines jsonb := '[]';
  v_lb_count int;
  v_seen int := 0;
  v_qty numeric;
  l jsonb;
begin
  select * into v_laundry from laundries where id = p_order.laundry_id;
  select coalesce(sum((x->>'qty')::numeric), 0), count(*) into v_est, v_lb_count
    from jsonb_array_elements(p_order.lines) x where x->>'unit' = 'lb';
  if v_lb_count = 0 or v_laundry.id is null then
    p_order.estimated := false;
    return p_order;
  end if;
  if v_est = 0 then v_est := 1; end if;
  for l in select * from jsonb_array_elements(p_order.lines) loop
    if l->>'unit' = 'lb' then
      v_seen := v_seen + 1;
      if v_seen = v_lb_count then
        v_qty := greatest(0, round(v_remaining, 1));
      else
        v_qty := round(((l->>'qty')::numeric / v_est) * p_weight, 1);
      end if;
      v_remaining := v_remaining - v_qty;
      l := jsonb_set(l, '{qty}', to_jsonb(v_qty));
    end if;
    v_lines := v_lines || jsonb_build_array(l);
  end loop;
  p_order.lines := v_lines;
  p_order.pricing := compute_pricing(v_laundry, v_lines, p_order.speed, (p_order.pricing->>'tipCents')::int,
    p_order.promo_code, (p_order.pricing->>'creditCents')::int, p_order.address->>'state');
  p_order.estimated := false;
  p_order.actual_weight_lb := p_weight;
  return p_order;
end $$;

create or replace function public.order_json(p_order public.orders) returns jsonb
language sql stable set search_path = public as $$
  select to_jsonb(p_order);
$$;

-- Moves an order to a new status: timeline, customer notification, side effects. Saves the row.
create or replace function public.move_order(p_order public.orders, p_status text) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_old_credit int := (p_order.pricing->>'creditCents')::int;
  v_title text;
  v_body text;
  v_customer profiles;
  v_referrer profiles;
begin
  p_order.status := p_status;
  p_order.timeline := p_order.timeline || jsonb_build_array(jsonb_build_object('status', p_status, 'at', now_ms()));

  -- Demo laundries (no owner) weigh automatically, within about 8% of the customer's estimate.
  if p_order.simulated and p_order.estimated and p_status in ('processing', 'ready', 'out_for_delivery', 'delivered') then
    p_order := apply_weight(p_order, greatest(1, round(
      (select coalesce(sum((x->>'qty')::numeric), 0) from jsonb_array_elements(p_order.lines) x where x->>'unit' = 'lb')
      * (0.94 + (ascii(right(p_order.number, 1)) % 9) * 0.015), 1)));
  end if;

  -- Give back any credit that the re-priced total no longer needs.
  if (p_order.pricing->>'creditCents')::int < v_old_credit then
    update profiles set credit_cents = credit_cents + (v_old_credit - (p_order.pricing->>'creditCents')::int) where id = p_order.customer_id;
  end if;

  update orders set status = p_order.status, timeline = p_order.timeline, lines = p_order.lines, pricing = p_order.pricing,
    estimated = p_order.estimated, actual_weight_lb = p_order.actual_weight_lb
  where id = p_order.id;

  case p_status
    when 'confirmed' then v_title := 'Order confirmed'; v_body := p_order.laundry_name || ' confirmed order ' || p_order.number || '.';
    when 'driver_to_pickup' then v_title := 'Your driver is on the way'; v_body := (p_order.driver->>'name') || ' is heading to you in a ' || (p_order.driver->>'vehicle') || '.';
    when 'picked_up' then v_title := 'Laundry picked up'; v_body := 'Order ' || p_order.number || ' is on its way to ' || p_order.laundry_name || '.';
    when 'processing' then v_title := 'Weighed and in the wash'; v_body := case when p_order.actual_weight_lb is not null
      then 'Your load weighed ' || p_order.actual_weight_lb || ' lb. Final total ' || money((p_order.pricing->>'totalCents')::bigint) || '.'
      else p_order.laundry_name || ' has started cleaning your order.' end;
    when 'ready' then v_title := 'Fresh and ready'; v_body := 'Order ' || p_order.number || ' is clean, packed and ready for delivery.';
    when 'out_for_delivery' then v_title := 'Out for delivery'; v_body := (p_order.driver->>'name') || ' is bringing your laundry back.';
    when 'delivered' then v_title := 'Delivered'; v_body := 'Order ' || p_order.number || ' was delivered. Tap to rate ' || p_order.laundry_name || '.';
    when 'declined' then v_title := 'Order declined'; v_body := p_order.laundry_name || ' could not take order ' || p_order.number || '. You were not charged.';
    else v_title := null;
  end case;
  if v_title is not null then perform notify(p_order.customer_id, 'order', v_title, v_body, p_order.id); end if;

  if p_status = 'declined' then
    update profiles set credit_cents = credit_cents + (p_order.pricing->>'creditCents')::int where id = p_order.customer_id;
  end if;

  if p_status = 'delivered' then
    update laundries set orders_completed = orders_completed + 1 where id = p_order.laundry_id;
    -- Referral: the inviter earns credit when the invited customer's first order is delivered.
    select * into v_customer from profiles where id = p_order.customer_id;
    if v_customer.referred_by is not null and not v_customer.referral_rewarded then
      update profiles set referral_rewarded = true where id = v_customer.id;
      select * into v_referrer from profiles where referral_code = v_customer.referred_by;
      if v_referrer.id is not null then
        update profiles set credit_cents = credit_cents + 1000 where id = v_referrer.id;
        perform notify(v_referrer.id, 'promo', 'You earned credit',
          split_part(v_customer.name, ' ', 1) || ' completed a first order. $10.00 was added to your account.');
      end if;
    end if;
  end if;

  return p_order;
end $$;

-- ---------------------------------------------------------------------
-- Sign-up: every new auth user gets a profile automatically
-- ---------------------------------------------------------------------

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}');
  v_ref text := upper(nullif(trim(v_meta->>'referral_code'), ''));
  v_referrer text;
  v_code text;
  v_base text;
begin
  if v_ref is not null then
    select referral_code into v_referrer from profiles where referral_code = v_ref;
  end if;
  v_base := left(upper(regexp_replace(split_part(coalesce(v_meta->>'name', ''), ' ', 1), '[^A-Za-z]', '', 'g')), 8);
  if v_base = '' then v_base := 'FRESH'; end if;
  loop
    v_code := v_base || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
    exit when not exists (select 1 from profiles where referral_code = v_code);
  end loop;

  insert into profiles (id, name, email, phone, role, referral_code, referred_by, credit_cents)
  values (
    new.id,
    left(coalesce(v_meta->>'name', ''), 80),
    coalesce(new.email, ''),
    left(coalesce(v_meta->>'phone', ''), 20),
    case when v_meta->>'role' = 'partner' then 'partner' else 'customer' end,
    v_code,
    v_referrer,
    case when v_referrer is not null then 1000 else 0 end
  )
  on conflict (id) do nothing;

  if coalesce(v_meta->>'role', 'customer') <> 'partner' then
    perform notify(new.id, 'promo', 'Welcome to Crisply',
      case when v_referrer is not null then 'You have $10.00 in credit from your invite. It applies at checkout.'
      else 'Use code FRESH20 for 20% off your first order.' end);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.referral_code_exists(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where referral_code = upper(trim(p_code)));
$$;

-- ---------------------------------------------------------------------
-- Customer actions
-- ---------------------------------------------------------------------

create or replace function public.place_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me profiles;
  v_laundry laundries;
  v_address addresses;
  v_payment payment_methods;
  v_promo promos;
  v_svc services;
  v_lines jsonb := '[]';
  v_pricing jsonb;
  v_qty numeric;
  v_max numeric;
  v_order orders;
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
  select * into v_payment from payment_methods where id = p->>'paymentId' and user_id = v_uid;
  if v_payment.id is null then raise exception 'Please add a payment method.'; end if;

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
    if v_promo.first_order_only and exists (select 1 from orders where customer_id = v_uid) then
      raise exception 'This promo code is for first orders only.';
    end if;
  end if;

  v_pricing := compute_pricing(v_laundry, v_lines, coalesce(p->>'speed', 'standard'), coalesce((p->>'tipCents')::int, 0),
    v_promo.code, case when coalesce((p->>'useCredit')::boolean, false) then v_me.credit_cents else 0 end, v_address.state);
  if (v_pricing->>'subtotalCents')::int < v_laundry.min_order_cents then
    raise exception '% has a % minimum order.', v_laundry.name, money(v_laundry.min_order_cents);
  end if;

  loop
    v_number := 'CR-' || (10000 + floor(random() * 89999))::int;
    exit when not exists (select 1 from orders where number = v_number);
  end loop;

  insert into orders (number, customer_id, customer_name, customer_phone, laundry_id, laundry_name, lines, speed, pickup, delivery,
    address, care_prefs, pricing, estimated, promo_code, payment_label, status, timeline, driver, simulated)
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
    initcap(v_payment.brand) || ' •••• ' || v_payment.last4,
    'placed',
    jsonb_build_array(jsonb_build_object('status', 'placed', 'at', now_ms())),
    v_drivers->(floor(random() * 4))::int,
    v_laundry.owner_id is null
  ) returning * into v_order;

  update profiles set
    credit_cents = credit_cents - (v_pricing->>'creditCents')::int,
    used_promos = case when v_promo.code is null then used_promos else array_append(used_promos, v_promo.code) end
  where id = v_uid;

  perform notify(v_uid, 'order', 'Order placed', 'We sent order ' || v_number || ' to ' || v_laundry.name || '.', v_order.id);
  perform notify(v_laundry.owner_id, 'partner',
    case when v_order.speed = 'express' then 'Express order request' else 'New order request' end,
    v_me.name || ' requested a pickup. Tap to review.', v_order.id);
  return to_jsonb(v_order);
end $$;

create or replace function public.cancel_order(p_order_id text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_owner uuid;
begin
  select * into v_order from orders where id = p_order_id and customer_id = auth.uid() for update;
  if v_order.id is null then raise exception 'Order not found.'; end if;
  if v_order.status not in ('placed', 'confirmed') then raise exception 'This order is already under way and can no longer be cancelled.'; end if;
  update orders set status = 'cancelled', cancel_reason = left(p_reason, 120),
    timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'cancelled', 'at', now_ms()))
  where id = p_order_id returning * into v_order;
  update profiles set credit_cents = credit_cents + (v_order.pricing->>'creditCents')::int where id = v_order.customer_id;
  perform notify(v_order.customer_id, 'order', 'Order cancelled', 'Order ' || v_order.number || ' was cancelled. Any authorisation hold will be released.', v_order.id);
  select owner_id into v_owner from laundries where id = v_order.laundry_id;
  perform notify(v_owner, 'partner', 'Order cancelled', v_order.customer_name || ' cancelled order ' || v_order.number || '.', v_order.id);
  return to_jsonb(v_order);
end $$;

create or replace function public.report_issue(p_order_id text, p_kind text, p_details text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_owner uuid;
begin
  if char_length(coalesce(trim(p_details), '')) < 10 then raise exception 'Please describe what happened in a sentence or two.'; end if;
  select * into v_order from orders where id = p_order_id and customer_id = auth.uid() for update;
  if v_order.id is null then raise exception 'Order not found.'; end if;
  if v_order.issue is not null then raise exception 'You already reported an issue on this order.'; end if;
  update orders set issue = jsonb_build_object('kind', left(p_kind, 60), 'details', left(p_details, 600), 'at', now_ms())
  where id = p_order_id returning * into v_order;
  perform notify(v_order.customer_id, 'system', 'We received your report',
    'Our care team will reply about order ' || v_order.number || ' within one business day.', v_order.id);
  select owner_id into v_owner from laundries where id = v_order.laundry_id;
  perform notify(v_owner, 'partner', 'Issue reported', v_order.customer_name || ' reported "' || left(p_kind, 60) || '" on order ' || v_order.number || '.', v_order.id);
  return to_jsonb(v_order);
end $$;

create or replace function public.rate_order(p_order_id text, p_rating int, p_text text, p_tags text[], p_extra_tip int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_me profiles; v_author text; v_owner uuid; v_tip int := greatest(0, least(coalesce(p_extra_tip, 0), 10000));
begin
  if p_rating not between 1 and 5 then raise exception 'Please choose a rating from 1 to 5 stars.'; end if;
  select * into v_order from orders where id = p_order_id and customer_id = auth.uid() for update;
  if v_order.id is null then raise exception 'Order not found.'; end if;
  if v_order.status <> 'delivered' then raise exception 'You can rate an order once it has been delivered.'; end if;
  if v_order.rated then raise exception 'You already rated this order.'; end if;
  select * into v_me from profiles where id = auth.uid();
  v_author := split_part(v_me.name, ' ', 1) || coalesce(' ' || nullif(left(split_part(v_me.name, ' ', 2), 1), '') || '.', '');

  if v_order.laundry_id is not null then
    insert into reviews (laundry_id, order_id, user_id, author, rating, text, tags)
    values (v_order.laundry_id, v_order.id, auth.uid(), v_author, p_rating, left(coalesce(trim(p_text), ''), 500), coalesce(p_tags, '{}'));
    update laundries set rating = round((rating * review_count + p_rating) / (review_count + 1), 2), review_count = review_count + 1
    where id = v_order.laundry_id returning owner_id into v_owner;
    perform notify(v_owner, 'partner', 'New ' || p_rating || '-star review', v_author || ' reviewed order ' || v_order.number || '.', v_order.id);
  end if;

  update orders set rated = true, pricing = pricing
    || jsonb_build_object('tipCents', (pricing->>'tipCents')::int + v_tip, 'totalCents', (pricing->>'totalCents')::int + v_tip)
  where id = p_order_id returning * into v_order;
  return to_jsonb(v_order);
end $$;

create or replace function public.report_review(p_review_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  insert into review_reports (review_id, reporter_id) values (p_review_id, auth.uid()) on conflict do nothing;
  update profiles set hidden_review_ids = array_append(array_remove(hidden_review_ids, p_review_id), p_review_id) where id = auth.uid();
end $$;

-- Demo laundries have no owner, so their orders are advanced here (a few seconds per stage)
-- whenever the customer's app asks. Real laundries advance orders themselves.
create or replace function public.advance_demo_orders() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_order orders;
  v_flow text[] := array['placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered'];
  v_wait jsonb := '{"placed":10000,"confirmed":18000,"driver_to_pickup":26000,"picked_up":20000,"processing":36000,"ready":18000,"out_for_delivery":30000}';
  v_last bigint;
  v_count int := 0;
begin
  for v_order in
    select * from orders where customer_id = auth.uid() and simulated
      and status in ('placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery')
    for update
  loop
    v_last := coalesce((v_order.timeline->-1->>'at')::bigint, 0);
    if now_ms() - v_last >= (v_wait->>v_order.status)::bigint then
      perform move_order(v_order, v_flow[array_position(v_flow, v_order.status) + 1]);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------
-- Laundry partner actions
-- ---------------------------------------------------------------------

create or replace function public.register_laundry(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v_me profiles; v_id text; s jsonb; v_i int := 0;
begin
  select * into v_me from profiles where id = auth.uid() for update;
  if v_me.id is null then raise exception 'Please sign in.'; end if;
  if v_me.laundry_id is not null then raise exception 'Your account already runs a laundry.'; end if;

  insert into laundries (owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, price_level,
    turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents,
    tags, eco, hours, cover, years_in_business)
  values (auth.uid(), trim(p->>'name'), coalesce(p->>'tagline', ''), coalesce(p->>'about', ''), coalesce(p->>'neighborhood', ''),
    coalesce(p->>'address', ''), coalesce(p->>'city', ''), upper(coalesce(p->>'state', 'NY')), coalesce(p->>'zip', ''), coalesce(p->>'phone', ''),
    round((0.4 + random() * 2.4)::numeric, 1), coalesce((p->>'priceLevel')::int, 2), coalesce((p->>'turnaroundHrs')::int, 24),
    coalesce((p->>'expressAvailable')::boolean, false), coalesce((p->>'expressFeeCents')::int, 0), coalesce((p->>'expressHrs')::int, 8),
    coalesce((p->>'minOrderCents')::int, 3000), coalesce((p->>'deliveryFeeCents')::int, 399), coalesce((p->>'freeDeliveryOverCents')::int, 4500),
    coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'), coalesce((p->>'eco')::boolean, false),
    coalesce(p->'hours', '[]'), coalesce(p->'cover', '{"colors":["#1B5E8C","#7CC8E8"],"pattern":"bubbles","icon":"water"}'),
    coalesce((p->>'yearsInBusiness')::int, 0))
  returning id into v_id;

  for s in select * from jsonb_array_elements(coalesce(p->'services', '[]')) loop
    v_i := v_i + 1;
    insert into services (laundry_id, category, name, description, price_cents, unit, popular, available, sort)
    values (v_id, s->>'category', s->>'name', nullif(s->>'description', ''), (s->>'priceCents')::int, s->>'unit',
      coalesce((s->>'popular')::boolean, false), coalesce((s->>'available')::boolean, true), v_i);
  end loop;

  update profiles set role = 'partner', laundry_id = v_id where id = auth.uid();
  perform notify(auth.uid(), 'system', 'Your laundry is live', trim(p->>'name') || ' is now visible to customers nearby.');
  return v_id;
end $$;

create or replace function public.set_order_status(p_order_id text, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order orders;
  v_next jsonb := '{"placed":"confirmed","confirmed":"driver_to_pickup","driver_to_pickup":"picked_up","picked_up":"processing","processing":"ready","ready":"out_for_delivery","out_for_delivery":"delivered"}';
begin
  select * into v_order from orders where id = p_order_id for update;
  if v_order.id is null or not owns_laundry(v_order.laundry_id) then raise exception 'Order not found.'; end if;
  if not coalesce(p_status = v_next->>v_order.status or (p_status = 'declined' and v_order.status = 'placed'),false) then
    raise exception 'This order cannot move from % to %.', v_order.status, p_status;
  end if;
  if p_status = 'processing' and v_order.estimated then raise exception 'Weigh the load and save the weight first.'; end if;
  v_order := move_order(v_order, p_status);
  if p_status = 'declined' then
    perform notify(auth.uid(), 'partner', 'Order declined', 'You declined order ' || v_order.number || '.', v_order.id);
  end if;
  return to_jsonb(v_order);
end $$;

create or replace function public.set_order_weight(p_order_id text, p_weight numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_old_credit int;
begin
  if p_weight is null or p_weight <= 0 or p_weight > 300 then raise exception 'Enter a weight between 0.1 and 300 lb.'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if v_order.id is null or not owns_laundry(v_order.laundry_id) then raise exception 'Order not found.'; end if;
  if v_order.status not in ('picked_up', 'processing', 'ready') then raise exception 'You can weigh an order after pickup.'; end if;
  v_old_credit := (v_order.pricing->>'creditCents')::int;
  v_order := apply_weight(v_order, round(p_weight, 1));
  if (v_order.pricing->>'creditCents')::int < v_old_credit then
    update profiles set credit_cents = credit_cents + (v_old_credit - (v_order.pricing->>'creditCents')::int) where id = v_order.customer_id;
  end if;
  update orders set lines = v_order.lines, pricing = v_order.pricing, estimated = false, actual_weight_lb = v_order.actual_weight_lb
  where id = p_order_id;
  perform notify(v_order.customer_id, 'order', 'Your laundry was weighed',
    round(p_weight, 1) || ' lb. Your final total is ' || money((v_order.pricing->>'totalCents')::bigint) || '.', v_order.id);
  return to_jsonb(v_order);
end $$;

create or replace function public.reply_to_review(p_review_id text, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare v_review reviews;
begin
  select * into v_review from reviews where id = p_review_id;
  if v_review.id is null or not owns_laundry(v_review.laundry_id) then raise exception 'Review not found.'; end if;
  if char_length(trim(coalesce(p_text, ''))) < 2 then raise exception 'Write a reply first.'; end if;
  update reviews set reply = jsonb_build_object('text', left(trim(p_text), 500), 'at', now_ms()) where id = p_review_id;
end $$;

-- ---------------------------------------------------------------------
-- Account deletion (Apple 5.1.1(v), Google Play account deletion policy)
-- ---------------------------------------------------------------------

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_me profiles; v_order orders;
begin
  if v_uid is null then raise exception 'Please sign in.'; end if;
  select * into v_me from profiles where id = v_uid;

  if exists (select 1 from orders where customer_id = v_uid
             and status in ('placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery')) then
    raise exception 'You have an order in progress. Cancel it or wait until it is delivered, then delete your account.';
  end if;

  -- A closing laundry declines its open orders so customers are told and never charged.
  if v_me.laundry_id is not null then
    for v_order in select * from orders where laundry_id = v_me.laundry_id
      and status in ('placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery') for update
    loop
      update orders set status = 'declined', timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'declined', 'at', now_ms()))
      where id = v_order.id;
      update profiles set credit_cents = credit_cents + (v_order.pricing->>'creditCents')::int where id = v_order.customer_id;
      perform notify(v_order.customer_id, 'order', 'Order declined',
        v_order.laundry_name || ' is no longer on Crisply, so order ' || v_order.number || ' was cancelled. You were not charged.', v_order.id);
    end loop;
    delete from laundries where id = v_me.laundry_id;
  end if;

  -- Order records are kept for the laundry's tax and accounting, without personal details.
  update orders set customer_id = null, customer_name = 'Deleted user', customer_phone = '',
    address = jsonb_build_object('label', 'Removed', 'line1', 'Removed', 'city', address->>'city', 'state', address->>'state', 'zip', ''),
    care_prefs = care_prefs || '{"notes":""}', issue = null
  where customer_id = v_uid;

  -- Removing the auth user cascades to the profile, addresses, cards, reviews, reports and notifications.
  delete from auth.users where id = v_uid;
end $$;

-- ---------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------

revoke execute on function public.owns_laundry(text), public.notify(uuid, text, text, text, text),
  public.compute_pricing(public.laundries, jsonb, text, int, text, int, text), public.apply_weight(public.orders, numeric),
  public.order_json(public.orders), public.move_order(public.orders, text), public.handle_new_user(),
  public.place_order(jsonb), public.cancel_order(text, text), public.report_issue(text, text, text),
  public.rate_order(text, int, text, text[], int), public.report_review(text), public.advance_demo_orders(),
  public.register_laundry(jsonb), public.set_order_status(text, text), public.set_order_weight(text, numeric),
  public.reply_to_review(text, text), public.delete_my_account(), public.referral_code_exists(text)
  from public, anon, authenticated;

grant execute on function public.owns_laundry(text), public.place_order(jsonb), public.cancel_order(text, text),
  public.report_issue(text, text, text), public.rate_order(text, int, text, text[], int), public.report_review(text),
  public.advance_demo_orders(), public.register_laundry(jsonb), public.set_order_status(text, text),
  public.set_order_weight(text, numeric), public.reply_to_review(text, text), public.delete_my_account()
  to authenticated;
grant execute on function public.referral_code_exists(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Realtime: push order, notification and review changes to the apps
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['orders', 'notifications', 'reviews', 'laundries', 'services'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object or undefined_object then null;
    end;
  end loop;
end $$;
