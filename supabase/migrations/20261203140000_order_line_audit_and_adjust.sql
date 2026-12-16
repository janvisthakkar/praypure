-- 0.1.16: order changes after placement are audited, distributors can adjust an order, and an order can carry a
-- final-amount discount.
--
--   * order_lines / order_mix_lines remember who added a line, when, and the price it had at placement.
--   * order_line_changes is the audit trail: added, removed, quantity_changed, price_changed, discount_changed,
--     each with who (name and role), when, and the old and new value.
--   * amend_order  salesman (own order) or admin, until Delivered. Same rules as edit_order (the order goes back to Placed),
--                  plus a final-amount discount. A line priced at zero is a free / scheme item.
--   * adjust_order the distributor of the order (or admin) while the order is Placed or Accepted. The order status is
--                  not touched. Any catalogue product at any quantity and any line price can be set.
--   * edit_order   unchanged signature and rules; it now writes the same audit rows.
--   * order_catalogue(order) returns the catalogue priced for that order (retail price for a retail order), so a distributor
--                  adding a product sees the price the shop pays.
-- Stock on delivery is taken from the order lines as they are at that moment, so added and free lines are included.
-- Nothing can change an order once it is Delivered or Cancelled.

alter table public.orders
  add column if not exists discount numeric(12,2) not null default 0;
alter table public.orders drop constraint if exists orders_discount_chk;
alter table public.orders add constraint orders_discount_chk check (discount >= 0);

alter table public.order_lines
  add column if not exists added_by_role text,
  add column if not exists added_by_name text,
  add column if not exists added_at timestamptz,
  add column if not exists original_unit_price numeric(12,2),
  add column if not exists price_edited boolean not null default false;

alter table public.order_mix_lines
  add column if not exists added_by_role text,
  add column if not exists added_by_name text,
  add column if not exists added_at timestamptz,
  add column if not exists original_unit_price numeric(12,2),
  add column if not exists price_edited boolean not null default false;

create table if not exists public.order_line_changes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  change text not null check (change in ('added', 'removed', 'quantity_changed', 'price_changed', 'discount_changed')),
  product_id uuid references public.products (id),
  collection_name text,
  label text,
  old_quantity integer,
  new_quantity integer,
  old_price numeric(12,2),
  new_price numeric(12,2),
  free boolean not null default false,
  changed_by uuid,
  changed_by_name text,
  changed_by_role text,
  created_at timestamptz not null default now()
);
create index if not exists order_line_changes_order_idx on public.order_line_changes (order_id, created_at);

