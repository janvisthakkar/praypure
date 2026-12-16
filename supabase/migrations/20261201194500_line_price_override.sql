-- Optional unit_price on a line overrides the catalogue price for this order only.
-- A missing price keeps the catalogue price. The product price is not changed.
-- Empty, negative, and non-numeric overrides are rejected.

create or replace function private.order_line_price(p_line jsonb, p_catalog numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  raw jsonb := case when p_line is null then null else p_line -> 'unit_price' end;
  amount numeric;
begin
  if raw is null or jsonb_typeof(raw) = 'null' then
    return p_catalog;
  end if;
  if jsonb_typeof(raw) is distinct from 'number' then
    raise exception 'Invalid price';
  end if;
  begin
    amount := (raw #>> '{}')::numeric;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid price';
  end;
  if amount is null or amount < 0 or amount > 9999999999.99 then
    raise exception 'Invalid price';
  end if;
  return round(amount, 2);
end
$fn$;

revoke all on function private.order_line_price(jsonb, numeric) from public, anon, authenticated;

-- The phone release books orders. This is the server gate behind "Order booking is disabled".
insert into public.business_settings (key, value)
values ('order_booking_enabled', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;

create or replace function private.book_order(
  p_request uuid,
  p_distributor uuid,
  p_retailer uuid,
  p_shop text,
  p_phone text,
  p_address text,
  p_lines jsonb,
  p_kind text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  d uuid;
  r uuid;
  o uuid;
  item record;
  price numeric;
  n integer;
  old_creator uuid;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found or p_request is null or p_kind is null or p_kind not in ('retail', 'replenishment') then
    raise exception 'Unauthorized or invalid request';
  end if;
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
    request_key, distributor_id, retailer_id, employee_id, created_by, kind, delivery_address
  ) values (
    p_request, d, r, u.employee_id, auth.uid(), p_kind, nullif(trim(p_address), '')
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
$fn$;

create or replace function private.book_field_order(
  p_request uuid,
  p_distributor uuid,
  p_retailer uuid,
  p_shop text,
  p_phone text,
  p_address text,
  p_lines jsonb,
  p_kind text,
  p_mix jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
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
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found or p_request is null or p_kind is null or p_kind not in ('retail', 'replenishment') then
    raise exception 'Unauthorized or invalid request';
  end if;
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
    request_key, distributor_id, retailer_id, employee_id, created_by, kind, delivery_address
  ) values (
    p_request, d, r, u.employee_id, auth.uid(), p_kind, nullif(trim(p_address), '')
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
$fn$;

