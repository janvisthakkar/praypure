-- Field day for salesmen: attach an unassigned shop on submit, save a shop
-- without an order, optional order note, visit notes, attendance, distributor
-- chosen for today, a day sheet for sharing, and the on-demand GPS check-in flag.
-- This does not send phone push notifications.

create or replace function private.attach_retailer(p_retailer uuid, p_distributor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  update public.retailers
  set distributor_id = p_distributor
  where id = p_retailer and distributor_id is null;
  if not exists (
    select 1 from public.retailers where id = p_retailer and distributor_id = p_distributor
  ) then
    raise exception 'Retailer not assigned to distributor';
  end if;
end
$fn$;

revoke all on function private.attach_retailer(uuid, uuid) from public, anon, authenticated;

alter table public.orders add column if not exists field_note text;
alter table public.orders drop constraint if exists orders_field_note_len;
alter table public.orders add constraint orders_field_note_len
  check (field_note is null or char_length(field_note) between 1 and 280);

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
$fn$;

create or replace function public.save_order_note(p_order uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  clean text := nullif(trim(coalesce(p_note, '')), '');
  updated uuid;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to save a note';
  end if;
  if clean is not null and char_length(clean) > 280 then
    raise exception 'Keep the note under 280 characters';
  end if;
  update public.orders o
  set field_note = clean
  where o.id = p_order
    and (
      actor.role = 'admin'
      or o.created_by = auth.uid()
      or (actor.role = 'salesman' and o.employee_id = actor.employee_id)
    )
  returning o.id into updated;
  if updated is null then
    raise exception 'Order not found';
  end if;
  return updated;
end
$fn$;

revoke all on function public.save_order_note(uuid, text) from public, anon;
grant execute on function public.save_order_note(uuid, text) to authenticated;

create or replace function public.save_shop(
  p_request uuid,
  p_name text,
  p_phone text,
  p_area text,
  p_address text,
  p_distributor uuid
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
  if found then
    return existing;
  end if;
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
      where distributor_id = supply
        and regexp_replace(coalesce(phone, ''), '[[:space:]]', '', 'g') = clean_phone
    ) then
      raise exception 'A shop with this phone is already registered for this distributor';
    end if;
  end if;
  insert into public.retailers (name, phone, address, area, distributor_id, provisional, request_key)
  values (
    clean_name, clean_phone, nullif(trim(p_address), ''), nullif(trim(p_area), ''), supply,
    actor.role <> 'admin', p_request
  ) returning id into created;
  return created;
end
$fn$;

revoke all on function public.save_shop(uuid, text, text, text, text, uuid) from public, anon;
grant execute on function public.save_shop(uuid, text, text, text, text, uuid) to authenticated;

create table if not exists public.shop_visits (
  id uuid primary key default gen_random_uuid(),
  request_key uuid unique not null,
  employee_id uuid references public.employees (id),
  created_by uuid,
  retailer_id uuid references public.retailers (id),
  shop_name text,
  phone text,
  note text not null,
  created_at timestamptz not null default now(),
  check (char_length(note) between 1 and 280),
  check (shop_name is null or char_length(shop_name) <= 160),
  check (phone is null or char_length(phone) <= 40),
  check (retailer_id is not null or nullif(trim(shop_name), '') is not null)
);

alter table public.shop_visits enable row level security;
revoke all on public.shop_visits from public, anon, authenticated;
grant select on public.shop_visits to authenticated;

drop policy if exists visit_read on public.shop_visits;
create policy visit_read on public.shop_visits
for select to authenticated
using (
  private.is_admin()
  or created_by = auth.uid()
  or private.is_employee(employee_id)
);

create or replace function public.record_shop_visit(
  p_request uuid,
  p_retailer uuid,
  p_shop text,
  p_phone text,
  p_note text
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
  if clean_note is null or char_length(clean_note) > 280
    or (p_retailer is null and clean_shop is null)
    or char_length(coalesce(clean_shop, '')) > 160
    or char_length(coalesce(clean_phone, '')) > 40 then
    raise exception 'Enter the shop and a short note';
  end if;
  if p_retailer is not null and not exists (select 1 from public.retailers where id = p_retailer) then
    raise exception 'Shop not found';
  end if;
  insert into public.shop_visits (request_key, employee_id, created_by, retailer_id, shop_name, phone, note)
  values (p_request, actor.employee_id, auth.uid(), p_retailer, clean_shop, clean_phone, clean_note)
  returning id into created;
  return created;
end
$fn$;

revoke all on function public.record_shop_visit(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.record_shop_visit(uuid, uuid, text, text, text) to authenticated;

create or replace function public.mark_attendance(p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  today date := (timezone('Asia/Kolkata', now()))::date;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'salesman' or actor.employee_id is null then
    raise exception 'Only a salesman can mark attendance';
  end if;
  if p_status not in ('present', 'unpaid_leave', 'paid_leave') then
    raise exception 'Choose present or a type of leave';
  end if;
  insert into public.attendance (employee_id, day, status, market_visit)
  values (actor.employee_id, today, p_status, p_status = 'present')
  on conflict (employee_id, day) do update
  set status = excluded.status, market_visit = excluded.market_visit;
  return p_status;
end
$fn$;

revoke all on function public.mark_attendance(text) from public, anon;
grant execute on function public.mark_attendance(text) to authenticated;

create table if not exists public.daily_distributor (
  employee_id uuid not null references public.employees (id),
  day date not null,
  distributor_id uuid not null references public.distributors (id),
  primary key (employee_id, day)
);

alter table public.daily_distributor enable row level security;
revoke all on public.daily_distributor from public, anon, authenticated;
grant select on public.daily_distributor to authenticated;

drop policy if exists today_distributor_read on public.daily_distributor;
create policy today_distributor_read on public.daily_distributor
for select to authenticated
using (private.is_employee(employee_id));

create or replace function public.set_today_distributor(p_distributor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  today date := (timezone('Asia/Kolkata', now()))::date;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'salesman' or actor.employee_id is null or p_distributor is null then
    raise exception 'Not permitted';
  end if;
  if not exists (
    select 1 from public.sales_assignments
    where employee_id = actor.employee_id and distributor_id = p_distributor and status = 'active'
  ) then
    raise exception 'Distributor not assigned';
  end if;
  if not exists (select 1 from public.distributors where id = p_distributor and active) then
    raise exception 'Distributor unavailable';
  end if;
  insert into public.daily_distributor (employee_id, day, distributor_id)
  values (actor.employee_id, today, p_distributor)
  on conflict (employee_id, day) do update set distributor_id = excluded.distributor_id;
  return p_distributor;
end
$fn$;

revoke all on function public.set_today_distributor(uuid) from public, anon;
grant execute on function public.set_today_distributor(uuid) to authenticated;

create or replace function public.my_today_distributor()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  chosen uuid;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.employee_id is null then
    return null;
  end if;
  select distributor_id into chosen
  from public.daily_distributor
  where employee_id = actor.employee_id
    and day = (timezone('Asia/Kolkata', now()))::date;
  return chosen;
end
$fn$;

revoke all on function public.my_today_distributor() from public, anon;
grant execute on function public.my_today_distributor() to authenticated;

create or replace function public.day_sheet(p_day date default null)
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
$fn$;

revoke all on function public.day_sheet(date) from public, anon;
grant execute on function public.day_sheet(date) to authenticated;

create or replace function public.order_inbox(p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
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
$fn$;

revoke all on function public.order_inbox(integer) from public, anon;
grant execute on function public.order_inbox(integer) to authenticated;

insert into public.business_settings as settings (key, value)
values ('gps_checkin_enabled', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;