alter table public.order_line_changes enable row level security;
revoke all on public.order_line_changes from public, anon, authenticated;
grant select on public.order_line_changes to authenticated;
drop policy if exists line_changes_read on public.order_line_changes;
create policy line_changes_read on public.order_line_changes
for select to authenticated
using (exists (select 1 from public.orders o where o.id = order_line_changes.order_id));

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.order_status_history'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%delivery_reversed%'
  loop
    execute format('alter table public.order_status_history drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.order_status_history
  add constraint order_status_history_event_check
  check (event in ('placed', 'accepted', 'declined', 'cancelled', 'delivered', 'edited', 'delivery_reversed', 'adjusted'));

create or replace function private.order_catalogue(p_order uuid)
returns table (id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  select x.* into o from public.orders x where x.id = p_order;
  if not found then
    raise exception 'Order not found';
  end if;
  if not (
    u.role = 'admin'
    or (u.role = 'distributor' and o.distributor_id is not null and o.distributor_id = u.distributor_id)
    or o.created_by = auth.uid()
    or (u.role = 'salesman' and o.employee_id is not null and o.employee_id = u.employee_id)
  ) then
    raise exception 'Order not found';
  end if;
  return query
  select s.id, s.sku, c.name, s.fragrance, c.mrp,
         case when o.kind = 'replenishment' then c.distributor_price else c.retailer_price end
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  where s.active;
end
$fn$;

create or replace function private.amend_order(
  p_mode text, p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text,
  p_location jsonb, p_discount numeric, p_discount_given boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
  d uuid;
  item record;
  mix record;
  old_row record;
  catalog numeric;
  price numeric;
  label text;
  sku_text text;
  n integer;
  loc jsonb;
  clean_note text;
  was text;
  who text := null;
  who_role text;
  is_creator boolean;
  is_dist boolean;
  kept uuid[] := '{}';
  kept_mix text[] := '{}';
  seen integer;
  changes integer := 0;
  added integer := 0;
  removed integer := 0;
  repriced integer := 0;
  requantified integer := 0;
  lines_total numeric;
  old_discount numeric;
  new_discount numeric;
  parts text[] := '{}';
  summary text;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found';
  end if;
  is_creator := o.created_by = auth.uid()
    or (u.role = 'salesman' and o.employee_id is not null and o.employee_id = u.employee_id);
  is_dist := u.role = 'distributor' and o.distributor_id is not null and u.distributor_id = o.distributor_id;

  if p_mode = 'edit' then
    if not (u.role = 'admin' or is_creator) then
      raise exception 'Only the person who placed this order can change it';
    end if;
    if o.status not in ('pending', 'approved', 'declined') then
      if o.status = 'delivered' then raise exception 'A delivered order cannot be edited'; end if;
      if o.status = 'cancelled' then raise exception 'A cancelled order cannot be edited'; end if;
      raise exception 'This order cannot be edited';
    end if;
  else
    if not (u.role = 'admin' or is_dist) then
      raise exception 'Only the distributor of this order can adjust it';
    end if;
    if o.status = 'delivered' then raise exception 'A delivered order cannot be edited'; end if;
    if o.status not in ('pending', 'approved') then
      raise exception 'Only a placed or accepted order can be adjusted';
    end if;
  end if;

  if not exists (
    select 1 from public.business_settings where key = 'order_booking_enabled' and value = 'true'::jsonb
  ) then
    raise exception 'Order booking is disabled';
  end if;
  p_mix := coalesce(p_mix, '[]'::jsonb);
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_mix) is distinct from 'array' then
    raise exception 'Invalid lines';
  end if;
  n := jsonb_array_length(p_lines) + jsonb_array_length(p_mix);
  if n < 1 or n > 41 then
    raise exception 'Invalid line count';
  end if;
  if (select count(distinct x.product_id) from jsonb_to_recordset(p_lines) as x(product_id uuid)) <> jsonb_array_length(p_lines)
     or (select count(distinct trim(x.collection_name)) from jsonb_to_recordset(p_mix) as x(collection_name text)) <> jsonb_array_length(p_mix) then
    raise exception 'Each product can appear on an order once';
  end if;

  d := o.distributor_id;
  if p_mode = 'edit' then
    d := coalesce(p_distributor, o.distributor_id);
    if d is distinct from o.distributor_id then
      if u.role = 'salesman' then
        if not exists (
          select 1 from public.sales_assignments
          where employee_id = u.employee_id and distributor_id = d and status = 'active'
        ) then
          raise exception 'Distributor not assigned';
        end if;
      elsif u.role <> 'admin' then
        raise exception 'Not permitted';
      end if;
    end if;
    if not exists (select 1 from public.distributors where id = d and active) then
      raise exception 'Distributor unavailable';
    end if;
  end if;

  who := private.actor_label(auth.uid());
  who_role := u.role;

  for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid, quantity integer) loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 100000 then
      raise exception 'Invalid quantity';
    end if;
    select case when o.kind = 'replenishment' then c.distributor_price else c.retailer_price end, s.fragrance, s.sku
      into catalog, label, sku_text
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
    ), catalog);
    kept := kept || item.product_id;
    select * into old_row from public.order_lines where order_id = o.id and product_id = item.product_id;
    if not found then
      insert into public.order_lines (
        order_id, product_id, quantity, unit_price, added_by_role, added_by_name, added_at, original_unit_price, price_edited
      ) values (
        o.id, item.product_id, item.quantity, price, who_role, who, now(), catalog, price <> catalog
      );
      insert into public.order_line_changes (
        order_id, change, product_id, label, new_quantity, new_price, free, changed_by, changed_by_name, changed_by_role
      ) values (o.id, 'added', item.product_id, label, item.quantity, price, price = 0, auth.uid(), who, who_role);
      added := added + 1;
      changes := changes + 1;
    else
      if old_row.quantity <> item.quantity then
        insert into public.order_line_changes (
          order_id, change, product_id, label, old_quantity, new_quantity, old_price, new_price, free, changed_by, changed_by_name, changed_by_role
        ) values (o.id, 'quantity_changed', item.product_id, label, old_row.quantity, item.quantity, old_row.unit_price, price, price = 0, auth.uid(), who, who_role);
        requantified := requantified + 1;
        changes := changes + 1;
      end if;
      if old_row.unit_price <> price then
        insert into public.order_line_changes (
          order_id, change, product_id, label, old_quantity, new_quantity, old_price, new_price, free, changed_by, changed_by_name, changed_by_role
        ) values (o.id, 'price_changed', item.product_id, label, item.quantity, item.quantity, old_row.unit_price, price, price = 0, auth.uid(), who, who_role);
        repriced := repriced + 1;
        changes := changes + 1;
      end if;
      update public.order_lines
      set quantity = item.quantity,
          unit_price = price,
          original_unit_price = coalesce(old_row.original_unit_price, old_row.unit_price),
          price_edited = price <> coalesce(old_row.original_unit_price, old_row.unit_price)
      where id = old_row.id;
    end if;
  end loop;

  for old_row in select l.*, s.fragrance from public.order_lines l join public.products s on s.id = l.product_id
    where l.order_id = o.id and l.product_id <> all (kept)
  loop
    insert into public.order_line_changes (
      order_id, change, product_id, label, old_quantity, old_price, free, changed_by, changed_by_name, changed_by_role
    ) values (o.id, 'removed', old_row.product_id, old_row.fragrance, old_row.quantity, old_row.unit_price, old_row.unit_price = 0, auth.uid(), who, who_role);
    removed := removed + 1;
    changes := changes + 1;
  end loop;
  delete from public.order_lines where order_id = o.id and product_id <> all (kept);

  for mix in select * from jsonb_to_recordset(p_mix) as x(collection_name text, quantity integer) loop
    if mix.collection_name is null or char_length(trim(mix.collection_name)) not between 1 and 80
      or mix.quantity is null or mix.quantity < 1 or mix.quantity > 100000 then
      raise exception 'Invalid mix quantity';
    end if;
    if (select count(*) from public.product_collections where name = trim(mix.collection_name)) <> 1 then
      raise exception 'Collection unavailable';
    end if;
    select case when o.kind = 'replenishment' then distributor_price else retailer_price end
      into catalog
    from public.product_collections
    where name = trim(mix.collection_name);
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_mix) elem
      where trim(elem->>'collection_name') = trim(mix.collection_name)
      limit 1
    ), catalog);
    label := 'Mix ' || trim(mix.collection_name);
    kept_mix := kept_mix || trim(mix.collection_name);
    select * into old_row from public.order_mix_lines where order_id = o.id and collection_name = trim(mix.collection_name);
    if not found then
      insert into public.order_mix_lines (
        order_id, collection_name, quantity, unit_price, added_by_role, added_by_name, added_at, original_unit_price, price_edited
      ) values (
        o.id, trim(mix.collection_name), mix.quantity, price, who_role, who, now(), catalog, price <> catalog
      );
      insert into public.order_line_changes (
        order_id, change, collection_name, label, new_quantity, new_price, free, changed_by, changed_by_name, changed_by_role
      ) values (o.id, 'added', trim(mix.collection_name), label, mix.quantity, price, price = 0, auth.uid(), who, who_role);
      added := added + 1;
      changes := changes + 1;
    else
      if old_row.quantity <> mix.quantity then
        insert into public.order_line_changes (
          order_id, change, collection_name, label, old_quantity, new_quantity, old_price, new_price, free, changed_by, changed_by_name, changed_by_role
        ) values (o.id, 'quantity_changed', trim(mix.collection_name), label, old_row.quantity, mix.quantity, old_row.unit_price, price, price = 0, auth.uid(), who, who_role);
        requantified := requantified + 1;
        changes := changes + 1;
      end if;
      if old_row.unit_price <> price then
        insert into public.order_line_changes (
          order_id, change, collection_name, label, old_quantity, new_quantity, old_price, new_price, free, changed_by, changed_by_name, changed_by_role
        ) values (o.id, 'price_changed', trim(mix.collection_name), label, mix.quantity, mix.quantity, old_row.unit_price, price, price = 0, auth.uid(), who, who_role);
        repriced := repriced + 1;
        changes := changes + 1;
      end if;
      update public.order_mix_lines
      set quantity = mix.quantity,
          unit_price = price,
          original_unit_price = coalesce(old_row.original_unit_price, old_row.unit_price),
          price_edited = price <> coalesce(old_row.original_unit_price, old_row.unit_price)
      where id = old_row.id;
    end if;
  end loop;

  for old_row in select * from public.order_mix_lines where order_id = o.id and collection_name <> all (kept_mix) loop
    insert into public.order_line_changes (
      order_id, change, collection_name, label, old_quantity, old_price, free, changed_by, changed_by_name, changed_by_role
    ) values (o.id, 'removed', old_row.collection_name, 'Mix ' || old_row.collection_name, old_row.quantity, old_row.unit_price, old_row.unit_price = 0, auth.uid(), who, who_role);
    removed := removed + 1;
    changes := changes + 1;
  end loop;
  delete from public.order_mix_lines where order_id = o.id and collection_name <> all (kept_mix);

  select coalesce((select sum(quantity * unit_price) from public.order_lines where order_id = o.id), 0)
       + coalesce((select sum(quantity * unit_price) from public.order_mix_lines where order_id = o.id), 0)
    into lines_total;
  old_discount := o.discount;
  if p_discount_given then
    new_discount := round(coalesce(p_discount, 0), 2);
    if new_discount < 0 or new_discount > 9999999999.99 then
      raise exception 'Invalid discount';
    end if;
    if new_discount > lines_total then
      raise exception 'The discount cannot be more than the order total';
    end if;
  else
    new_discount := least(old_discount, lines_total);
  end if;
  if new_discount <> old_discount then
    insert into public.order_line_changes (
      order_id, change, label, old_price, new_price, changed_by, changed_by_name, changed_by_role
    ) values (o.id, 'discount_changed', 'Discount', old_discount, new_discount, auth.uid(), who, who_role);
    changes := changes + 1;
  end if;

  if added > 0 then parts := parts || (added || case when added = 1 then ' item added' else ' items added' end); end if;
  if removed > 0 then parts := parts || (removed || case when removed = 1 then ' item removed' else ' items removed' end); end if;
  if requantified > 0 then parts := parts || ('quantity changed on ' || requantified || case when requantified = 1 then ' line' else ' lines' end); end if;
  if repriced > 0 then parts := parts || ('price changed on ' || repriced || case when repriced = 1 then ' line' else ' lines' end); end if;
  if new_discount <> old_discount then parts := parts || ('discount ' || to_char(old_discount, 'FM999999990.00') || ' to ' || to_char(new_discount, 'FM999999990.00')); end if;
  summary := nullif(array_to_string(parts, ', '), '');
  if summary is not null then summary := upper(left(summary, 1)) || substr(summary, 2); end if;

  if p_mode = 'adjust' then
    if changes = 0 then
      return jsonb_build_object('id', o.id, 'status', o.status, 'was', o.status, 'changed', false, 'changes', 0);
    end if;
    update public.orders
    set discount = new_discount, edited_at = now(), edit_count = edit_count + 1
    where id = o.id;
    insert into public.order_status_history (order_id, event, from_status, to_status, changed_by, changed_by_name, changed_by_role, note)
    values (o.id, 'adjusted', o.status, o.status, auth.uid(), who, who_role, left(summary, 280));
    return jsonb_build_object('id', o.id, 'status', o.status, 'was', o.status, 'changed', true, 'changes', changes);
  end if;

  if p_note is not null then
    clean_note := nullif(trim(p_note), '');
    if clean_note is not null and char_length(clean_note) > 280 then
      raise exception 'The note is too long';
    end if;
  end if;
  loc := private.clean_order_location(p_location);

  was := o.status;
  update public.orders
  set distributor_id = d,
      status = 'pending',
      discount = new_discount,
      edited_at = now(),
      edit_count = edit_count + 1,
      delivery_address = case when p_address is null then delivery_address else nullif(trim(p_address), '') end,
      field_note = case when p_note is null then field_note else clean_note end,
      delivery_lat = case when loc is null then delivery_lat else (loc ->> 'lat')::numeric end,
      delivery_lng = case when loc is null then delivery_lng else (loc ->> 'lng')::numeric end,
      delivery_accuracy_m = case when loc is null then delivery_accuracy_m else (loc ->> 'accuracy_m')::numeric end,
      delivery_located_at = case when loc is null then delivery_located_at else (loc ->> 'at')::timestamptz end
  where id = o.id;
  perform private.stamp_order(
    o.id, 'edited', was, 'pending',
    left(
      case when was = 'pending' then 'Items changed before the distributor accepted'
           else 'Items changed after ' || case when was = 'approved' then 'acceptance' else 'decline' end || '. The distributor must accept again' end
      || coalesce('. ' || summary, ''),
      280
    )
  );
  return jsonb_build_object('id', o.id, 'status', 'pending', 'was', was, 'changed', true, 'changes', changes);
