-- Salesman route: exact area chips, a short beat, and GPS pins the phone actually measured.
-- Does not invent coordinates. Does not overwrite a shop area that is already saved.
-- Depends on the field-day migration (shop_visits) for the beat list.

alter table public.retailers add column if not exists latitude numeric(9, 6);
alter table public.retailers add column if not exists longitude numeric(9, 6);

alter table public.retailers drop constraint if exists retailers_pin_pair;
alter table public.retailers add constraint retailers_pin_pair check (
  (latitude is null and longitude is null)
  or (latitude between -90 and 90 and longitude between -180 and 180)
);

-- Fill a blank area only when the shop name or address contains one known Ahmedabad area.
-- If two areas of the same length both match, leave the shop blank rather than guess.
with known(name) as (
  values
    ('Old Ranip'),
    ('Akbar Nagar'),
    ('Chandkheda'),
    ('Ellisbridge'),
    ('Maninagar'),
    ('Jamalpur'),
    ('Gomtipur'),
    ('Sabarmati'),
    ('Satellite'),
    ('Kalupur'),
    ('Khokhra'),
    ('Ghodasar'),
    ('Isanpur'),
    ('Paldi'),
    ('Bopal'),
    ('Shela')
),
blank as (
  select id, coalesce(name, '') || ' ' || coalesce(address, '') as blob
  from public.retailers
  where nullif(btrim(coalesce(area, '')), '') is null
),
hits as (
  select b.id, k.name, char_length(k.name) as len
  from blank b
  join known k
    on b.blob ~* ('(^|[^[:alnum:]])(' || k.name || ')([^[:alnum:]]|$)')
),
best as (
  select id, max(len) as best_len
  from hits
  group by id
),
winners as (
  select h.id, min(h.name) as name, count(*) as matches
  from hits h
  join best b on b.id = h.id and h.len = b.best_len
  group by h.id
)
update public.retailers r
set area = winners.name
from winners
where r.id = winners.id
  and winners.matches = 1
  and nullif(btrim(coalesce(r.area, '')), '') is null;

drop function if exists public.list_shops(text);

