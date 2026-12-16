-- 0.1.21 Phase 1: Admin Orders & Audit, Distributors CRUD, Shops (owner_name, soft-merge,
-- duplicate detection), and Cities/Areas management. Strictly additive; 0.1.19/0.1.20 safe.

-- ============================================================
-- 1. Retailers: owner_name, soft-deactivate, soft-merge safety
-- ============================================================
alter table public.retailers
  add column if not exists owner_name text,
  add column if not exists active boolean not null default true,
  add column if not exists merged_into_id uuid references public.retailers (id),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists retailers_active_city_dist_idx on public.retailers (active, city_id, distributor_id);
create index if not exists retailers_norm_phone_idx on public.retailers (right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10)) where active;

-- Helper: resolve merged shop chain (max 5 hops to prevent loops) and reject unmerged inactive shops.
create or replace function private.resolve_active_retailer(p_retailer uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  cur uuid := p_retailer;
  rec record;
  hops integer := 0;
begin
  if cur is null then return null; end if;
  loop
    select id, active, merged_into_id into rec from public.retailers where id = cur;
    if not found then
      raise exception 'Shop not found';
    end if;
    if rec.active then
      return rec.id;
    end if;
    if rec.merged_into_id is not null and hops < 5 then
      cur := rec.merged_into_id;
      hops := hops + 1;
    else
      raise exception 'This shop is inactive. Choose an active shop instead.';
    end if;
  end loop;
end
$fn$;

revoke all on function private.resolve_active_retailer(uuid) from public, anon, authenticated;

-- Update existing mobile shop pickers (exact same signatures!) to filter r.active.
create or replace function public.list_shops(p_query text default null, p_area text default null)
returns table (
  id uuid, name text, phone text, address text, area text, distributor_id uuid,
  provisional boolean, distributor_name text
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
  where r.active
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
    and (area_name is null or lower(btrim(coalesce(r.area, ''))) = lower(area_name))
    and (
      needle is null
      or r.name ilike '%' || needle || '%'
      or coalesce(r.owner_name, '') ilike '%' || needle || '%'
      or coalesce(r.phone, '') ilike '%' || needle || '%'
      or coalesce(r.area, '') ilike '%' || needle || '%'
    )
  order by r.name nulls last
  limit 80;
end
$fn$;

create or replace function public.list_shops_in_city(p_query text, p_city uuid, p_area text)
returns table (
  id uuid, name text, phone text, address text, area text, distributor_id uuid,
  provisional boolean, distributor_name text, city_id uuid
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
         coalesce(d.business_name, d.name), r.city_id
  from public.retailers r
  left join public.distributors d on d.id = r.distributor_id
  where r.active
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
    and (p_city is null or r.city_id = p_city)
    and (area_name is null or lower(btrim(coalesce(r.area, ''))) = lower(area_name))
    and (
      needle is null
      or r.name ilike '%' || needle || '%'
      or coalesce(r.owner_name, '') ilike '%' || needle || '%'
      or coalesce(r.phone, '') ilike '%' || needle || '%'
      or coalesce(r.area, '') ilike '%' || needle || '%'
    )
  order by r.name nulls last
  limit 80;
end
$fn$;

create or replace function public.nearby_shops(p_latitude numeric, p_longitude numeric)
returns table (
  id uuid, name text, phone text, address text, area text, distributor_id uuid,
  provisional boolean, distributor_name text, distance_m integer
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
  where r.active
    and r.latitude is not null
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
    where r.active
      and (
        r.distributor_id is null
        or exists (
          select 1 from public.sales_assignments a
          where a.employee_id = actor.employee_id
            and a.distributor_id = r.distributor_id
            and a.status = 'active'
        )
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
        'id', vis.id, 'name', vis.name, 'phone', vis.phone, 'area', vis.area,
        'address', vis.address, 'distributor_id', vis.distributor_id,
        'note', d.note, 'reason', d.reason, 'lat', d.latitude, 'lng', d.longitude,
        'accuracy_m', d.accuracy_m, 'since', d.created_at
      ) order by d.created_at)
      from (
        select due_ids.retailer_id, due_ids.note, due_ids.created_at, due_ids.reason, due_ids.latitude, due_ids.longitude, due_ids.accuracy_m
        from due_ids order by due_ids.created_at limit 8
      ) d
      join visible vis on vis.id = d.retailer_id
    ), '[]'::jsonb),
    'open', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', vis.id, 'name', vis.name, 'phone', vis.phone, 'area', vis.area,
        'address', vis.address, 'distributor_id', vis.distributor_id,
        'note', null, 'since', null
      ) order by vis.name)
      from (
        select vis.id, vis.name, vis.phone, vis.area, vis.address, vis.distributor_id
        from recent rec
        join visible vis on vis.id = rec.retailer_id
        where not exists (select 1 from seen_today s where s.retailer_id = rec.retailer_id)
          and not exists (select 1 from due_ids d where d.retailer_id = rec.retailer_id)
          and not exists (
            select 1 from latest l
            where l.retailer_id = rec.retailer_id and l.note ilike '%not interested%'
          )
        order by vis.name limit 8
      ) vis
    ), '[]'::jsonb)
  ) into result;
  return result;
end
$fn$;

-- Update save_shop duplicate-phone check to ignore soft-merged/inactive shops.
create or replace function public.save_shop(
  p_request uuid, p_name text, p_phone text, p_area text, p_address text, p_distributor uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  existing uuid;
  created uuid;
  clean_name text := nullif(trim(coalesce(p_name, '')), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  supply uuid := p_distributor;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or p_request is null then
    raise exception 'Sign in to save a shop';
  end if;
  if actor.role = 'distributor' then
    supply := actor.distributor_id;
  elsif actor.role not in ('admin', 'salesman') then
    raise exception 'Not permitted';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 5));
  select id into existing from public.retailers where request_key = p_request;
  if found then return existing; end if;
  if clean_name is null or char_length(clean_name) > 160
    or char_length(coalesce(clean_phone, '')) > 40
    or char_length(coalesce(p_area, '')) > 80
    or char_length(coalesce(p_address, '')) > 500 then
    raise exception 'Enter the shop name and check the contact details';
  end if;
  if supply is not null then
    if not private.can_distributor(supply) then
      raise exception 'You cannot add a shop for this distributor';
    end if;
    if not exists (select 1 from public.distributors where id = supply and active) then
      raise exception 'Choose an active distributor';
    end if;
    if clean_phone is not null and exists (
      select 1 from public.retailers
      where active
        and distributor_id = supply
        and regexp_replace(coalesce(phone, ''), '[[:space:]]', '', 'g') = clean_phone
    ) then
      raise exception 'A shop with this phone is already registered for this distributor';
    end if;
  end if;
  insert into public.retailers (name, phone, address, area, distributor_id, provisional, request_key, created_by)
  values (
    clean_name, clean_phone, nullif(trim(p_address), ''), nullif(trim(p_area), ''), supply,
    actor.role <> 'admin', p_request, auth.uid()
  ) returning id into created;
  return created;
end
$fn$;

