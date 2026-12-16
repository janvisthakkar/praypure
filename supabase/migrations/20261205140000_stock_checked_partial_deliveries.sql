-- 0.1.21 Phase 4: Server-side stock-gated delivery + atomic partial deliveries + per-batch undo.
-- Additive changes only; 0.1.19 / 0.1.20 field phones keep working and gain server-side stock protection.

-- ============================================================
-- 1. Schema extensions for per-line & batch delivery tracking
-- ============================================================
alter table public.order_mix_lines
  add column if not exists delivered_quantity integer not null default 0;

alter table public.order_mix_lines drop constraint if exists order_mix_lines_delivered_qty_chk;
alter table public.order_mix_lines add constraint order_mix_lines_delivered_qty_chk
  check (delivered_quantity >= 0 and delivered_quantity <= quantity);

-- Backfill already-delivered legacy orders so order_mix_lines.delivered_quantity matches order_lines.
update public.order_mix_lines m
set delivered_quantity = m.quantity
from public.orders o
where o.id = m.order_id and o.status = 'delivered' and m.delivered_quantity = 0;

-- Allow 'partially_delivered' in order_status_history and 'delivered'/'delivery_reversed' in order_line_changes.
alter table public.order_status_history
  drop constraint if exists order_status_history_event_check;