end
$fn$;

create or replace function private.edit_order(
  p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text, p_location jsonb
) returns jsonb
language sql
security definer
set search_path = ''
as $fn$
  select private.amend_order('edit', p_order, p_distributor, p_lines, p_mix, p_address, p_note, p_location, null, false)
$fn$;

create or replace function private.adjust_order(
  p_order uuid, p_lines jsonb, p_mix jsonb, p_discount numeric, p_note text
) returns jsonb
language sql
security definer
set search_path = ''
as $fn$
  select private.amend_order('adjust', p_order, null, p_lines, p_mix, null, p_note, null, p_discount, true)
$fn$;

revoke all on function
  private.order_catalogue(uuid),
  private.amend_order(text, uuid, uuid, jsonb, jsonb, text, text, jsonb, numeric, boolean),
  private.edit_order(uuid, uuid, jsonb, jsonb, text, text, jsonb),
  private.adjust_order(uuid, jsonb, jsonb, numeric, text)
from public, anon;
grant execute on function
  private.order_catalogue(uuid),
  private.amend_order(text, uuid, uuid, jsonb, jsonb, text, text, jsonb, numeric, boolean),
  private.edit_order(uuid, uuid, jsonb, jsonb, text, text, jsonb),
  private.adjust_order(uuid, jsonb, jsonb, numeric, text)