-- Update book_order & book_field_order to follow merged_into_id and reject unmerged inactive shops.
create or replace function private.book_order(
  p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text,
  p_address text, p_lines jsonb, p_kind text, p_location jsonb default null::jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  u public.profiles%rowtype;
  d uuid;
  r uuid;
  o uuid;
  item record;
  price numeric;
  n integer;
  old_creator uuid;
  loc jsonb;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found or p_request is null or p_kind is null or p_kind not in ('retail', 'replenishment') then
    raise exception 'Unauthorized or invalid request';
  end if;
  loc := private.clean_order_location(p_location);
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  select id, created_by into o, old_creator from public.orders where request_key = p_request;
  if found then
    if old_creator is distinct from auth.uid() then raise exception 'Invalid request key'; end if;
    return o;
  end if;
  if not exists (select 1 from public.business_settings where key = 'order_booking_enabled' and value = 'true'::jsonb) then
    raise exception 'Order booking is disabled';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Invalid lines'; end if;
  n := jsonb_array_length(p_lines);
  if n < 1 or n > 41 then raise exception 'Invalid line count'; end if;
  d := p_distributor;
  r := p_retailer;
  if p_kind = 'replenishment' then
    if u.role = 'distributor' then d := u.distributor_id;
    elsif u.role <> 'admin' then raise exception 'Not permitted';
    end if;
    if r is not null then raise exception 'Invalid replenishment customer'; end if;
  else
    if u.role = 'retailer' then
      r := private.resolve_active_retailer(u.retailer_id);
      select distributor_id into d from public.retailers where id = r;
    elsif u.role = 'distributor' then
      d := u.distributor_id;
    elsif u.role = 'salesman' then
      if not exists (
        select 1 from public.sales_assignments
        where employee_id = u.employee_id and distributor_id = d and status = 'active'
      ) then
        raise exception 'Distributor not assigned';
      end if;
    elsif u.role <> 'admin' then
      raise exception 'Not permitted';
    end if;
    if r is not null then
      r := private.resolve_active_retailer(r);
      if exists (select 1 from public.retailers where id = r and distributor_id is null) then
        perform private.attach_retailer(r, d);
      elsif u.role not in ('salesman', 'admin') and not exists (select 1 from public.retailers where id = r and distributor_id = d) then
        raise exception 'Retailer not assigned to distributor';
      end if;
    end if;
    if r is null then
      insert into public.retailers (name, phone, address, distributor_id, provisional, created_by)
      values (nullif(trim(p_shop), ''), nullif(trim(p_phone), ''), nullif(trim(p_address), ''), d, true, auth.uid())
      returning id into r;
    end if;
  end if;
  if not exists (select 1 from public.distributors where id = d and active) then
    raise exception 'Distributor unavailable';
  end if;
  insert into public.orders (
    request_key, distributor_id, retailer_id, employee_id, created_by, kind, delivery_address,
    delivery_lat, delivery_lng, delivery_accuracy_m, delivery_located_at
  ) values (
    p_request, d, r, u.employee_id, auth.uid(), p_kind, nullif(trim(p_address), ''),
    (loc ->> 'lat')::numeric, (loc ->> 'lng')::numeric, (loc ->> 'accuracy_m')::numeric, (loc ->> 'at')::timestamptz
  ) returning id into o;
  perform private.stamp_order(o, 'placed', null, 'pending', null);
  for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid, quantity integer) loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 100000 then
      raise exception 'Invalid quantity';
    end if;
    select case when p_kind = 'replenishment' then c.distributor_price else c.retailer_price end
      into price
    from public.products s
    join public.product_collections c on c.id = s.collection_id
    where s.id = item.product_id and s.active;
    if not found then raise exception 'Product unavailable'; end if;
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_lines) elem
      where elem->>'product_id' = item.product_id::text limit 1
    ), price);
    insert into public.order_lines (order_id, product_id, quantity, unit_price)
    values (o, item.product_id, item.quantity, price);
  end loop;
  return o;
end
$function$;

create or replace function private.book_field_order(
  p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text,
  p_address text, p_lines jsonb, p_kind text, p_mix jsonb, p_location jsonb default null::jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  u public.profiles%rowtype;
  d uuid;
  r uuid;
  o uuid;
  item record;
  mix record;
  price numeric;
  sku_count integer;
  mix_count integer;
  old_creator uuid;
  loc jsonb;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found or p_request is null or p_kind is null or p_kind not in ('retail', 'replenishment') then
    raise exception 'Unauthorized or invalid request';
  end if;
  loc := private.clean_order_location(p_location);
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  select id, created_by into o, old_creator from public.orders where request_key = p_request;
  if found then
    if old_creator is distinct from auth.uid() then raise exception 'Invalid request key'; end if;
    return o;
  end if;
  if not exists (select 1 from public.business_settings where key = 'order_booking_enabled' and value = 'true'::jsonb) then
    raise exception 'Order booking is disabled';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_mix) is distinct from 'array' then
    raise exception 'Invalid lines';
  end if;
  sku_count := jsonb_array_length(p_lines);
  mix_count := jsonb_array_length(p_mix);
  if sku_count + mix_count < 1 or sku_count + mix_count > 41 or sku_count > 41 or mix_count > 41 then
    raise exception 'Invalid line count';
  end if;
  d := p_distributor;
  r := p_retailer;
  if p_kind = 'replenishment' then
    if u.role = 'distributor' then d := u.distributor_id;
    elsif u.role <> 'admin' then raise exception 'Not permitted';
    end if;
    if r is not null then raise exception 'Invalid replenishment customer'; end if;
  else
    if u.role = 'retailer' then
      r := private.resolve_active_retailer(u.retailer_id);
      select distributor_id into d from public.retailers where id = r;
    elsif u.role = 'distributor' then
      d := u.distributor_id;
    elsif u.role = 'salesman' then
      if not exists (
        select 1 from public.sales_assignments
        where employee_id = u.employee_id and distributor_id = d and status = 'active'
      ) then
        raise exception 'Distributor not assigned';
      end if;
    elsif u.role <> 'admin' then
      raise exception 'Not permitted';
    end if;
    if r is not null then
      r := private.resolve_active_retailer(r);
      if exists (select 1 from public.retailers where id = r and distributor_id is null) then
        perform private.attach_retailer(r, d);
      elsif u.role not in ('salesman', 'admin') and not exists (select 1 from public.retailers where id = r and distributor_id = d) then
        raise exception 'Retailer not assigned to distributor';
      end if;
    end if;
    if r is null then
      insert into public.retailers (name, phone, address, distributor_id, provisional, created_by)
      values (nullif(trim(p_shop), ''), nullif(trim(p_phone), ''), nullif(trim(p_address), ''), d, true, auth.uid())
      returning id into r;
    end if;
  end if;
  if not exists (select 1 from public.distributors where id = d and active) then
    raise exception 'Distributor unavailable';
  end if;
  insert into public.orders (
    request_key, distributor_id, retailer_id, employee_id, created_by, kind, delivery_address,
    delivery_lat, delivery_lng, delivery_accuracy_m, delivery_located_at
  ) values (
    p_request, d, r, u.employee_id, auth.uid(), p_kind, nullif(trim(p_address), ''),
    (loc ->> 'lat')::numeric, (loc ->> 'lng')::numeric, (loc ->> 'accuracy_m')::numeric, (loc ->> 'at')::timestamptz
  ) returning id into o;
  perform private.stamp_order(o, 'placed', null, 'pending', null);
  for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid, quantity integer) loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 100000 then
      raise exception 'Invalid quantity';
    end if;
    select case when p_kind = 'replenishment' then c.distributor_price else c.retailer_price end
      into price
    from public.products s
    join public.product_collections c on c.id = s.collection_id
    where s.id = item.product_id and s.active;
    if not found then raise exception 'Product unavailable'; end if;
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_lines) elem
      where elem->>'product_id' = item.product_id::text limit 1
    ), price);
    insert into public.order_lines (order_id, product_id, quantity, unit_price)
    values (o, item.product_id, item.quantity, price);
  end loop;
  for mix in select * from jsonb_to_recordset(p_mix) as x(collection_name text, quantity integer) loop
    if mix.collection_name is null or char_length(trim(mix.collection_name)) not between 1 and 80
      or mix.quantity is null or mix.quantity < 1 or mix.quantity > 100000 then
      raise exception 'Invalid mix quantity';
    end if;
    if (select count(*) from public.product_collections where name = trim(mix.collection_name)) <> 1 then
      raise exception 'Collection unavailable';
    end if;
    select case when p_kind = 'replenishment' then distributor_price else retailer_price end
      into price
    from public.product_collections where name = trim(mix.collection_name);
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_mix) elem
      where trim(elem->>'collection_name') = trim(mix.collection_name) limit 1
    ), price);
    insert into public.order_mix_lines (order_id, collection_name, quantity, unit_price)
    values (o, trim(mix.collection_name), mix.quantity, price);
  end loop;
  return o;