alter table public.order_status_history
  add constraint order_status_history_event_check
  check (event in (
    'placed', 'accepted', 'declined', 'cancelled',
    'partially_delivered', 'delivered', 'edited',
    'delivery_reversed', 'adjusted', 'reopened'
  ));

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.order_line_changes'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%discount_changed%'
  loop
    execute format('alter table public.order_line_changes drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.order_line_changes
  add constraint order_line_changes_change_check
  check (change in (
    'added', 'removed', 'quantity_changed', 'price_changed',
    'discount_changed', 'delivered', 'delivery_reversed'
  ));

create table if not exists public.order_deliveries (
  id uuid primary key default gen_random_uuid(),
  request_key text unique,
  order_id uuid not null references public.orders (id) on delete cascade,
  distributor_id uuid not null references public.distributors (id),
  batch_no integer not null check (batch_no >= 1),
  note text,
  delivered_by uuid references auth.users (id),
  delivered_by_name text not null,
  delivered_by_role text,
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references auth.users (id),
  reversed_by_name text,
  reverse_reason text
);

create index if not exists order_deliveries_order_idx
  on public.order_deliveries (order_id, batch_no desc);

create table if not exists public.order_delivery_items (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.order_deliveries (id) on delete cascade,
  order_line_id uuid references public.order_lines (id) on delete set null,
  order_mix_line_id uuid references public.order_mix_lines (id) on delete set null,
  product_id uuid references public.products (id),
  collection_name text,
  label text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  check (num_nonnulls(product_id, collection_name) = 1)
);

create index if not exists order_delivery_items_delivery_idx
  on public.order_delivery_items (delivery_id);

alter table public.order_deliveries enable row level security;
alter table public.order_delivery_items enable row level security;
revoke all on public.order_deliveries, public.order_delivery_items from public, anon, authenticated;
grant select on public.order_deliveries, public.order_delivery_items to authenticated;

drop policy if exists order_deliveries_read on public.order_deliveries;
create policy order_deliveries_read on public.order_deliveries
for select to authenticated
using (exists (select 1 from public.orders o where o.id = order_deliveries.order_id));

drop policy if exists order_delivery_items_read on public.order_delivery_items;
create policy order_delivery_items_read on public.order_delivery_items
for select to authenticated
using (exists (
  select 1 from public.order_deliveries d
  join public.orders o on o.id = d.order_id
  where d.id = order_delivery_items.delivery_id
));

-- ============================================================
-- 2. Stock-check helpers (SKU + collection on-hand)
-- ============================================================
create or replace function private.distributor_sku_on_hand(p_distributor uuid, p_product uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(m.delta), 0)::integer
  from public.stock_movements m
  where m.distributor_id = p_distributor
    and m.product_id = p_product
$$;

create or replace function private.distributor_collection_on_hand(p_distributor uuid, p_collection text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    coalesce((
      select sum(m.delta)
      from public.stock_movements m
      join public.products pr on pr.id = m.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      where m.distributor_id = p_distributor
        and lower(btrim(pc.name)) = lower(btrim(p_collection))
    ), 0)
    + coalesce((
      select sum(m.delta)
      from public.stock_movements m
      where m.distributor_id = p_distributor
        and m.product_id is null
        and lower(btrim(coalesce(m.collection_name, ''))) = lower(btrim(p_collection))
    ), 0)
  )::integer
$$;

revoke all on function private.distributor_sku_on_hand(uuid, uuid), private.distributor_collection_on_hand(uuid, text) from public, anon, authenticated;

-- ============================================================
-- 3. Core atomic stock-checked delivery engine
-- ============================================================
create or replace function public.deliver_order_lines(
  p_request uuid,
  p_order uuid,
  p_lines jsonb default '[]'::jsonb,
  p_mix jsonb default '[]'::jsonb,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
  is_admin boolean;
  is_dist boolean;
  req_key text;
  existing_del public.order_deliveries%rowtype;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  who text;
  batch_no integer;
  del_id uuid;
  sku_items jsonb := '[]'::jsonb;
  mix_items jsonb := '[]'::jsonb;
  elem jsonb;
  ol record;
  ml record;
  req_qty integer;
  rem_qty integer;
  on_hand integer;
  same_coll_sku_qty integer;
  avail_for_mix integer;
  shortages text[] := '{}'::text[];
  total_delivered_now integer := 0;
  total_remaining_after integer := 0;
  target text;
  evt text;
  lock_rec record;
  seen_lines uuid[] := '{}'::uuid[];
  seen_mix uuid[] := '{}'::uuid[];
begin
  if p_request is null then
    raise exception 'Delivery request id is required';
  end if;
  if p_order is null then
    raise exception 'Order not found';
  end if;
  if clean_note is not null and char_length(clean_note) > 280 then
    raise exception 'Note is too long';
  end if;

  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;

  req_key := 'req:' || p_request::text;
  perform pg_advisory_xact_lock(hashtextextended('deliver_req:' || req_key, 17));

  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found';
  end if;

  is_admin := u.role = 'admin';
  is_dist := u.role = 'distributor' and o.distributor_id is not null and u.distributor_id = o.distributor_id;
  if not (is_admin or is_dist) then
    raise exception 'Only the assigned distributor or an administrator can deliver this order';
  end if;

  -- Idempotency check (after authorization so unauthorized callers cannot probe request ids)
  select * into existing_del from public.order_deliveries where request_key = req_key;
  if found then
    if existing_del.order_id <> o.id then
      raise exception 'Delivery request already used for another order';
    end if;
    return jsonb_build_object(
      'id', o.id,
      'delivery_id', existing_del.id,
      'batch_no', existing_del.batch_no,
      'status', o.status,
      'changed', false
    );
  end if;

  if o.status = 'delivered' then
    return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false);
  end if;
  if o.status not in ('pending', 'approved', 'partially_delivered') then
    raise exception 'Only a placed, accepted, or partially delivered order can be delivered';
  end if;
  if o.distributor_id is null then
    raise exception 'This order has no distributor assigned';
  end if;

  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_mix, '[]'::jsonb)) <> 'array' then
    raise exception 'Invalid delivery selection';
  end if;

  -- 1. Validate requested SKU lines
  for elem in select value from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    if coalesce(elem ->> 'quantity', '') !~ '^\d+$' then
      raise exception 'Enter a valid delivery quantity';
    end if;
    req_qty := (elem ->> 'quantity')::integer;
    if req_qty <= 0 then
      continue;
    end if;

    if nullif(elem ->> 'order_line_id', '') is not null then
      select l.id, l.product_id, l.quantity, l.delivered_quantity, l.unit_price,
             pr.fragrance, pr.sku, pc.name as collection_name
      into ol
      from public.order_lines l
      join public.products pr on pr.id = l.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      where l.order_id = o.id and l.id = (elem ->> 'order_line_id')::uuid
      for update of l;
    elsif nullif(elem ->> 'product_id', '') is not null then
      select l.id, l.product_id, l.quantity, l.delivered_quantity, l.unit_price,
             pr.fragrance, pr.sku, pc.name as collection_name
      into ol
      from public.order_lines l
      join public.products pr on pr.id = l.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      where l.order_id = o.id and l.product_id = (elem ->> 'product_id')::uuid
      for update of l;
    else
      raise exception 'Each selected item needs a product or line id';
    end if;

    if not found then
      raise exception 'Selected item is not on this order';
    end if;
    if ol.id = any(seen_lines) then
      raise exception 'Duplicate item in delivery request';
    end if;
    seen_lines := array_append(seen_lines, ol.id);

    rem_qty := ol.quantity - ol.delivered_quantity;
    if rem_qty <= 0 then
      raise exception '% is already delivered', ol.fragrance;
    end if;
    if req_qty > rem_qty then
      raise exception 'Cannot deliver % of % (only % remaining)', req_qty, ol.fragrance, rem_qty;
    end if;

    sku_items := sku_items || jsonb_build_array(jsonb_build_object(
      'order_line_id', ol.id,
      'product_id', ol.product_id,
      'collection_name', ol.collection_name,
      'fragrance', ol.fragrance,
      'sku', ol.sku,
      'quantity', req_qty,
      'old_delivered', ol.delivered_quantity,
      'ordered_qty', ol.quantity,
      'unit_price', ol.unit_price
    ));
    total_delivered_now := total_delivered_now + req_qty;
  end loop;

  -- 2. Validate requested mix lines
  for elem in select value from jsonb_array_elements(coalesce(p_mix, '[]'::jsonb)) loop
    if coalesce(elem ->> 'quantity', '') !~ '^\d+$' then
      raise exception 'Enter a valid mix delivery quantity';
    end if;
    req_qty := (elem ->> 'quantity')::integer;
    if req_qty <= 0 then
      continue;
    end if;

    if nullif(elem ->> 'order_mix_line_id', '') is not null then
      select m.id, m.collection_name, m.quantity, m.delivered_quantity, m.unit_price
      into ml
      from public.order_mix_lines m
      where m.order_id = o.id and m.id = (elem ->> 'order_mix_line_id')::uuid
      for update of m;
    elsif nullif(btrim(coalesce(elem ->> 'collection_name', elem ->> 'collection', '')), '') is not null then
      select m.id, m.collection_name, m.quantity, m.delivered_quantity, m.unit_price
      into ml
      from public.order_mix_lines m
      where m.order_id = o.id
        and lower(btrim(m.collection_name)) = lower(btrim(coalesce(elem ->> 'collection_name', elem ->> 'collection')))
      for update of m;
    else
      raise exception 'Each selected mix item needs a collection name';
    end if;

    if not found then
      raise exception 'Selected mix item is not on this order';
    end if;
    if ml.id = any(seen_mix) then
      raise exception 'Duplicate mix item in delivery request';
    end if;
    seen_mix := array_append(seen_mix, ml.id);

    rem_qty := ml.quantity - ml.delivered_quantity;
    if rem_qty <= 0 then
      raise exception '% Mix is already delivered', ml.collection_name;
    end if;
    if req_qty > rem_qty then
      raise exception 'Cannot deliver % of % Mix (only % remaining)', req_qty, ml.collection_name, rem_qty;
    end if;

    mix_items := mix_items || jsonb_build_array(jsonb_build_object(
      'order_mix_line_id', ml.id,
      'collection_name', ml.collection_name,
      'quantity', req_qty,
      'old_delivered', ml.delivered_quantity,
      'ordered_qty', ml.quantity,
      'unit_price', ml.unit_price
    ));
    total_delivered_now := total_delivered_now + req_qty;
  end loop;

  if total_delivered_now <= 0 then
    raise exception 'Select at least one in-stock item to deliver';
  end if;

  -- 3. Deterministic advisory locks on (distributor_id, product_id) and (distributor_id, collection)
  --    to prevent concurrent deliveries from ever driving stock negative.
  for lock_rec in
    select distinct (x ->> 'product_id') as pid
    from jsonb_array_elements(sku_items) x
    order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('dist_stock:' || o.distributor_id::text || ':' || lock_rec.pid, 23));
  end loop;

  for lock_rec in
    select distinct lower(btrim(x ->> 'collection_name')) as cname
    from jsonb_array_elements(mix_items) x
    order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('dist_coll_stock:' || o.distributor_id::text || ':' || lock_rec.cname, 29));
  end loop;

  -- 4. Verify live on-hand stock for EVERY selected SKU and mix line (zero negative stock!)
  for elem in select value from jsonb_array_elements(sku_items) loop
    req_qty := (elem ->> 'quantity')::integer;
    on_hand := private.distributor_sku_on_hand(o.distributor_id, (elem ->> 'product_id')::uuid);
    if on_hand < req_qty then
      shortages := array_append(
        shortages,
        format('%s (need %s, on hand %s)', elem ->> 'fragrance', req_qty, greatest(on_hand, 0))
      );
    end if;
  end loop;

  for elem in select value from jsonb_array_elements(mix_items) loop
    req_qty := (elem ->> 'quantity')::integer;
    on_hand := private.distributor_collection_on_hand(o.distributor_id, elem ->> 'collection_name');
    select coalesce(sum((x ->> 'quantity')::integer), 0) into same_coll_sku_qty
    from jsonb_array_elements(sku_items) x
    where lower(btrim(x ->> 'collection_name')) = lower(btrim(elem ->> 'collection_name'));
    avail_for_mix := on_hand - same_coll_sku_qty;
    if avail_for_mix < req_qty then
      shortages := array_append(
        shortages,
        format('%s Mix (need %s, on hand %s)', elem ->> 'collection_name', req_qty, greatest(avail_for_mix, 0))
      );
    end if;
  end loop;

  if coalesce(array_length(shortages, 1), 0) > 0 then
    raise exception 'Cannot deliver — insufficient stock: %. Update stock in Stock > Current stock or place a stock order first.',
      array_to_string(shortages, '; ');
  end if;

  -- 5. Record delivery batch, deduct stock, update delivered_quantity, write line & status history
  who := private.actor_label(auth.uid());
  batch_no := coalesce(o.delivery_count, 0) + 1;

  insert into public.order_deliveries (
    request_key, order_id, distributor_id, batch_no, note,
    delivered_by, delivered_by_name, delivered_by_role
  ) values (
    req_key, o.id, o.distributor_id, batch_no, clean_note,
    auth.uid(), who, u.role
  ) returning id into del_id;

  for elem in select value from jsonb_array_elements(sku_items) loop
    req_qty := (elem ->> 'quantity')::integer;
    insert into public.order_delivery_items (
      delivery_id, order_line_id, product_id, label, quantity, unit_price
    ) values (
      del_id,
      (elem ->> 'order_line_id')::uuid,
      (elem ->> 'product_id')::uuid,
      elem ->> 'fragrance',
      req_qty,
      (elem ->> 'unit_price')::numeric
    );

    insert into public.stock_movements (
      distributor_id, product_id, delta, reason, source_key, order_id, created_by, note
    ) values (
      o.distributor_id,
      (elem ->> 'product_id')::uuid,
      -req_qty,
      'delivered',
      format('order:%s:del:%s:line:%s', o.id, del_id, elem ->> 'order_line_id'),
      o.id,
      auth.uid(),
      coalesce(clean_note, format('Delivery batch #%s', batch_no))
    ) on conflict (source_key) do nothing;

    update public.order_lines
    set delivered_quantity = delivered_quantity + req_qty
    where id = (elem ->> 'order_line_id')::uuid;

    insert into public.order_line_changes (
      order_id, change, product_id, label,
      old_quantity, new_quantity, new_price, free,
      changed_by, changed_by_name, changed_by_role
    ) values (
      o.id, 'delivered', (elem ->> 'product_id')::uuid, elem ->> 'fragrance',
      (elem ->> 'old_delivered')::integer,
      (elem ->> 'old_delivered')::integer + req_qty,
      (elem ->> 'unit_price')::numeric,
      ((elem ->> 'unit_price')::numeric = 0),
      auth.uid(), who, u.role
    );
  end loop;

  for elem in select value from jsonb_array_elements(mix_items) loop
    req_qty := (elem ->> 'quantity')::integer;
    insert into public.order_delivery_items (
      delivery_id, order_mix_line_id, collection_name, label, quantity, unit_price
    ) values (
      del_id,
      (elem ->> 'order_mix_line_id')::uuid,
      elem ->> 'collection_name',
      (elem ->> 'collection_name') || ' Mix',
      req_qty,
      (elem ->> 'unit_price')::numeric
    );

    insert into public.stock_movements (
      distributor_id, collection_name, delta, reason, source_key, order_id, created_by, note
    ) values (
      o.distributor_id,
      elem ->> 'collection_name',
      -req_qty,
      'delivered',
      format('order:%s:del:%s:mix:%s', o.id, del_id, elem ->> 'order_mix_line_id'),
      o.id,
      auth.uid(),
      coalesce(clean_note, format('Delivery batch #%s', batch_no))
    ) on conflict (source_key) do nothing;

    update public.order_mix_lines
    set delivered_quantity = delivered_quantity + req_qty
    where id = (elem ->> 'order_mix_line_id')::uuid;

    insert into public.order_line_changes (
      order_id, change, collection_name, label,
      old_quantity, new_quantity, new_price, free,
      changed_by, changed_by_name, changed_by_role
    ) values (
      o.id, 'delivered', elem ->> 'collection_name', (elem ->> 'collection_name') || ' Mix',
      (elem ->> 'old_delivered')::integer,
      (elem ->> 'old_delivered')::integer + req_qty,
      (elem ->> 'unit_price')::numeric,
      ((elem ->> 'unit_price')::numeric = 0),
      auth.uid(), who, u.role
    );
  end loop;

  -- 6. Compute whether order is now fully delivered or partially delivered
  select
    coalesce((select sum(l.quantity - l.delivered_quantity) from public.order_lines l where l.order_id = o.id), 0)
    + coalesce((select sum(m.quantity - m.delivered_quantity) from public.order_mix_lines m where m.order_id = o.id), 0)
  into total_remaining_after;

  if total_remaining_after = 0 then
    target := 'delivered';
    evt := 'delivered';
  else
    target := 'partially_delivered';
    evt := 'partially_delivered';
  end if;

  update public.orders
  set status = target,
      delivery_count = batch_no,
      delivered_at = case when target = 'delivered' then now() else delivered_at end
  where id = o.id;

  perform private.stamp_order(
    o.id,
    evt,
    o.status,
    target,
    coalesce(
      clean_note,
      case when target = 'partially_delivered'
        then format('Delivered %s box(es) in batch #%s (%s remaining)', total_delivered_now, batch_no, total_remaining_after)
        else format('Delivered %s box(es) in batch #%s', total_delivered_now, batch_no)
      end
    )
  );

  return jsonb_build_object(
    'id', o.id,
    'delivery_id', del_id,
    'batch_no', batch_no,
    'status', target,
    'changed', true,
    'delivered_units', total_delivered_now,
    'remaining_units', total_remaining_after
  );
