-- Optional delivery location recorded by the salesman (or anyone booking) at order time.
-- Stored on the order itself so distributors and delivery partners see the exact spot.
-- New orders only; no existing order or retailer pin is changed.

alter table public.orders
  add column if not exists delivery_lat numeric(9, 6),
  add column if not exists delivery_lng numeric(9, 6),
  add column if not exists delivery_accuracy_m numeric(8, 1),
  add column if not exists delivery_located_at timestamptz;

alter table public.orders drop constraint if exists orders_delivery_location_chk;
alter table public.orders add constraint orders_delivery_location_chk check (
  (delivery_lat is null and delivery_lng is null)
  or (delivery_lat between -90 and 90 and delivery_lng between -180 and 180)
);

grant select (delivery_lat, delivery_lng, delivery_accuracy_m, delivery_located_at)
  on public.orders to authenticated;

create or replace function private.clean_order_location(p_location jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $fn$
declare
  lat numeric;
  lng numeric;
  acc numeric;
  at_ts timestamptz;
begin
  if p_location is null or jsonb_typeof(p_location) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_location) <> 'object'
    or jsonb_typeof(p_location -> 'lat') is distinct from 'number'
    or jsonb_typeof(p_location -> 'lng') is distinct from 'number' then
    raise exception 'Invalid location';
  end if;
  lat := (p_location ->> 'lat')::numeric;
  lng := (p_location ->> 'lng')::numeric;
  if lat not between -90 and 90 or lng not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  if jsonb_typeof(p_location -> 'accuracy_m') = 'number' then
    acc := (p_location ->> 'accuracy_m')::numeric;
    if acc < 0 or acc > 100000 then
      acc := null;
    else
      acc := round(acc, 1);
    end if;
  end if;
  begin
    at_ts := (p_location ->> 'at')::timestamptz;
  exception when others then
    at_ts := null;
  end;
  if at_ts is null or at_ts > now() + interval '10 minutes' or at_ts < now() - interval '2 days' then
    at_ts := now();
  end if;
  return jsonb_build_object(
    'lat', round(lat, 6),
    'lng', round(lng, 6),
    'accuracy_m', acc,
    'at', at_ts
  );
end
$fn$;

revoke all on function private.clean_order_location(jsonb) from public, anon, authenticated;

-- The old signatures are replaced so a call without p_location (older app builds) stays unambiguous.
drop function if exists public.book_order(uuid, uuid, uuid, text, text, text, jsonb, text);
drop function if exists public.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb);
drop function if exists private.book_order(uuid, uuid, uuid, text, text, text, jsonb, text);
drop function if exists private.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb);
CREATE OR REPLACE FUNCTION private.book_order(p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text, p_address text, p_lines jsonb, p_kind text, p_location jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if old_creator is distinct from auth.uid() then
      raise exception 'Invalid request key';
    end if;
    return o;
  end if;
  if not exists (
    select 1 from public.business_settings
    where key = 'order_booking_enabled' and value = 'true'::jsonb
  ) then
    raise exception 'Order booking is disabled';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Invalid lines';
  end if;
  n := jsonb_array_length(p_lines);
  if n < 1 or n > 41 then
    raise exception 'Invalid line count';
  end if;
  d := p_distributor;
  r := p_retailer;
  if p_kind = 'replenishment' then
    if u.role = 'distributor' then
      d := u.distributor_id;
    elsif u.role <> 'admin' then
      raise exception 'Not permitted';
    end if;
    if r is not null then
      raise exception 'Invalid replenishment customer';
    end if;
  else
    if u.role = 'retailer' then
      r := u.retailer_id;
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
      if exists (select 1 from public.retailers where id = r and distributor_id is null) then
        perform private.attach_retailer(r, d);
      elsif not exists (select 1 from public.retailers where id = r and distributor_id = d) then
        raise exception 'Retailer not assigned to distributor';
      end if;
    end if;
    if r is null then
      insert into public.retailers (name, phone, address, distributor_id, provisional)
      values (nullif(trim(p_shop), ''), nullif(trim(p_phone), ''), nullif(trim(p_address), ''), d, true)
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
  for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid, quantity integer) loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 100000 then
      raise exception 'Invalid quantity';
    end if;
    select case when p_kind = 'replenishment' then c.distributor_price else c.retailer_price end
      into price
    from public.products s
    join public.product_collections c on c.id = s.collection_id
    where s.id = item.product_id and s.active;
    if not found then
      raise exception 'Product unavailable';
    end if;
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_lines) elem
      where elem->>'product_id' = item.product_id::text
      limit 1
    ), price);
    insert into public.order_lines (order_id, product_id, quantity, unit_price)
    values (o, item.product_id, item.quantity, price);
  end loop;
  return o;
end
$function$;