end
$function$;

-- ============================================================
-- 2. Admin Orders & Price/Free Audit RPCs
-- ============================================================
create or replace function public.admin_list_orders(
  p_from date default null,
  p_to date default null,
  p_status text default null,
  p_distributor uuid default null,
  p_salesman uuid default null,
  p_city uuid default null,
  p_area text default null,
  p_query text default null,
  p_price_edited boolean default false,
  p_free_only boolean default false,
  p_discount_only boolean default false,
  p_adjusted_only boolean default false,
  p_aging_only boolean default false,
  p_limit integer default 25,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 25), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  clean_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  clean_area text := nullif(lower(btrim(coalesce(p_area, ''))), '');
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  res jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view all orders';
  end if;

  with base as (
    select
      o.id,
      o.created_at,
      o.delivered_at,
      o.status,
      o.kind,
      o.discount,
      o.field_note,
      o.status_note,
      o.distributor_id,
      coalesce(nullif(btrim(d.business_name), ''), d.name) as distributor_name,
      d.phone as distributor_phone,
      o.retailer_id,
      coalesce(nullif(btrim(r.name), ''), 'Shop') as shop_name,
      r.phone as shop_phone,
      r.area as shop_area,
      r.city_id as shop_city_id,
      o.employee_id,
      coalesce(nullif(btrim(e.display_name), ''), e.name) as salesman_name,
      coalesce((select sum(l.quantity) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity) from public.order_mix_lines m where m.order_id = o.id), 0) as units,
      coalesce((select count(*) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select count(*) from public.order_mix_lines m where m.order_id = o.id), 0) as line_count,
      coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0) as subtotal,
      coalesce((
        select sum(l.quantity * coalesce(l.original_unit_price, pc.retailer_price, 0))
        from public.order_lines l
        join public.products pr on pr.id = l.product_id
        join public.product_collections pc on pc.id = pr.collection_id
        where l.order_id = o.id and l.unit_price = 0
      ), 0) + coalesce((
        select sum(m.quantity * coalesce(m.original_unit_price, pc.retailer_price, 0))
        from public.order_mix_lines m
        left join public.product_collections pc on pc.name = m.collection_name
        where m.order_id = o.id and m.unit_price = 0
      ), 0) as free_value,
      (
        exists (select 1 from public.order_lines l where l.order_id = o.id and l.original_unit_price is not null and l.unit_price <> l.original_unit_price and l.unit_price > 0)
        or exists (select 1 from public.order_mix_lines m where m.order_id = o.id and m.original_unit_price is not null and m.unit_price <> m.original_unit_price and m.unit_price > 0)
        or exists (select 1 from public.order_line_changes c where c.order_id = o.id and c.change = 'price_changed')
      ) as has_price_edit,
      (
        exists (select 1 from public.order_lines l where l.order_id = o.id and l.unit_price = 0)
        or exists (select 1 from public.order_mix_lines m where m.order_id = o.id and m.unit_price = 0)
      ) as has_free,
      exists (select 1 from public.order_status_history h where h.order_id = o.id and h.event = 'adjusted') as was_adjusted,
      (select count(*)::int from public.order_status_history h where h.order_id = o.id and h.event in ('edited', 'adjusted')) as edit_count
    from public.orders o
    left join public.distributors d on d.id = o.distributor_id
    left join public.retailers r on r.id = o.retailer_id
    left join public.employees e on e.id = o.employee_id
    where o.kind = 'retail'
      and (p_from is null or (timezone('Asia/Kolkata', o.created_at))::date >= p_from)
      and (p_to is null or (timezone('Asia/Kolkata', o.created_at))::date <= p_to)
      and (
        clean_status is null or clean_status = 'all'
        or (clean_status = 'open' and o.status in ('pending', 'approved', 'partially_delivered'))
        or o.status = clean_status
      )
      and (p_distributor is null or o.distributor_id = p_distributor)
      and (p_salesman is null or o.employee_id = p_salesman)
      and (p_city is null or r.city_id = p_city)
      and (clean_area is null or lower(btrim(coalesce(r.area, ''))) = clean_area)
      and (
        needle is null
        or coalesce(r.name, '') ilike '%' || needle || '%'
        or coalesce(r.phone, '') ilike '%' || needle || '%'
        or coalesce(d.name, '') ilike '%' || needle || '%'
        or coalesce(d.business_name, '') ilike '%' || needle || '%'
        or o.id::text ilike needle || '%'
      )
      and (not coalesce(p_aging_only, false) or (o.status = 'pending' and o.created_at < now() - interval '24 hours'))
  ),
  filtered as (
    select *, greatest(0, subtotal - coalesce(discount, 0)) as net_total
    from base
    where (not coalesce(p_price_edited, false) or has_price_edit)
      and (not coalesce(p_free_only, false) or has_free)
      and (not coalesce(p_discount_only, false) or coalesce(discount, 0) > 0)
      and (not coalesce(p_adjusted_only, false) or was_adjusted)
  )
  select jsonb_build_object(
    'total_count', (select count(*)::int from filtered),
    'summary', jsonb_build_object(
      'orders', (select count(*)::int from filtered),
      'active_orders', (select count(*)::int from filtered where status not in ('cancelled', 'declined')),
      'units', coalesce((select sum(units)::int from filtered where status not in ('cancelled', 'declined')), 0),
      'net_total', coalesce((select sum(net_total) from filtered where status not in ('cancelled', 'declined')), 0),
      'delivered_total', coalesce((select sum(net_total) from filtered where status = 'delivered'), 0),
      'delivered_count', (select count(*)::int from filtered where status = 'delivered'),
      'free_value', coalesce((select sum(free_value) from filtered where status not in ('cancelled', 'declined')), 0)
    ),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'created_at', f.created_at,
        'delivered_at', f.delivered_at,
        'status', f.status,
        'discount', coalesce(f.discount, 0),
        'subtotal', f.subtotal,
        'net_total', f.net_total,
        'units', f.units,
        'line_count', f.line_count,
        'field_note', f.field_note,
        'status_note', f.status_note,
        'distributor_id', f.distributor_id,
        'distributor_name', f.distributor_name,
        'distributor_phone', f.distributor_phone,
        'retailer_id', f.retailer_id,
        'shop_name', f.shop_name,
        'shop_phone', f.shop_phone,
        'shop_area', f.shop_area,
        'salesman_name', f.salesman_name,
        'has_price_edit', f.has_price_edit,
        'has_free', f.has_free,
        'was_adjusted', f.was_adjusted,
        'edit_count', f.edit_count,
        'free_value', f.free_value
      ) order by f.created_at desc, f.id desc)
      from (select * from filtered order by created_at desc, id desc limit lim offset off) f
    ), '[]'::jsonb)
  ) into res;

  return res;
end
$fn$;

revoke all on function public.admin_list_orders(date, date, text, uuid, uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, integer, integer) from public, anon;
grant execute on function public.admin_list_orders(date, date, text, uuid, uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, integer, integer) to authenticated;

