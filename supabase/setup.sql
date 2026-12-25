-- Crisply: complete database setup (schema + super admin + payments + pilot + demo data).
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.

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


-- =====================================================================
-- Crisply: super admin
-- ---------------------------------------------------------------------
-- Adds the admin role, account/laundry suspension, verification, review
-- moderation, issue resolution, promo management and platform stats.
-- Run after schema.sql (setup.sql already includes it). Safe to run again.
--
-- Who is an admin is decided ONLY by the app_admins table below, never by
-- anything the app sends at sign-up. Add another admin with:
--   insert into public.app_admins (email) values ('someone@yourcompany.com');
-- then have them sign up (or run this file again if they already have an account).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columns and tables
-- ---------------------------------------------------------------------

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('customer', 'partner', 'admin'));
alter table public.profiles add column if not exists suspended boolean not null default false;

alter table public.laundries add column if not exists verified boolean not null default false;
alter table public.laundries add column if not exists suspended boolean not null default false;

alter table public.review_reports add column if not exists resolved boolean not null default false;

create table if not exists public.app_admins (
  email text primary key check (email = lower(email))
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;
insert into public.app_admins (email) values ('admin@crisply.com') on conflict do nothing;

-- Demo laundries (no owner) count as verified.
update public.laundries set verified = true where owner_id is null and not verified;

-- Accounts listed in app_admins become admins, even if they signed up earlier.
update public.profiles p set role = 'admin'
from auth.users u
where u.id = p.id and lower(u.email) in (select email from public.app_admins) and p.role <> 'admin';

-- ---------------------------------------------------------------------
-- Helpers and security rules
-- ---------------------------------------------------------------------

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and not suspended);
$$;

-- Admins can read every profile, order and report. Everyone else keeps their existing limits.
drop policy if exists "admins read all profiles" on public.profiles;
create policy "admins read all profiles" on public.profiles for select to authenticated using (public.is_admin());
drop policy if exists "admins read all orders" on public.orders;
create policy "admins read all orders" on public.orders for select to authenticated using (public.is_admin());
drop policy if exists "admins read all reports" on public.review_reports;
create policy "admins read all reports" on public.review_reports for select to authenticated using (public.is_admin());

-- Suspended laundries disappear from the app (their owner and admins still see them).
drop policy if exists "laundries readable by everyone" on public.laundries;
create policy "laundries readable by everyone" on public.laundries for select
  using (not suspended or owner_id = auth.uid() or public.is_admin());

-- Admins also see inactive promo codes.
drop policy if exists "promos readable" on public.promos;
create policy "promos readable" on public.promos for select using (active or public.is_admin());

-- No orders for suspended customers or laundries, whichever way an order is created.
create or replace function public.block_suspended_orders() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where id = new.customer_id and suspended) then
    raise exception 'This account has been suspended. Contact support for help.';
  end if;
  if exists (select 1 from laundries where id = new.laundry_id and suspended) then
    raise exception 'This laundry is not available right now.';
  end if;
  return new;
end $$;
drop trigger if exists orders_block_suspended on public.orders;
create trigger orders_block_suspended before insert on public.orders
  for each row execute function public.block_suspended_orders();

-- Sign-up: same as schema.sql, plus admins come from app_admins.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}');
  v_ref text := upper(nullif(trim(v_meta->>'referral_code'), ''));
  v_referrer text;
  v_code text;
  v_base text;
  v_role text;
begin
  v_role := case
    when exists (select 1 from app_admins where email = lower(new.email)) then 'admin'
    when v_meta->>'role' = 'partner' then 'partner'
    else 'customer' end;
  if v_ref is not null and v_role = 'customer' then
    select referral_code into v_referrer from profiles where referral_code = v_ref;
  end if;
  v_base := left(upper(regexp_replace(split_part(coalesce(v_meta->>'name', ''), ' ', 1), '[^A-Za-z]', '', 'g')), 8);
  if v_base = '' then v_base := 'FRESH'; end if;
  loop
    v_code := v_base || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
    exit when not exists (select 1 from profiles where referral_code = v_code);
  end loop;

  insert into profiles (id, name, email, phone, role, referral_code, referred_by, credit_cents)
  values (new.id, left(coalesce(v_meta->>'name', ''), 80), coalesce(new.email, ''), left(coalesce(v_meta->>'phone', ''), 20),
    v_role, v_code, v_referrer, case when v_referrer is not null then 1000 else 0 end)
  on conflict (id) do nothing;

  if v_role = 'customer' then
    perform notify(new.id, 'promo', 'Welcome to Crisply',
      case when v_referrer is not null then 'You have $10.00 in credit from your invite. It applies at checkout.'
      else 'Use code FRESH20 for 20% off your first order.' end);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Admin functions (each one checks is_admin() first)
-- ---------------------------------------------------------------------

create or replace function public.require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only Crisply admins can do this.'; end if;
end $$;

-- Platform overview: totals, money, health and the last 14 days.
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform require_admin();
  with d as (
    select * from orders where status = 'delivered'
  ), days as (
    select g::date as day from generate_series((now() - interval '13 days')::date, now()::date, interval '1 day') g
  )
  select jsonb_build_object(
    'customers', (select count(*) from profiles where role = 'customer'),
    'partners', (select count(*) from profiles where role = 'partner'),
    'suspendedUsers', (select count(*) from profiles where suspended),
    'newUsers7d', (select count(*) from profiles where created_at > now() - interval '7 days'),
    'laundries', (select count(*) from laundries),
    'laundriesLive', (select count(*) from laundries where not suspended and accepting_orders),
    'laundriesUnverified', (select count(*) from laundries where not verified and not suspended),
    'laundriesSuspended', (select count(*) from laundries where suspended),
    'ordersTotal', (select count(*) from orders),
    'ordersToday', (select count(*) from orders where created_at >= date_trunc('day', now())),
    'ordersActive', (select count(*) from orders where status in ('placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery')),
    'ordersDelivered', (select count(*) from d),
    'ordersCancelled', (select count(*) from orders where status in ('cancelled', 'declined')),
    'gmvCents', (select coalesce(sum((pricing->>'totalCents')::bigint), 0) from d),
    'revenueCents', (select coalesce(sum((pricing->>'serviceFeeCents')::bigint + round(((pricing->>'subtotalCents')::bigint + (pricing->>'expressFeeCents')::bigint) * 0.15)), 0) from d),
    'partnerPayoutCents', (select coalesce(sum(round(((pricing->>'subtotalCents')::bigint + (pricing->>'expressFeeCents')::bigint) * 0.85)), 0) from d),
    'tipsCents', (select coalesce(sum((pricing->>'tipCents')::bigint), 0) from d),
    'avgOrderCents', (select coalesce(round(avg((pricing->>'totalCents')::bigint)), 0) from d),
    'openIssues', (select count(*) from orders where issue is not null and not coalesce((issue->>'resolved')::boolean, false)),
    'openReports', (select count(distinct review_id) from review_reports where not resolved),
    'avgRating', (select coalesce(round(avg(rating)::numeric, 2), 0) from laundries where review_count > 0),
    'byStatus', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from orders group by status) s),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'date', to_char(days.day, 'YYYY-MM-DD'),
        'orders', (select count(*) from orders o where o.created_at::date = days.day),
        'gmvCents', (select coalesce(sum((o.pricing->>'totalCents')::bigint), 0) from orders o where o.created_at::date = days.day and o.status = 'delivered')
      ) order by days.day) from days
    ),
    'topLaundries', (
      select coalesce(jsonb_agg(t), '[]') from (
        select l.id, l.name, l.rating, count(o.id) as orders, coalesce(sum((o.pricing->>'totalCents')::bigint), 0) as "gmvCents"
        from laundries l left join orders o on o.laundry_id = l.id and o.status = 'delivered'
        group by l.id order by count(o.id) desc, l.rating desc limit 5
      ) t
    )
  ) into v;
  return v;
end $$;

-- Every account with its order activity, for the Users screen.
create or replace function public.admin_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return coalesce((
    select jsonb_agg(u order by u.created_at desc) from (
      select p.id, p.name, p.email, p.phone, p.role, p.suspended, p.credit_cents as "creditCents", p.laundry_id as "laundryId",
        p.referral_code as "referralCode", p.created_at,
        (select count(*) from orders o where o.customer_id = p.id) as orders,
        (select coalesce(sum((o.pricing->>'totalCents')::bigint), 0) from orders o where o.customer_id = p.id and o.status = 'delivered') as "spentCents",
        (select max(o.created_at) from orders o where o.customer_id = p.id) as "lastOrderAt"
      from profiles p
    ) u
  ), '[]');
end $$;