CREATE OR REPLACE FUNCTION private.book_field_order(p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text, p_address text, p_lines jsonb, p_kind text, p_mix jsonb, p_location jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if old_creator is distinct from auth.uid() then
      raise exception 'Invalid request key';
    end if;
    return o;
  end if;
  if not exists (
    select 1 from public.business_settings
    where key = 'order_booking_enabled' and value = 'true'::jsonb
  ) then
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
    if u.role = 'distributor' then
      d := u.distributor_id;
    elsif u.role <> 'admin' then
      raise exception 'Not permitted';
    end if;
    if r is not null then
      raise exception 'Invalid replenishment customer';
    end if;
  else
    if u.role = 'retailer' then
      r := u.retailer_id;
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
      if exists (select 1 from public.retailers where id = r and distributor_id is null) then
        perform private.attach_retailer(r, d);
      elsif not exists (select 1 from public.retailers where id = r and distributor_id = d) then
        raise exception 'Retailer not assigned to distributor';
      end if;
    end if;
    if r is null then
      insert into public.retailers (name, phone, address, distributor_id, provisional)
      values (nullif(trim(p_shop), ''), nullif(trim(p_phone), ''), nullif(trim(p_address), ''), d, true)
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
  for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid, quantity integer) loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 100000 then
      raise exception 'Invalid quantity';
    end if;
    select case when p_kind = 'replenishment' then c.distributor_price else c.retailer_price end
      into price
    from public.products s
    join public.product_collections c on c.id = s.collection_id
    where s.id = item.product_id and s.active;
    if not found then
      raise exception 'Product unavailable';
    end if;
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_lines) elem
      where elem->>'product_id' = item.product_id::text
      limit 1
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
    from public.product_collections
    where name = trim(mix.collection_name);
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_mix) elem
      where trim(elem->>'collection_name') = trim(mix.collection_name)
      limit 1
    ), price);
    insert into public.order_mix_lines (order_id, collection_name, quantity, unit_price)
    values (o, trim(mix.collection_name), mix.quantity, price);
  end loop;
  return o;
end
$function$;

revoke all on function private.book_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function private.book_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) to authenticated;
revoke all on function private.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb, jsonb) from public, anon;
grant execute on function private.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb, jsonb) to authenticated;

create function public.book_order(
  p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text,
  p_address text, p_lines jsonb, p_kind text, p_location jsonb default null
) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.book_order(p_request, p_distributor, p_retailer, p_shop, p_phone, p_address, p_lines, p_kind, p_location)
$$;

create function public.book_field_order(
  p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text,
  p_address text, p_lines jsonb, p_kind text, p_mix jsonb, p_location jsonb default null
) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.book_field_order(p_request, p_distributor, p_retailer, p_shop, p_phone, p_address, p_lines, p_kind, p_mix, p_location)
$$;

revoke all on function public.book_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function public.book_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) to authenticated;
revoke all on function public.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb, jsonb) from public, anon;
grant execute on function public.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb, jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.day_sheet(p_day date DEFAULT NULL::date)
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
          'created_at', o.created_at,
          'note', o.field_note,
          'location', case when o.delivery_lat is null then null else jsonb_build_object('lat', o.delivery_lat, 'lng', o.delivery_lng, 'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at) end,
          'distributor', coalesce(d.business_name, d.name),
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
        where o.created_at >= start_at
          and o.created_at < end_at
          and o.status <> 'cancelled'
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
          'note', v.note,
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

CREATE OR REPLACE FUNCTION public.order_inbox(p_limit integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor public.profiles%rowtype;
  cap integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  result jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;
  select coalesce(jsonb_agg(item order by item ->> 'created_at' desc), '[]'::jsonb)
  into result
  from (
    select jsonb_build_object(
      'id', o.id,
      'kind', o.kind,
      'status', o.status,
      'created_at', o.created_at,
      'shop', coalesce(nullif(trim(r.name), ''), case when o.kind = 'replenishment' then 'Stock order' else 'Shop' end),
      'distributor', coalesce(d.business_name, d.name),
      'salesman', e.name,
      'note', o.field_note,
      'location', case when o.delivery_lat is null then null else jsonb_build_object('lat', o.delivery_lat, 'lng', o.delivery_lng, 'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at) end,
      'units', coalesce((select sum(l.quantity) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity) from public.order_mix_lines m where m.order_id = o.id), 0)
    ) as item
    from public.orders o
    left join public.distributors d on d.id = o.distributor_id
    left join public.retailers r on r.id = o.retailer_id
    left join public.employees e on e.id = o.employee_id
    where (
      actor.role = 'admin'
      or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id)
      or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = auth.uid()))
      or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
    )
    order by o.created_at desc
    limit cap
  ) inbox_rows;
  return result;
end
$function$;

notify pgrst, 'reload schema';
