-- Order lifecycle, salesman edit/cancel, distributor actions and the distributor stock ledger.
--
-- Status values stay as stored: pending = Placed, approved = Accepted, declined, delivered, cancelled.
-- Rules enforced here (the app only mirrors them):
--   accept / decline  distributor of the order (or admin). Decline needs a reason and only works on a Placed order.
--   cancel            order creator (salesman), the distributor of the order, or admin. Never after Delivered.
--   deliver           distributor of the order (or admin), from Placed or Accepted. Deducts stock once.
--   edit              order creator (or admin) until Delivered. Editing an Accepted or Declined order puts it
--                     back to Placed so the distributor must accept the changed order again.
--   reverse           admin only, Delivered -> Accepted. Puts the stock back once.
-- Every change is written to order_status_history with who, when and why.

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%pending%'
  loop
    execute format('alter table public.orders drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_status_check
  check (status in ('pending', 'approved', 'partially_delivered', 'delivered', 'cancelled', 'declined'));

alter table public.orders
  add column if not exists status_changed_at timestamptz,
  add column if not exists status_changed_by uuid references auth.users (id),
  add column if not exists status_changed_by_name text,
  add column if not exists status_note text,
  add column if not exists edited_at timestamptz,
  add column if not exists edit_count integer not null default 0,
  add column if not exists delivered_at timestamptz,
  add column if not exists delivery_count integer not null default 0;

alter table public.orders drop constraint if exists orders_status_note_len;
alter table public.orders add constraint orders_status_note_len
  check (status_note is null or char_length(status_note) <= 280);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  event text not null check (event in ('placed', 'accepted', 'declined', 'cancelled', 'delivered', 'edited', 'delivery_reversed')),
  from_status text,
  to_status text not null,
  changed_by uuid,
  changed_by_name text,
  changed_by_role text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists order_status_history_order_idx on public.order_status_history (order_id, created_at);

alter table public.order_status_history enable row level security;
revoke all on public.order_status_history from public, anon, authenticated;
grant select on public.order_status_history to authenticated;
drop policy if exists history_read on public.order_status_history;
create policy history_read on public.order_status_history
for select to authenticated
using (exists (select 1 from public.orders o where o.id = order_status_history.order_id));

create or replace function private.actor_label(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    (select e.name from public.profiles p join public.employees e on e.id = p.employee_id where p.user_id = p_user),
    (select coalesce(d.business_name, d.name) from public.profiles p join public.distributors d on d.id = p.distributor_id where p.user_id = p_user),
    (select r.name from public.profiles p join public.retailers r on r.id = p.retailer_id where p.user_id = p_user),
    case when exists (select 1 from public.profiles where user_id = p_user and role = 'admin') then 'Administrator' end,
    'Unknown'
  )
$fn$;

create or replace function private.stamp_order(p_order uuid, p_event text, p_from text, p_to text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  who text := private.actor_label(auth.uid());
  who_role text;
begin
  select role into who_role from public.profiles where user_id = auth.uid();
  insert into public.order_status_history (order_id, event, from_status, to_status, changed_by, changed_by_name, changed_by_role, note)
  values (p_order, p_event, p_from, p_to, auth.uid(), who, who_role, p_note);
  update public.orders
  set status_changed_at = now(),
      status_changed_by = auth.uid(),
      status_changed_by_name = who,
      status_note = case when p_event in ('declined', 'cancelled', 'delivery_reversed') then p_note else null end
  where id = p_order;
end
$fn$;

revoke all on function private.actor_label(uuid), private.stamp_order(uuid, text, text, text, text) from public, anon, authenticated;

-- Stock ledger: quantities are in the same base unit as order lines (a dozen is 12).
alter table public.stock_movements alter column product_id drop not null;
alter table public.stock_movements
  add column if not exists collection_name text,
  add column if not exists order_id uuid references public.orders (id),
  add column if not exists created_by uuid,
  add column if not exists note text;
alter table public.stock_movements drop constraint if exists stock_movements_target_chk;
alter table public.stock_movements add constraint stock_movements_target_chk
  check (num_nonnulls(product_id, collection_name) = 1);
create index if not exists stock_movements_distributor_idx on public.stock_movements (distributor_id, product_id);

create table if not exists public.stock_levels (
  distributor_id uuid not null references public.distributors (id),
  product_id uuid not null references public.products (id),
  reorder_level integer not null check (reorder_level >= 0),
  updated_at timestamptz not null default now(),
  primary key (distributor_id, product_id)
);

create or replace function private.stock_owner(d uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.active
      and (p.role = 'admin' or (p.role = 'distributor' and p.distributor_id = d))
  )
$fn$;
revoke all on function private.stock_owner(uuid) from public, anon;
grant execute on function private.stock_owner(uuid) to authenticated;

alter table public.stock_levels enable row level security;
revoke all on public.stock_levels from public, anon, authenticated;
grant select on public.stock_levels to authenticated;
drop policy if exists stock_levels_read on public.stock_levels;
create policy stock_levels_read on public.stock_levels for select to authenticated using (private.stock_owner(distributor_id));

revoke all on public.stock_movements from public, anon, authenticated;
grant select on public.stock_movements to authenticated;
drop policy if exists stock_movements_read on public.stock_movements;
create policy stock_movements_read on public.stock_movements for select to authenticated using (private.stock_owner(distributor_id));

-- Stock by distributor and SKU. Rows are limited to the signed-in distributor (or every distributor for an admin).
create or replace view public.stock_by_distributor_sku as
with keys as (
  select distributor_id, product_id from public.stock_movements where product_id is not null
  union
  select distributor_id, product_id from public.stock_levels
),
totals as (
  select
    distributor_id,
    product_id,
    coalesce(sum(delta) filter (where reason = 'opening'), 0) as opening,
    coalesce(sum(delta) filter (where reason = 'received'), 0) as received,
    coalesce(sum(delta) filter (where reason in ('adjustment', 'count')), 0) as adjusted,
    coalesce(-sum(delta) filter (where reason in ('delivered', 'delivery_reversed')), 0) as delivered_out,
    coalesce(sum(delta), 0) as current_stock
  from public.stock_movements
  where product_id is not null
  group by distributor_id, product_id
)
select
  k.distributor_id,
  coalesce(d.business_name, d.name) as distributor,
  k.product_id,
  p.sku,
  c.name as collection,
  p.fragrance,
  coalesce(t.opening, 0)::integer as opening,
  coalesce(t.received, 0)::integer as received,
  coalesce(t.adjusted, 0)::integer as adjusted,
  coalesce(t.delivered_out, 0)::integer as delivered_out,
  coalesce(t.current_stock, 0)::integer as current_stock,
  coalesce(l.reorder_level, 0) as reorder_level,
  coalesce(t.current_stock, 0) <= coalesce(l.reorder_level, 0) as needs_restock,
  greatest(coalesce(l.reorder_level, 0) - coalesce(t.current_stock, 0), 0)::integer as shortfall
from keys k
join public.distributors d on d.id = k.distributor_id
join public.products p on p.id = k.product_id
join public.product_collections c on c.id = p.collection_id
left join totals t on t.distributor_id = k.distributor_id and t.product_id = k.product_id
left join public.stock_levels l on l.distributor_id = k.distributor_id and l.product_id = k.product_id
where private.stock_owner(k.distributor_id);

-- One row per SKU across distributors: what to reorder from the contract manufacturer later.
create or replace view public.stock_restock_summary as
select
  product_id,
  sku,
  collection,
  fragrance,
  sum(current_stock)::integer as total_stock,
  sum(reorder_level)::integer as total_reorder_level,
  count(*) filter (where needs_restock)::integer as distributors_low,
  sum(shortfall)::integer as total_shortfall
from public.stock_by_distributor_sku
group by product_id, sku, collection, fragrance;

revoke all on public.stock_by_distributor_sku, public.stock_restock_summary from public, anon, authenticated;
grant select on public.stock_by_distributor_sku, public.stock_restock_summary to authenticated;

create or replace function private.change_order_status(p_order uuid, p_action text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
  is_admin boolean;
  is_dist boolean;
  is_creator boolean;
  reason text;
  target text;
  evt text;
  n integer;
  line record;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  if p_action is null or p_action not in ('accept', 'decline', 'cancel', 'deliver', 'reverse') then
    raise exception 'Unknown action';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found';
  end if;
  is_admin := u.role = 'admin';
  is_dist := u.role = 'distributor' and o.distributor_id is not null and u.distributor_id = o.distributor_id;
  is_creator := o.created_by = auth.uid()
    or (u.role = 'salesman' and o.employee_id is not null and o.employee_id = u.employee_id);
  if not (is_admin or is_dist or is_creator) then
    raise exception 'Order not found';
  end if;
  reason := nullif(trim(coalesce(p_reason, '')), '');
  if reason is not null and char_length(reason) > 280 then
    raise exception 'The reason is too long';
  end if;

  if p_action = 'accept' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can accept an order'; end if;
    if o.status = 'approved' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status <> 'pending' then raise exception 'Only a placed order can be accepted'; end if;
    target := 'approved'; evt := 'accepted';
  elsif p_action = 'decline' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can decline an order'; end if;
    if o.status = 'declined' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status <> 'pending' then raise exception 'Only a placed order can be declined. Cancel an accepted order instead'; end if;
    if reason is null then raise exception 'Give a reason for declining this order'; end if;
    target := 'declined'; evt := 'declined';
  elsif p_action = 'cancel' then
    if o.status = 'cancelled' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status = 'delivered' then raise exception 'A delivered order cannot be cancelled'; end if;
    if o.status not in ('pending', 'approved', 'declined') then raise exception 'This order cannot be cancelled'; end if;
    target := 'cancelled'; evt := 'cancelled';
  elsif p_action = 'deliver' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can mark an order delivered'; end if;
    if o.status = 'delivered' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status not in ('pending', 'approved') then raise exception 'Only a placed or accepted order can be delivered'; end if;
    if o.distributor_id is null then raise exception 'This order has no distributor'; end if;
    target := 'delivered'; evt := 'delivered';
  else
    if not is_admin then raise exception 'Only an administrator can reverse a delivery'; end if;
    if o.status <> 'delivered' then raise exception 'Only a delivered order can be reversed'; end if;
    if reason is null then raise exception 'Give a reason for reversing this delivery'; end if;
    target := 'approved'; evt := 'delivery_reversed';
  end if;

  if p_action = 'deliver' then
    n := o.delivery_count + 1;
    for line in select id, product_id, quantity from public.order_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, order_id, created_by)
      values (o.distributor_id, line.product_id, -line.quantity, 'delivered',
              format('order:%s:line:%s:out:%s', o.id, line.id, n), o.id, auth.uid())
      on conflict (source_key) do nothing;
    end loop;
    for line in select id, collection_name, quantity from public.order_mix_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, collection_name, delta, reason, source_key, order_id, created_by)
      values (o.distributor_id, line.collection_name, -line.quantity, 'delivered',
              format('order:%s:mix:%s:out:%s', o.id, line.id, n), o.id, auth.uid())
      on conflict (source_key) do nothing;
    end loop;
    update public.order_lines set delivered_quantity = quantity where order_id = o.id;
    update public.orders set status = target, delivery_count = n, delivered_at = now() where id = o.id;
  elsif p_action = 'reverse' then
    n := o.delivery_count;
    for line in select id, product_id, quantity from public.order_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, order_id, created_by, note)
      values (o.distributor_id, line.product_id, line.quantity, 'delivery_reversed',
              format('order:%s:line:%s:back:%s', o.id, line.id, n), o.id, auth.uid(), reason)
      on conflict (source_key) do nothing;
    end loop;
    for line in select id, collection_name, quantity from public.order_mix_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, collection_name, delta, reason, source_key, order_id, created_by, note)
      values (o.distributor_id, line.collection_name, line.quantity, 'delivery_reversed',
              format('order:%s:mix:%s:back:%s', o.id, line.id, n), o.id, auth.uid(), reason)
      on conflict (source_key) do nothing;
    end loop;
    update public.order_lines set delivered_quantity = 0 where order_id = o.id;
    update public.orders set status = target, delivered_at = null where id = o.id;
  else
    update public.orders set status = target where id = o.id;
  end if;

  perform private.stamp_order(o.id, evt, o.status, target, reason);
  return jsonb_build_object('id', o.id, 'status', target, 'changed', true);