end
$fn$;

revoke all on function public.deliver_order_lines(uuid, uuid, jsonb, jsonb, text) from public, anon;
grant execute on function public.deliver_order_lines(uuid, uuid, jsonb, jsonb, text) to authenticated;

-- ============================================================
-- 4. Undo delivery (per-batch or latest batch, idempotent)
-- ============================================================
create or replace function public.undo_order_delivery(
  p_order uuid,
  p_delivery uuid default null,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
  is_admin boolean;
  is_dist boolean;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  del public.order_deliveries%rowtype;
  item record;
  who text;
  still_delivered integer := 0;
  target text;
  cur_del integer;
  n integer;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found';
  end if;
  is_admin := u.role = 'admin';
  is_dist := u.role = 'distributor' and o.distributor_id is not null and u.distributor_id = o.distributor_id;
  if not (is_admin or is_dist) then
    raise exception 'Only the assigned distributor or an administrator can undo a delivery';
  end if;
  if reason is null then
    reason := 'Delivery undone';
  end if;
  if char_length(reason) > 280 then
    raise exception 'The reason is too long';
  end if;

  who := private.actor_label(auth.uid());

  if p_delivery is not null then
    select * into del from public.order_deliveries where id = p_delivery and order_id = o.id for update;
    if not found then
      raise exception 'Delivery batch not found on this order';
    end if;
    if del.reversed_at is not null then
      return jsonb_build_object('id', o.id, 'delivery_id', del.id, 'status', o.status, 'changed', false);
    end if;
  else
    select * into del from public.order_deliveries
    where order_id = o.id and reversed_at is null
    order by batch_no desc, created_at desc
    limit 1
    for update;
  end if;

  if del.id is not null then
    -- Reverse this specific delivery batch atomically & idempotently
    for item in select * from public.order_delivery_items where delivery_id = del.id loop
      if item.product_id is not null then
        insert into public.stock_movements (
          distributor_id, product_id, delta, reason, source_key, order_id, created_by, note
        ) values (
          o.distributor_id, item.product_id, item.quantity, 'delivery_reversed',
          format('order:%s:del:%s:rev:item:%s', o.id, del.id, item.id),
          o.id, auth.uid(), reason
        ) on conflict (source_key) do nothing;

        if item.order_line_id is not null then
          select delivered_quantity into cur_del from public.order_lines where id = item.order_line_id;
          update public.order_lines
          set delivered_quantity = greatest(0, delivered_quantity - item.quantity)
          where id = item.order_line_id;
        else
          select delivered_quantity into cur_del from public.order_lines where order_id = o.id and product_id = item.product_id;
          update public.order_lines
          set delivered_quantity = greatest(0, delivered_quantity - item.quantity)
          where order_id = o.id and product_id = item.product_id;
        end if;

        insert into public.order_line_changes (
          order_id, change, product_id, label,
          old_quantity, new_quantity, new_price, free,
          changed_by, changed_by_name, changed_by_role
        ) values (
          o.id, 'delivery_reversed', item.product_id, item.label,
          coalesce(cur_del, item.quantity),
          greatest(0, coalesce(cur_del, item.quantity) - item.quantity),
          item.unit_price, (item.unit_price = 0),
          auth.uid(), who, u.role
        );
      else
        insert into public.stock_movements (
          distributor_id, collection_name, delta, reason, source_key, order_id, created_by, note
        ) values (
          o.distributor_id, item.collection_name, item.quantity, 'delivery_reversed',
          format('order:%s:del:%s:rev:item:%s', o.id, del.id, item.id),
          o.id, auth.uid(), reason
        ) on conflict (source_key) do nothing;

        if item.order_mix_line_id is not null then
          select delivered_quantity into cur_del from public.order_mix_lines where id = item.order_mix_line_id;
          update public.order_mix_lines
          set delivered_quantity = greatest(0, delivered_quantity - item.quantity)
          where id = item.order_mix_line_id;
        else
          select delivered_quantity into cur_del from public.order_mix_lines where order_id = o.id and collection_name = item.collection_name;
          update public.order_mix_lines
          set delivered_quantity = greatest(0, delivered_quantity - item.quantity)
          where order_id = o.id and collection_name = item.collection_name;
        end if;

        insert into public.order_line_changes (
          order_id, change, collection_name, label,
          old_quantity, new_quantity, new_price, free,
          changed_by, changed_by_name, changed_by_role
        ) values (
          o.id, 'delivery_reversed', item.collection_name, item.label,
          coalesce(cur_del, item.quantity),
          greatest(0, coalesce(cur_del, item.quantity) - item.quantity),
          item.unit_price, (item.unit_price = 0),
          auth.uid(), who, u.role
        );
      end if;
    end loop;

    update public.order_deliveries
    set reversed_at = now(),
        reversed_by = auth.uid(),
        reversed_by_name = who,
        reverse_reason = reason
    where id = del.id;
  else
    -- Legacy pre-0.1.21 delivered order with no order_deliveries batch rows
    if o.status not in ('delivered', 'partially_delivered') then
      raise exception 'Only a delivered or partially delivered order can be undone';
    end if;
    n := coalesce(o.delivery_count, 1);
    for item in
      select l.id, l.product_id, l.delivered_quantity, l.quantity, l.unit_price, pr.fragrance
      from public.order_lines l
      join public.products pr on pr.id = l.product_id
      where l.order_id = o.id and greatest(l.delivered_quantity, case when o.status = 'delivered' then l.quantity else 0 end) > 0
    loop
      cur_del := greatest(item.delivered_quantity, case when o.status = 'delivered' then item.quantity else 0 end);
      insert into public.stock_movements (
        distributor_id, product_id, delta, reason, source_key, order_id, created_by, note
      ) values (
        o.distributor_id, item.product_id, cur_del, 'delivery_reversed',
        format('order:%s:line:%s:back:%s', o.id, item.id, n),
        o.id, auth.uid(), reason
      ) on conflict (source_key) do nothing;

      insert into public.order_line_changes (
        order_id, change, product_id, label,
        old_quantity, new_quantity, new_price, free,
        changed_by, changed_by_name, changed_by_role
      ) values (
        o.id, 'delivery_reversed', item.product_id, item.fragrance,
        cur_del, 0, item.unit_price, (item.unit_price = 0),
        auth.uid(), who, u.role
      );
    end loop;

    for item in
      select m.id, m.collection_name, m.delivered_quantity, m.quantity, m.unit_price
      from public.order_mix_lines m
      where m.order_id = o.id and greatest(m.delivered_quantity, case when o.status = 'delivered' then m.quantity else 0 end) > 0
    loop
      cur_del := greatest(item.delivered_quantity, case when o.status = 'delivered' then item.quantity else 0 end);
      insert into public.stock_movements (
        distributor_id, collection_name, delta, reason, source_key, order_id, created_by, note
      ) values (
        o.distributor_id, item.collection_name, cur_del, 'delivery_reversed',
        format('order:%s:mix:%s:back:%s', o.id, item.id, n),
        o.id, auth.uid(), reason
      ) on conflict (source_key) do nothing;
    end loop;

    update public.order_lines set delivered_quantity = 0 where order_id = o.id;
    update public.order_mix_lines set delivered_quantity = 0 where order_id = o.id;
  end if;

  select
    coalesce((select sum(l.delivered_quantity) from public.order_lines l where l.order_id = o.id), 0)
    + coalesce((select sum(m.delivered_quantity) from public.order_mix_lines m where m.order_id = o.id), 0)
  into still_delivered;

  target := case when still_delivered > 0 then 'partially_delivered' else 'approved' end;

  update public.orders
  set status = target,
      delivered_at = null
  where id = o.id;

  perform private.stamp_order(
    o.id,
    'delivery_reversed',
    o.status,
    target,
    case when del.id is not null
      then format('Undid delivery batch #%s: %s', del.batch_no, reason)
      else reason
    end
  );

  return jsonb_build_object(
    'id', o.id,
    'delivery_id', del.id,
    'status', target,
    'changed', true,
    'remaining_delivered_units', still_delivered
  );
end
$fn$;

revoke all on function public.undo_order_delivery(uuid, uuid, text) from public, anon;
grant execute on function public.undo_order_delivery(uuid, uuid, text) to authenticated;

-- ============================================================
-- 5. Stock-gate private.change_order_status('deliver') + full reverse
--    (Protects 0.1.19 / 0.1.20 field phones too!)
-- ============================================================
create or replace function private.change_order_status(
  p_order uuid,
  p_action text,
  p_reason text default null
) returns jsonb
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
  rem_lines jsonb;
  rem_mix jsonb;
  batch_rec record;
  res jsonb;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  if p_action is null or p_action not in ('accept', 'decline', 'cancel', 'deliver', 'reverse', 'reopen') then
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
    if o.status in ('delivered', 'partially_delivered') then raise exception 'A delivered or partially delivered order cannot be cancelled. Undo delivery first.'; end if;
    if o.status not in ('pending', 'approved', 'declined') then raise exception 'This order cannot be cancelled'; end if;
    target := 'cancelled'; evt := 'cancelled';
  elsif p_action = 'reopen' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor or an administrator can reopen an order'; end if;
    if o.status = 'pending' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status not in ('declined', 'cancelled') then raise exception 'Only a declined or cancelled order can be reopened'; end if;
    target := 'pending'; evt := 'reopened';
  elsif p_action = 'deliver' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can mark an order delivered'; end if;
    if o.status = 'delivered' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status not in ('pending', 'approved', 'partially_delivered') then
      raise exception 'Only a placed, accepted, or partially delivered order can be delivered';
    end if;
    if o.distributor_id is null then raise exception 'This order has no distributor'; end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'order_line_id', l.id,
      'quantity', l.quantity - l.delivered_quantity
    )), '[]'::jsonb)
    into rem_lines
    from public.order_lines l
    where l.order_id = o.id and l.quantity > l.delivered_quantity;

    select coalesce(jsonb_agg(jsonb_build_object(
      'order_mix_line_id', m.id,
      'quantity', m.quantity - m.delivered_quantity
    )), '[]'::jsonb)
    into rem_mix
    from public.order_mix_lines m
    where m.order_id = o.id and m.quantity > m.delivered_quantity;

    return public.deliver_order_lines(gen_random_uuid(), o.id, rem_lines, rem_mix, reason);
  else
    -- 'reverse': reverses all active delivery batches (or legacy delivery) back to 'approved'
    if not (is_admin or is_dist) then raise exception 'Only the distributor or an administrator can undo a delivery'; end if;
    if o.status = 'approved' and coalesce(o.delivery_count, 0) > 0 then
      return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false);
    end if;
    if o.status not in ('delivered', 'partially_delivered') then
      raise exception 'Only a delivered or partially delivered order can be undone';
    end if;
    if reason is null then reason := 'Delivery undone'; end if;

    if exists (select 1 from public.order_deliveries d where d.order_id = o.id and d.reversed_at is null) then
      for batch_rec in
        select id from public.order_deliveries
        where order_id = o.id and reversed_at is null
        order by batch_no desc, created_at desc
      loop
        res := public.undo_order_delivery(o.id, batch_rec.id, reason);
      end loop;
      return res;
    else
      return public.undo_order_delivery(o.id, null, reason);
    end if;
  end if;

  update public.orders set status = target where id = o.id;
  perform private.stamp_order(o.id, evt, o.status, target, reason);
  return jsonb_build_object('id', o.id, 'status', target, 'changed', true);