-- Verify, feature, pause or suspend a laundry.
create or replace function public.admin_set_laundry(p_id text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_l laundries;
begin
  perform require_admin();
  select * into v_l from laundries where id = p_id for update;
  if v_l.id is null then raise exception 'Laundry not found.'; end if;
  update laundries set
    verified = coalesce((p->>'verified')::boolean, verified),
    featured = coalesce((p->>'featured')::boolean, featured),
    accepting_orders = coalesce((p->>'acceptingOrders')::boolean, accepting_orders),
    suspended = coalesce((p->>'suspended')::boolean, suspended)
  where id = p_id;
  if (p->>'verified')::boolean and not v_l.verified then
    perform notify(v_l.owner_id, 'system', 'Your laundry is verified', v_l.name || ' now shows a Verified badge to customers.');
  end if;
  if (p->>'suspended')::boolean and not v_l.suspended then
    perform notify(v_l.owner_id, 'system', 'Listing suspended', v_l.name || ' has been hidden from customers. Contact partners@crisply.app for details.');
  elsif (p->>'suspended') = 'false' and v_l.suspended then
    perform notify(v_l.owner_id, 'system', 'Listing restored', v_l.name || ' is visible to customers again.');
  end if;
end $$;

-- Suspend or restore an account. Suspended people cannot log in; a suspended partner's laundry is hidden too.
create or replace function public.admin_set_user(p_id uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_p profiles;
begin
  perform require_admin();
  if p_id = auth.uid() then raise exception 'You cannot suspend your own account.'; end if;
  select * into v_p from profiles where id = p_id for update;
  if v_p.id is null then raise exception 'User not found.'; end if;
  if v_p.role = 'admin' then raise exception 'Admins cannot be suspended here. Remove them from app_admins first.'; end if;
  update profiles set suspended = p_suspended where id = p_id;
  update auth.users set banned_until = case when p_suspended then now() + interval '100 years' else null end where id = p_id;
  if v_p.laundry_id is not null then
    update laundries set suspended = p_suspended where id = v_p.laundry_id;
  end if;
  if not p_suspended then
    perform notify(p_id, 'system', 'Account restored', 'Your Crisply account is active again.');
  end if;
end $$;

-- Give a customer account credit (goodwill, refunds, promotions).
create or replace function public.admin_grant_credit(p_id uuid, p_cents int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  if p_cents is null or p_cents < 1 or p_cents > 50000 then raise exception 'Credit must be between $0.01 and $500.00.'; end if;
  update profiles set credit_cents = credit_cents + p_cents where id = p_id;
  if not found then raise exception 'User not found.'; end if;
  perform notify(p_id, 'promo', 'You received credit',
    money(p_cents) || ' was added to your account' || coalesce(': ' || nullif(trim(p_reason), ''), '.') );
end $$;

-- Cancel any order that has not been delivered yet, refunding any credit used.
create or replace function public.admin_cancel_order(p_id text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_o orders; v_owner uuid;
begin
  perform require_admin();
  select * into v_o from orders where id = p_id for update;
  if v_o.id is null then raise exception 'Order not found.'; end if;
  if v_o.status in ('delivered', 'cancelled', 'declined') then raise exception 'This order is already closed.'; end if;
  update orders set status = 'cancelled', cancel_reason = left(coalesce(nullif(trim(p_reason), ''), 'Cancelled by Crisply support'), 120),
    timeline = timeline || jsonb_build_array(jsonb_build_object('status', 'cancelled', 'at', now_ms()))
  where id = p_id;
  update profiles set credit_cents = credit_cents + (v_o.pricing->>'creditCents')::int where id = v_o.customer_id;
  perform notify(v_o.customer_id, 'order', 'Order cancelled by support',
    'Order ' || v_o.number || ' was cancelled by Crisply support. You will not be charged.', v_o.id);
  select owner_id into v_owner from laundries where id = v_o.laundry_id;
  perform notify(v_owner, 'partner', 'Order cancelled by support', 'Crisply support cancelled order ' || v_o.number || '.', v_o.id);
end $$;

-- Close a customer's issue report, optionally with a credit.
create or replace function public.admin_resolve_issue(p_order_id text, p_note text, p_credit int) returns void
language plpgsql security definer set search_path = public as $$
declare v_o orders; v_credit int := greatest(0, coalesce(p_credit, 0));
begin
  perform require_admin();
  select * into v_o from orders where id = p_order_id for update;
  if v_o.id is null or v_o.issue is null then raise exception 'There is no issue on this order.'; end if;
  if v_credit > 50000 then raise exception 'Credit must be $500.00 or less.'; end if;
  update orders set issue = issue || jsonb_build_object('resolved', true, 'resolution', left(coalesce(trim(p_note), ''), 500),
    'creditCents', v_credit, 'resolvedAt', now_ms()) where id = p_order_id;
  if v_credit > 0 then
    update profiles set credit_cents = credit_cents + v_credit where id = v_o.customer_id;
  end if;
  perform notify(v_o.customer_id, 'system', 'Your report was resolved',
    'About order ' || v_o.number || ': ' || coalesce(nullif(trim(p_note), ''), 'our care team has resolved your report.')
    || case when v_credit > 0 then ' We added ' || money(v_credit) || ' in credit to your account.' else '' end, v_o.id);
end $$;

-- Remove a reported review (and take it out of the laundry's rating) or keep it and close the reports.
create or replace function public.admin_moderate_review(p_review_id text, p_remove boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_r reviews;
begin
  perform require_admin();
  select * into v_r from reviews where id = p_review_id for update;
  if v_r.id is null then raise exception 'Review not found.'; end if;
  update review_reports set resolved = true where review_id = p_review_id;
  if p_remove then
    update laundries set
      rating = case when review_count > 1 then round((rating * review_count - v_r.rating) / (review_count - 1), 2) else 0 end,
      review_count = greatest(0, review_count - 1)
    where id = v_r.laundry_id;
    delete from reviews where id = p_review_id;
    perform notify(v_r.user_id, 'system', 'Your review was removed', 'A review you wrote did not meet our Community Guidelines and was removed.');
  end if;
end $$;

-- Create or edit a promo code.
create or replace function public.admin_save_promo(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(trim(coalesce(p->>'code', '')));
begin
  perform require_admin();
  if v_code !~ '^[A-Z0-9]{3,20}$' then raise exception 'Codes use 3 to 20 letters or numbers.'; end if;
  if coalesce(p->>'kind', '') not in ('percent', 'flat', 'free_delivery') then raise exception 'Choose a promo type.'; end if;
  if p->>'kind' = 'percent' and ((p->>'value')::numeric <= 0 or (p->>'value')::numeric > 1) then raise exception 'Percent must be between 1 and 100.'; end if;
  if p->>'kind' = 'flat' and ((p->>'value')::numeric < 100 or (p->>'value')::numeric > 10000) then raise exception 'Amount must be between $1 and $100.'; end if;
  insert into promos (code, label, kind, value, max_cents, first_order_only, active)
  values (v_code, left(coalesce(nullif(trim(p->>'label'), ''), v_code), 80), p->>'kind', coalesce((p->>'value')::numeric, 0),
    nullif(p->>'maxCents', '')::int, coalesce((p->>'firstOrderOnly')::boolean, false), coalesce((p->>'active')::boolean, true))
  on conflict (code) do update set label = excluded.label, kind = excluded.kind, value = excluded.value,
    max_cents = excluded.max_cents, first_order_only = excluded.first_order_only, active = excluded.active;
end $$;

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

revoke execute on function public.require_admin(), public.block_suspended_orders(), public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.admin_stats(), public.admin_users(), public.admin_set_laundry(text, jsonb),
  public.admin_set_user(uuid, boolean), public.admin_grant_credit(uuid, int, text), public.admin_cancel_order(text, text),
  public.admin_resolve_issue(text, text, int), public.admin_moderate_review(text, boolean), public.admin_save_promo(jsonb)
  from public, anon;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.admin_stats(), public.admin_users(), public.admin_set_laundry(text, jsonb),
  public.admin_set_user(uuid, boolean), public.admin_grant_credit(uuid, int, text), public.admin_cancel_order(text, text),
  public.admin_resolve_issue(text, text, int), public.admin_moderate_review(text, boolean), public.admin_save_promo(jsonb)
  to authenticated;

do $$
begin
  begin
    alter publication supabase_realtime add table public.review_reports;
  exception when duplicate_object or undefined_object then null;
  end;
end $$;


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


-- Install after schema, admin and payments. Existing orders retain their original workflow.
alter table public.orders add column if not exists pilot jsonb;

alter table public.laundries
  add column if not exists service_zips text[] not null default '{}',
  add column if not exists service_rules text not null default '' check (length(service_rules)<=600),
  add column if not exists same_day_limit int not null default 0 check (same_day_limit between 0 and 500),
  add column if not exists cutoff_hour int not null default 11 check (cutoff_hour between 9 and 19);
grant update(service_zips,service_rules,same_day_limit,cutoff_hour) on public.laundries to authenticated;

create index if not exists same_day_orders on public.orders(laundry_id,(pickup->>'date'))
  where status not in ('cancelled','declined') and pickup->>'date'=delivery->>'date';

create or replace function public.same_day_available(p_laundry text, p_date text) returns boolean
language sql security definer set search_path = public as $$
  select exists(select 1 from laundries l where l.id=p_laundry and l.accepting_orders and not l.suspended
    and l.same_day_limit > (select count(*) from orders where laundry_id=l.id
      and pickup->>'date'=p_date and pickup->>'date'=delivery->>'date' and status not in ('cancelled','declined')));
$$;
revoke execute on function public.same_day_available(text,text) from public,anon;
grant execute on function public.same_day_available(text,text) to authenticated;

create or replace function public.start_pilot_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare l laundries; pickup_end time; return_start time; turnaround int;
begin
  if not new.simulated then
    -- Serialize bookings at this location so two checkouts cannot claim the last slot.
    select * into l from laundries where id=new.laundry_id for update;
    if cardinality(l.service_zips)>0 and (left(new.address->>'zip',5)=any(l.service_zips)) is not true then
      raise exception 'This pickup ZIP is outside the laundry delivery area.';
    end if;
    pickup_end := split_part(new.pickup->>'window','-',2)::time;
    return_start := split_part(new.delivery->>'window','-',1)::time;
    turnaround := case when new.speed='express' then l.express_hrs else l.turnaround_hrs end;
    if pickup_end is null or return_start is null or (new.delivery->>'date')::date + return_start <
       (new.pickup->>'date')::date + pickup_end + make_interval(hours=>turnaround) then
      raise exception 'Select a later return window to allow time for cleaning.';
    end if;
    if new.pickup->>'date'=new.delivery->>'date' and
      (extract(hour from pickup_end)>l.cutoff_hour or not same_day_available(l.id,new.pickup->>'date')) then
      raise exception 'Same-day service is unavailable. Choose a later delivery date.';
    end if;
    new.driver := '{"name":"Unassigned","vehicle":"","phone":"","plate":"","rating":0}';
    new.pilot := jsonb_build_object('events','[]'::jsonb,'estimate',new.pricing->'totalCents','rules',l.service_rules);
  end if;
  return new;
end $$;
drop trigger if exists start_pilot_order on public.orders;
create trigger start_pilot_order before insert on public.orders
for each row execute function public.start_pilot_order();

create or replace function public.require_receipt() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.rated and new.pilot is not null and not (new.pilot ? 'completedAt') then
    raise exception 'Confirm receipt before rating this order.';
  end if;
  return new;
end $$;
drop trigger if exists require_receipt on public.orders;
create trigger require_receipt before update of rated on public.orders
for each row execute function public.require_receipt();

create or replace function public.pilot_step(p_id text, p_action text, p_data jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  owner uuid;
  step text;
  target text;
  bags int;
  d jsonb;
  proposal jsonb;
  event jsonb;
  actor text;
begin
  select * into o from orders where id=p_id for update;
  if auth.uid() is null or o.pilot is null then raise exception 'Order unavailable.'; end if;
  select owner_id into owner from laundries where id=o.laundry_id;
  event := jsonb_build_object('action',p_action,'at',now_ms());
  if p_action in ('approve','complete') then
    if o.customer_id is distinct from auth.uid() then raise exception 'Only the customer can confirm.'; end if;
    actor := 'Customer';
    if p_action='approve' then
      proposal := o.pilot->'proposal';
      if o.status <> 'picked_up' or proposal is null or proposal->'pricing'->'totalCents' is distinct from p_data->'total' then
        raise exception 'This quote has changed. Refresh the order.';
      end if;
      update profiles set credit_cents=credit_cents+(o.pricing->>'creditCents')::int-(proposal->'pricing'->>'creditCents')::int where id=o.customer_id;
      update orders set pricing=proposal->'pricing', lines=proposal->'lines', estimated=false,
        actual_weight_lb=(proposal->>'weight')::numeric, pilot=pilot-'proposal' where id=o.id;
      event := event || jsonb_build_object('total',p_data->'total');
      perform notify(owner,'partner','Price approved','Start cleaning order '||o.number||'.',o.id);
    else
      if o.status <> 'delivered' or o.pilot ? 'completedAt' then raise exception 'Receipt cannot be confirmed.'; end if;
      update orders set pilot=pilot || jsonb_build_object('completedAt',now_ms(),
        'partnerCents',round(((o.pricing->>'subtotalCents')::int+(o.pricing->>'expressFeeCents')::int)*0.85)) where id=o.id;
      perform notify(owner,'partner','Receipt confirmed','The customer received order '||o.number||'.',o.id);
    end if;
  else
    actor := case when is_admin() then 'Admin' when owner=auth.uid() then 'Laundry' end;
    -- A driver can only confirm their assigned leg. Store receipt stays independent.
    if route_active(o.id,auth.uid()) then
      actor := 'Driver';
      if p_action in ('assign_pickup','assign_return') then
        select details into p_data from couriers where id=auth.uid();
      elsif p_action not in ('collect','release','deliver') then raise exception 'Driver handoff required.'; end if;
      if p_action='deliver' and not exists(select 1 from trips where order_id=o.id and leg='return' and proof is not null)
        then raise exception 'Take a delivery photo first.'; end if;
    elsif p_action in ('collect','release','deliver') and exists(select 1 from trips where order_id=o.id and state='active') then
      raise exception 'The assigned driver must confirm this handoff.';
    end if;
    if actor is null then raise exception 'Order unavailable.'; end if;
    step := case o.status
      when 'confirmed' then 'assign_pickup'
      when 'driver_to_pickup' then 'collect'
      when 'picked_up' then case when not (o.pilot ? 'receivedAt') then 'receive' end
      when 'ready' then case when o.pilot ? 'returnAssigned' then 'release' else 'assign_return' end
      when 'out_for_delivery' then 'deliver' end;
    if step is null or step is distinct from p_action then raise exception 'Refresh the order before continuing.'; end if;
    if step in ('assign_pickup','assign_return') then
      if actor='Driver' and not exists(select 1 from trips where order_id=o.id and state='active' and courier=auth.uid()
        and leg=case when step='assign_pickup' then 'pickup' else 'return' end) then raise exception 'Trip unavailable.'; end if;
      d := jsonb_build_object('name',trim(p_data->>'name'),'vehicle',trim(p_data->>'vehicle'),
        'phone',regexp_replace(p_data->>'phone','[^0-9]','','g'),'plate',upper(trim(p_data->>'plate')),'rating',0);
      if not coalesce(length(d->>'name') between 2 and 60 and length(d->>'vehicle') between 2 and 60
          and length(d->>'plate') between 2 and 15 and length(d->>'phone') between 10 and 15,false)
        then raise exception 'Enter driver name, vehicle, plate and phone number.'; end if;
      update orders set driver=d where id=o.id;
      o.driver := d;
      event := event || jsonb_build_object('driver',d->>'name','plate',d->>'plate');
      if step='assign_pickup' then target := 'driver_to_pickup';
      else
        update orders set pilot=pilot || '{"returnAssigned":true}' where id=o.id;
        perform notify(o.customer_id,'order','Return driver assigned',(d->>'name')||' will collect order '||o.number||'.',o.id);
      end if;
    else
      if upper(trim(p_data->>'code')) is distinct from o.number and p_data->>'code' is distinct from ('crisply/'||o.id) then raise exception 'Check the order code on the bag.'; end if;
      bags := (p_data->>'bags')::int;
      if bags is null or bags not between 1 and 99 or (o.pilot ? 'bags' and bags<>(o.pilot->>'bags')::int)
        then raise exception 'Check the bag count against the pickup record.'; end if;
      event := event || jsonb_build_object('bags',bags);
      case step
        when 'collect' then
          update orders set pilot=pilot || jsonb_build_object('bags',bags) where id=o.id;
          target := 'picked_up';
        when 'receive' then
          if owner is distinct from auth.uid() then raise exception 'The laundry must confirm receipt.'; end if;
          update orders set pilot=(pilot-'assignedLeg'-'delay') || jsonb_build_object('receivedAt',now_ms()) where id=o.id;
          perform notify(o.customer_id,'order','Received at the laundry',o.laundry_name||' received order '||o.number||'.',o.id);
        when 'release' then target := 'out_for_delivery';
        when 'deliver' then
          if o.payment_mode='cash' and p_data->'cash' is distinct from o.pricing->'totalCents' then raise exception 'Confirm the cash collected.'; end if;
          target := 'delivered';
      end case;
    end if;
  end if;
  update orders set pilot=jsonb_set(pilot,'{events}',(pilot->'events') || (event || jsonb_build_object('by',actor))) where id=o.id;
  if target is not null then perform move_order(o,target); end if;
end $$;
revoke execute on function public.pilot_step(text,text,jsonb) from public,anon;
grant execute on function public.pilot_step(text,text,jsonb) to authenticated;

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
  if v_order.pilot is not null then
    if p_status not in ('confirmed','declined','processing','ready') then raise exception 'Record the driver and handoff details first.'; end if;
    if p_status='processing' and not (v_order.pilot ? 'receivedAt') then raise exception 'Confirm receipt first.'; end if;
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
  if p_weight is null or p_weight < 0.1 or p_weight > 300 then raise exception 'Enter a weight between 0.1 and 300 lb.'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if v_order.id is null or not owns_laundry(v_order.laundry_id) then raise exception 'Order not found.'; end if;
  if v_order.status not in ('picked_up', 'processing', 'ready') then raise exception 'You can weigh an order after pickup.'; end if;
  if not v_order.estimated or (v_order.pilot is not null and (not (v_order.pilot ? 'receivedAt') or v_order.pilot ? 'proposal')) then
    raise exception 'Confirm receipt and weigh each order once.';
  end if;
  v_old_credit := (v_order.pricing->>'creditCents')::int;
  v_order := apply_weight(v_order, round(p_weight, 1));
  -- Keep the estimate and hold in place until the customer accepts the exact quote.
  if (v_order.pricing->>'totalCents')::int > (v_order.pilot->>'estimate')::int then
    update orders set pilot=pilot || jsonb_build_object('proposal',jsonb_build_object(
      'pricing',v_order.pricing,'lines',v_order.lines,'weight',v_order.actual_weight_lb))
      where id=p_order_id returning * into v_order;
    perform notify(v_order.customer_id,'order','Price approval needed',
      'Review the new total of '||money((v_order.pilot->'proposal'->'pricing'->>'totalCents')::int)||' before cleaning starts.',v_order.id);
    return to_jsonb(v_order);
  end if;
  if (v_order.pricing->>'creditCents')::int < v_old_credit then
    update profiles set credit_cents = credit_cents + (v_old_credit - (v_order.pricing->>'creditCents')::int) where id = v_order.customer_id;
  end if;
  update orders set lines = v_order.lines, pricing = v_order.pricing, estimated = false, actual_weight_lb = v_order.actual_weight_lb
  where id = p_order_id;
  perform notify(v_order.customer_id, 'order', 'Your laundry was weighed',
    round(p_weight, 1) || ' lb. Your final total is ' || money((v_order.pricing->>'totalCents')::bigint) || '.', v_order.id);
  return to_jsonb(v_order);
end $$;

-- Private, append-only driver compensation records. Saving a cost never moves funds.
create table if not exists public.route_costs (
  id bigint generated always as identity primary key,
  order_id text not null references public.orders(id) on delete cascade,
  pickup_cents int not null check (pickup_cents >= 0),
  return_cents int not null check (return_cents >= 0),
  recorded_by uuid default auth.uid() references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index if not exists route_costs_by_order on public.route_costs(order_id,id desc);
alter table public.route_costs enable row level security;
revoke all on public.route_costs from public,anon,authenticated;
grant select on public.route_costs to authenticated;
grant insert(order_id,pickup_cents,return_cents) on public.route_costs to authenticated;
drop policy if exists admin_reads_costs on public.route_costs;
create policy admin_reads_costs on public.route_costs for select to authenticated using (public.is_admin());
drop policy if exists admin_records_costs on public.route_costs;
create policy admin_records_costs on public.route_costs for insert to authenticated with check
  (public.is_admin() and exists(select 1 from public.orders o where o.id=order_id and o.pilot ? 'completedAt'));


-- Driver membership supplements a customer's login. All writes use scoped RPCs.
alter table public.profiles add column if not exists driver_account boolean not null default false;
create table if not exists public.couriers (
  id uuid primary key references profiles(id) on delete cascade,
  state text not null default 'pending' check(state in ('pending','approved','paused','declined')),
  details jsonb not null,
  online_until timestamptz,
  reviewed_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz,
  applied_at timestamptz not null default now()
);
-- Keep admin verification and driver sign-in separate from customer role grants.
alter table public.couriers add column if not exists verified_at timestamptz;
create table if not exists public.dispatch_settings (
  id integer primary key check(id=1),
  pickup int not null default 0 check(pickup between 0 and 50000),
  delivery int not null default 0 check(delivery between 0 and 50000)
);
insert into public.dispatch_settings(id) values(1) on conflict do nothing;

create table if not exists public.trips (
  order_id text references orders(id) on delete cascade,
  leg text check(leg in ('pickup','return')),
  courier uuid references couriers(id) on delete set null,
  fee int not null check(fee between 0 and 50000),
  state text not null default 'open' check(state in ('open','active','done','void')),
  skipped uuid[] not null default '{}',
  offered_at timestamptz default now(),
  accepted_at timestamptz,
  finished_at timestamptz,
  position jsonb,
  proof text,
  primary key(order_id,leg)
);
create unique index if not exists one_route_per_driver on trips(courier) where state='active';
create index if not exists open_trips on trips(state,offered_at);
create table if not exists public.payables (
  id uuid primary key default gen_random_uuid(),
  order_id text references orders(id) on delete restrict,
  kind text check(kind in ('pickup','return','partner','tip')),
  recipient uuid references profiles(id) on delete set null,
  cents int not null check(cents>0),
  earned_at timestamptz default now(),
  reference text,
  paid_at timestamptz,
  unique(order_id,kind)
);
alter table public.payables add column if not exists queued_at timestamptz;
alter table public.payables add column if not exists destination text;
alter table public.couriers enable row level security;
alter table public.dispatch_settings enable row level security;
alter table public.trips enable row level security;
alter table public.payables enable row level security;
revoke all on public.couriers,public.dispatch_settings,public.trips,public.payables from public,anon,authenticated;

-- Dispatch is off until an administrator sets pay for a leg.
create or replace function public.route_change() returns trigger
language plpgsql security definer set search_path=public as $$
declare
  direction text;
  rate int;
  partner uuid;
  recipient_id uuid;
begin
  if new.pilot is null then return new; end if;
  if new.status is distinct from old.status then
    if new.status in ('confirmed','ready') then
      direction := case when new.status='confirmed' then 'pickup' else 'return' end;
      select case when direction='pickup' then pickup else delivery end into rate from dispatch_settings;
      if rate>0 then
        insert into trips(order_id,leg,fee) values(new.id,direction,rate) on conflict do nothing;
      end if;
    elsif new.status in ('cancelled','declined') then
      update trips set state='void',position=null where order_id=new.id and state in ('open','active');
    end if;
  end if;
  if new.status='driver_to_pickup' or new.pilot ? 'returnAssigned' then
    update trips set state='void' where order_id=new.id and state='open'
      and leg=case when new.status='driver_to_pickup' then 'pickup' else 'return' end;
  end if;
  if (new.pilot ? 'receivedAt' and not old.pilot ? 'receivedAt') or
     (new.status='delivered' and old.status<>'delivered') then
    direction := case when new.status='delivered' then 'return' else 'pickup' end;
    update trips set state='done',finished_at=now(),position=null
      where order_id=new.id and leg=direction and state='active'
      returning courier,fee into recipient_id,rate;
    if recipient_id is not null then
      insert into payables(order_id,kind,recipient,cents) values(new.id,direction,recipient_id,rate) on conflict do nothing;
      perform notify(recipient_id,'system','Trip complete',new.number||' · '||money(rate::bigint)||' earned.');
    end if;
  end if;
  if new.pilot ? 'completedAt' and not old.pilot ? 'completedAt' then
    select owner_id into partner from laundries where id=new.laundry_id;
    if partner is not null and (new.pilot->>'partnerCents')::int>0 then
      insert into payables(order_id,kind,recipient,cents) values(new.id,'partner',partner,(new.pilot->>'partnerCents')::int) on conflict do nothing;
    end if;
    -- Only write automatic cost records when both legs have a known rate.
    insert into route_costs(order_id,pickup_cents,return_cents,recorded_by)
      select new.id,a.fee,b.fee,null from trips a join trips b using(order_id)
      where a.order_id=new.id and a.leg='pickup' and b.leg='return' and a.state='done' and b.state='done';
  end if;
  if (new.pilot ? 'completedAt') and (new.pricing->>'tipCents')::int>0 and
     (not old.pilot ? 'completedAt' or new.pricing->'tipCents' is distinct from old.pricing->'tipCents') then
    insert into payables(order_id,kind,recipient,cents)
    select new.id,'tip',courier,(new.pricing->>'tipCents')::int from trips
      where order_id=new.id and state='done' order by finished_at desc limit 1
    on conflict(order_id,kind) do update set cents=excluded.cents where payables.paid_at is null and payables.queued_at is null;
  end if;
  return new;
end $$;
drop trigger if exists route_change on public.orders;
create trigger route_change after update of status,pilot,pricing on public.orders for each row execute function public.route_change();

create or replace function public.route_active(p_id text, p_driver uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from trips t join couriers c on c.id=t.courier join profiles p on p.id=c.id
    where t.order_id=p_id and t.state='active' and t.courier=p_driver and c.state='approved' and not p.suspended);
$$;

create or replace function public.route_action(p_action text, p jsonb default '{}') returns void
language plpgsql security definer set search_path=public as $$
declare
  uid uuid := auth.uid();
  c couriers;
  o orders;
  t trips;
  drv jsonb;
  leg_name text := p->>'leg';
  point jsonb;
  lat numeric;
  lng numeric;
  recipient_id uuid;
begin
  if uid is null or not exists(select 1 from profiles where id=uid and not suspended) then raise exception 'Sign in with an active account.'; end if;
  if p_action is null then raise exception 'Unknown driver action.'; end if;
  if p_action='apply' then
    if not exists(select 1 from profiles where id=uid and role='customer') then raise exception 'Use a customer account to apply.'; end if;
    if not coalesce(length(trim(p->>'name')) between 2 and 60 and (p->>'phone') ~ '^[0-9]{10,15}$'
      and length(trim(p->>'vehicle')) between 2 and 60 and length(trim(p->>'plate')) between 2 and 15
      and p->>'zip' ~ '^[0-9]{5}$' and p->>'trained'='true',false) then raise exception 'Complete all fields and confirm training.'; end if;
    if exists(select 1 from unnest(array['registration','insurance']) doc where coalesce(p->>doc,'') <> ''
        and not exists(select 1 from storage.objects where bucket_id='driver-docs' and name=p->>doc
          and name=uid::text||'/'||doc||'/'||split_part(name,'/',3)))
      then raise exception 'Upload your own vehicle documents.'; end if;
    insert into couriers(id,details) values(uid,jsonb_build_object('name',trim(p->>'name'),'phone',p->>'phone',
      'vehicle',trim(p->>'vehicle'),'plate',upper(trim(p->>'plate')),'zip',p->>'zip','trained',true,
      'insurance',nullif(p->>'insurance',''),'registration',nullif(p->>'registration','')))
    on conflict(id) do update set details=excluded.details,state='pending',applied_at=now(),reviewed_at=null,reviewed_by=null
    where couriers.state='declined';
    if not found then raise exception 'Application already submitted.'; end if;
    update profiles set driver_account=true where id=uid;
    return;
  end if;
  if p_action in ('review','rates','paid') then
    perform require_admin();
    if p_action='rates' then
      update dispatch_settings set pickup=(p->>'pickup')::int,delivery=(p->>'delivery')::int where id=1;
      return;
    elsif p_action='paid' then
      if coalesce(length(trim(p->>'reference')),0) not between 3 and 80 then raise exception 'Enter the external transfer reference.'; end if;
      update payables set paid_at=now(),reference=trim(p->>'reference')
        where id=(p->>'id')::uuid and paid_at is null and queued_at is null and cents=(p->>'cents')::int returning recipient into recipient_id;
      if not found then raise exception 'Refresh this statement before recording payment.'; end if;
      perform notify(recipient_id,'system','Payment recorded','Open your earnings to check the transfer reference.');
      return;
    end if;
    recipient_id := (p->>'id')::uuid;
    if p->>'state'='approved' and p->'verified'='true'::jsonb and recipient_id<>uid then
      update couriers set state='approved',verified_at=now(),reviewed_by=uid,reviewed_at=now(),online_until=null where id=recipient_id and state<>'approved';
    elsif p->>'state' in ('paused','declined') then
      update couriers set state=p->>'state',reviewed_by=uid,reviewed_at=now(),online_until=null where id=recipient_id;
      if exists(select 1 from trips where courier=recipient_id and state='active') then raise exception 'Finish the active trip first.'; end if;
    else raise exception 'Verify identity, license, insurance, registration and training first.'; end if;
    if not found then raise exception 'Refresh the application.'; end if;
    update profiles set driver_account=(p->>'state')<>'declined' where id=recipient_id;
    perform notify(recipient_id,'system','Driver application', 'Driver status: '||(p->>'state')||'. Open Driver in Account.');
    return;
  end if;

  if p_action in ('accept','skip','withdraw','gps','stop','collect','release','deliver','incident') then
    select * into o from orders where id=p->>'id' for update;
    select * into t from trips where order_id=o.id and leg=leg_name for update;
    if t.order_id is null then raise exception 'Trip unavailable.'; end if;
  end if;
  select * into c from couriers where id=uid for update;
  if c.state is distinct from 'approved' or not exists(select 1 from profiles where id=uid and role='customer') then raise exception 'Driver approval required.'; end if;
  if p_action='availability' then
    update couriers set online_until=case when p->'online'='true'::jsonb then now()+interval '4 hours' end where id=uid;
    return;
  end if;
  if p_action in ('skip','accept') then
    if exists(select 1 from laundries where id=o.laundry_id and suspended) or t.state<>'open' or coalesce(c.online_until,now())<=now() or uid=any(t.skipped)
      or o.customer_id is null or o.customer_id=uid or o.address->>'zip' is null or left(o.address->>'zip',5)<>c.details->>'zip'
      or exists(select 1 from trips where courier=uid and state='active')
      then raise exception 'Offer unavailable. Refresh your route.'; end if;
    if p_action='skip' then
      update trips set skipped=array_append(skipped,uid) where order_id=o.id and leg=t.leg;
      return;
    end if;
    if (t.leg='pickup' and o.status<>'confirmed') or (t.leg='return' and (o.status<>'ready' or o.pilot ? 'returnAssigned'))
      then raise exception 'This order has already been assigned.'; end if;
    update trips set courier=uid,state='active',accepted_at=now() where order_id=o.id and leg=t.leg;
    update orders set pilot=(pilot-'delay') || jsonb_build_object('assignedLeg',t.leg) where id=o.id;
    perform pilot_step(o.id,case when t.leg='pickup' then 'assign_pickup' else 'assign_return' end,c.details);
    return;
  end if;
  if t.state<>'active' or t.courier is distinct from uid then raise exception 'Trip unavailable.'; end if;
  if (p_action='collect' and t.leg<>'pickup') or (p_action='release' and t.leg<>'return')
    then raise exception 'Check the trip direction.'; end if;
  if p_action='withdraw' then
    if o.status not in ('driver_to_pickup','ready') then raise exception 'Bags in transit. Contact the laundry.'; end if;
    update trips set state='open',courier=null,accepted_at=null,position=null,skipped=array_append(skipped,uid)
      where order_id=o.id and leg=t.leg;
    update orders set pilot=(pilot-'assignedLeg'-'returnAssigned'-'delay'),
      driver='{"name":"Unassigned","phone":"","vehicle":"","plate":"","rating":0}',
      status=case when t.leg='pickup' then 'confirmed' else 'ready' end,
      timeline=timeline || jsonb_build_array(jsonb_build_object('status',case when t.leg='pickup' then 'confirmed' else 'ready' end,'at',now_ms()))
      where id=o.id;
    perform notify(o.customer_id,'order','Driver change','Dispatch is finding another driver.',o.id);
    return;
  end if;
  if p_action in ('gps','stop') then
    if p_action='gps' then
      lat := (p->>'lat')::numeric;
      lng := (p->>'lng')::numeric;
      if lat is null or lng is null or abs(lat)>90 or abs(lng)>180 then raise exception 'Invalid coordinates.'; end if;
      point := jsonb_build_object('lat',round(lat,5),'lng',round(lng,5),'at',now_ms());
    end if;
    update trips set position=point where order_id=o.id and leg=t.leg;
    return;
  end if;
  if p_action='incident' then
    if (o.pilot->'delay'->>'at')::bigint>now_ms()-60000 then raise exception 'The laundry has already been alerted. Call for immediate help.'; end if;
    if coalesce(length(trim(p->>'note')),0) not between 5 and 400 then raise exception 'Describe the problem.'; end if;
    select owner_id into recipient_id from laundries where id=o.laundry_id;
    perform notify(recipient_id,'partner','Driver needs help',trim(p->>'note'),o.id);
    perform notify(o.customer_id,'order','Route delayed','The driver has contacted the laundry about a delay.',o.id);
    update orders set pilot=pilot||jsonb_build_object('delay',jsonb_build_object('at',now_ms(),'note',trim(p->>'note'))) where id=o.id;
    return;
  end if;
  if p_action='deliver' then
    if o.payment_mode='cash' and p->'cash' is distinct from o.pricing->'totalCents' then raise exception 'Confirm the cash collected.'; end if;
    if t.leg<>'return' or o.status<>'out_for_delivery' then raise exception 'Collect the clean bags first.'; end if;
    if not exists(select 1 from storage.objects where bucket_id='route-proof' and name=p->>'proof'
      and name=uid::text||'/'||o.id||'/'||split_part(name,'/',3) and split_part(name,'/',3) ~ '^[a-zA-Z0-9_-]{6,80}[.]jpg$') then raise exception 'Take a delivery photo first.'; end if;
    update trips set proof=p->>'proof' where order_id=o.id and leg=t.leg;
  elsif p_action not in ('collect','release') or p_action is null then raise exception 'Unknown driver action.'; end if;
  perform pilot_step(o.id,p_action,p);
end $$;

-- Protect open trip state from account removal and avoid long-lived location history.
create or replace function public.route_before_delete() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if exists(select 1 from trips where courier=old.id and state='active') then raise exception 'Finish or return the active trip before closing your account.'; end if;
  return old;
end $$;
drop trigger if exists protect_trip on public.profiles;
create trigger protect_trip before delete on public.profiles for each row execute function public.route_before_delete();
revoke execute on function public.route_before_delete() from public,anon,authenticated;

create or replace function public.route_board() returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  uid uuid := auth.uid();
  c couriers;
  result jsonb;
begin
  if not exists(select 1 from profiles where id=uid and not suspended) then raise exception 'Sign in again.'; end if;
  select * into c from couriers where id=uid;
  result := jsonb_build_object('state',c.state,'details',c.details,'online',coalesce(c.online_until>now(),false),
    'earnings',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'number',o.number,'kind',a.kind,'at',
      (extract(epoch from a.earned_at)*1000)::bigint,'cents',a.cents,'reference',a.reference,'queued',a.queued_at is not null) order by a.earned_at desc)
      from payables a join orders o on o.id=a.order_id where recipient=uid),'[]'),
    'history',coalesce((select jsonb_agg(jsonb_build_object('id',t.order_id,'leg',t.leg,'number',o.number,'laundry',o.laundry_name,
      'at',(extract(epoch from t.finished_at)*1000)::bigint) order by t.finished_at desc)
      from trips t join orders o on t.order_id=o.id where t.courier=uid and t.state='done'),'[]'));
  if c.state='approved' and exists(select 1 from profiles where id=uid and role='customer') then
    result := result || jsonb_build_object('jobs',coalesce((
      select jsonb_agg(jsonb_build_object('id',o.id,'leg',t.leg,'fee',t.fee,'zip',left(o.address->>'zip',5),
        'laundry',o.laundry_name,'area',l.neighborhood,'slot',case when t.leg='pickup' then o.pickup else o.delivery end,
        'active',t.state='active') ||
        case when t.state='active' then jsonb_strip_nulls(jsonb_build_object('number',o.number,'status',o.status,'bags',o.pilot->'bags',
          'address',o.address,'contact',o.customer_phone,'customer',o.customer_name,
          'store',concat_ws(', ',l.address,l.city,l.state,l.zip),'phone',l.phone,'delay',o.pilot->'delay',
          'cash',case when t.leg='return' and o.payment_mode='cash' then o.pricing->'totalCents' end))
        else '{}'::jsonb end order by t.offered_at)
      from trips t join orders o on o.id=t.order_id join laundries l on l.id=o.laundry_id
      where (t.courier=uid and t.state='active') or
        (t.state='open' and c.online_until>now() and left(o.address->>'zip',5)=c.details->>'zip'
          and o.customer_id<>uid and not uid=any(t.skipped) and not l.suspended
          and not exists(select 1 from trips busy where busy.courier=uid and busy.state='active'))),'[]'));
  end if;
  if is_admin() then
    result := result || jsonb_build_object(
      'rates',(select to_jsonb(s) from dispatch_settings s where id=1),
      'drivers',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'state',d.state,'details',d.details,
        'email',p.email,'online',coalesce(d.online_until>now(),false),'busy',exists(select 1 from trips t where t.courier=d.id and state='active'))
        order by d.applied_at desc) from couriers d join profiles p on p.id=d.id),'[]'),
      'ledger',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'number',o.number,'kind',a.kind,
        'name',p.name,'email',p.email,'cents',a.cents,'reference',a.reference,'queued',a.queued_at is not null,
        'at',(extract(epoch from a.earned_at)*1000)::bigint) order by a.paid_at nulls first,a.earned_at desc)
        from payables a join orders o on o.id=a.order_id left join profiles p on p.id=a.recipient),'[]'));
  end if;
  return result;