end
$fn$;

create or replace function private.edit_order(
  p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text, p_location jsonb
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
  price numeric;
  n integer;
  loc jsonb;
  clean_note text;
  was text;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if not (
    u.role = 'admin'
    or o.created_by = auth.uid()
    or (u.role = 'salesman' and o.employee_id is not null and o.employee_id = u.employee_id)
  ) then
    raise exception 'Only the person who placed this order can change it';
  end if;
  if o.status = 'delivered' then raise exception 'A delivered order cannot be edited'; end if;
  if o.status = 'cancelled' then raise exception 'A cancelled order cannot be edited'; end if;
  if o.status not in ('pending', 'approved', 'declined') then raise exception 'This order cannot be edited'; end if;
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

  delete from public.order_lines where order_id = o.id;
  delete from public.order_mix_lines where order_id = o.id;
  for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid, quantity integer) loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 100000 then
      raise exception 'Invalid quantity';
    end if;
    select case when o.kind = 'replenishment' then c.distributor_price else c.retailer_price end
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
    values (o.id, item.product_id, item.quantity, price);
  end loop;
  for mix in select * from jsonb_to_recordset(p_mix) as x(collection_name text, quantity integer) loop
    if mix.collection_name is null or char_length(trim(mix.collection_name)) not between 1 and 80
      or mix.quantity is null or mix.quantity < 1 or mix.quantity > 100000 then
      raise exception 'Invalid mix quantity';
    end if;
    if (select count(*) from public.product_collections where name = trim(mix.collection_name)) <> 1 then
      raise exception 'Collection unavailable';
    end if;
    select case when o.kind = 'replenishment' then distributor_price else retailer_price end
      into price
    from public.product_collections
    where name = trim(mix.collection_name);
    price := private.order_line_price((
      select elem from jsonb_array_elements(p_mix) elem
      where trim(elem->>'collection_name') = trim(mix.collection_name)
      limit 1
    ), price);
    insert into public.order_mix_lines (order_id, collection_name, quantity, unit_price)
    values (o.id, trim(mix.collection_name), mix.quantity, price);
  end loop;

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
    case when was = 'pending' then 'Items changed before the distributor accepted'
         else 'Items changed after ' || case when was = 'approved' then 'acceptance' else 'decline' end || '. The distributor must accept again' end
  );
  return jsonb_build_object('id', o.id, 'status', 'pending', 'was', was);