create or replace function public.admin_get_order_detail(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  o record;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view order details';
  end if;
  select
    ord.*,
    coalesce(nullif(btrim(d.business_name), ''), d.name) as distributor_name,
    d.phone as distributor_phone,
    coalesce(nullif(btrim(r.name), ''), 'Shop') as shop_name,
    r.owner_name as shop_owner_name,
    r.phone as shop_phone,
    r.area as shop_area,
    r.address as shop_address,
    coalesce(nullif(btrim(e.display_name), ''), e.name) as salesman_name
  into o
  from public.orders ord
  left join public.distributors d on d.id = ord.distributor_id
  left join public.retailers r on r.id = ord.retailer_id
  left join public.employees e on e.id = ord.employee_id
  where ord.id = p_order;

  if not found then
    raise exception 'Order not found';
  end if;

  return jsonb_build_object(
    'id', o.id,
    'created_at', o.created_at,
    'delivered_at', o.delivered_at,
    'status', o.status,
    'kind', o.kind,
    'discount', coalesce(o.discount, 0),
    'field_note', o.field_note,
    'status_note', o.status_note,
    'delivery_address', coalesce(o.delivery_address, o.shop_address),
    'location', case when o.delivery_lat is null then null else jsonb_build_object(
      'lat', o.delivery_lat, 'lng', o.delivery_lng, 'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at
    ) end,
    'distributor_id', o.distributor_id,
    'distributor_name', o.distributor_name,
    'distributor_phone', o.distributor_phone,
    'retailer_id', o.retailer_id,
    'shop_name', o.shop_name,
    'shop_owner_name', o.shop_owner_name,
    'shop_phone', o.shop_phone,
    'shop_area', o.shop_area,
    'employee_id', o.employee_id,
    'salesman_name', o.salesman_name,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'product_id', l.product_id,
        'sku', pr.sku,
        'collection', pc.name,
        'fragrance', pr.fragrance,
        'quantity', l.quantity,
        'delivered_quantity', l.delivered_quantity,
        'unit_price', l.unit_price,
        'original_unit_price', coalesce(l.original_unit_price, pc.retailer_price),
        'added_by_role', l.added_by_role,
        'added_by_name', l.added_by_name
      ) order by pc.name, pr.fragrance)
      from public.order_lines l
      join public.products pr on pr.id = l.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      where l.order_id = o.id
    ), '[]'::jsonb),
    'mix', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'collection_name', m.collection_name,
        'quantity', m.quantity,
        'unit_price', m.unit_price,
        'original_unit_price', coalesce(m.original_unit_price, pc.retailer_price),
        'added_by_role', m.added_by_role,
        'added_by_name', m.added_by_name
      ) order by m.collection_name)
      from public.order_mix_lines m
      left join public.product_collections pc on pc.name = m.collection_name
      where m.order_id = o.id
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id,
        'event', h.event,
        'from_status', h.from_status,
        'to_status', h.to_status,
        'changed_by_name', h.changed_by_name,
        'changed_by_role', h.changed_by_role,
        'reason', h.note,
        'created_at', h.created_at
      ) order by h.created_at desc, h.id desc)
      from public.order_status_history h
      where h.order_id = o.id
    ), '[]'::jsonb),
    'line_changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'action', c.change,
        'item_label', c.label,
        'old_qty', c.old_quantity,
        'new_qty', c.new_quantity,
        'old_price', c.old_price,
        'new_price', c.new_price,
        'free', c.free,
        'changed_by_name', c.changed_by_name,
        'changed_by_role', c.changed_by_role,
        'created_at', c.created_at
      ) order by c.created_at desc, c.id desc)
      from public.order_line_changes c
      where c.order_id = o.id
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_get_order_detail(uuid) from public, anon;
grant execute on function public.admin_get_order_detail(uuid) to authenticated;

