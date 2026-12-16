-- Field orders can include an unassigned mix for a collection. The company chooses
-- the fragrances when packing, so those quantities are not stored as a single fragrance.
-- Administrators can also record a company payout that has already been paid.

create table public.order_mix_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  collection_name text not null check (char_length(collection_name) between 1 and 80),
  quantity integer not null check (quantity > 0 and quantity <= 100000),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unique (order_id, collection_name)
);

alter table public.order_mix_lines enable row level security;
revoke all on public.order_mix_lines from public, anon, authenticated;
grant select on public.order_mix_lines to authenticated;

create policy mix_read on public.order_mix_lines
for select to authenticated
using (exists (
  select 1 from public.orders o where o.id = order_mix_lines.order_id
));

alter table public.employee_payments
  add column request_key uuid unique;

create function private.book_field_order(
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
as $$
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
    if r is not null and not exists (
      select 1 from public.retailers where id = r and distributor_id = d
    ) then
      raise exception 'Retailer not assigned to distributor';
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
    insert into public.order_mix_lines (order_id, collection_name, quantity, unit_price)
    values (o, trim(mix.collection_name), mix.quantity, price);
  end loop;

  return o;
end
$$;

revoke all on function private.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function private.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) to authenticated;

create function public.book_field_order(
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
language sql
security invoker
set search_path = ''
as $$
  select private.book_field_order(
    p_request, p_distributor, p_retailer, p_shop, p_phone, p_address, p_lines, p_kind, p_mix
  )
$$;

revoke all on function public.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function public.book_field_order(uuid, uuid, uuid, text, text, text, jsonb, text, jsonb) to authenticated;

create function private.record_payout(
  p_request uuid,
  p_employee uuid,
  p_amount numeric,
  p_category text,
  p_paid_on date,
  p_notes text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing uuid;
  created uuid;
begin
  if not exists (
    select 1 from public.profiles where user_id = auth.uid() and active and role = 'admin'
  ) or p_request is null then
    raise exception 'Only an active administrator can record a payout';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 2));
  select id into existing from public.employee_payments where request_key = p_request;
  if found then
    return existing;
  end if;

  if p_employee is null or p_amount is null or p_amount <= 0 or p_amount > 10000000
    or p_category not in ('salary', 'allowance', 'advance', 'expense', 'bonus')
    or p_paid_on is null or p_paid_on > (timezone('Asia/Kolkata', now()))::date
    or char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'Invalid payout';
  end if;
  if not exists (select 1 from public.employees where id = p_employee) then
    raise exception 'Employee unavailable';
  end if;

  insert into public.employee_payments (employee_id, amount, category, paid_on, notes, request_key)
  values (p_employee, p_amount, p_category, p_paid_on, nullif(trim(p_notes), ''), p_request)
  returning id into created;
  return created;
end
$$;

revoke all on function private.record_payout(uuid, uuid, numeric, text, date, text) from public, anon;
grant execute on function private.record_payout(uuid, uuid, numeric, text, date, text) to authenticated;

create function public.record_payout(
  p_request uuid,
  p_employee uuid,
  p_amount numeric,
  p_category text,
  p_paid_on date,
  p_notes text
) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.record_payout(p_request, p_employee, p_amount, p_category, p_paid_on, p_notes)
$$;

revoke all on function public.record_payout(uuid, uuid, numeric, text, date, text) from public, anon;
grant execute on function public.record_payout(uuid, uuid, numeric, text, date, text) to authenticated;