end
$fn$;

create or replace function private.record_stock(
  p_request uuid, p_distributor uuid, p_product uuid, p_quantity integer, p_unit text, p_kind text, p_note text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  qty integer;
  current_qty integer;
  delta integer;
  clean_note text := nullif(trim(coalesce(p_note, '')), '');
  existing uuid;
  new_id uuid;
begin
  if auth.uid() is null or p_request is null or p_distributor is null or p_product is null or p_quantity is null then
    raise exception 'Invalid stock entry';
  end if;
  if not private.stock_owner(p_distributor) then
    raise exception 'Not permitted';
  end if;
  if p_unit is null or p_unit not in ('box', 'dozen') then
    raise exception 'Choose box or dozen';
  end if;
  if p_kind is null or p_kind not in ('opening', 'received', 'adjustment', 'count') then
    raise exception 'Unknown stock entry type';
  end if;
  if clean_note is not null and char_length(clean_note) > 280 then
    raise exception 'The note is too long';
  end if;
  if abs(p_quantity) > 100000 then
    raise exception 'Invalid quantity';
  end if;
  if not exists (select 1 from public.distributors where id = p_distributor and active) then
    raise exception 'Distributor unavailable';
  end if;
  if not exists (select 1 from public.products where id = p_product and active) then
    raise exception 'Product unavailable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 1));
  select id into existing from public.stock_movements where source_key = 'req:' || p_request::text;
  if found then
    return existing;
  end if;
  qty := p_quantity * case when p_unit = 'dozen' then 12 else 1 end;
  if p_kind in ('opening', 'received') then
    if qty <= 0 then raise exception 'Enter a quantity above zero'; end if;
    delta := qty;
  elsif p_kind = 'adjustment' then
    if qty = 0 then raise exception 'Enter a quantity other than zero'; end if;
    delta := qty;
  else
    if qty < 0 then raise exception 'A stock count cannot be negative'; end if;
    select coalesce(sum(m.delta), 0) into current_qty
    from public.stock_movements m
    where m.distributor_id = p_distributor and m.product_id = p_product;
    delta := qty - current_qty;
    if delta = 0 then
      return null;
    end if;
  end if;
  insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, created_by, note)
  values (p_distributor, p_product, delta, p_kind, 'req:' || p_request::text, auth.uid(), clean_note)
  returning id into new_id;
  return new_id;