-- ============================================================
-- 3. Admin Distributors CRUD, Territory & Login Provisioning
-- ============================================================
create or replace function public.admin_list_distributors(
  p_query text default null,
  p_city uuid default null,
  p_salesman uuid default null,
  p_active text default 'active',
  p_login_filter text default 'all'
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  month_ts timestamptz := month_start::timestamp at time zone 'Asia/Kolkata';
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view distributors';
  end if;

  return coalesce((
    select jsonb_agg(item order by (item ->> 'active')::boolean desc, lower(item ->> 'display_name')) from (
      select jsonb_build_object(
        'id', d.id,
        'code', d.code,
        'name', d.name,
        'business_name', d.business_name,
        'display_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'phone', d.phone,
        'address', d.address,
        'territory', d.territory,
        'credit_days', d.credit_days,
        'start_date', d.start_date,
        'active', d.active,
        'user_id', p.user_id,
        'login_email', u.email,
        'login_active', coalesce(p.active, false),
        'starter_password', (
          p.user_id is not null and u.encrypted_password is not null
          and extensions.crypt(
            initcap(split_part(regexp_replace(btrim(d.name), '[^a-zA-Z ]', '', 'g'), ' ', 1)) || '@1234',
            u.encrypted_password
          ) = u.encrypted_password
        ),
        'areas', coalesce((
          select jsonb_agg(jsonb_build_object('name', a.name, 'city_id', a.city_id, 'city_name', c.name) order by c.name, a.name)
          from public.areas a
          left join public.cities c on c.id = a.city_id
          where a.distributor_id = d.id
        ), '[]'::jsonb),
        'salesmen', coalesce((
          select jsonb_agg(jsonb_build_object(
            'employee_id', sa.employee_id,
            'name', coalesce(nullif(btrim(e.display_name), ''), e.name),
            'status', sa.status
          ) order by e.name)
          from public.sales_assignments sa
          join public.employees e on e.id = sa.employee_id
          where sa.distributor_id = d.id
        ), '[]'::jsonb),
        'shop_count', (select count(*)::int from public.retailers r where r.distributor_id = d.id and r.active),
        'open_orders', (select count(*)::int from public.orders o where o.distributor_id = d.id and o.status in ('pending', 'approved', 'partially_delivered')),
        'pending_stock_orders', (select count(*)::int from public.stock_orders so where so.distributor_id = d.id and so.status in ('submitted', 'received')),
        'mtd_sales', coalesce((
          select sum(greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          ))
          from public.orders o
          where o.distributor_id = d.id
            and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined')
            and o.created_at >= month_ts
        ), 0),
        'low_stock_skus', (
          select count(*)::int from public.stock_by_distributor_sku s
          where s.distributor_id = d.id and s.needs_restock
        )
      ) as item
      from public.distributors d
      left join public.profiles p on p.distributor_id = d.id and p.role = 'distributor'
      left join auth.users u on u.id = p.user_id
      where (
        p_active is null or p_active = 'all'
        or (p_active = 'active' and d.active)
        or (p_active = 'inactive' and not d.active)
      )
      and (p_city is null or exists (select 1 from public.areas a where a.distributor_id = d.id and a.city_id = p_city))
      and (p_salesman is null or exists (select 1 from public.sales_assignments sa where sa.distributor_id = d.id and sa.employee_id = p_salesman))
      and (
        p_login_filter is null or p_login_filter = 'all'
        or (p_login_filter = 'has_login' and p.user_id is not null)
        or (p_login_filter = 'no_login' and p.user_id is null)
        or (p_login_filter = 'starter_pw' and p.user_id is not null and u.encrypted_password is not null
            and extensions.crypt(
              initcap(split_part(regexp_replace(btrim(d.name), '[^a-zA-Z ]', '', 'g'), ' ', 1)) || '@1234',
              u.encrypted_password
            ) = u.encrypted_password)
      )
      and (
        needle is null
        or d.name ilike '%' || needle || '%'
        or coalesce(d.business_name, '') ilike '%' || needle || '%'
        or coalesce(d.phone, '') ilike '%' || needle || '%'
        or coalesce(d.territory, '') ilike '%' || needle || '%'
        or d.code ilike '%' || needle || '%'
      )
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_list_distributors(text, uuid, uuid, text, text) from public, anon;
grant execute on function public.admin_list_distributors(text, uuid, uuid, text, text) to authenticated;

create or replace function public.admin_update_distributor(
  p_id uuid,
  p_name text,
  p_business text default null,
  p_phone text default null,
  p_address text default null,
  p_territory text default null,
  p_credit_days integer default null,
  p_start_date date default null,
  p_update_login_phone boolean default false,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cur public.distributors%rowtype;
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  prof_uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can update a distributor';
  end if;
  select * into cur from public.distributors where id = p_id for update;
  if not found then
    raise exception 'Distributor not found';
  end if;
  if clean_name is null or char_length(clean_name) > 160 then
    raise exception 'Enter a valid distributor name';
  end if;
  if p_credit_days is not null and p_credit_days < 0 then
    raise exception 'Credit days cannot be negative';
  end if;

  update public.distributors
  set name = clean_name,
      business_name = nullif(btrim(coalesce(p_business, '')), ''),
      phone = clean_phone,
      address = nullif(btrim(coalesce(p_address, '')), ''),
      territory = nullif(btrim(coalesce(p_territory, '')), ''),
      credit_days = p_credit_days,
      start_date = p_start_date
  where id = p_id;

  if coalesce(p_update_login_phone, false) and clean_phone is not null then
    select user_id into prof_uid from public.profiles where distributor_id = p_id and role = 'distributor';
    if prof_uid is not null then
      perform private.update_login_phone_email(prof_uid, clean_phone);
    end if;
  end if;

  perform private.write_audit_log(
    'distributors', 'update_distributor', 'distributors', p_id::text,
    format('Updated distributor %s', coalesce(nullif(btrim(p_business), ''), clean_name)),
    p_reason,
    jsonb_build_object('name', cur.name, 'business_name', cur.business_name, 'phone', cur.phone, 'territory', cur.territory, 'credit_days', cur.credit_days),
    jsonb_build_object('name', clean_name, 'business_name', nullif(btrim(coalesce(p_business, '')), ''), 'phone', clean_phone, 'territory', nullif(btrim(coalesce(p_territory, '')), ''), 'credit_days', p_credit_days)
  );
  return p_id;
end
$fn$;

revoke all on function public.admin_update_distributor(uuid, text, text, text, text, text, integer, date, boolean, text) from public, anon;
grant execute on function public.admin_update_distributor(uuid, text, text, text, text, text, integer, date, boolean, text) to authenticated;

create or replace function public.admin_set_distributor_active(
  p_id uuid,
  p_active boolean,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cur public.distributors%rowtype;
  prof_uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can change distributor status';
  end if;
  select * into cur from public.distributors where id = p_id for update;
  if not found then raise exception 'Distributor not found'; end if;

  update public.distributors set active = p_active where id = p_id;
  select user_id into prof_uid from public.profiles where distributor_id = p_id and role = 'distributor';
  if prof_uid is not null then
    update public.profiles set active = p_active where user_id = prof_uid;
    if not p_active then perform private.revoke_sessions_for_user(prof_uid); end if;
  end if;

  perform private.write_audit_log(
    'distributors', case when p_active then 'activate_distributor' else 'deactivate_distributor' end,
    'distributors', p_id::text,
    format('%s distributor %s', case when p_active then 'Activated' else 'Deactivated' end, coalesce(nullif(btrim(cur.business_name), ''), cur.name)),
    p_reason,
    jsonb_build_object('active', cur.active),
    jsonb_build_object('active', p_active)
  );
  return p_active;
end
$fn$;

revoke all on function public.admin_set_distributor_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_distributor_active(uuid, boolean, text) to authenticated;

create or replace function public.admin_set_distributor_areas(
  p_distributor uuid,
  p_city uuid,
  p_areas text[],
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  d public.distributors%rowtype;
  a_name text;
  clean_areas text[] := array[]::text[];
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can map distributor areas';
  end if;
  select * into d from public.distributors where id = p_distributor;
  if not found then raise exception 'Distributor not found'; end if;
  if not exists (select 1 from public.cities where id = p_city) then
    raise exception 'Choose a valid city';
  end if;

  foreach a_name in array coalesce(p_areas, array[]::text[]) loop
    a_name := nullif(btrim(coalesce(a_name, '')), '');
    if a_name is not null and char_length(a_name) <= 80 then
      clean_areas := array_append(clean_areas, a_name);
    end if;
  end loop;

  delete from public.areas where distributor_id = p_distributor and city_id = p_city;
  foreach a_name in array clean_areas loop
    insert into public.city_areas (city_id, name) values (p_city, a_name)
    on conflict (city_id, lower(btrim(name))) do nothing;

    delete from public.areas where city_id = p_city and lower(btrim(name)) = lower(a_name);
    insert into public.areas (name, distributor_id, city_id)
    values (a_name, p_distributor, p_city);
  end loop;

  perform private.write_audit_log(
    'distributors', 'map_areas', 'distributors', p_distributor::text,
    format('Updated areas for %s (%s areas)', coalesce(nullif(btrim(d.business_name), ''), d.name), coalesce(array_length(clean_areas, 1), 0)),
    p_reason,
    null,
    jsonb_build_object('city_id', p_city, 'areas', to_jsonb(clean_areas))
  );
  return to_jsonb(clean_areas);
end
$fn$;

revoke all on function public.admin_set_distributor_areas(uuid, uuid, text[], text) from public, anon;
grant execute on function public.admin_set_distributor_areas(uuid, uuid, text[], text) to authenticated;

create or replace function public.admin_set_distributor_salesmen(
  p_distributor uuid,
  p_employee_ids uuid[],
  p_reason text default null
) returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  d public.distributors%rowtype;
  eid uuid;
  cnt integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can assign salesmen';
  end if;
  select * into d from public.distributors where id = p_distributor;
  if not found then raise exception 'Distributor not found'; end if;

  delete from public.sales_assignments where distributor_id = p_distributor;
  foreach eid in array coalesce(p_employee_ids, array[]::uuid[]) loop
    if exists (select 1 from public.employees where id = eid) then
      insert into public.sales_assignments (employee_id, distributor_id, status)
      values (eid, p_distributor, 'active')
      on conflict (employee_id, distributor_id) do update set status = 'active';
      cnt := cnt + 1;
    end if;
  end loop;

  perform private.write_audit_log(
    'distributors', 'assign_salesmen', 'distributors', p_distributor::text,
    format('Updated salesman assignments for %s (%s assigned)', coalesce(nullif(btrim(d.business_name), ''), d.name), cnt),
    p_reason,
    null,
    jsonb_build_object('employee_ids', to_jsonb(coalesce(p_employee_ids, array[]::uuid[])))
  );
  return cnt;
end
$fn$;

revoke all on function public.admin_set_distributor_salesmen(uuid, uuid[], text) from public, anon;
grant execute on function public.admin_set_distributor_salesmen(uuid, uuid[], text) to authenticated;

create or replace function public.admin_provision_distributor_login(
  p_distributor uuid,
  p_phone text,
  p_password text,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  d public.distributors%rowtype;
  digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  login_email text;
  login_id uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can provision distributor logins';
  end if;
  select * into d from public.distributors where id = p_distributor for update;
  if not found then raise exception 'Distributor not found'; end if;
  if exists (select 1 from public.profiles where distributor_id = p_distributor and role = 'distributor') then
    raise exception 'This distributor already has an app login. Use Reset password instead.';
  end if;

  if char_length(digits) = 12 and left(digits, 2) = '91' then digits := right(digits, 10);
  elsif char_length(digits) = 11 and left(digits, 1) = '0' then digits := right(digits, 10);
  end if;
  if digits !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number';
  end if;

  login_email := digits || '@phone.praypure.local';
  login_id := private.create_login(login_email, p_password, coalesce(nullif(btrim(d.business_name), ''), d.name));

  update public.distributors set phone = digits where id = p_distributor;
  insert into public.profiles (user_id, role, distributor_id, active, must_change_password, password_reset_at)
  values (login_id, 'distributor', p_distributor, d.active, true, now());

  perform private.write_audit_log(
    'accounts', 'provision_distributor_login', 'distributors', p_distributor::text,
    format('Provisioned app login for %s (%s)', coalesce(nullif(btrim(d.business_name), ''), d.name), digits),
    p_reason
  );
  return login_id;
end
$fn$;

revoke all on function public.admin_provision_distributor_login(uuid, text, text, text) from public, anon;
grant execute on function public.admin_provision_distributor_login(uuid, text, text, text) to authenticated;

-- ============================================================
-- 4. Admin Shops CRUD, Duplicate Finder & Safe Soft-Merge
-- ============================================================
create or replace function public.admin_list_shops(
  p_query text default null,
  p_city uuid default null,
  p_area text default null,
  p_distributor uuid default null,
  p_unassigned_only boolean default false,
  p_provisional text default 'all',
  p_active text default 'active',
  p_limit integer default 30,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 30), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  clean_area text := nullif(lower(btrim(coalesce(p_area, ''))), '');
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can manage shops';
  end if;

  return jsonb_build_object(
    'total_count', (
      select count(*)::int
      from public.retailers r
      where (p_city is null or r.city_id = p_city)
        and (clean_area is null or lower(btrim(coalesce(r.area, ''))) = clean_area)
        and (not coalesce(p_unassigned_only, false) or r.distributor_id is null)
        and (p_distributor is null or r.distributor_id = p_distributor)
        and (
          p_provisional is null or p_provisional = 'all'
          or (p_provisional = 'provisional' and r.provisional)
          or (p_provisional = 'verified' and not r.provisional)
        )
        and (
          p_active is null or p_active = 'all'
          or (p_active = 'active' and r.active)
          or (p_active = 'inactive' and not r.active)
        )
        and (
          needle is null
          or coalesce(r.name, '') ilike '%' || needle || '%'
          or coalesce(r.owner_name, '') ilike '%' || needle || '%'
          or coalesce(r.phone, '') ilike '%' || needle || '%'
          or coalesce(r.address, '') ilike '%' || needle || '%'
          or coalesce(r.area, '') ilike '%' || needle || '%'
        )
    ),
    'shops', coalesce((
      select jsonb_agg(item order by lower(coalesce(item ->> 'name', ''))) from (
        select jsonb_build_object(
          'id', r.id,
          'name', r.name,
          'owner_name', r.owner_name,
          'phone', r.phone,
          'address', r.address,
          'area', r.area,
          'city_id', r.city_id,
          'city_name', c.name,
          'distributor_id', r.distributor_id,
          'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
          'provisional', r.provisional,
          'active', r.active,
          'merged_into_id', r.merged_into_id,
          'latitude', r.latitude,
          'longitude', r.longitude,
          'created_at', r.created_at,
          'orders_count', (select count(*)::int from public.orders o where o.retailer_id = r.id),
          'last_order_at', (select max(o.created_at) from public.orders o where o.retailer_id = r.id)
        ) as item
        from public.retailers r
        left join public.cities c on c.id = r.city_id
        left join public.distributors d on d.id = r.distributor_id
        where (p_city is null or r.city_id = p_city)
          and (clean_area is null or lower(btrim(coalesce(r.area, ''))) = clean_area)
          and (not coalesce(p_unassigned_only, false) or r.distributor_id is null)
          and (p_distributor is null or r.distributor_id = p_distributor)
          and (
            p_provisional is null or p_provisional = 'all'
            or (p_provisional = 'provisional' and r.provisional)
            or (p_provisional = 'verified' and not r.provisional)
          )
          and (
            p_active is null or p_active = 'all'
            or (p_active = 'active' and r.active)
            or (p_active = 'inactive' and not r.active)
          )
          and (
            needle is null
            or coalesce(r.name, '') ilike '%' || needle || '%'
            or coalesce(r.owner_name, '') ilike '%' || needle || '%'
            or coalesce(r.phone, '') ilike '%' || needle || '%'
            or coalesce(r.address, '') ilike '%' || needle || '%'
            or coalesce(r.area, '') ilike '%' || needle || '%'
          )
        order by lower(coalesce(r.name, '')) asc, r.created_at desc
        limit lim offset off
      ) q
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_list_shops(text, uuid, text, uuid, boolean, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_shops(text, uuid, text, uuid, boolean, text, text, integer, integer) to authenticated;

create or replace function public.admin_upsert_shop(
  p_id uuid default null,
  p_name text default null,
  p_owner_name text default null,
  p_phone text default null,
  p_city uuid default null,
  p_area text default null,
  p_address text default null,
  p_distributor uuid default null,
  p_provisional boolean default false,
  p_lat numeric default null,
  p_lng numeric default null,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_owner text := nullif(btrim(coalesce(p_owner_name, '')), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  clean_area text := nullif(btrim(coalesce(p_area, '')), '');
  clean_addr text := nullif(btrim(coalesce(p_address, '')), '');
  cur public.retailers%rowtype;
  out_id uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can save shops';
  end if;
  if clean_name is null or char_length(clean_name) > 160 then
    raise exception 'Enter a valid shop name';
  end if;
  if char_length(coalesce(clean_owner, '')) > 120 then
    raise exception 'Owner name is too long';
  end if;
  if p_city is not null and not exists (select 1 from public.cities where id = p_city) then
    raise exception 'Choose a valid city';
  end if;
  if p_distributor is not null and not exists (select 1 from public.distributors where id = p_distributor) then
    raise exception 'Choose a valid distributor';
  end if;

  if p_id is null then
    insert into public.retailers (
      name, owner_name, phone, city_id, area, address, distributor_id, provisional,
      latitude, longitude, active, created_by, updated_at
    ) values (
      clean_name, clean_owner, clean_phone, p_city, clean_area, clean_addr, p_distributor,
      coalesce(p_provisional, false), p_lat, p_lng, true, auth.uid(), now()
    ) returning id into out_id;

    perform private.write_audit_log(
      'shops', 'create_shop', 'retailers', out_id::text,
      format('Added shop %s', clean_name),
      p_reason,
      null,
      jsonb_build_object('name', clean_name, 'owner_name', clean_owner, 'phone', clean_phone, 'area', clean_area, 'distributor_id', p_distributor)
    );
    return out_id;
  else
    select * into cur from public.retailers where id = p_id for update;
    if not found then raise exception 'Shop not found'; end if;

    update public.retailers
    set name = clean_name,
        owner_name = clean_owner,
        phone = clean_phone,
        city_id = coalesce(p_city, city_id),
        area = clean_area,
        address = clean_addr,
        distributor_id = p_distributor,
        provisional = coalesce(p_provisional, false),
        latitude = coalesce(p_lat, latitude),
        longitude = coalesce(p_lng, longitude),
        updated_at = now()
    where id = p_id;

    perform private.write_audit_log(
      'shops', 'update_shop', 'retailers', p_id::text,
      format('Updated shop %s', clean_name),
      p_reason,
      jsonb_build_object('name', cur.name, 'owner_name', cur.owner_name, 'phone', cur.phone, 'area', cur.area, 'distributor_id', cur.distributor_id, 'provisional', cur.provisional),
      jsonb_build_object('name', clean_name, 'owner_name', clean_owner, 'phone', clean_phone, 'area', clean_area, 'distributor_id', p_distributor, 'provisional', coalesce(p_provisional, false))
    );
    return p_id;
  end if;
end
$fn$;

revoke all on function public.admin_upsert_shop(uuid, text, text, text, uuid, text, text, uuid, boolean, numeric, numeric, text) from public, anon;
grant execute on function public.admin_upsert_shop(uuid, text, text, text, uuid, text, text, uuid, boolean, numeric, numeric, text) to authenticated;

create or replace function public.admin_set_shop_active(
  p_id uuid,
  p_active boolean,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cur public.retailers%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can change shop status';
  end if;
  select * into cur from public.retailers where id = p_id for update;
  if not found then raise exception 'Shop not found'; end if;
  if p_active and cur.merged_into_id is not null then
    raise exception 'Merged shops cannot be reactivated';
  end if;

  update public.retailers set active = p_active, updated_at = now() where id = p_id;
  perform private.write_audit_log(
    'shops', case when p_active then 'activate_shop' else 'deactivate_shop' end,
    'retailers', p_id::text,
    format('%s shop %s', case when p_active then 'Activated' else 'Deactivated' end, coalesce(cur.name, 'Shop')),
    p_reason,
    jsonb_build_object('active', cur.active),
    jsonb_build_object('active', p_active)
  );
  return p_active;
end
$fn$;

revoke all on function public.admin_set_shop_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_shop_active(uuid, boolean, text) to authenticated;

-- Exact normalized 10-digit Indian phone duplicate queue.
create or replace function public.admin_find_duplicate_shops(p_city uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can check duplicate shops';
  end if;

  return coalesce((
    with norm as (
      select
        r.id, r.name, r.owner_name, r.phone, r.area, r.address, r.city_id, r.distributor_id, r.provisional, r.created_at,
        right(regexp_replace(coalesce(r.phone, ''), '[^0-9]', '', 'g'), 10) as phone10,
        coalesce(nullif(btrim(d.business_name), ''), d.name) as distributor_name,
        c.name as city_name,
        (select count(*)::int from public.orders o where o.retailer_id = r.id) as orders_count,
        (select count(*)::int from public.shop_visits v where v.retailer_id = r.id) as visits_count
      from public.retailers r
      left join public.distributors d on d.id = r.distributor_id
      left join public.cities c on c.id = r.city_id
      where r.active
        and (p_city is null or r.city_id = p_city)
    ),
    dups as (
      select phone10
      from norm
      where phone10 ~ '^[6-9][0-9]{9}$'
      group by phone10
      having count(*) > 1
    )
    select jsonb_agg(jsonb_build_object(
      'phone', d.phone10,
      'shops', (
        select jsonb_agg(jsonb_build_object(
          'id', n.id,
          'name', n.name,
          'owner_name', n.owner_name,
          'phone', n.phone,
          'area', n.area,
          'address', n.address,
          'city_id', n.city_id,
          'city_name', n.city_name,
          'distributor_id', n.distributor_id,
          'distributor_name', n.distributor_name,
          'provisional', n.provisional,
          'orders_count', n.orders_count,
          'visits_count', n.visits_count,
          'created_at', n.created_at
        ) order by n.orders_count desc, n.created_at asc)
        from norm n where n.phone10 = d.phone10
      )
    ) order by d.phone10)
    from dups d
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_find_duplicate_shops(uuid) from public, anon;
grant execute on function public.admin_find_duplicate_shops(uuid) to authenticated;

create or replace function public.admin_merge_shops(
  p_primary uuid,
  p_duplicate uuid,
  p_fields jsonb default '{}'::jsonb,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  prim public.retailers%rowtype;
  dup public.retailers%rowtype;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  moved_orders integer := 0;
  moved_visits integer := 0;
  moved_payments integer := 0;
  dup_profile_uid uuid;
  prim_has_profile boolean;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can merge shops';
  end if;
  if p_primary is null or p_duplicate is null or p_primary = p_duplicate then
    raise exception 'Choose two different shops to merge';
  end if;
  if clean_reason is null or char_length(clean_reason) < 3 then
    raise exception 'Enter a short reason for merging these shops';
  end if;

  -- Lock in deterministic order to avoid deadlocks.
  if p_primary::text < p_duplicate::text then
    select * into prim from public.retailers where id = p_primary for update;
    select * into dup from public.retailers where id = p_duplicate for update;
  else
    select * into dup from public.retailers where id = p_duplicate for update;
    select * into prim from public.retailers where id = p_primary for update;
  end if;

  if prim.id is null or dup.id is null then raise exception 'Shop not found'; end if;
  if not prim.active then raise exception 'Primary shop must be active'; end if;
  if not dup.active then raise exception 'Duplicate shop is already inactive or merged'; end if;

  -- Apply any chosen winning fields from p_fields.
  update public.retailers
  set name = coalesce(nullif(btrim(p_fields ->> 'name'), ''), prim.name),
      owner_name = coalesce(nullif(btrim(p_fields ->> 'owner_name'), ''), prim.owner_name, dup.owner_name),
      phone = coalesce(nullif(btrim(p_fields ->> 'phone'), ''), prim.phone, dup.phone),
      area = coalesce(nullif(btrim(p_fields ->> 'area'), ''), prim.area, dup.area),
      address = coalesce(nullif(btrim(p_fields ->> 'address'), ''), prim.address, dup.address),
      distributor_id = coalesce(nullif(p_fields ->> 'distributor_id', '')::uuid, prim.distributor_id, dup.distributor_id),
      latitude = coalesce(prim.latitude, dup.latitude),
      longitude = coalesce(prim.longitude, dup.longitude),
      provisional = false,
      updated_at = now()
  where id = p_primary;

  update public.orders set retailer_id = p_primary where retailer_id = p_duplicate;
  get diagnostics moved_orders = row_count;

  update public.shop_visits set retailer_id = p_primary where retailer_id = p_duplicate;
  get diagnostics moved_visits = row_count;

  update public.payments set retailer_id = p_primary where retailer_id = p_duplicate;
  get diagnostics moved_payments = row_count;

  -- Handle retailer login safely without violating profiles.retailer_id uniqueness.
  select user_id into dup_profile_uid from public.profiles where retailer_id = p_duplicate;
  if dup_profile_uid is not null then
    select exists (select 1 from public.profiles where retailer_id = p_primary) into prim_has_profile;
    if prim_has_profile then
      update public.profiles set active = false where user_id = dup_profile_uid;
      perform private.revoke_sessions_for_user(dup_profile_uid);
    else
      update public.profiles set retailer_id = p_primary where user_id = dup_profile_uid;
    end if;
  end if;

  -- Soft-merge duplicate (never hard delete).
  update public.retailers
  set active = false,
      merged_into_id = p_primary,
      updated_at = now()
  where id = p_duplicate;

  perform private.write_audit_log(
    'shops', 'merge_shops', 'retailers', p_primary::text,
    format('Merged "%s" into "%s" (%s orders, %s visits moved)', coalesce(dup.name, 'Duplicate'), coalesce(prim.name, 'Primary'), moved_orders, moved_visits),
    clean_reason,
    jsonb_build_object('duplicate_id', p_duplicate, 'duplicate_name', dup.name, 'duplicate_phone', dup.phone),
    jsonb_build_object('primary_id', p_primary, 'moved_orders', moved_orders, 'moved_visits', moved_visits, 'moved_payments', moved_payments)
  );

  return jsonb_build_object(
    'primary_id', p_primary,
    'duplicate_id', p_duplicate,
    'moved_orders', moved_orders,
    'moved_visits', moved_visits,
    'moved_payments', moved_payments
  );
end
$fn$;

revoke all on function public.admin_merge_shops(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.admin_merge_shops(uuid, uuid, jsonb, text) to authenticated;

-- ============================================================
-- 5. Admin Cities & Areas Management
-- ============================================================
create or replace function public.admin_list_cities_and_areas(p_city uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  target_city uuid := p_city;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can manage cities and areas';
  end if;
  if target_city is null then
    select id into target_city from public.cities order by active desc, sort_order asc, lower(name) asc limit 1;
  end if;

  return jsonb_build_object(
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'active', c.active,
        'sort_order', c.sort_order,
        'area_count', (
          select count(distinct lower(btrim(x.name)))::int from (
            select ca.name from public.city_areas ca where ca.city_id = c.id
            union all
            select a.name from public.areas a where a.city_id = c.id
          ) x
        ),
        'shop_count', (select count(*)::int from public.retailers r where r.city_id = c.id and r.active)
      ) order by c.active desc, c.sort_order asc, lower(c.name) asc)
      from public.cities c
    ), '[]'::jsonb),
    'selected_city', target_city,
    'areas', coalesce((
      with all_known as (
        select distinct on (lower(btrim(s.name))) btrim(s.name) as name
        from (
          select a.name from public.areas a where a.city_id = target_city
          union all
          select ca.name from public.city_areas ca where ca.city_id = target_city
        ) s
        where btrim(coalesce(s.name, '')) <> ''
        order by lower(btrim(s.name)), s.name
      )
      select jsonb_agg(jsonb_build_object(
        'name', k.name,
        'distributor_id', a.distributor_id,
        'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'shop_count', (
          select count(*)::int from public.retailers r
          where r.active and r.city_id = target_city and lower(btrim(coalesce(r.area, ''))) = lower(k.name)
        )
      ) order by lower(k.name))
      from all_known k
      left join public.areas a on a.city_id = target_city and lower(btrim(a.name)) = lower(k.name)
      left join public.distributors d on d.id = a.distributor_id
    ), '[]'::jsonb),
    'unmapped_areas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', u.area_name,
        'shop_count', u.cnt
      ) order by u.cnt desc, lower(u.area_name))
      from (
        select btrim(r.area) as area_name, count(*)::int as cnt
        from public.retailers r
        where r.active
          and r.city_id = target_city
          and btrim(coalesce(r.area, '')) <> ''
          and not exists (select 1 from public.city_areas ca where ca.city_id = target_city and lower(btrim(ca.name)) = lower(btrim(r.area)))
          and not exists (select 1 from public.areas a where a.city_id = target_city and lower(btrim(a.name)) = lower(btrim(r.area)))
        group by btrim(r.area)
      ) u
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_list_cities_and_areas(uuid) from public, anon;
grant execute on function public.admin_list_cities_and_areas(uuid) to authenticated;

create or replace function public.admin_update_city(
  p_id uuid,
  p_name text,
  p_sort_order integer default 0,
  p_active boolean default true,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean text := nullif(btrim(coalesce(p_name, '')), '');
  cur public.cities%rowtype;
begin
  if not private.is_admin() then raise exception 'Only an administrator can update cities'; end if;
  if clean is null or char_length(clean) > 80 then raise exception 'Enter a valid city name'; end if;
  select * into cur from public.cities where id = p_id for update;
  if not found then raise exception 'City not found'; end if;

  update public.cities
  set name = clean, sort_order = coalesce(p_sort_order, 0), active = coalesce(p_active, true)
  where id = p_id;

  perform private.write_audit_log(
    'geography', 'update_city', 'cities', p_id::text,
    format('Updated city %s', clean),
    p_reason,
    jsonb_build_object('name', cur.name, 'active', cur.active),
    jsonb_build_object('name', clean, 'active', coalesce(p_active, true))
  );
  return p_id;
end
$fn$;

revoke all on function public.admin_update_city(uuid, text, integer, boolean, text) from public, anon;
grant execute on function public.admin_update_city(uuid, text, integer, boolean, text) to authenticated;

create or replace function public.admin_upsert_area_mapping(
  p_city uuid,
  p_name text,
  p_distributor uuid default null,
  p_reason text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if not private.is_admin() then raise exception 'Only an administrator can manage areas'; end if;
  if clean is null or char_length(clean) > 80 then raise exception 'Enter a valid area name'; end if;
  if not exists (select 1 from public.cities where id = p_city) then raise exception 'Choose a valid city'; end if;
  if p_distributor is not null and not exists (select 1 from public.distributors where id = p_distributor) then
    raise exception 'Choose a valid distributor';
  end if;

  insert into public.city_areas (city_id, name) values (p_city, clean)
  on conflict (city_id, lower(btrim(name))) do nothing;

  delete from public.areas where city_id = p_city and lower(btrim(name)) = lower(clean);
  if p_distributor is not null then
    insert into public.areas (name, distributor_id, city_id)
    values (clean, p_distributor, p_city);
  end if;

  perform private.write_audit_log(
    'geography', 'upsert_area', 'areas', clean,
    format('Saved area "%s"%s', clean, case when p_distributor is null then ' (unmapped)' else '' end),
    p_reason,
    null,
    jsonb_build_object('city_id', p_city, 'area', clean, 'distributor_id', p_distributor)
  );
  return clean;
end
$fn$;

revoke all on function public.admin_upsert_area_mapping(uuid, text, uuid, text) from public, anon;
grant execute on function public.admin_upsert_area_mapping(uuid, text, uuid, text) to authenticated;

create or replace function public.admin_rename_area(
  p_city uuid,
  p_old_name text,
  p_new_name text,
  p_reason text default null
) returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  old_clean text := nullif(btrim(coalesce(p_old_name, '')), '');
  new_clean text := nullif(btrim(coalesce(p_new_name, '')), '');
  updated_shops integer := 0;
begin
  if not private.is_admin() then raise exception 'Only an administrator can rename areas'; end if;
  if old_clean is null or new_clean is null or char_length(new_clean) > 80 then
    raise exception 'Enter both old and new area names';
  end if;

  insert into public.city_areas (city_id, name) values (p_city, new_clean)
  on conflict (city_id, lower(btrim(name))) do nothing;

  if lower(old_clean) <> lower(new_clean) then
    delete from public.city_areas where city_id = p_city and lower(btrim(name)) = lower(old_clean);
  else
    update public.city_areas set name = new_clean where city_id = p_city and lower(btrim(name)) = lower(old_clean);
  end if;

  -- Preserve distributor mapping cleanly without duplicates.
  if exists (select 1 from public.areas where city_id = p_city and lower(btrim(name)) = lower(new_clean))
     and lower(old_clean) <> lower(new_clean) then
    delete from public.areas where city_id = p_city and lower(btrim(name)) = lower(old_clean);
  else
    update public.areas set name = new_clean where city_id = p_city and lower(btrim(name)) = lower(old_clean);
  end if;

  update public.retailers
  set area = new_clean, updated_at = now()
  where city_id = p_city and lower(btrim(coalesce(area, ''))) = lower(old_clean);
  get diagnostics updated_shops = row_count;

  perform private.write_audit_log(
    'geography', 'rename_area', 'areas', new_clean,
    format('Renamed area "%s" to "%s" (%s shops updated)', old_clean, new_clean, updated_shops),
    p_reason,
    jsonb_build_object('old_name', old_clean),
    jsonb_build_object('new_name', new_clean, 'updated_shops', updated_shops)
  );
  return updated_shops;
end
$fn$;

revoke all on function public.admin_rename_area(uuid, text, text, text) from public, anon;
grant execute on function public.admin_rename_area(uuid, text, text, text) to authenticated;

create or replace function public.admin_delete_area(
  p_city uuid,
  p_name text,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean text := nullif(btrim(coalesce(p_name, '')), '');
  cnt integer;
begin
  if not private.is_admin() then raise exception 'Only an administrator can delete areas'; end if;
  if clean is null then raise exception 'Area name required'; end if;
  select count(*)::int into cnt
  from public.retailers
  where active and city_id = p_city and lower(btrim(coalesce(area, ''))) = lower(clean);
  if cnt > 0 then
    raise exception 'Cannot delete "%": % active shop(s) still use this area. Rename or reassign them first.', clean, cnt;
  end if;

  delete from public.areas where city_id = p_city and lower(btrim(name)) = lower(clean);
  delete from public.city_areas where city_id = p_city and lower(btrim(name)) = lower(clean);

  perform private.write_audit_log(
    'geography', 'delete_area', 'areas', clean,
    format('Deleted area "%s"', clean),
    p_reason
  );
  return true;
end
$fn$;

revoke all on function public.admin_delete_area(uuid, text, text) from public, anon;
grant execute on function public.admin_delete_area(uuid, text, text) to authenticated;