to authenticated;

create or replace function public.amend_order(
  p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb default '[]'::jsonb,
  p_address text default null, p_note text default null, p_location jsonb default null, p_discount numeric default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.amend_order('edit', p_order, p_distributor, p_lines, p_mix, p_address, p_note, p_location, p_discount, true)
$$;
create or replace function public.adjust_order(
  p_order uuid, p_lines jsonb, p_mix jsonb default '[]'::jsonb, p_discount numeric default 0, p_note text default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.adjust_order(p_order, p_lines, p_mix, p_discount, p_note)
$$;
create or replace function public.order_catalogue(p_order uuid)
returns table (id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)
language sql stable security invoker set search_path = '' as $$
  select * from private.order_catalogue(p_order)
$$;

revoke all on function
  public.amend_order(uuid, uuid, jsonb, jsonb, text, text, jsonb, numeric),
  public.adjust_order(uuid, jsonb, jsonb, numeric, text),
  public.order_catalogue(uuid)
from public, anon;
grant execute on function
  public.amend_order(uuid, uuid, jsonb, jsonb, text, text, jsonb, numeric),
  public.adjust_order(uuid, jsonb, jsonb, numeric, text),
  public.order_catalogue(uuid)
to authenticated;

-- The day sheet carries the discount and the audit marks per line (extra keys; older apps ignore them).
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
          'discount', o.discount,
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
              'unit_price', l.unit_price,
              'original_unit_price', l.original_unit_price,
              'price_edited', l.price_edited,
              'added_by_role', l.added_by_role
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
              'unit_price', m.unit_price,
              'original_unit_price', m.original_unit_price,
              'price_edited', m.price_edited,
              'added_by_role', m.added_by_role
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
