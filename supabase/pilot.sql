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