end $$;

create or replace function public.route_tracking(p_id text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare o orders;
begin
  select * into o from orders where id=p_id;
  if auth.uid() is null or o.pilot is null or not (is_admin() or owns_laundry(o.laundry_id) or o.customer_id is not distinct from auth.uid())
    then raise exception 'Order unavailable.'; end if;
  return (select jsonb_build_object('state',t.state,'leg',t.leg,'at',now_ms(),'proof',t.proof,
    'position',case when t.state='active' and (t.position->>'at')::bigint>now_ms()-90000 then t.position end)
    from trips t where order_id=p_id and state<>'void' order by offered_at desc,leg desc limit 1);
end $$;

-- Private delivery photos. Clients can insert once and sign short-lived read URLs for involved parties.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('route-proof','route-proof',false,4194304,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=4194304,allowed_mime_types=array['image/jpeg'];

create or replace function public.route_media(object_name text, writing boolean) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from trips t join orders o on t.order_id=o.id
    where t.leg='return' and case when writing then
      t.state='active' and t.courier=auth.uid() and o.status='out_for_delivery'
      and object_name=auth.uid()::text||'/'||o.id||'/'||split_part(object_name,'/',3)
      and split_part(object_name,'/',3) ~ '^[a-zA-Z0-9_-]{6,80}[.]jpg$'
      and route_active(o.id,auth.uid())
    else t.proof=object_name and t.state='done' and (is_admin() or owns_laundry(o.laundry_id) or o.customer_id=auth.uid()) end);
$$;
drop policy if exists route_photo_insert on storage.objects;
create policy route_photo_insert on storage.objects for insert to authenticated with check
  (bucket_id='route-proof' and public.route_media(name,true));
drop policy if exists route_photo_view on storage.objects;
create policy route_photo_view on storage.objects for select to authenticated using
  (bucket_id='route-proof' and public.route_media(name,false));

revoke execute on function public.route_active(text,uuid),public.route_change(),public.route_action(text,jsonb),
  public.route_board(),public.route_tracking(text),public.route_media(text,boolean) from public,anon,authenticated;
grant execute on function public.route_action(text,jsonb),public.route_board(),public.route_tracking(text),public.route_media(text,boolean)
  to authenticated;


-- Driver documents are optional for in-person verification. Only an admin can open submitted files.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('driver-docs','driver-docs',false,4194304,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=4194304,allowed_mime_types=array['image/jpeg'];
create or replace function public.route_document(object_name text, writing boolean) returns boolean
language sql stable security definer set search_path=public as $$
  select case when writing then
    object_name ~ ('^'||auth.uid()::text||'/(registration|insurance)/[a-zA-Z0-9_-]{6,80}[.]jpg$')
    and exists(select 1 from profiles where id=auth.uid() and role='customer' and not suspended)
    and not exists(select 1 from couriers where id=auth.uid() and state<>'declined')
  else is_admin() and exists(select 1 from couriers where state='pending'
    and object_name in (details->>'insurance',details->>'registration')) end;
$$;
revoke all on function public.route_document(text,boolean) from public,anon;
grant execute on function public.route_document(text,boolean) to authenticated;
drop policy if exists route_document_insert on storage.objects;
create policy route_document_insert on storage.objects for insert to authenticated with check
  (bucket_id='driver-docs' and public.route_document(name,true));
drop policy if exists route_document_review on storage.objects;
create policy route_document_review on storage.objects for select to authenticated using
  (bucket_id='driver-docs' and public.route_document(name,false));

-- Eligible transfers are claimed once. Only a server worker can claim/settle.
-- The operator provisions a verified provider destination and opts a recipient in.
create table if not exists public.route_destinations (
  recipient uuid primary key references profiles(id) on delete cascade,
  account text not null check(length(trim(account)) between 4 and 120),
  enabled boolean not null default false
);
alter table public.route_destinations enable row level security;
revoke all on public.route_destinations from public,anon,authenticated;

create or replace function public.route_batch() returns jsonb
language plpgsql security definer set search_path=public as $$
declare row_due record; result jsonb := '[]';
begin
  -- Retain the first attempt's destination even if the recipient later changes details.
  for row_due in
    select a.id,a.cents,coalesce(a.destination,d.account) as account from payables a
      join orders o on o.id=a.order_id join profiles p on p.id=a.recipient
      join route_destinations d on d.recipient=p.id
    where a.paid_at is null and (a.queued_at is not null or (
      d.enabled and not p.suspended and o.status='delivered' and o.pilot ? 'completedAt'
      and o.payment_mode<>'demo' and o.payment_status in ('paid','cash_collected','free')
      and o.amount_refunded_cents=0 and o.dispute is null and o.issue is null
      and a.earned_at < now()-interval '7 days'))
    order by a.earned_at limit 30 for update of a skip locked
  loop
    update payables set queued_at=coalesce(queued_at,now()),destination=row_due.account where id=row_due.id;
    result := result||jsonb_build_object('id',row_due.id,'cents',row_due.cents,'account',row_due.account);
  end loop;
  return result;
end $$;

create or replace function public.route_settle(p_id uuid,p_cents integer,p_reference text) returns void
language plpgsql security definer set search_path=public as $$
declare person uuid;
begin
  if coalesce(length(trim(p_reference)),0) not between 3 and 80 then raise exception 'Invalid payment reference.'; end if;
  update payables set paid_at=now(),reference=p_reference where id=p_id and cents=p_cents and queued_at is not null
    and paid_at is null returning recipient into person;
  if found then perform notify(person,'system','Transfer complete','Check your statement for the payment reference.'); end if;
end $$;
revoke execute on function public.route_batch(),public.route_settle(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.route_batch(),public.route_settle(uuid,integer,text) to service_role;


-- =====================================================================
-- Crisply demo data: generated by scripts/build-supabase-sql.mjs. Do not edit by hand.
-- Demo laundries have no owner, so their orders advance automatically for testing.
-- Remove them before launch: delete from public.laundries where owner_id is null;
-- =====================================================================

insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_fold_feather', null, 'Fold & Feather', 'Small-batch laundry, folded like a boutique', 'A family-run wash house on 7th Avenue. Every order gets its own machine, is never mixed with another customer''s load, and is hand folded and wrapped in paper.', 'Park Slope', '412 7th Ave', 'Brooklyn', 'NY', '11215', '(718) 555-0142', 0.6, 4.9, 1284, 2, 24, true, 900, 8, 3000, 399, 4500, array['Top rated', 'Own machine per order', 'Paper wrapped']::text[], false, true, '[{"day":0,"open":"09:00","close":"19:00","closed":false},{"day":1,"open":"07:00","close":"21:00","closed":false},{"day":2,"open":"07:00","close":"21:00","closed":false},{"day":3,"open":"07:00","close":"21:00","closed":false},{"day":4,"open":"07:00","close":"21:00","closed":false},{"day":5,"open":"07:00","close":"21:00","closed":false},{"day":6,"open":"07:00","close":"21:00","closed":false}]'::jsonb, '{"colors":["#0F5C4D","#5FBFA5"],"pattern":"bubbles","icon":"water"}'::jsonb, false, true, 11, 48200, now() - interval '4015 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_daily_press', null, 'The Daily Press', 'Dry cleaning for people who notice the details', 'Third-generation dry cleaners specialising in tailoring, suiting and formalwear. Hand-finished pressing and a solvent-free wet-clean option on request.', 'Brooklyn Heights', '88 Montague St', 'Brooklyn', 'NY', '11201', '(718) 555-0177', 1.4, 4.8, 932, 3, 48, true, 1200, 24, 3500, 499, 6000, array['Suit specialists', 'Hand finished', 'In-house tailor']::text[], false, true, '[{"day":0,"open":"07:00","close":"19:00","closed":true},{"day":1,"open":"07:00","close":"19:00","closed":false},{"day":2,"open":"07:00","close":"19:00","closed":false},{"day":3,"open":"07:00","close":"19:00","closed":false},{"day":4,"open":"07:00","close":"19:00","closed":false},{"day":5,"open":"07:00","close":"19:00","closed":false},{"day":6,"open":"07:00","close":"17:00","closed":false}]'::jsonb, '{"colors":["#1E2A4A","#6C7FD1"],"pattern":"stripes","icon":"shirt"}'::jsonb, false, true, 34, 126000, now() - interval '12410 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_evergreen', null, 'Evergreen Eco Wash', 'Cold-water, plant-based, plastic-free', 'Brooklyn''s first carbon-neutral wash house. High-efficiency machines, fragrance-free plant-based detergent by default, and delivery by e-bike in reusable bags.', 'Williamsburg', '231 Bedford Ave', 'Brooklyn', 'NY', '11211', '(718) 555-0119', 2.1, 4.8, 761, 2, 24, false, 0, 24, 3000, 299, 4000, array['Eco certified', 'E-bike delivery', 'Fragrance free']::text[], true, true, '[{"day":0,"open":"08:00","close":"20:00","closed":false},{"day":1,"open":"08:00","close":"20:00","closed":false},{"day":2,"open":"08:00","close":"20:00","closed":false},{"day":3,"open":"08:00","close":"20:00","closed":false},{"day":4,"open":"08:00","close":"20:00","closed":false},{"day":5,"open":"08:00","close":"20:00","closed":false},{"day":6,"open":"08:00","close":"20:00","closed":false}]'::jsonb, '{"colors":["#2E6B3A","#B5D86A"],"pattern":"arcs","icon":"leaf"}'::jsonb, false, true, 6, 31900, now() - interval '2190 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_brightside', null, 'Brightside Wash House', 'Fast, friendly and open late', 'A neighbourhood laundromat with a serious delivery operation. Same-day turnaround on orders picked up before noon, seven days a week.', 'Crown Heights', '745 Franklin Ave', 'Brooklyn', 'NY', '11238', '(718) 555-0163', 1.1, 4.6, 2140, 1, 24, true, 700, 6, 2500, 299, 3500, array['Best value', 'Same-day', 'Open late']::text[], false, true, '[{"day":0,"open":"06:00","close":"23:00","closed":false},{"day":1,"open":"06:00","close":"23:00","closed":false},{"day":2,"open":"06:00","close":"23:00","closed":false},{"day":3,"open":"06:00","close":"23:00","closed":false},{"day":4,"open":"06:00","close":"23:00","closed":false},{"day":5,"open":"06:00","close":"23:00","closed":false},{"day":6,"open":"06:00","close":"23:00","closed":false}]'::jsonb, '{"colors":["#C2571A","#F4B860"],"pattern":"rings","icon":"sunny"}'::jsonb, false, false, 8, 88400, now() - interval '2920 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_juniper', null, 'Juniper Laundry Studio', 'Garment care for wardrobes you love', 'A boutique studio for delicate fabrics: silk, cashmere, linen and vintage. Each piece is inspected, treated by hand and returned in a breathable garment bag.', 'Cobble Hill', '176 Court St', 'Brooklyn', 'NY', '11201', '(718) 555-0128', 1.7, 4.9, 418, 3, 48, true, 1500, 24, 4000, 599, 7500, array['Delicates experts', 'Hand treated', 'Garment bags']::text[], true, true, '[{"day":0,"open":"08:00","close":"19:00","closed":true},{"day":1,"open":"08:00","close":"19:00","closed":false},{"day":2,"open":"08:00","close":"19:00","closed":false},{"day":3,"open":"08:00","close":"19:00","closed":false},{"day":4,"open":"08:00","close":"19:00","closed":false},{"day":5,"open":"08:00","close":"19:00","closed":false},{"day":6,"open":"08:00","close":"19:00","closed":false}]'::jsonb, '{"colors":["#5B3A6E","#D49AC8"],"pattern":"waves","icon":"flower"}'::jsonb, false, false, 5, 12700, now() - interval '1825 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_suds_social', null, 'Suds Social', 'Big loads, bedding and everything bulky', 'Oversized 80 lb machines built for comforters, family loads and Airbnb turnovers. Volume discounts for weekly customers.', 'Bushwick', '1090 Broadway', 'Brooklyn', 'NY', '11221', '(718) 555-0186', 3.2, 4.5, 1503, 1, 24, true, 800, 8, 2500, 399, 4000, array['Bulky items', 'Family loads', 'Host friendly']::text[], false, true, '[{"day":0,"open":"07:00","close":"22:00","closed":false},{"day":1,"open":"07:00","close":"22:00","closed":false},{"day":2,"open":"07:00","close":"22:00","closed":false},{"day":3,"open":"07:00","close":"22:00","closed":false},{"day":4,"open":"07:00","close":"22:00","closed":false},{"day":5,"open":"07:00","close":"22:00","closed":false},{"day":6,"open":"07:00","close":"22:00","closed":false}]'::jsonb, '{"colors":["#1B5E8C","#7CC8E8"],"pattern":"grid","icon":"bed"}'::jsonb, false, false, 9, 67300, now() - interval '3285 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_harbor', null, 'Harbor Street Cleaners', 'Shirts, suits and shoe care under one roof', 'A full-service cleaner two blocks from the waterfront, with a dedicated shoe-care bench and a tailor on site Tuesday through Saturday.', 'DUMBO', '55 Water St', 'Brooklyn', 'NY', '11201', '(718) 555-0104', 1.9, 4.7, 689, 2, 48, true, 1000, 24, 3000, 399, 5000, array['Shoe care', 'Tailor on site', 'Office pickups']::text[], false, true, '[{"day":0,"open":"10:00","close":"17:00","closed":false},{"day":1,"open":"07:00","close":"20:00","closed":false},{"day":2,"open":"07:00","close":"20:00","closed":false},{"day":3,"open":"07:00","close":"20:00","closed":false},{"day":4,"open":"07:00","close":"20:00","closed":false},{"day":5,"open":"07:00","close":"20:00","closed":false},{"day":6,"open":"07:00","close":"20:00","closed":false}]'::jsonb, '{"colors":["#22333B","#8FB8C9"],"pattern":"waves","icon":"boat"}'::jsonb, false, false, 15, 54100, now() - interval '5475 days') on conflict (id) do nothing;
insert into public.laundries (id, owner_id, name, tagline, about, neighborhood, address, city, state, zip, phone, distance_mi, rating, review_count, price_level, turnaround_hrs, express_available, express_fee_cents, express_hrs, min_order_cents, delivery_fee_cents, free_delivery_over_cents, tags, eco, accepting_orders, hours, cover, is_new, featured, years_in_business, orders_completed, created_at) values ('l_marigold', null, 'Marigold Wash & Fold', 'Sensitive-skin laundry done right', 'Hypoallergenic and scent-free by default, with a dedicated allergen-free line for babies and sensitive skin. Pediatrician recommended.', 'Fort Greene', '302 DeKalb Ave', 'Brooklyn', 'NY', '11205', '(718) 555-0155', 0.9, 4.7, 356, 2, 24, true, 900, 8, 3000, 349, 4500, array['Hypoallergenic', 'Baby safe', 'Scent free']::text[], true, true, '[{"day":0,"open":"07:00","close":"20:00","closed":false},{"day":1,"open":"07:00","close":"20:00","closed":false},{"day":2,"open":"07:00","close":"20:00","closed":false},{"day":3,"open":"07:00","close":"20:00","closed":false},{"day":4,"open":"07:00","close":"20:00","closed":false},{"day":5,"open":"07:00","close":"20:00","closed":false},{"day":6,"open":"07:00","close":"20:00","closed":false}]'::jsonb, '{"colors":["#B8860B","#F6D776"],"pattern":"bubbles","icon":"happy"}'::jsonb, true, false, 3, 9800, now() - interval '1095 days') on conflict (id) do nothing;

insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_wf', 'l_fold_feather', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 195, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_wf_del', 'l_fold_feather', 'wash_fold', 'Delicates (hang dry)', 'Gentle cycle in mesh bags, air dried.', 325, 'lb', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_wf_sep', 'l_fold_feather', 'wash_fold', 'Whites, separated', 'Washed hot on their own with oxygen brightener.', 225, 'lb', false, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_shirt', 'l_fold_feather', 'dry_clean', 'Dress shirt', 'Laundered and pressed, on a hanger.', 375, 'item', true, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_blouse', 'l_fold_feather', 'dry_clean', 'Blouse', null, 795, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_pants', 'l_fold_feather', 'dry_clean', 'Pants / slacks', null, 895, 'item', true, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_sweater', 'l_fold_feather', 'dry_clean', 'Sweater', null, 950, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_blazer', 'l_fold_feather', 'dry_clean', 'Blazer / jacket', null, 1250, 'item', false, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_suit', 'l_fold_feather', 'dry_clean', 'Two-piece suit', null, 2195, 'item', true, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_dress', 'l_fold_feather', 'dry_clean', 'Dress', null, 1695, 'item', false, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_coat', 'l_fold_feather', 'dry_clean', 'Coat', 'Wool, down or trench.', 2495, 'item', false, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_dc_tie', 'l_fold_feather', 'dry_clean', 'Tie / scarf', null, 550, 'item', false, true, 12) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_ir_shirt', 'l_fold_feather', 'iron', 'Shirt, press only', null, 325, 'item', true, true, 13) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_ir_pants', 'l_fold_feather', 'iron', 'Pants, press only', null, 495, 'item', false, true, 14) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_ir_dress', 'l_fold_feather', 'iron', 'Dress, press only', null, 895, 'item', false, true, 15) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_ir_linen', 'l_fold_feather', 'iron', 'Table linen', null, 695, 'item', false, true, 16) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_bd_comf', 'l_fold_feather', 'bedding', 'Comforter', 'Any size, synthetic or down.', 3495, 'item', true, true, 17) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_bd_duvet', 'l_fold_feather', 'bedding', 'Duvet cover', null, 1795, 'item', false, true, 18) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_bd_sheets', 'l_fold_feather', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1595, 'item', false, true, 19) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_bd_blanket', 'l_fold_feather', 'bedding', 'Blanket / throw', null, 1695, 'item', false, true, 20) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_fold_feather_bd_pillow', 'l_fold_feather', 'bedding', 'Pillow', null, 1095, 'item', false, true, 21) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_shirt', 'l_daily_press', 'dry_clean', 'Dress shirt', 'Laundered and pressed, on a hanger.', 445, 'item', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_blouse', 'l_daily_press', 'dry_clean', 'Blouse', null, 940, 'item', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_pants', 'l_daily_press', 'dry_clean', 'Pants / slacks', null, 1055, 'item', true, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_sweater', 'l_daily_press', 'dry_clean', 'Sweater', null, 1120, 'item', false, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_blazer', 'l_daily_press', 'dry_clean', 'Blazer / jacket', null, 1475, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_suit', 'l_daily_press', 'dry_clean', 'Two-piece suit', null, 2590, 'item', true, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_dress', 'l_daily_press', 'dry_clean', 'Dress', null, 2000, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_coat', 'l_daily_press', 'dry_clean', 'Coat', 'Wool, down or trench.', 2945, 'item', false, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_dc_tie', 'l_daily_press', 'dry_clean', 'Tie / scarf', null, 650, 'item', false, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_ir_shirt', 'l_daily_press', 'iron', 'Shirt, press only', null, 385, 'item', true, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_ir_pants', 'l_daily_press', 'iron', 'Pants, press only', null, 585, 'item', false, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_ir_dress', 'l_daily_press', 'iron', 'Dress, press only', null, 1055, 'item', false, true, 12) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_ir_linen', 'l_daily_press', 'iron', 'Table linen', null, 820, 'item', false, true, 13) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_bd_comf', 'l_daily_press', 'bedding', 'Comforter', 'Any size, synthetic or down.', 4125, 'item', true, true, 14) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_bd_duvet', 'l_daily_press', 'bedding', 'Duvet cover', null, 2120, 'item', false, true, 15) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_bd_sheets', 'l_daily_press', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1880, 'item', false, true, 16) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_bd_blanket', 'l_daily_press', 'bedding', 'Blanket / throw', null, 2000, 'item', false, true, 17) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_bd_pillow', 'l_daily_press', 'bedding', 'Pillow', null, 1290, 'item', false, true, 18) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_al_hem', 'l_daily_press', 'alterations', 'Hem pants', null, 1890, 'item', true, true, 19) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_al_zip', 'l_daily_press', 'alterations', 'Replace zipper', null, 2595, 'item', false, true, 20) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_al_button', 'l_daily_press', 'alterations', 'Sew on button', null, 355, 'item', false, true, 21) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_daily_press_al_waist', 'l_daily_press', 'alterations', 'Take in waist', null, 2360, 'item', false, true, 22) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_wf', 'l_evergreen', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 210, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_wf_del', 'l_evergreen', 'wash_fold', 'Delicates (hang dry)', 'Gentle cycle in mesh bags, air dried.', 350, 'lb', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_wf_sep', 'l_evergreen', 'wash_fold', 'Whites, separated', 'Washed hot on their own with oxygen brightener.', 245, 'lb', false, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_ir_shirt', 'l_evergreen', 'iron', 'Shirt, press only', null, 350, 'item', true, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_ir_pants', 'l_evergreen', 'iron', 'Pants, press only', null, 535, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_ir_dress', 'l_evergreen', 'iron', 'Dress, press only', null, 965, 'item', false, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_ir_linen', 'l_evergreen', 'iron', 'Table linen', null, 750, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_bd_comf', 'l_evergreen', 'bedding', 'Comforter', 'Any size, synthetic or down.', 3775, 'item', true, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_bd_duvet', 'l_evergreen', 'bedding', 'Duvet cover', null, 1940, 'item', false, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_bd_sheets', 'l_evergreen', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1725, 'item', false, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_bd_blanket', 'l_evergreen', 'bedding', 'Blanket / throw', null, 1830, 'item', false, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_evergreen_bd_pillow', 'l_evergreen', 'bedding', 'Pillow', null, 1185, 'item', false, true, 12) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_wf', 'l_brightside', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 170, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_wf_del', 'l_brightside', 'wash_fold', 'Delicates (hang dry)', 'Gentle cycle in mesh bags, air dried.', 280, 'lb', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_wf_sep', 'l_brightside', 'wash_fold', 'Whites, separated', 'Washed hot on their own with oxygen brightener.', 195, 'lb', false, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_shirt', 'l_brightside', 'dry_clean', 'Dress shirt', 'Laundered and pressed, on a hanger.', 325, 'item', true, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_blouse', 'l_brightside', 'dry_clean', 'Blouse', null, 685, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_pants', 'l_brightside', 'dry_clean', 'Pants / slacks', null, 770, 'item', true, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_sweater', 'l_brightside', 'dry_clean', 'Sweater', null, 815, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_blazer', 'l_brightside', 'dry_clean', 'Blazer / jacket', null, 1075, 'item', false, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_suit', 'l_brightside', 'dry_clean', 'Two-piece suit', null, 1890, 'item', true, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_dc_dress', 'l_brightside', 'dry_clean', 'Dress', null, 1460, 'item', false, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_ir_shirt', 'l_brightside', 'iron', 'Shirt, press only', null, 280, 'item', true, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_ir_pants', 'l_brightside', 'iron', 'Pants, press only', null, 425, 'item', false, true, 12) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_ir_dress', 'l_brightside', 'iron', 'Dress, press only', null, 770, 'item', false, true, 13) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_bd_comf', 'l_brightside', 'bedding', 'Comforter', 'Any size, synthetic or down.', 3005, 'item', true, true, 14) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_bd_duvet', 'l_brightside', 'bedding', 'Duvet cover', null, 1545, 'item', false, true, 15) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_bd_sheets', 'l_brightside', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1370, 'item', false, true, 16) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_bd_blanket', 'l_brightside', 'bedding', 'Blanket / throw', null, 1460, 'item', false, true, 17) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_brightside_bd_pillow', 'l_brightside', 'bedding', 'Pillow', null, 940, 'item', false, true, 18) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_wf', 'l_juniper', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 255, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_wf_del', 'l_juniper', 'wash_fold', 'Delicates (hang dry)', 'Gentle cycle in mesh bags, air dried.', 425, 'lb', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_shirt', 'l_juniper', 'dry_clean', 'Dress shirt', 'Laundered and pressed, on a hanger.', 490, 'item', true, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_blouse', 'l_juniper', 'dry_clean', 'Blouse', null, 1035, 'item', false, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_pants', 'l_juniper', 'dry_clean', 'Pants / slacks', null, 1165, 'item', true, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_sweater', 'l_juniper', 'dry_clean', 'Sweater', null, 1235, 'item', false, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_blazer', 'l_juniper', 'dry_clean', 'Blazer / jacket', null, 1625, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_suit', 'l_juniper', 'dry_clean', 'Two-piece suit', null, 2855, 'item', true, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_dress', 'l_juniper', 'dry_clean', 'Dress', null, 2205, 'item', false, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_coat', 'l_juniper', 'dry_clean', 'Coat', 'Wool, down or trench.', 3245, 'item', false, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_dc_tie', 'l_juniper', 'dry_clean', 'Tie / scarf', null, 715, 'item', false, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_ir_shirt', 'l_juniper', 'iron', 'Shirt, press only', null, 425, 'item', true, true, 12) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_ir_pants', 'l_juniper', 'iron', 'Pants, press only', null, 645, 'item', false, true, 13) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_ir_dress', 'l_juniper', 'iron', 'Dress, press only', null, 1165, 'item', false, true, 14) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_ir_linen', 'l_juniper', 'iron', 'Table linen', null, 905, 'item', false, true, 15) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_al_hem', 'l_juniper', 'alterations', 'Hem pants', null, 2080, 'item', true, true, 16) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_al_zip', 'l_juniper', 'alterations', 'Replace zipper', null, 2860, 'item', false, true, 17) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_al_button', 'l_juniper', 'alterations', 'Sew on button', null, 390, 'item', false, true, 18) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_juniper_al_waist', 'l_juniper', 'alterations', 'Take in waist', null, 2600, 'item', false, true, 19) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_wf', 'l_suds_social', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 175, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_wf_del', 'l_suds_social', 'wash_fold', 'Delicates (hang dry)', 'Gentle cycle in mesh bags, air dried.', 295, 'lb', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_wf_sep', 'l_suds_social', 'wash_fold', 'Whites, separated', 'Washed hot on their own with oxygen brightener.', 205, 'lb', false, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_bd_comf', 'l_suds_social', 'bedding', 'Comforter', 'Any size, synthetic or down.', 3145, 'item', true, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_bd_duvet', 'l_suds_social', 'bedding', 'Duvet cover', null, 1615, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_bd_sheets', 'l_suds_social', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1435, 'item', false, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_bd_blanket', 'l_suds_social', 'bedding', 'Blanket / throw', null, 1525, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_suds_social_bd_pillow', 'l_suds_social', 'bedding', 'Pillow', null, 985, 'item', false, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_wf', 'l_harbor', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 205, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_shirt', 'l_harbor', 'dry_clean', 'Dress shirt', 'Laundered and pressed, on a hanger.', 395, 'item', true, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_blouse', 'l_harbor', 'dry_clean', 'Blouse', null, 835, 'item', false, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_pants', 'l_harbor', 'dry_clean', 'Pants / slacks', null, 940, 'item', true, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_sweater', 'l_harbor', 'dry_clean', 'Sweater', null, 1000, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_blazer', 'l_harbor', 'dry_clean', 'Blazer / jacket', null, 1315, 'item', false, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_suit', 'l_harbor', 'dry_clean', 'Two-piece suit', null, 2305, 'item', true, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_dress', 'l_harbor', 'dry_clean', 'Dress', null, 1780, 'item', false, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_coat', 'l_harbor', 'dry_clean', 'Coat', 'Wool, down or trench.', 2620, 'item', false, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_dc_tie', 'l_harbor', 'dry_clean', 'Tie / scarf', null, 580, 'item', false, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_ir_shirt', 'l_harbor', 'iron', 'Shirt, press only', null, 340, 'item', true, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_ir_pants', 'l_harbor', 'iron', 'Pants, press only', null, 520, 'item', false, true, 12) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_ir_dress', 'l_harbor', 'iron', 'Dress, press only', null, 940, 'item', false, true, 13) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_ir_linen', 'l_harbor', 'iron', 'Table linen', null, 730, 'item', false, true, 14) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_bd_comf', 'l_harbor', 'bedding', 'Comforter', 'Any size, synthetic or down.', 3670, 'item', true, true, 15) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_bd_duvet', 'l_harbor', 'bedding', 'Duvet cover', null, 1885, 'item', false, true, 16) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_bd_sheets', 'l_harbor', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1675, 'item', false, true, 17) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_bd_blanket', 'l_harbor', 'bedding', 'Blanket / throw', null, 1780, 'item', false, true, 18) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_bd_pillow', 'l_harbor', 'bedding', 'Pillow', null, 1150, 'item', false, true, 19) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_sh_sneak', 'l_harbor', 'shoes', 'Sneaker deep clean', 'Uppers, midsoles and laces.', 2625, 'pair', true, true, 20) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_sh_leather', 'l_harbor', 'shoes', 'Leather clean & polish', null, 2095, 'pair', false, true, 21) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_sh_suede', 'l_harbor', 'shoes', 'Suede refresh', null, 3145, 'pair', false, true, 22) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_al_hem', 'l_harbor', 'alterations', 'Hem pants', null, 1680, 'item', true, true, 23) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_al_zip', 'l_harbor', 'alterations', 'Replace zipper', null, 2310, 'item', false, true, 24) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_al_button', 'l_harbor', 'alterations', 'Sew on button', null, 315, 'item', false, true, 25) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_harbor_al_waist', 'l_harbor', 'alterations', 'Take in waist', null, 2100, 'item', false, true, 26) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_wf', 'l_marigold', 'wash_fold', 'Wash & Fold', 'Sorted, washed, tumble dried and folded.', 205, 'lb', true, true, 1) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_wf_del', 'l_marigold', 'wash_fold', 'Delicates (hang dry)', 'Gentle cycle in mesh bags, air dried.', 340, 'lb', false, true, 2) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_wf_sep', 'l_marigold', 'wash_fold', 'Whites, separated', 'Washed hot on their own with oxygen brightener.', 235, 'lb', false, true, 3) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_ir_shirt', 'l_marigold', 'iron', 'Shirt, press only', null, 340, 'item', true, true, 4) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_ir_pants', 'l_marigold', 'iron', 'Pants, press only', null, 515, 'item', false, true, 5) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_ir_dress', 'l_marigold', 'iron', 'Dress, press only', null, 930, 'item', false, true, 6) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_ir_linen', 'l_marigold', 'iron', 'Table linen', null, 725, 'item', false, true, 7) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_bd_comf', 'l_marigold', 'bedding', 'Comforter', 'Any size, synthetic or down.', 3635, 'item', true, true, 8) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_bd_duvet', 'l_marigold', 'bedding', 'Duvet cover', null, 1865, 'item', false, true, 9) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_bd_sheets', 'l_marigold', 'bedding', 'Sheet set', 'Fitted, flat and two pillowcases.', 1660, 'item', false, true, 10) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_bd_blanket', 'l_marigold', 'bedding', 'Blanket / throw', null, 1765, 'item', false, true, 11) on conflict (id) do nothing;
insert into public.services (id, laundry_id, category, name, description, price_cents, unit, popular, available, sort) values ('l_marigold_bd_pillow', 'l_marigold', 'bedding', 'Pillow', null, 1140, 'item', false, true, 12) on conflict (id) do nothing;

insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_fold_feather_0', 'l_fold_feather', 'Maya R.', 5, 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', array['On time', 'Neatly folded']::text[], null, now() - interval '2 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_fold_feather_1', 'l_fold_feather', 'Tom B.', 5, 'Suit pressed perfectly for a wedding with one day of notice. Express was worth every dollar.', array['Express', 'Great pressing']::text[], null, now() - interval '8 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_fold_feather_2', 'l_fold_feather', 'Hannah P.', 5, 'Sensitive skin in our house and the scent-free option actually is scent free. Will be weekly from now on.', array['Hypoallergenic']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Fold & Feather","at":1794680029006}'::jsonb, now() - interval '14 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_fold_feather_3', 'l_fold_feather', 'Daniel K.', 5, 'My shirts came back crisp and on hangers exactly as requested. Driver texted when he was two minutes away.', array['Great pressing', 'Friendly driver']::text[], null, now() - interval '20 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_daily_press_0', 'l_daily_press', 'Jamal W.', 5, 'Got a red wine stain out of a linen shirt I had written off. Weighed in the app with a photo so there were no surprises on price.', array['Stain removal', 'Fair pricing']::text[], null, now() - interval '3 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_daily_press_1', 'l_daily_press', 'Maya R.', 5, 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', array['On time', 'Neatly folded']::text[], null, now() - interval '9 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_daily_press_2', 'l_daily_press', 'Tom B.', 5, 'Suit pressed perfectly for a wedding with one day of notice. Express was worth every dollar.', array['Express', 'Great pressing']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — The Daily Press","at":1794593629006}'::jsonb, now() - interval '15 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_daily_press_3', 'l_daily_press', 'Hannah P.', 5, 'Sensitive skin in our house and the scent-free option actually is scent free. Will be weekly from now on.', array['Hypoallergenic']::text[], null, now() - interval '21 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_daily_press_4', 'l_daily_press', 'Daniel K.', 5, 'My shirts came back crisp and on hangers exactly as requested. Driver texted when he was two minutes away.', array['Great pressing', 'Friendly driver']::text[], null, now() - interval '27 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_evergreen_0', 'l_evergreen', 'Priyanka S.', 5, 'Comforter came back fluffier than when I bought it. Booking took under a minute.', array['Bulky items', 'Easy booking']::text[], null, now() - interval '4 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_evergreen_1', 'l_evergreen', 'Jamal W.', 5, 'Got a red wine stain out of a linen shirt I had written off. Weighed in the app with a photo so there were no surprises on price.', array['Stain removal', 'Fair pricing']::text[], null, now() - interval '10 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_evergreen_2', 'l_evergreen', 'Maya R.', 5, 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', array['On time', 'Neatly folded']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Evergreen Eco Wash","at":1794507229006}'::jsonb, now() - interval '16 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_evergreen_3', 'l_evergreen', 'Tom B.', 5, 'Suit pressed perfectly for a wedding with one day of notice. Express was worth every dollar.', array['Express', 'Great pressing']::text[], null, now() - interval '22 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_evergreen_4', 'l_evergreen', 'Hannah P.', 5, 'Sensitive skin in our house and the scent-free option actually is scent free. Will be weekly from now on.', array['Hypoallergenic']::text[], null, now() - interval '28 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_evergreen_5', 'l_evergreen', 'Daniel K.', 5, 'My shirts came back crisp and on hangers exactly as requested. Driver texted when he was two minutes away.', array['Great pressing', 'Friendly driver']::text[], null, now() - interval '34 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_brightside_0', 'l_brightside', 'Marcus D.', 5, 'Everything sorted by person like I asked in the notes. Whoever reads the instructions here deserves a raise.', array['Followed instructions']::text[], null, now() - interval '5 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_brightside_1', 'l_brightside', 'Priyanka S.', 5, 'Comforter came back fluffier than when I bought it. Booking took under a minute.', array['Bulky items', 'Easy booking']::text[], null, now() - interval '11 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_brightside_2', 'l_brightside', 'Jamal W.', 5, 'Got a red wine stain out of a linen shirt I had written off. Weighed in the app with a photo so there were no surprises on price.', array['Stain removal', 'Fair pricing']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Brightside Wash House","at":1794420829006}'::jsonb, now() - interval '17 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_brightside_3', 'l_brightside', 'Maya R.', 5, 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', array['On time', 'Neatly folded']::text[], null, now() - interval '23 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_juniper_0', 'l_juniper', 'Sofia L.', 4, 'Really good clean and everything smelled fresh without being perfumed. Delivery ran about ten minutes late but they let me know.', array['Fresh scent']::text[], null, now() - interval '6 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_juniper_1', 'l_juniper', 'Marcus D.', 5, 'Everything sorted by person like I asked in the notes. Whoever reads the instructions here deserves a raise.', array['Followed instructions']::text[], null, now() - interval '12 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_juniper_2', 'l_juniper', 'Priyanka S.', 5, 'Comforter came back fluffier than when I bought it. Booking took under a minute.', array['Bulky items', 'Easy booking']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Juniper Laundry Studio","at":1794334429006}'::jsonb, now() - interval '18 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_juniper_3', 'l_juniper', 'Jamal W.', 5, 'Got a red wine stain out of a linen shirt I had written off. Weighed in the app with a photo so there were no surprises on price.', array['Stain removal', 'Fair pricing']::text[], null, now() - interval '24 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_juniper_4', 'l_juniper', 'Maya R.', 5, 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', array['On time', 'Neatly folded']::text[], null, now() - interval '30 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_suds_social_0', 'l_suds_social', 'Chris T.', 4, 'Solid wash and fold at a fair price. One sock went missing, they credited me straight away without any back and forth.', array['Good support']::text[], null, now() - interval '7 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_suds_social_1', 'l_suds_social', 'Sofia L.', 4, 'Really good clean and everything smelled fresh without being perfumed. Delivery ran about ten minutes late but they let me know.', array['Fresh scent']::text[], null, now() - interval '13 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_suds_social_2', 'l_suds_social', 'Marcus D.', 5, 'Everything sorted by person like I asked in the notes. Whoever reads the instructions here deserves a raise.', array['Followed instructions']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Suds Social","at":1794248029006}'::jsonb, now() - interval '19 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_suds_social_3', 'l_suds_social', 'Priyanka S.', 5, 'Comforter came back fluffier than when I bought it. Booking took under a minute.', array['Bulky items', 'Easy booking']::text[], null, now() - interval '25 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_suds_social_4', 'l_suds_social', 'Jamal W.', 5, 'Got a red wine stain out of a linen shirt I had written off. Weighed in the app with a photo so there were no surprises on price.', array['Stain removal', 'Fair pricing']::text[], null, now() - interval '31 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_suds_social_5', 'l_suds_social', 'Maya R.', 5, 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', array['On time', 'Neatly folded']::text[], null, now() - interval '37 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_harbor_0', 'l_harbor', 'Elena G.', 3, 'Clean was great but my pickup window slipped by half an hour. Good communication though.', array['Communication']::text[], null, now() - interval '8 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_harbor_1', 'l_harbor', 'Chris T.', 4, 'Solid wash and fold at a fair price. One sock went missing, they credited me straight away without any back and forth.', array['Good support']::text[], null, now() - interval '14 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_harbor_2', 'l_harbor', 'Sofia L.', 4, 'Really good clean and everything smelled fresh without being perfumed. Delivery ran about ten minutes late but they let me know.', array['Fresh scent']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Harbor Street Cleaners","at":1794161629006}'::jsonb, now() - interval '20 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_harbor_3', 'l_harbor', 'Marcus D.', 5, 'Everything sorted by person like I asked in the notes. Whoever reads the instructions here deserves a raise.', array['Followed instructions']::text[], null, now() - interval '26 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_marigold_0', 'l_marigold', 'Daniel K.', 5, 'My shirts came back crisp and on hangers exactly as requested. Driver texted when he was two minutes away.', array['Great pressing', 'Friendly driver']::text[], null, now() - interval '9 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_marigold_1', 'l_marigold', 'Elena G.', 3, 'Clean was great but my pickup window slipped by half an hour. Good communication though.', array['Communication']::text[], null, now() - interval '15 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_marigold_2', 'l_marigold', 'Chris T.', 4, 'Solid wash and fold at a fair price. One sock went missing, they credited me straight away without any back and forth.', array['Good support']::text[], '{"text":"Thank you for the kind words, and for the feedback. See you next week. — Marigold Wash & Fold","at":1794075229006}'::jsonb, now() - interval '21 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_marigold_3', 'l_marigold', 'Sofia L.', 4, 'Really good clean and everything smelled fresh without being perfumed. Delivery ran about ten minutes late but they let me know.', array['Fresh scent']::text[], null, now() - interval '27 days') on conflict (id) do nothing;
insert into public.reviews (id, laundry_id, author, rating, text, tags, reply, created_at) values ('r_l_marigold_4', 'l_marigold', 'Marcus D.', 5, 'Everything sorted by person like I asked in the notes. Whoever reads the instructions here deserves a raise.', array['Followed instructions']::text[], null, now() - interval '33 days') on conflict (id) do nothing;