create or replace function public.list_shops(p_query text default null, p_area text default null)
returns table (
  id uuid,
  name text,
  phone text,
  address text,
  area text,
  distributor_id uuid,
  provisional boolean,
  distributor_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  needle text := nullif(trim(p_query), '');
  area_name text := nullif(trim(p_area), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see shops';
  end if;
  return query
  select r.id, r.name, r.phone, r.address, r.area, r.distributor_id, r.provisional,
         coalesce(d.business_name, d.name)
  from public.retailers r
  left join public.distributors d on d.id = r.distributor_id
  where (
    actor.role = 'admin'
    or (actor.role = 'retailer' and r.id = actor.retailer_id)
    or (actor.role = 'distributor' and r.distributor_id = actor.distributor_id)
    or (
      actor.role = 'salesman'
      and (
        r.distributor_id is null
        or exists (
          select 1 from public.sales_assignments a
          where a.employee_id = actor.employee_id
            and a.distributor_id = r.distributor_id
            and a.status = 'active'
        )
      )
    )
  )
  and (
    area_name is null
    or lower(btrim(coalesce(r.area, ''))) = lower(area_name)
  )
  and (
    needle is null
    or r.name ilike '%' || needle || '%'
    or coalesce(r.phone, '') ilike '%' || needle || '%'
    or coalesce(r.area, '') ilike '%' || needle || '%'
  )
  order by r.name nulls last
  limit 80;
end
$fn$;

revoke all on function public.list_shops(text, text) from public, anon;
grant execute on function public.list_shops(text, text) to authenticated;

create or replace function private.shop_visible(p_retailer uuid, actor public.profiles)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1 from public.retailers r
    where r.id = p_retailer
      and (
        actor.role = 'admin'
        or (actor.role = 'retailer' and r.id = actor.retailer_id)
        or (actor.role = 'distributor' and r.distributor_id = actor.distributor_id)
        or (
          actor.role = 'salesman'
          and (
            r.distributor_id is null
            or exists (
              select 1 from public.sales_assignments a
              where a.employee_id = actor.employee_id
                and a.distributor_id = r.distributor_id
                and a.status = 'active'
            )
          )
        )
      )
  );
$fn$;

revoke all on function private.shop_visible(uuid, public.profiles) from public, anon, authenticated;

create or replace function public.pin_shop(
  p_retailer uuid,
  p_latitude numeric,
  p_longitude numeric
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or p_retailer is null then
    raise exception 'Not permitted';
  end if;
  if p_latitude is null or p_longitude is null
    or p_latitude <> p_latitude or p_longitude <> p_longitude
    or p_latitude not between -90 and 90
    or p_longitude not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  if not private.shop_visible(p_retailer, actor) then
    raise exception 'Shop not found';
  end if;
  update public.retailers
  set latitude = p_latitude, longitude = p_longitude
  where id = p_retailer;
  return p_retailer;
end
$fn$;

revoke all on function public.pin_shop(uuid, numeric, numeric) from public, anon;
grant execute on function public.pin_shop(uuid, numeric, numeric) to authenticated;

create or replace function public.pin_order_shop(
  p_order uuid,
  p_latitude numeric,
  p_longitude numeric
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  target uuid;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or p_order is null then
    raise exception 'Not permitted';
  end if;
  select o.retailer_id into target
  from public.orders o
  where o.id = p_order
    and (
      actor.role = 'admin'
      or o.created_by = auth.uid()
      or (actor.role = 'salesman' and o.employee_id = actor.employee_id)
      or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id)
    );
  if target is null then
    return null;
  end if;
  return public.pin_shop(p_retailer => target, p_latitude => p_latitude, p_longitude => p_longitude);
end
$fn$;

revoke all on function public.pin_order_shop(uuid, numeric, numeric) from public, anon;
grant execute on function public.pin_order_shop(uuid, numeric, numeric) to authenticated;

create or replace function public.nearby_shops(p_latitude numeric, p_longitude numeric)
returns table (
  id uuid,
  name text,
  phone text,
  address text,
  area text,
  distributor_id uuid,
  provisional boolean,
  distributor_name text,
  distance_m integer
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see shops';
  end if;
  if p_latitude is null or p_longitude is null
    or p_latitude <> p_latitude or p_longitude <> p_longitude
    or p_latitude not between -90 and 90
    or p_longitude not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  return query
  select r.id, r.name, r.phone, r.address, r.area, r.distributor_id, r.provisional,
         coalesce(d.business_name, d.name),
         round(6371000 * acos(least(1::numeric, greatest(-1::numeric,
           cos(radians(p_latitude)) * cos(radians(r.latitude))
           * cos(radians(r.longitude) - radians(p_longitude))
           + sin(radians(p_latitude)) * sin(radians(r.latitude))
         ))))::integer as distance_m
  from public.retailers r
  left join public.distributors d on d.id = r.distributor_id
  where r.latitude is not null
    and r.longitude is not null
    and (
      actor.role = 'admin'
      or (actor.role = 'retailer' and r.id = actor.retailer_id)
      or (actor.role = 'distributor' and r.distributor_id = actor.distributor_id)
      or (
        actor.role = 'salesman'
        and (
          r.distributor_id is null
          or exists (
            select 1 from public.sales_assignments a
            where a.employee_id = actor.employee_id
              and a.distributor_id = r.distributor_id
              and a.status = 'active'
          )
        )
      )
    )
    and (
      6371000 * acos(least(1::numeric, greatest(-1::numeric,
        cos(radians(p_latitude)) * cos(radians(r.latitude))
        * cos(radians(r.longitude) - radians(p_longitude))
        + sin(radians(p_latitude)) * sin(radians(r.latitude))
      )))
    ) <= 2000
  order by distance_m, r.name
  limit 30;
end
$fn$;

revoke all on function public.nearby_shops(numeric, numeric) from public, anon;
grant execute on function public.nearby_shops(numeric, numeric) to authenticated;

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
      v.retailer_id, v.note, v.created_at
    from public.shop_visits v
    where v.retailer_id is not null
      and (v.employee_id = actor.employee_id or v.created_by = auth.uid())
    order by v.retailer_id, v.created_at desc
  ),
  due_ids as (
    select l.retailer_id, l.note, l.created_at
    from latest l
    join visible vis on vis.id = l.retailer_id
    where l.note ilike '%come next time%'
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
        'since', d.created_at
      ) order by d.created_at)
      from (
        select due_ids.retailer_id, due_ids.note, due_ids.created_at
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

notify pgrst, 'reload schema';