end
$fn$;

create or replace function private.set_reorder_level(p_distributor uuid, p_product uuid, p_level integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null or p_distributor is null or p_product is null or p_level is null or p_level < 0 or p_level > 100000 then
    raise exception 'Invalid reorder level';
  end if;
  if not private.stock_owner(p_distributor) then
    raise exception 'Not permitted';
  end if;
  if not exists (select 1 from public.products where id = p_product) then
    raise exception 'Product unavailable';
  end if;
  insert into public.stock_levels (distributor_id, product_id, reorder_level)
  values (p_distributor, p_product, p_level)
  on conflict (distributor_id, product_id) do update set reorder_level = excluded.reorder_level, updated_at = now();
  return p_level;
end
$fn$;

create or replace function private.distributor_stock(p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  d uuid;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  if u.role = 'distributor' then
    d := u.distributor_id;
  elsif u.role = 'admin' then
    d := p_distributor;
  else
    raise exception 'Not permitted';
  end if;
  if d is null then
    raise exception 'Choose a distributor';
  end if;
  return jsonb_build_object(
    'distributor_id', d,
    'skus', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', s.product_id, 'sku', s.sku, 'collection', s.collection, 'fragrance', s.fragrance,
        'opening', s.opening, 'received', s.received, 'adjusted', s.adjusted, 'delivered_out', s.delivered_out,
        'current', s.current_stock, 'reorder_level', s.reorder_level, 'needs_restock', s.needs_restock,
        'shortfall', s.shortfall
      ) order by s.needs_restock desc, s.collection, s.fragrance)
      from public.stock_by_distributor_sku s
      where s.distributor_id = d
    ), '[]'::jsonb),
    'mix_out', coalesce((
      select jsonb_agg(jsonb_build_object('collection', x.collection_name, 'units', x.units) order by x.collection_name)
      from (
        select m.collection_name, -sum(m.delta) as units
        from public.stock_movements m
        where m.distributor_id = d and m.collection_name is not null
        group by m.collection_name
        having sum(m.delta) <> 0
      ) x
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'at', r.created_at, 'delta', r.delta, 'reason', r.reason, 'note', r.note,
        'sku', r.sku, 'fragrance', r.fragrance, 'collection', r.collection
      ) order by r.created_at desc)
      from (
        select m.id, m.created_at, m.delta, m.reason, m.note, p.sku, p.fragrance,
               coalesce(c.name, m.collection_name) as collection
        from public.stock_movements m
        left join public.products p on p.id = m.product_id
        left join public.product_collections c on c.id = p.collection_id
        where m.distributor_id = d
        order by m.created_at desc
        limit 30
      ) r
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function
  private.change_order_status(uuid, text, text),
  private.edit_order(uuid, uuid, jsonb, jsonb, text, text, jsonb),
  private.record_stock(uuid, uuid, uuid, integer, text, text, text),
  private.set_reorder_level(uuid, uuid, integer),
  private.distributor_stock(uuid)
