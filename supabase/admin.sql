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
