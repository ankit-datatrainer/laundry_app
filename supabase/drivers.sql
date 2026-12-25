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