from public, anon;
grant execute on function
  private.change_order_status(uuid, text, text),
  private.edit_order(uuid, uuid, jsonb, jsonb, text, text, jsonb),
  private.record_stock(uuid, uuid, uuid, integer, text, text, text),
  private.set_reorder_level(uuid, uuid, integer),
  private.distributor_stock(uuid)
to authenticated;

create or replace function public.change_order_status(p_order uuid, p_action text, p_reason text default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.change_order_status(p_order, p_action, p_reason)
$$;
create or replace function public.edit_order(
  p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb default '[]'::jsonb,
  p_address text default null, p_note text default null, p_location jsonb default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.edit_order(p_order, p_distributor, p_lines, p_mix, p_address, p_note, p_location)
$$;
create or replace function public.record_stock(
  p_request uuid, p_distributor uuid, p_product uuid, p_quantity integer, p_unit text, p_kind text, p_note text default null
) returns uuid language sql security invoker set search_path = '' as $$
  select private.record_stock(p_request, p_distributor, p_product, p_quantity, p_unit, p_kind, p_note)
$$;
create or replace function public.set_reorder_level(p_distributor uuid, p_product uuid, p_level integer)
returns integer language sql security invoker set search_path = '' as $$
  select private.set_reorder_level(p_distributor, p_product, p_level)
$$;
create or replace function public.distributor_stock(p_distributor uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.distributor_stock(p_distributor)
$$;

revoke all on function
  public.change_order_status(uuid, text, text),
  public.edit_order(uuid, uuid, jsonb, jsonb, text, text, jsonb),
  public.record_stock(uuid, uuid, uuid, integer, text, text, text),
  public.set_reorder_level(uuid, uuid, integer),
  public.distributor_stock(uuid)
from public, anon;
grant execute on function
  public.change_order_status(uuid, text, text),
  public.edit_order(uuid, uuid, jsonb, jsonb, text, text, jsonb),
  public.record_stock(uuid, uuid, uuid, integer, text, text, text),
  public.set_reorder_level(uuid, uuid, integer),
  public.distributor_stock(uuid)
to authenticated;

-- Booking now also writes the first history row, and lets a salesman or admin send one order to a
-- different assigned distributor than the shop's usual one (the shop keeps its usual distributor).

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
      elsif u.role not in ('salesman', 'admin') and not exists (select 1 from public.retailers where id = r and distributor_id = d) then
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
      elsif u.role not in ('salesman', 'admin') and not exists (select 1 from public.retailers where id = r and distributor_id = d) then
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

drop function if exists public.day_sheet(date);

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
          'status_note', o.status_note,
          'status_changed_at', coalesce(o.status_changed_at, o.created_at),
          'status_changed_by', o.status_changed_by_name,
          'edited_at', o.edited_at,
          'delivered_at', o.delivered_at,
      'created_at', o.created_at,
      'shop', coalesce(nullif(trim(r.name), ''), case when o.kind = 'replenishment' then 'Stock order' else 'Shop' end),
      'distributor', coalesce(d.business_name, d.name),
          'distributor_phone', d.phone,
      'distributor_id', o.distributor_id,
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


revoke all on function public.day_sheet(date, text) from public, anon;
grant execute on function public.day_sheet(date, text) to authenticated;
notify pgrst, 'reload schema';
