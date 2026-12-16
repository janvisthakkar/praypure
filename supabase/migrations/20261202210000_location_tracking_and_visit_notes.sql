-- 0.1.13: automatic working-hours location pings for salesmen, and the shop visit note redesign
-- (a free-text note, an optional reason from a fixed list, and the location where the note was written).
-- Old app builds keep working: the 5-argument record_shop_visit, day_sheet(date, text) and my_beat() keep
-- their signatures, and no existing column is removed.

-- ---------------------------------------------------------------------------------------------
-- Settings (all editable in public.business_settings; defaults are used when a row is missing)
-- ---------------------------------------------------------------------------------------------
insert into public.business_settings (key, value) values
  ('tracking_enabled', 'true'::jsonb),
  ('tracking_interval_minutes', '15'::jsonb),
  ('tracking_min_distance_m', '100'::jsonb),
  ('tracking_heartbeat_minutes', '60'::jsonb),
  ('tracking_default_work_start', '"09:00"'::jsonb),
  ('tracking_default_work_end', '"19:00"'::jsonb),
  ('tracking_retention_days', '90'::jsonb)
on conflict (key) do nothing;

create or replace function private.tracking_setting(p_key text, p_default jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce((select s.value from public.business_settings s where s.key = p_key), p_default)
$fn$;

create or replace function private.tracking_int(p_key text, p_default integer, p_low integer, p_high integer)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v integer;
begin
  begin
    v := (private.tracking_setting(p_key, to_jsonb(p_default)) #>> '{}')::numeric::integer;
  exception when others then
    v := p_default;
  end;
  return least(greatest(coalesce(v, p_default), p_low), p_high);
end
$fn$;

create or replace function private.tracking_hours(p_employee uuid)
returns time[]
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  emp public.employees%rowtype;
  ws time;
  we time;
begin
  select * into emp from public.employees where id = p_employee;
  begin
    ws := coalesce(emp.work_start, (private.tracking_setting('tracking_default_work_start', '"09:00"'::jsonb) #>> '{}')::time);
  exception when others then
    ws := time '09:00';
  end;
  begin
    we := coalesce(emp.work_end, (private.tracking_setting('tracking_default_work_end', '"19:00"'::jsonb) #>> '{}')::time);
  exception when others then
    we := time '19:00';
  end;
  return array[ws, we];
end
$fn$;

-- null when a ping at p_at is allowed; otherwise why it is skipped.
create or replace function private.ping_block_reason(p_employee uuid, p_at timestamptz)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  emp public.employees%rowtype;
  local_ts timestamp := timezone('Asia/Kolkata', p_at);
  d date := (timezone('Asia/Kolkata', p_at))::date;
  t time := (timezone('Asia/Kolkata', p_at))::time;
  hours time[];
  st text;
begin
  if private.tracking_setting('tracking_enabled', 'true'::jsonb) = 'false'::jsonb then
    return 'disabled';
  end if;
  select * into emp from public.employees where id = p_employee;
  if not found then
    return 'unknown_employee';
  end if;
  if emp.weekly_holiday is not null and extract(dow from d)::integer = emp.weekly_holiday then
    return 'weekly_holiday';
  end if;
  select a.status into st from public.attendance a where a.employee_id = p_employee and a.day = d;
  if st in ('paid_leave', 'unpaid_leave', 'holiday') then
    return 'leave';
  end if;
  hours := private.tracking_hours(p_employee);
  if t < hours[1] or t > hours[2] then
    return 'outside_hours';
  end if;
  return null;
end
$fn$;

revoke all on function private.tracking_setting(text, jsonb), private.tracking_int(text, integer, integer, integer),
  private.tracking_hours(uuid), private.ping_block_reason(uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Pings
-- ---------------------------------------------------------------------------------------------
create table if not exists public.location_pings (
  id uuid primary key,
  employee_id uuid not null references public.employees (id),
  user_id uuid not null,
  latitude numeric(9, 6) not null check (latitude between -90 and 90),
  longitude numeric(9, 6) not null check (longitude between -180 and 180),
  accuracy_m numeric(8, 1) check (accuracy_m is null or accuracy_m >= 0),
  recorded_at timestamptz not null,
  received_at timestamptz not null default now(),
  source text not null default 'background' check (source in ('background', 'app_open', 'heartbeat'))
);

create index if not exists location_pings_employee_time_idx on public.location_pings (employee_id, recorded_at desc);
create index if not exists location_pings_time_idx on public.location_pings (recorded_at);

alter table public.location_pings enable row level security;
revoke all on public.location_pings from public, anon, authenticated;
grant select on public.location_pings to authenticated;

drop policy if exists ping_read on public.location_pings;
create policy ping_read on public.location_pings
for select to authenticated
using (private.is_employee(employee_id));

create or replace function private.purge_location_pings(p_force boolean default true)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  today date := (timezone('Asia/Kolkata', now()))::date;
  keep_days integer := private.tracking_int('tracking_retention_days', 90, 7, 3650);
  removed integer := 0;
begin
  if not p_force then
    if (select s.value #>> '{}' from public.business_settings s where s.key = 'tracking_last_purge') = today::text then
      return 0;
    end if;
    if not pg_try_advisory_xact_lock(hashtextextended('purge_location_pings', 7)) then
      return 0;
    end if;
  end if;
  delete from public.location_pings where recorded_at < now() - make_interval(days => keep_days);
  get diagnostics removed = row_count;
  insert into public.business_settings (key, value) values ('tracking_last_purge', to_jsonb(today::text))
  on conflict (key) do update set value = excluded.value;
  return removed;
end
$fn$;

revoke all on function private.purge_location_pings(boolean) from public, anon, authenticated;

create or replace function public.tracking_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  today date := (timezone('Asia/Kolkata', now()))::date;
  st text;
  hours time[];
  holiday integer;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;
  if actor.role <> 'salesman' or actor.employee_id is null then
    return jsonb_build_object('enabled', false, 'reason', 'not_salesman');
  end if;
  select a.status into st from public.attendance a where a.employee_id = actor.employee_id and a.day = today;
  select e.weekly_holiday into holiday from public.employees e where e.id = actor.employee_id;
  hours := private.tracking_hours(actor.employee_id);
  return jsonb_build_object(
    'enabled', private.tracking_setting('tracking_enabled', 'true'::jsonb) <> 'false'::jsonb,
    'interval_minutes', private.tracking_int('tracking_interval_minutes', 15, 5, 240),
    'min_distance_m', private.tracking_int('tracking_min_distance_m', 100, 0, 5000),
    'heartbeat_minutes', private.tracking_int('tracking_heartbeat_minutes', 60, 15, 720),
    'work_start', to_char(hours[1], 'HH24:MI'),
    'work_end', to_char(hours[2], 'HH24:MI'),
    'weekly_holiday', holiday,
    'today', today,
    'attendance', st,
    'on_leave_today', coalesce(st in ('paid_leave', 'unpaid_leave', 'holiday'), false),
    'server_time', now(),
    'timezone', 'Asia/Kolkata'
  );
end
$fn$;

create or replace function public.record_location_pings(p_pings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  item jsonb;
  pid uuid;
  lat numeric;
  lng numeric;
  acc numeric;
  at_ts timestamptz;
  src text;
  blocked text;
  stored integer := 0;
  duplicates integer := 0;
  skipped integer := 0;
  rejected integer := 0;
  touched integer;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'salesman' or actor.employee_id is null then
    raise exception 'Only a salesman can record location pings';
  end if;
  if p_pings is null or jsonb_typeof(p_pings) <> 'array' then
    raise exception 'Invalid pings';
  end if;
  if jsonb_array_length(p_pings) > 200 then
    raise exception 'Too many pings in one batch';
  end if;

  for item in select value from jsonb_array_elements(p_pings) loop
    begin
      pid := (item ->> 'id')::uuid;
      lat := (item ->> 'lat')::numeric;
      lng := (item ->> 'lng')::numeric;
      acc := nullif(item ->> 'accuracy_m', '')::numeric;
      at_ts := (item ->> 'at')::timestamptz;
      src := coalesce(nullif(item ->> 'source', ''), 'background');
    exception when others then
      rejected := rejected + 1;
      continue;
    end;
    if pid is null or lat is null or lng is null or at_ts is null
       or lat not between -90 and 90 or lng not between -180 and 180
       or at_ts > now() + interval '5 minutes' or at_ts < now() - interval '7 days'
       or src not in ('background', 'app_open', 'heartbeat') then
      rejected := rejected + 1;
      continue;
    end if;
    if acc is not null and (acc < 0 or acc > 100000) then
      acc := null;
    end if;
    blocked := private.ping_block_reason(actor.employee_id, at_ts);
    if blocked is not null then
      skipped := skipped + 1;
      continue;
    end if;
    insert into public.location_pings (id, employee_id, user_id, latitude, longitude, accuracy_m, recorded_at, source)
    values (pid, actor.employee_id, actor.user_id, round(lat, 6), round(lng, 6), round(acc, 1), at_ts, src)
    on conflict (id) do nothing;
    get diagnostics touched = row_count;
    if touched = 1 then
      stored := stored + 1;
    else
      duplicates := duplicates + 1;
    end if;
  end loop;

  perform private.purge_location_pings(false);
  return jsonb_build_object('accepted', stored, 'duplicates', duplicates, 'skipped', skipped, 'rejected', rejected);
end
$fn$;

create or replace function public.team_locations(p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  target_day date := coalesce(p_day, (timezone('Asia/Kolkata', now()))::date);
  start_at timestamptz := target_day::timestamp at time zone 'Asia/Kolkata';
  end_at timestamptz := (target_day + 1)::timestamp at time zone 'Asia/Kolkata';
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can see team locations';
  end if;
  if target_day > (timezone('Asia/Kolkata', now()))::date or target_day < (timezone('Asia/Kolkata', now()))::date - 370 then
    raise exception 'Choose a recent day';
  end if;
  return jsonb_build_object(
    'day', target_day,
    'team', coalesce((
      select jsonb_agg(row_item order by row_item ->> 'name')
      from (
        select jsonb_build_object(
          'employee_id', e.id,
          'name', e.name,
          'code', e.code,
          'attendance', att.status,
          'count', coalesce(c.n, 0),
          'first_at', c.first_at,
          'last_at', c.last_at,
          'latest', case when l.id is null then null else jsonb_build_object(
            'lat', l.latitude, 'lng', l.longitude, 'accuracy_m', l.accuracy_m, 'at', l.recorded_at) end
        ) as row_item
        from public.employees e
        join public.profiles p on p.employee_id = e.id and p.role = 'salesman' and p.active
        left join public.attendance att on att.employee_id = e.id and att.day = target_day
        left join lateral (
          select count(*) as n, min(x.recorded_at) as first_at, max(x.recorded_at) as last_at
          from public.location_pings x
          where x.employee_id = e.id and x.recorded_at >= start_at and x.recorded_at < end_at
        ) c on true
        left join lateral (
          select x.id, x.latitude, x.longitude, x.accuracy_m, x.recorded_at
          from public.location_pings x
          where x.employee_id = e.id and x.recorded_at >= start_at and x.recorded_at < end_at
          order by x.recorded_at desc
          limit 1
        ) l on true
      ) team_rows
    ), '[]'::jsonb)
  );
end
$fn$;

create or replace function public.salesman_trail(p_employee uuid, p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  target_day date := coalesce(p_day, (timezone('Asia/Kolkata', now()))::date);
  start_at timestamptz := target_day::timestamp at time zone 'Asia/Kolkata';
  end_at timestamptz := (target_day + 1)::timestamp at time zone 'Asia/Kolkata';
  result jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can see a salesman trail';
  end if;
  if target_day > (timezone('Asia/Kolkata', now()))::date or target_day < (timezone('Asia/Kolkata', now()))::date - 370 then
    raise exception 'Choose a recent day';
  end if;
  select jsonb_build_object(
    'day', target_day,
    'employee_id', p_employee,
    'name', (select e.name from public.employees e where e.id = p_employee),
    'count', (select count(*) from public.location_pings x where x.employee_id = p_employee and x.recorded_at >= start_at and x.recorded_at < end_at),
    'first_at', (select min(x.recorded_at) from public.location_pings x where x.employee_id = p_employee and x.recorded_at >= start_at and x.recorded_at < end_at),
    'last_at', (select max(x.recorded_at) from public.location_pings x where x.employee_id = p_employee and x.recorded_at >= start_at and x.recorded_at < end_at),
    'points', coalesce((
      select jsonb_agg(jsonb_build_object(
        'lat', t.latitude, 'lng', t.longitude, 'accuracy_m', t.accuracy_m, 'at', t.recorded_at, 'source', t.source
      ) order by t.recorded_at)
      from (
        select x.latitude, x.longitude, x.accuracy_m, x.recorded_at, x.source
        from public.location_pings x
        where x.employee_id = p_employee and x.recorded_at >= start_at and x.recorded_at < end_at
        order by x.recorded_at
        limit 500
      ) t
    ), '[]'::jsonb)
  ) into result;
  return result;
end
$fn$;

revoke all on function public.tracking_config() from public, anon;
revoke all on function public.record_location_pings(jsonb) from public, anon;
revoke all on function public.team_locations(date) from public, anon;
revoke all on function public.salesman_trail(uuid, date) from public, anon;
grant execute on function public.tracking_config() to authenticated;
grant execute on function public.record_location_pings(jsonb) to authenticated;
grant execute on function public.team_locations(date) to authenticated;
grant execute on function public.salesman_trail(uuid, date) to authenticated;

-- Retention: pings older than tracking_retention_days (default 90) are deleted. A daily pg_cron job does it
-- where the extension can be enabled; record_location_pings also runs the purge at most once a day, so
-- retention holds even without pg_cron.
do $cron$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('purge-location-pings', '30 21 * * *', 'select private.purge_location_pings(true)');
    exception when others then
      raise notice 'pg_cron job not scheduled: %', sqlerrm;
    end;
  end if;
end
$cron$;

-- ---------------------------------------------------------------------------------------------
-- Visit notes: reason + location
-- ---------------------------------------------------------------------------------------------
alter table public.shop_visits
  add column if not exists reason text,
  add column if not exists latitude numeric(9, 6),
  add column if not exists longitude numeric(9, 6),
  add column if not exists accuracy_m numeric(8, 1),
  add column if not exists located_at timestamptz;

alter table public.shop_visits alter column note drop not null;

alter table public.shop_visits drop constraint if exists shop_visits_reason_check;
alter table public.shop_visits add constraint shop_visits_reason_check check (
  reason is null or reason in (
    'No need today', 'Come next time', 'Have enough stock', 'Owner not available',
    'Order later', 'Payment pending', 'Other'
  )
);
alter table public.shop_visits drop constraint if exists shop_visits_note_or_reason_check;
alter table public.shop_visits add constraint shop_visits_note_or_reason_check check (note is not null or reason is not null);
alter table public.shop_visits drop constraint if exists shop_visits_location_check;
alter table public.shop_visits add constraint shop_visits_location_check check (
  (latitude is null and longitude is null)
  or (latitude between -90 and 90 and longitude between -180 and 180)
);

create or replace function public.record_shop_visit(
  p_request uuid,
  p_retailer uuid,
  p_shop text,
  p_phone text,
  p_note text,
  p_reason text,
  p_location jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  existing uuid;
  created uuid;
  clean_shop text := nullif(trim(coalesce(p_shop, '')), '');
  clean_phone text := nullif(trim(coalesce(p_phone, '')), '');
  clean_note text := nullif(trim(coalesce(p_note, '')), '');
  clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
  loc jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or p_request is null or actor.role not in ('admin', 'salesman') then
    raise exception 'Not permitted';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 6));
  select id into existing from public.shop_visits where request_key = p_request;
  if found then
    return existing;
  end if;
  if clean_note is null and clean_reason is null then
    raise exception 'Write a note or select a reason';
  end if;
  if char_length(coalesce(clean_note, '')) > 280
    or (p_retailer is null and clean_shop is null)
    or char_length(coalesce(clean_shop, '')) > 160
    or char_length(coalesce(clean_phone, '')) > 40 then
    raise exception 'Enter the shop and a short note';
  end if;
  if clean_reason is not null and clean_reason not in (
    'No need today', 'Come next time', 'Have enough stock', 'Owner not available',
    'Order later', 'Payment pending', 'Other'
  ) then
    raise exception 'Choose a reason from the list';
  end if;
  if p_retailer is not null and not exists (select 1 from public.retailers where id = p_retailer) then
    raise exception 'Shop not found';
  end if;
  -- A location is a bonus: a bad one never blocks the note.
  begin
    loc := private.clean_order_location(p_location);
  exception when others then
    loc := null;
  end;
  insert into public.shop_visits (
    request_key, employee_id, created_by, retailer_id, shop_name, phone, note, reason,
    latitude, longitude, accuracy_m, located_at
  )
  values (
    p_request, actor.employee_id, auth.uid(), p_retailer, clean_shop, clean_phone, clean_note, clean_reason,
    (loc ->> 'lat')::numeric, (loc ->> 'lng')::numeric, (loc ->> 'accuracy_m')::numeric, (loc ->> 'at')::timestamptz
  )
  returning id into created;
  return created;
end
$fn$;

revoke all on function public.record_shop_visit(uuid, uuid, text, text, text, text, jsonb) from public, anon;
grant execute on function public.record_shop_visit(uuid, uuid, text, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Beat list: "Come next time" and the similar reasons keep a shop due; visits expose reason/location
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_beat()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  today date := (timezone('Asia/Kolkata', now()))::date;
  start_at timestamptz := today::timestamp at time zone 'Asia/Kolkata';
  end_at timestamptz := (today + 1)::timestamp at time zone 'Asia/Kolkata';
  result jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;
  if actor.role <> 'salesman' or actor.employee_id is null then
    return jsonb_build_object('due', '[]'::jsonb, 'open', '[]'::jsonb);
  end if;

  with visible as (
    select r.id, r.name, r.phone, r.area, r.address, r.distributor_id
    from public.retailers r
    where r.distributor_id is null
      or exists (
        select 1 from public.sales_assignments a
        where a.employee_id = actor.employee_id
          and a.distributor_id = r.distributor_id
          and a.status = 'active'
      )
  ),
  latest as (
    select distinct on (v.retailer_id)
      v.retailer_id, v.note, v.created_at, v.reason, v.latitude, v.longitude, v.accuracy_m
    from public.shop_visits v
    where v.retailer_id is not null
      and (v.employee_id = actor.employee_id or v.created_by = auth.uid())
    order by v.retailer_id, v.created_at desc
  ),
  due_ids as (
    select l.retailer_id, l.note, l.created_at, l.reason, l.latitude, l.longitude, l.accuracy_m
    from latest l
    join visible vis on vis.id = l.retailer_id
    where (l.note ilike '%come next time%' or l.reason in ('Come next time', 'Order later', 'Owner not available'))
      and not exists (
        select 1 from public.orders o
        where o.retailer_id = l.retailer_id
          and o.created_at > l.created_at
          and o.status <> 'cancelled'
          and (o.employee_id = actor.employee_id or o.created_by = auth.uid())
      )
  ),
  recent as (
    select o.retailer_id
    from public.orders o
    where o.retailer_id is not null
      and o.status <> 'cancelled'
      and o.created_at >= now() - interval '21 days'
      and (o.employee_id = actor.employee_id or o.created_by = auth.uid())
    union
    select v.retailer_id
    from public.shop_visits v
    where v.retailer_id is not null
      and v.created_at >= now() - interval '21 days'
      and (v.employee_id = actor.employee_id or v.created_by = auth.uid())
  ),
  seen_today as (
    select o.retailer_id
    from public.orders o
    where o.retailer_id is not null
      and o.status <> 'cancelled'
      and o.created_at >= start_at and o.created_at < end_at
      and (o.employee_id = actor.employee_id or o.created_by = auth.uid())
    union
    select v.retailer_id
    from public.shop_visits v
    where v.retailer_id is not null
      and v.created_at >= start_at and v.created_at < end_at
      and (v.employee_id = actor.employee_id or v.created_by = auth.uid())
  )
  select jsonb_build_object(
    'due', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', vis.id,
        'name', vis.name,
        'phone', vis.phone,
        'area', vis.area,
        'address', vis.address,
        'distributor_id', vis.distributor_id,
        'note', d.note,
        'reason', d.reason,
        'lat', d.latitude,
        'lng', d.longitude,
        'accuracy_m', d.accuracy_m,
        'since', d.created_at
      ) order by d.created_at)
      from (
        select due_ids.retailer_id, due_ids.note, due_ids.created_at, due_ids.reason, due_ids.latitude, due_ids.longitude, due_ids.accuracy_m
        from due_ids
        order by due_ids.created_at
        limit 8
      ) d
      join visible vis on vis.id = d.retailer_id
    ), '[]'::jsonb),
    'open', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', vis.id,
        'name', vis.name,
        'phone', vis.phone,
        'area', vis.area,
        'address', vis.address,
        'distributor_id', vis.distributor_id,
        'note', null,
        'since', null
      ) order by vis.name)
      from (
        select vis.id, vis.name, vis.phone, vis.area, vis.address, vis.distributor_id
        from recent rec
        join visible vis on vis.id = rec.retailer_id
        where not exists (select 1 from seen_today s where s.retailer_id = rec.retailer_id)
          and not exists (select 1 from due_ids d where d.retailer_id = rec.retailer_id)
          and not exists (
            select 1 from latest l
            where l.retailer_id = rec.retailer_id
              and l.note ilike '%not interested%'
          )
        order by vis.name
        limit 8
      ) vis
    ), '[]'::jsonb)
  ) into result;

  return result;
end
$fn$;

revoke all on function public.my_beat() from public, anon;
grant execute on function public.my_beat() to authenticated;

CREATE OR REPLACE FUNCTION public.day_sheet(p_day date DEFAULT NULL::date, p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor public.profiles%rowtype;
  target_day date := coalesce(p_day, (timezone('Asia/Kolkata', now()))::date);
  start_at timestamptz := target_day::timestamp at time zone 'Asia/Kolkata';
  end_at timestamptz := (target_day + 1)::timestamp at time zone 'Asia/Kolkata';
  result jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;
  if target_day < (timezone('Asia/Kolkata', now()))::date - 370
     or target_day > (timezone('Asia/Kolkata', now()))::date then
    raise exception 'Choose a recent day';
  end if;
  select jsonb_build_object(
    'day', target_day,
    'salesman', (select e.name from public.employees e where e.id = actor.employee_id),
    'role', actor.role,
    'orders', coalesce((
      select jsonb_agg(item order by item ->> 'created_at')
      from (
        select jsonb_build_object(
          'id', o.id,
          'kind', o.kind,
          'status', o.status,
          'status_note', o.status_note,
          'status_changed_at', coalesce(o.status_changed_at, o.created_at),
          'status_changed_by', o.status_changed_by_name,
          'edited_at', o.edited_at,
          'delivered_at', o.delivered_at,
          'created_at', o.created_at,
          'note', o.field_note,
          'location', case when o.delivery_lat is null then null else jsonb_build_object('lat', o.delivery_lat, 'lng', o.delivery_lng, 'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at) end,
          'distributor', coalesce(d.business_name, d.name),
          'distributor_phone', d.phone,
          'distributor_id', o.distributor_id,
          'shop', coalesce(nullif(trim(r.name), ''), case when o.kind = 'replenishment' then 'Stock order' else 'Shop' end),
          'phone', r.phone,
          'area', r.area,
          'salesman', e.name,
          'lines', coalesce((
            select jsonb_agg(jsonb_build_object(
              'collection', c.name,
              'fragrance', s.fragrance,
              'quantity', l.quantity,
              'unit_price', l.unit_price
            ) order by c.name, s.fragrance)
            from public.order_lines l
            join public.products s on s.id = l.product_id
            join public.product_collections c on c.id = s.collection_id
            where l.order_id = o.id
          ), '[]'::jsonb),
          'mix', coalesce((
            select jsonb_agg(jsonb_build_object(
              'collection', m.collection_name,
              'quantity', m.quantity,
              'unit_price', m.unit_price
            ) order by m.collection_name)
            from public.order_mix_lines m
            where m.order_id = o.id
          ), '[]'::jsonb)
        ) as item
        from public.orders o
        left join public.distributors d on d.id = o.distributor_id
        left join public.retailers r on r.id = o.retailer_id
        left join public.employees e on e.id = o.employee_id
        where (
          case when p_status = 'open' then o.status in ('pending', 'approved')
               else o.created_at >= start_at and o.created_at < end_at end
        )
          and (
            actor.role = 'admin'
            or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id)
            or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = auth.uid()))
            or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
          )
        order by o.created_at
        limit 200
      ) sheet_rows
    ), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(item order by item ->> 'created_at')
      from (
        select jsonb_build_object(
          'id', v.id,
          'shop', coalesce(nullif(trim(r.name), ''), nullif(trim(v.shop_name), ''), 'Shop'),
          'phone', coalesce(r.phone, v.phone),
          'note', coalesce(v.note, v.reason, ''),
          'reason', v.reason,
          'location', case when v.latitude is null then null else jsonb_build_object('lat', v.latitude, 'lng', v.longitude, 'accuracy_m', v.accuracy_m, 'at', v.located_at) end,
          'created_at', v.created_at
        ) as item
        from public.shop_visits v
        left join public.retailers r on r.id = v.retailer_id
        where v.created_at >= start_at
          and v.created_at < end_at
          and (
            actor.role = 'admin'
            or (actor.role = 'salesman' and (v.employee_id = actor.employee_id or v.created_by = auth.uid()))
          )
        order by v.created_at
        limit 200
      ) visit_rows
    ), '[]'::jsonb)
  ) into result;
  return result;
end
$function$;

revoke all on function public.day_sheet(date, text) from public, anon;
grant execute on function public.day_sheet(date, text) to authenticated;

notify pgrst, 'reload schema';