insert into public.promos (code, label, kind, value, max_cents, first_order_only) values ('FRESH20', '20% off your first order (up to $15)', 'percent', 0.2, 1500, true) on conflict (code) do update set label = excluded.label, kind = excluded.kind, value = excluded.value, max_cents = excluded.max_cents, first_order_only = excluded.first_order_only;
insert into public.promos (code, label, kind, value, max_cents, first_order_only) values ('FREEDROP', 'Free pickup & delivery', 'free_delivery', 0, null, false) on conflict (code) do update set label = excluded.label, kind = excluded.kind, value = excluded.value, max_cents = excluded.max_cents, first_order_only = excluded.first_order_only;
insert into public.promos (code, label, kind, value, max_cents, first_order_only) values ('CRISP5', '$5 off any order', 'flat', 500, null, false) on conflict (code) do update set label = excluded.label, kind = excluded.kind, value = excluded.value, max_cents = excluded.max_cents, first_order_only = excluded.first_order_only;

insert into public.tax_rates (state, rate) values ('AR', 0.065) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('CT', 0.0635) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('HI', 0.04) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('IA', 0.06) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('KS', 0.065) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('KY', 0.06) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('LA', 0.05) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('MN', 0.06875) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('MS', 0.07) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('NJ', 0.06625) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('NM', 0.04875) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('NC', 0.0475) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('OH', 0.0575) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('SC', 0.06) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('SD', 0.042) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('TX', 0.0625) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('WV', 0.06) on conflict (state) do update set rate = excluded.rate;
insert into public.tax_rates (state, rate) values ('WI', 0.05) on conflict (state) do update set rate = excluded.rate;

-- Demo laundries count as verified.
update public.laundries set verified = true where owner_id is null;