end
$fn$;

-- ============================================================
-- 6. Read RPCs: add additive delivered_quantity + batches list
--    (0.1.19 / 0.1.20 phones safely ignore extra JSON keys!)
-- ============================================================
create or replace function public.order_deliveries_for_order(p_order uuid)
returns jsonb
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
  if not found then raise exception 'Sign in required'; end if;
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Order not found'; end if;
  if not (
    u.role = 'admin'
    or (u.role = 'distributor' and o.distributor_id = u.distributor_id)
    or (u.role = 'salesman' and (o.employee_id = u.employee_id or o.created_by = auth.uid()))
    or (u.role = 'retailer' and o.retailer_id = u.retailer_id)
  ) then
    raise exception 'Order not found';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id,
      'batch_no', d.batch_no,
      'note', d.note,
      'delivered_by_name', d.delivered_by_name,
      'delivered_by_role', d.delivered_by_role,
      'created_at', d.created_at,
      'reversed_at', d.reversed_at,
      'reversed_by_name', d.reversed_by_name,
      'reverse_reason', d.reverse_reason,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id,
          'product_id', i.product_id,
          'collection_name', i.collection_name,
          'label', i.label,
          'quantity', i.quantity,
          'unit_price', i.unit_price
        ) order by lower(i.label))
        from public.order_delivery_items i
        where i.delivery_id = d.id
      ), '[]'::jsonb)
    ) order by d.batch_no desc, d.created_at desc)
    from public.order_deliveries d
    where d.order_id = o.id
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.order_deliveries_for_order(uuid) from public, anon;
grant execute on function public.order_deliveries_for_order(uuid) to authenticated;

-- Update order_inbox() with additive delivered_quantity + delivered_units + deliveries
create or replace function public.order_inbox(p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  lim integer := greatest(1, least(coalesce(p_limit, 25), 50));
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;

  return coalesce((
    select jsonb_agg(item order by item ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', o.id,
        'kind', o.kind,
        'status', o.status,
        'created_at', o.created_at,
        'status_note', o.status_note,
        'status_changed_at', coalesce(o.status_changed_at, o.created_at),
        'status_changed_by', o.status_changed_by_name,
        'edited_at', o.edited_at,
        'delivered_at', o.delivered_at,
        'distributor_id', o.distributor_id,
        'distributor_phone', d.phone,
        'shop', case
          when o.kind = 'replenishment' then 'Stock order'
          when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then 'Shop'
          else coalesce(nullif(btrim(r.name), ''), 'Shop')
        end,
        'phone', case
          when o.kind = 'replenishment' then null
          when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then null
          else r.phone
        end,
        'area', case
          when o.kind = 'replenishment' then null
          when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then null
          else r.area
        end,
        'distributor', coalesce(d.business_name, d.name),
        'salesman', e.name,
        'note', o.field_note,
        'discount', coalesce(o.discount, 0),
        'units', coalesce((select sum(l.quantity) from public.order_lines l where l.order_id = o.id), 0)
          + coalesce((select sum(m.quantity) from public.order_mix_lines m where m.order_id = o.id), 0),
        'delivered_units', coalesce((select sum(l.delivered_quantity) from public.order_lines l where l.order_id = o.id), 0)
          + coalesce((select sum(m.delivered_quantity) from public.order_mix_lines m where m.order_id = o.id), 0),
        'total', greatest(0,
          coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
          + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
          - coalesce(o.discount, 0)
        ),
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id,
            'product_id', l.product_id,
            'collection', pc.name,
            'fragrance', pr.fragrance,
            'sku', pr.sku,
            'quantity', l.quantity,
            'delivered_quantity', l.delivered_quantity,
            'unit_price', l.unit_price,
            'added_by_role', l.added_by_role,
            'original_unit_price', l.original_unit_price,
            'price_edited', l.price_edited
          ) order by pc.name, pr.fragrance)
          from public.order_lines l
          join public.products pr on pr.id = l.product_id
          join public.product_collections pc on pc.id = pr.collection_id
          where l.order_id = o.id
        ), '[]'::jsonb),
        'mix', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', m.id,
            'collection', m.collection_name,
            'quantity', m.quantity,
            'delivered_quantity', m.delivered_quantity,
            'unit_price', m.unit_price,
            'added_by_role', m.added_by_role,
            'original_unit_price', m.original_unit_price,
            'price_edited', m.price_edited
          ) order by m.collection_name)
          from public.order_mix_lines m
          where m.order_id = o.id
        ), '[]'::jsonb),
        'deliveries', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', od.id,
            'batch_no', od.batch_no,
            'created_at', od.created_at,
            'delivered_by_name', od.delivered_by_name,
            'reversed_at', od.reversed_at,
            'units', coalesce((select sum(di.quantity)::int from public.order_delivery_items di where di.delivery_id = od.id), 0)
          ) order by od.batch_no desc)
          from public.order_deliveries od
          where od.order_id = o.id
        ), '[]'::jsonb),
        'location', case
          when o.delivery_lat is null or o.delivery_lng is null then null
          else jsonb_build_object(
            'lat', o.delivery_lat, 'lng', o.delivery_lng,
            'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at
          )
        end
      ) as item
      from public.orders o
      left join public.retailers r on r.id = o.retailer_id
      left join public.distributors d on d.id = o.distributor_id
      left join public.employees e on e.id = o.employee_id
      where actor.role = 'admin'
         or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id)
         or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = actor.user_id))
         or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
      order by o.created_at desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$fn$;

-- Update day_sheet() so p_status='open' includes 'partially_delivered' AND lines/mix include delivered_quantity
create or replace function public.day_sheet(p_day date default null, p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
          'shop', case
            when o.kind = 'replenishment' then 'Stock order'
            when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then 'Shop'
            else coalesce(nullif(trim(r.name), ''), 'Shop')
          end,
          'phone', case
            when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then null
            else r.phone
          end,
          'area', case
            when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then null
            else r.area
          end,
          'salesman', e.name,
          'delivered_units', coalesce((select sum(l.delivered_quantity) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.delivered_quantity) from public.order_mix_lines m where m.order_id = o.id), 0),
          'lines', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', l.id,
              'product_id', l.product_id,
              'collection', c.name,
              'fragrance', s.fragrance,
              'quantity', l.quantity,
              'delivered_quantity', l.delivered_quantity,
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
              'id', m.id,
              'collection', m.collection_name,
              'quantity', m.quantity,
              'delivered_quantity', m.delivered_quantity,
              'unit_price', m.unit_price,
              'original_unit_price', m.original_unit_price,
              'price_edited', m.price_edited,
              'added_by_role', m.added_by_role
            ) order by m.collection_name)
            from public.order_mix_lines m
            where m.order_id = o.id
          ), '[]'::jsonb),
          'deliveries', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', od.id,
              'batch_no', od.batch_no,
              'created_at', od.created_at,
              'delivered_by_name', od.delivered_by_name,
              'reversed_at', od.reversed_at,
              'units', coalesce((select sum(di.quantity)::int from public.order_delivery_items di where di.delivery_id = od.id), 0)
            ) order by od.batch_no desc)
            from public.order_deliveries od
            where od.order_id = o.id
          ), '[]'::jsonb)
        ) as item
        from public.orders o
        left join public.distributors d on d.id = o.distributor_id
        left join public.retailers r on r.id = o.retailer_id
        left join public.employees e on e.id = o.employee_id
        where (
          case when p_status = 'open' then o.status in ('pending', 'approved', 'partially_delivered')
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
$$;

-- Enrich admin_get_order_detail() with delivered_quantity on mix lines + deliveries array
create or replace function public.admin_get_order_detail(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  o public.orders%rowtype;
  r public.retailers%rowtype;
  d public.distributors%rowtype;
  e public.employees%rowtype;
  c_name text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view order details';
  end if;
  select * into o from public.orders where id = p_order;
  if not found then
    raise exception 'Order not found';
  end if;
  if o.retailer_id is not null then select * into r from public.retailers where id = o.retailer_id; end if;
  if o.distributor_id is not null then select * into d from public.distributors where id = o.distributor_id; end if;
  if o.employee_id is not null then select * into e from public.employees where id = o.employee_id; end if;
  if r.city_id is not null then select name into c_name from public.cities where id = r.city_id; end if;

  return jsonb_build_object(
    'id', o.id,
    'kind', o.kind,
    'status', o.status,
    'created_at', o.created_at,
    'edited_at', o.edited_at,
    'delivered_at', o.delivered_at,
    'status_note', o.status_note,
    'status_changed_at', coalesce(o.status_changed_at, o.created_at),
    'status_changed_by', o.status_changed_by_name,
    'field_note', o.field_note,
    'delivery_address', o.delivery_address,
    'discount', coalesce(o.discount, 0),
    'distributor_id', o.distributor_id,
    'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
    'distributor_phone', d.phone,
    'salesman_id', o.employee_id,
    'salesman_name', coalesce(nullif(btrim(e.display_name), ''), e.name),
    'retailer_id', o.retailer_id,
    'shop_name', coalesce(nullif(btrim(r.name), ''), 'Shop'),
    'shop_phone', r.phone,
    'shop_area', r.area,
    'city_name', c_name,
    'location', case when o.delivery_lat is null then null else jsonb_build_object(
      'lat', o.delivery_lat, 'lng', o.delivery_lng,
      'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at
    ) end,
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
        'original_unit_price', l.original_unit_price,
        'price_edited', l.price_edited,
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
        'collection', m.collection_name,
        'quantity', m.quantity,
        'delivered_quantity', m.delivered_quantity,
        'unit_price', m.unit_price,
        'original_unit_price', m.original_unit_price,
        'price_edited', m.price_edited,
        'added_by_role', m.added_by_role
      ) order by m.collection_name)
      from public.order_mix_lines m
      where m.order_id = o.id
    ), '[]'::jsonb),
    'deliveries', public.order_deliveries_for_order(o.id),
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
