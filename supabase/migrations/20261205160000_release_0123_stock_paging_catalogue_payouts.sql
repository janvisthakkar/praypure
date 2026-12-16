-- Release 0.1.23 consolidated migration:
-- A. Admin Stock tab: distributor batch stock adjustment, admin order-on-behalf badges & audit,
--    admin distributor catalogue (trade rate), and grouped distributor stocking history (date -> product -> fragrance).
-- B. Order lists date range + server-side paging: list_my_orders (role-scoped, retail_order_metrics parity)
--    and offset/total_count/has_more on admin_stock_orders.
-- C. Catalogue & stock picker hardening: clean product-family sort_order, non-blank filtering/guards so picker
--    RPCs never return null/blank/undefined rows, product-grouped distributor_stock ordering, and breakdown name parity
--    on admin_company_stock_overview.
-- D. Admin Team Payouts: edit & void payout RPCs with validation parity, edited_at/edited_by & voided_at/voided_by
--    tracking, audit logs with old/new values, RLS hardening, and consistent exclusion of voided payouts from all totals.

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. CATALOGUE & STOCK HARDENING (Request C)
-- ═════════════════════════════════════════════════════════════════════════════

-- Deterministic product-family ordering (Agarbatti by pack size, then Dhoop by pack size)
update public.product_collections
set sort_order = case name
  when '10 Sticks Loose Agarbatti' then 10
  when '33 Sticks Agarbatti' then 20
  when '90 g Zipper Agarbatti' then 30
  when '100 g Agarbatti' then 40
  when '10 Sticks Dhoop' then 50
  when '90 g Loose Dhoop' then 60
  when '100 g Dhoop' then 70
  when '12 Cup Dhoop' then 80
  else sort_order
end
where sort_order = 0;

create or replace function private.catalogue()
returns table(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    btrim(s.sku) as sku,
    btrim(c.name) as collection_name,
    btrim(s.fragrance) as fragrance,
    c.mrp,
    case when u.role = 'distributor' then c.distributor_price else c.retailer_price end as unit_price
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  join public.profiles u on u.user_id = auth.uid() and u.active
  where s.active
    and c.active
    and nullif(btrim(coalesce(c.name, '')), '') is not null
    and nullif(btrim(coalesce(s.fragrance, '')), '') is not null
    and nullif(btrim(coalesce(s.sku, '')), '') is not null
  order by c.sort_order, lower(btrim(c.name)), lower(btrim(s.fragrance))
$$;

create or replace function private.order_catalogue(p_order uuid)
returns table(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then raise exception 'Sign in required'; end if;
  select x.* into o from public.orders x where x.id = p_order;
  if not found then raise exception 'Order not found'; end if;
  if not (
    u.role = 'admin'
    or (u.role = 'distributor' and o.distributor_id is not null and o.distributor_id = u.distributor_id)
    or o.created_by = auth.uid()
    or (u.role = 'salesman' and o.employee_id is not null and o.employee_id = u.employee_id)
  ) then
    raise exception 'Order not found';
  end if;
  return query
  select
    s.id,
    btrim(s.sku) as sku,
    btrim(c.name) as collection_name,
    btrim(s.fragrance) as fragrance,
    c.mrp,
    case when o.kind = 'replenishment' then c.distributor_price else c.retailer_price end as unit_price
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  where (
    (s.active and c.active)
    or exists (select 1 from public.order_lines ol where ol.order_id = o.id and ol.product_id = s.id)
  )
    and nullif(btrim(coalesce(c.name, '')), '') is not null
    and nullif(btrim(coalesce(s.fragrance, '')), '') is not null
    and nullif(btrim(coalesce(s.sku, '')), '') is not null
  order by c.sort_order, lower(btrim(c.name)), lower(btrim(s.fragrance));
end
$$;

-- Admin-only catalogue priced at distributor trade rate (for Order on behalf & Adjust stock pickers)
create or replace function public.admin_distributor_catalogue()
returns table(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view the distributor trade catalogue.';
  end if;
  return query
  select
    s.id,
    btrim(s.sku) as sku,
    btrim(c.name) as collection_name,
    btrim(s.fragrance) as fragrance,
    c.mrp,
    c.distributor_price as unit_price
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  where s.active
    and c.active
    and nullif(btrim(coalesce(c.name, '')), '') is not null
    and nullif(btrim(coalesce(s.fragrance, '')), '') is not null
    and nullif(btrim(coalesce(s.sku, '')), '') is not null
  order by c.sort_order, lower(btrim(c.name)), lower(btrim(s.fragrance));
end
$$;

grant execute on function public.admin_distributor_catalogue() to authenticated;

-- Fix admin_company_stock_overview:
-- 1) Include both 'location_name' and 'name' on breakdown items so UI never renders literal "undefined".
-- 2) Order SKUs cleanly by collection sort_order -> collection name -> fragrance, and guard blank labels.
create or replace function public.admin_company_stock_overview(
  p_location uuid default null,
  p_collection text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  clean_coll text := nullif(btrim(coalesce(p_collection, '')), '');
  res jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view company stock';
  end if;

  with loc_bal as (
    select
      m.location_id,
      coalesce(nullif(btrim(sl.name), ''), 'Location') as location_name,
      sl.kind as location_kind,
      m.product_id,
      sum(m.delta)::integer as qty
    from public.company_stock_movements m
    join public.stock_locations sl on sl.id = m.location_id
    where p_location is null or m.location_id = p_location
    group by m.location_id, sl.name, sl.kind, m.product_id
  ),
  reserved as (
    select l.product_id, sum(l.units)::integer as reserved_units
    from public.stock_order_lines l
    join public.stock_orders so on so.id = l.stock_order_id
    where so.status in ('submitted', 'received')
    group by l.product_id
  ),
  reorders as (
    select
      product_id,
      case when p_location is not null
        then coalesce(max(reorder_level) filter (where location_id = p_location), 0)
        else coalesce(sum(reorder_level), 0)
      end::integer as reorder_level
    from public.company_stock_levels
    group by product_id
  ),
  sku_rows as (
    select
      pr.id as product_id,
      btrim(pr.sku) as sku,
      pc.id as collection_id,
      btrim(pc.name) as collection_name,
      pc.sort_order as collection_sort_order,
      btrim(pr.fragrance) as fragrance,
      pc.distributor_price,
      coalesce((select sum(lb.qty) from loc_bal lb where lb.product_id = pr.id), 0)::integer as owned,
      coalesce((select sum(lb.qty) from loc_bal lb where lb.product_id = pr.id and lb.location_kind = 'company_warehouse'), 0)::integer as at_warehouse,
      coalesce((select sum(lb.qty) from loc_bal lb where lb.product_id = pr.id and lb.location_kind = 'contractor'), 0)::integer as at_contractors,
      coalesce(res.reserved_units, 0)::integer as reserved,
      coalesce(ro.reorder_level, 0)::integer as reorder_level,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'location_id', lb.location_id,
          'location_name', lb.location_name,
          'name', lb.location_name,
          'kind', lb.location_kind,
          'units', lb.qty
        ) order by case when lb.location_kind = 'company_warehouse' then 0 else 1 end, lower(lb.location_name))
        from loc_bal lb
        where lb.product_id = pr.id and lb.qty <> 0
      ), '[]'::jsonb) as breakdown
    from public.products pr
    join public.product_collections pc on pc.id = pr.collection_id
    left join reserved res on res.product_id = pr.id
    left join reorders ro on ro.product_id = pr.id
    where pr.active
      and pc.active
      and nullif(btrim(coalesce(pc.name, '')), '') is not null
      and nullif(btrim(coalesce(pr.fragrance, '')), '') is not null
      and nullif(btrim(coalesce(pr.sku, '')), '') is not null
      and (clean_coll is null or pc.name = clean_coll)
  )
  select jsonb_build_object(
    'locations', public.admin_list_stock_locations(false),
    'summary', jsonb_build_object(
      'owned', coalesce((select sum(owned)::int from sku_rows), 0),
      'at_warehouse', coalesce((select sum(at_warehouse)::int from sku_rows), 0),
      'at_contractors', coalesce((select sum(at_contractors)::int from sku_rows), 0),
      'reserved', coalesce((select sum(reserved)::int from sku_rows), 0),
      'atp', coalesce((select sum(greatest(0, owned - reserved))::int from sku_rows), 0),
      'low_skus', (select count(*)::int from sku_rows where owned > 0 and reorder_level > 0 and owned <= reorder_level),
      'out_skus', (select count(*)::int from sku_rows where owned <= 0)
    ),
    'skus', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', s.product_id,
        'sku', s.sku,
        'collection_id', s.collection_id,
        'collection', s.collection_name,
        'fragrance', s.fragrance,
        'distributor_price', s.distributor_price,
        'owned', s.owned,
        'at_warehouse', s.at_warehouse,
        'at_contractors', s.at_contractors,
        'reserved', s.reserved,
        'atp', greatest(0, s.owned - s.reserved),
        'reorder_level', s.reorder_level,
        'low', (s.owned > 0 and s.reorder_level > 0 and s.owned <= s.reorder_level),
        'out', (s.owned <= 0),
        'breakdown', s.breakdown
      ) order by s.collection_sort_order, lower(s.collection_name), lower(s.fragrance))
      from sku_rows s
    ), '[]'::jsonb)
  ) into res;

  return res;
end
$$;

-- Fix private.distributor_stock so SKUs are cleanly ordered by product group -> fragrance (not scrambled by needs_restock)
create or replace function private.distributor_stock(p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
        'product_id', s.product_id,
        'sku', btrim(s.sku),
        'collection', btrim(s.collection),
        'fragrance', btrim(s.fragrance),
        'distributor_price', pc.distributor_price,
        'opening', s.opening,
        'received', s.received,
        'adjusted', s.adjusted,
        'delivered_out', s.delivered_out,
        'current', s.current_stock,
        'reorder_level', s.reorder_level,
        'needs_restock', s.needs_restock,
        'shortfall', s.shortfall
      ) order by coalesce(pc.sort_order, 999), lower(btrim(s.collection)), lower(btrim(s.fragrance)))
      from public.stock_by_distributor_sku s
      join public.products pr on pr.id = s.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      where s.distributor_id = d
        and nullif(btrim(coalesce(s.collection, '')), '') is not null
        and nullif(btrim(coalesce(s.fragrance, '')), '') is not null
        and nullif(btrim(coalesce(s.sku, '')), '') is not null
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
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. ADMIN STOCK TAB: DISTRIBUTOR BATCH ADJUSTMENT, ORDER-ON-BEHALF, HISTORY (Request A)
-- ═════════════════════════════════════════════════════════════════════════════

alter table public.stock_movements
  add column if not exists batch_key text,
  add column if not exists actor_role text,
  add column if not exists actor_name text,
  add column if not exists stock_order_id uuid references public.stock_orders(id) on delete set null;

create index if not exists stock_movements_dist_created_idx
  on public.stock_movements (distributor_id, created_at desc);

create index if not exists stock_movements_batch_idx
  on public.stock_movements (batch_key)
  where batch_key is not null;

create index if not exists stock_movements_stock_order_idx
  on public.stock_movements (stock_order_id)
  where stock_order_id is not null;

alter table public.stock_orders
  add column if not exists created_by_role text,
  add column if not exists created_by_name text;

-- Backfill creator metadata on existing stock_orders
update public.stock_orders so
set created_by_role = coalesce(so.created_by_role, p.role),
    created_by_name = coalesce(so.created_by_name, private.actor_display_name(so.created_by))
from public.profiles p
where p.user_id = so.created_by
  and (so.created_by_role is null or so.created_by_name is null);

-- Backfill stock_order_id on existing stock_movements created by stock order fulfilment/reversal
update public.stock_movements m
set stock_order_id = substring(m.source_key from '^stock_order:([0-9a-f-]{36}):')::uuid
where m.stock_order_id is null
  and m.source_key ~ '^stock_order:[0-9a-f-]{36}:'
  and exists (
    select 1 from public.stock_orders so
    where so.id = substring(m.source_key from '^stock_order:([0-9a-f-]{36}):')::uuid
  );

-- Backfill actor_role / actor_name on existing stock_movements where created_by is known
update public.stock_movements m
set actor_role = coalesce(m.actor_role, p.role),
    actor_name = coalesce(m.actor_name, private.actor_display_name(m.created_by))
from public.profiles p
where m.created_by is not null
  and p.user_id = m.created_by
  and (m.actor_role is null or m.actor_name is null);

-- Also stamp actor_role / actor_name in private.record_stock for single adjustments (preserving exact returns uuid signature)
create or replace function private.record_stock(
  p_request uuid, p_distributor uuid, p_product uuid, p_quantity integer, p_unit text, p_kind text, p_note text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  qty integer;
  current_qty integer;
  delta integer;
  clean_note text := nullif(trim(coalesce(p_note, '')), '');
  existing uuid;
  new_id uuid;
  actor_lbl text;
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
  select * into u from public.profiles where user_id = auth.uid() and active;
  actor_lbl := private.actor_display_name(auth.uid());
  insert into public.stock_movements (
    distributor_id, product_id, delta, reason, source_key, created_by, actor_role, actor_name, note
  ) values (
    p_distributor, p_product, delta, p_kind, 'req:' || p_request::text, auth.uid(), u.role, actor_lbl, clean_note
  )
  returning id into new_id;
  return new_id;
end
$fn$;

-- New admin-only batch distributor stock adjustment RPC (atomic, idempotent, audited)
create or replace function public.admin_record_distributor_stock_batch(
  p_batch_key text,
  p_distributor uuid,
  p_kind text,
  p_items jsonb,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_key text := nullif(btrim(coalesce(p_batch_key, '')), '');
  clean_kind text := lower(btrim(coalesce(p_kind, '')));
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  dist_name text;
  actor_lbl text;
  existing_dist uuid;
  existing_count integer;
  existing_delta integer;
  item jsonb;
  prod_id uuid;
  req_unit text;
  req_qty integer;
  reorder_lvl integer;
  base_units integer;
  current_qty integer;
  delta_qty integer;
  recorded_count integer := 0;
  total_delta integer := 0;
  audit_items jsonb := '[]'::jsonb;
  prod_label text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can batch-adjust distributor stock.';
  end if;
  if clean_key is null or char_length(clean_key) > 120 then
    raise exception 'Batch request key is required.';
  end if;
  if clean_kind not in ('opening', 'received', 'adjustment', 'count') then
    raise exception 'Unsupported stock adjustment kind.';
  end if;
  if char_length(coalesce(clean_note, '')) > 300 then
    raise exception 'Note is too long.';
  end if;
  if p_distributor is null then
    raise exception 'Choose a distributor.';
  end if;
  select coalesce(nullif(btrim(business_name), ''), name) into dist_name
  from public.distributors
  where id = p_distributor and active;
  if not found then
    raise exception 'Distributor is not active.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to record.';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'Too many products in a single batch.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dist-batch:' || clean_key, 31));

  select distributor_id, count(*)::int, coalesce(sum(delta), 0)::int
  into existing_dist, existing_count, existing_delta
  from public.stock_movements
  where batch_key = clean_key
  group by distributor_id
  limit 1;

  if existing_dist is not null then
    if existing_dist <> p_distributor then
      raise exception 'Batch key belongs to another distributor.';
    end if;
    return jsonb_build_object(
      'batch_key', clean_key,
      'distributor_id', p_distributor,
      'kind', clean_kind,
      'items_recorded', existing_count,
      'total_delta', existing_delta,
      'idempotent', true
    );
  end if;

  actor_lbl := private.actor_display_name(auth.uid());

  for item in select * from jsonb_array_elements(p_items) loop
    prod_id := (item ->> 'product_id')::uuid;
    req_unit := lower(coalesce(nullif(btrim(item ->> 'unit'), ''), 'box'));
    req_qty := (item ->> 'quantity')::integer;
    reorder_lvl := case
      when item ? 'reorder_level' and item ->> 'reorder_level' is not null and btrim(item ->> 'reorder_level') <> ''
      then (item ->> 'reorder_level')::integer
      else null
    end;

    if prod_id is null then
      raise exception 'Product is required for each line.';
    end if;
    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or abs(req_qty) > 100000 then
      raise exception 'Invalid quantity in batch.';
    end if;
    if reorder_lvl is not null and (reorder_lvl < 0 or reorder_lvl > 100000) then
      raise exception 'Invalid reorder level.';
    end if;

    select btrim(c.name) || ' · ' || btrim(p.fragrance)
    into prod_label
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    base_units := case when req_unit = 'dozen' then req_qty * 12 else req_qty end;

    if clean_kind in ('opening', 'received') and base_units <= 0 then
      raise exception 'Enter a quantity above zero for %.', prod_label;
    end if;
    if clean_kind = 'adjustment' and base_units = 0 then
      raise exception 'Enter a non-zero quantity for %.', prod_label;
    end if;
    if clean_kind = 'count' and base_units < 0 then
      raise exception 'Stock count cannot be below zero for %.', prod_label;
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_distributor::text || ':' || prod_id::text, 11));
    select coalesce(sum(delta), 0)::integer into current_qty
    from public.stock_movements
    where distributor_id = p_distributor and product_id = prod_id;

    delta_qty := case when clean_kind = 'count' then base_units - current_qty else base_units end;

    if delta_qty <> 0 then
      insert into public.stock_movements (
        distributor_id, product_id, delta, reason, source_key, batch_key,
        created_by, actor_role, actor_name, note
      ) values (
        p_distributor, prod_id, delta_qty, clean_kind,
        format('admin-batch:%s:%s', clean_key, prod_id),
        clean_key,
        auth.uid(), 'admin', actor_lbl, clean_note
      ) on conflict (source_key) do nothing;

      recorded_count := recorded_count + 1;
      total_delta := total_delta + delta_qty;
      audit_items := audit_items || jsonb_build_array(jsonb_build_object(
        'product_id', prod_id,
        'label', prod_label,
        'delta', delta_qty,
        'new_stock', current_qty + delta_qty
      ));
    end if;

    if reorder_lvl is not null then
      insert into public.stock_levels (distributor_id, product_id, reorder_level, updated_at)
      values (p_distributor, prod_id, reorder_lvl, now())
      on conflict (distributor_id, product_id)
      do update set reorder_level = excluded.reorder_level, updated_at = now();
    end if;
  end loop;

  perform private.write_audit_log(
    'distributor_stock',
    'distributor_stock_batch',
    'distributor',
    p_distributor::text,
    format('Admin recorded %s stock (%s SKU(s), %s boxes) for %s', clean_kind, recorded_count, total_delta, dist_name),
    clean_note,
    null,
    jsonb_build_object(
      'batch_key', clean_key,
      'kind', clean_kind,
      'items_recorded', recorded_count,
      'total_delta', total_delta,
      'items', audit_items
    )
  );

  return jsonb_build_object(
    'batch_key', clean_key,
    'distributor_id', p_distributor,
    'kind', clean_kind,
    'items_recorded', recorded_count,
    'total_delta', total_delta,
    'idempotent', false
  );
end
$$;

grant execute on function public.admin_record_distributor_stock_batch(text, uuid, text, jsonb, text) to authenticated;

-- Update place_stock_order to stamp created_by_role/created_by_name and audit admin on-behalf orders
create or replace function public.place_stock_order(
  p_request text,
  p_lines jsonb,
  p_note text default null,
  p_distributor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  dist_name text;
  existing_id uuid;
  order_id uuid;
  ord_no text;
  item jsonb;
  prod_id uuid;
  req_unit text;
  req_qty numeric;
  base_units integer;
  trade_price numeric;
  total_units integer := 0;
  total_amount numeric := 0;
  line_count integer := 0;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  actor_lbl text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Only distributors or administrators can place stock orders.';
  end if;

  if actor.role = 'distributor' then
    dist_id := actor.distributor_id;
  else
    dist_id := coalesce(p_distributor, actor.distributor_id);
  end if;
  if dist_id is null then
    raise exception 'Distributor account is required.';
  end if;

  select coalesce(nullif(btrim(business_name), ''), name) into dist_name
  from public.distributors where id = dist_id and active;
  if not found then
    raise exception 'Distributor is not active.';
  end if;

  if nullif(btrim(coalesce(p_request, '')), '') is null then
    raise exception 'Request key is required.';
  end if;

  select id into existing_id from public.stock_orders where request_key = btrim(p_request);
  if existing_id is not null then
    if not exists (select 1 from public.stock_orders where id = existing_id and distributor_id = dist_id) then
      raise exception 'Request key belongs to another account.';
    end if;
    return (
      select jsonb_build_object(
        'id', so.id,
        'order_number', so.order_number,
        'status', so.status,
        'placed_by_admin', coalesce(so.created_by_role, '') = 'admin',
        'units', coalesce(sum(l.units), 0),
        'total', coalesce(sum(l.units * l.unit_price), 0)
      )
      from public.stock_orders so
      left join public.stock_order_lines l on l.stock_order_id = so.id
      where so.id = existing_id
      group by so.id, so.order_number, so.status, so.created_by_role
    );
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product to order stock.';
  end if;

  ord_no := 'SO-' || lpad(nextval('public.stock_order_seq')::text, 4, '0');
  actor_lbl := private.actor_display_name(actor.user_id);

  insert into public.stock_orders (
    request_key, order_number, distributor_id, created_by, created_by_role, created_by_name, status, note
  ) values (
    btrim(p_request), ord_no, dist_id, actor.user_id, actor.role, actor_lbl, 'submitted', clean_note
  ) returning id into order_id;

  for item in select * from jsonb_array_elements(p_lines) loop
    prod_id := (item ->> 'product_id')::uuid;
    req_unit := lower(coalesce(item ->> 'unit', 'box'));
    req_qty := (item ->> 'quantity')::numeric;

    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or req_qty <= 0 or req_qty > 100000 then
      raise exception 'Invalid quantity for stock order.';
    end if;

    select c.distributor_price
    into trade_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    base_units := round(
      case req_unit
        when 'dozen' then req_qty * 12
        else req_qty
      end
    )::integer;

    if base_units < 1 then
      raise exception 'Quantity must be at least 1 unit.';
    end if;

    insert into public.stock_order_lines (stock_order_id, product_id, requested_unit, requested_qty, units, unit_price)
    values (order_id, prod_id, req_unit, req_qty, base_units, trade_price);

    total_units := total_units + base_units;
    total_amount := total_amount + (base_units * trade_price);
    line_count := line_count + 1;
  end loop;

  if line_count = 0 then
    raise exception 'Add at least one product to order stock.';
  end if;

  perform private.stamp_stock_order(
    order_id,
    'submitted',
    null,
    'submitted',
    case
      when actor.role = 'admin' then coalesce('Placed on behalf of ' || dist_name || case when clean_note is not null then ' — ' || clean_note else '' end, clean_note)
      else clean_note
    end
  );

  if actor.role = 'admin' then
    perform private.write_audit_log(
      'stock_orders',
      'place_stock_order_on_behalf',
      'stock_orders',
      order_id::text,
      format('Placed stock order %s on behalf of %s (%s lines, %s boxes, ₹%s)', ord_no, dist_name, line_count, total_units, round(total_amount, 2)),
      clean_note,
      null,
      jsonb_build_object(
        'order_number', ord_no,
        'distributor_id', dist_id,
        'distributor_name', dist_name,
        'line_count', line_count,
        'units', total_units,
        'total', total_amount
      )
    );
  end if;

  return jsonb_build_object(
    'id', order_id,
    'order_number', ord_no,
    'status', 'submitted',
    'placed_by_admin', actor.role = 'admin',
    'units', total_units,
    'total', total_amount
  );
end
$$;

-- Update edit_stock_order to write admin_audit_logs when admin edits a distributor stock order
create or replace function public.edit_stock_order(
  p_order uuid,
  p_lines jsonb,
  p_note text default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  so public.stock_orders%rowtype;
  item jsonb;
  prod_id uuid;
  req_unit text;
  req_qty numeric;
  base_units integer;
  trade_price numeric;
  old_lines integer := 0;
  old_units integer := 0;
  total_units integer := 0;
  total_amount numeric := 0;
  line_count integer := 0;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  hist_note text;
  dist_name text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Not permitted';
  end if;

  select * into so from public.stock_orders where id = p_order for update;
  if not found then
    raise exception 'Stock order not found.';
  end if;
  if actor.role = 'distributor' and so.distributor_id <> actor.distributor_id then
    raise exception 'Stock order not found.';
  end if;
  if so.status in ('fulfilled', 'cancelled') then
    raise exception 'A fulfilled or cancelled stock order cannot be edited.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Keep at least one product on the stock order, or cancel it.';
  end if;
  if clean_reason is not null and char_length(clean_reason) > 280 then
    raise exception 'The edit note is too long.';
  end if;

  select coalesce(nullif(btrim(business_name), ''), name) into dist_name
  from public.distributors where id = so.distributor_id;

  select count(*)::int, coalesce(sum(units), 0)::int
  into old_lines, old_units
  from public.stock_order_lines
  where stock_order_id = so.id;

  delete from public.stock_order_lines where stock_order_id = so.id;

  for item in select * from jsonb_array_elements(p_lines) loop
    prod_id := (item ->> 'product_id')::uuid;
    req_unit := lower(coalesce(item ->> 'unit', 'box'));
    req_qty := (item ->> 'quantity')::numeric;

    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or req_qty <= 0 or req_qty > 100000 then
      raise exception 'Invalid quantity for stock order.';
    end if;

    select c.distributor_price
    into trade_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    base_units := round(
      case req_unit
        when 'dozen' then req_qty * 12
        else req_qty
      end
    )::integer;

    if base_units < 1 then
      raise exception 'Quantity must be at least 1 unit.';
    end if;

    insert into public.stock_order_lines (stock_order_id, product_id, requested_unit, requested_qty, units, unit_price)
    values (so.id, prod_id, req_unit, req_qty, base_units, trade_price);

    total_units := total_units + base_units;
    total_amount := total_amount + (base_units * trade_price);
    line_count := line_count + 1;
  end loop;

  if line_count = 0 then
    raise exception 'Keep at least one product on the stock order, or cancel it.';
  end if;

  update public.stock_orders
  set note = clean_note,
      edited_at = now(),
      edit_count = edit_count + 1
  where id = so.id;

  hist_note := format('Updated from %s lines (%s bx) to %s lines (%s bx)', old_lines, old_units, line_count, total_units);
  if clean_reason is not null then
    hist_note := hist_note || ' — ' || clean_reason;
  end if;
  perform private.stamp_stock_order(so.id, 'edited', so.status, so.status, hist_note);

  if actor.role = 'admin' then
    perform private.write_audit_log(
      'stock_orders',
      'edit_stock_order',
      'stock_orders',
      so.id::text,
      format('Edited stock order %s (%s): %s', so.order_number, dist_name, hist_note),
      clean_reason,
      jsonb_build_object('line_count', old_lines, 'units', old_units, 'note', so.note),
      jsonb_build_object('line_count', line_count, 'units', total_units, 'total', total_amount, 'note', clean_note)
    );
  end if;

  return jsonb_build_object(
    'id', so.id,
    'order_number', so.order_number,
    'status', so.status,
    'edited_at', now(),
    'edit_count', so.edit_count + 1,
    'units', total_units,
    'total', total_amount
  );
end
$$;

-- Update admin_stock_order_status to link stock_order_id + actor metadata on stock_movements
create or replace function public.admin_stock_order_status(
  p_order uuid,
  p_action text,
  p_reason text default null,
  p_source_location uuid default null,
  p_challan_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  so public.stock_orders%rowtype;
  src_loc public.stock_locations%rowtype;
  line record;
  disp record;
  clean_action text := lower(btrim(coalesce(p_action, '')));
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  clean_challan text := nullif(btrim(coalesce(p_challan_ref, '')), '');
  cur_stock integer;
  src_stock integer;
  n integer;
  new_dispatch_id uuid;
  dist_name text;
  actor_lbl text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can update stock order status.';
  end if;
  if clean_action not in ('receive', 'fulfil', 'undo_fulfil', 'cancel') then
    raise exception 'Unknown stock order action.';
  end if;

  select * into so from public.stock_orders where id = p_order for update;
  if not found then
    raise exception 'Stock order not found.';
  end if;

  select coalesce(nullif(btrim(business_name), ''), name) into dist_name
  from public.distributors where id = so.distributor_id;
  actor_lbl := private.actor_display_name(auth.uid());

  if clean_action = 'receive' then
    if so.status = 'received' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'received', 'changed', false);
    end if;
    if so.status <> 'submitted' then
      raise exception 'Only submitted stock orders can be marked received.';
    end if;
    update public.stock_orders
    set status = 'received',
        received_at = coalesce(received_at, now())
    where id = so.id;
    perform private.stamp_stock_order(so.id, 'received', so.status, 'received', clean_reason);
    perform private.write_audit_log(
      'stock_orders', 'mark_received', 'stock_orders', so.id::text,
      format('Marked stock order %s (%s) as Received', so.order_number, dist_name),
      clean_reason
    );
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'received', 'changed', true);

  elsif clean_action = 'fulfil' then
    if so.status = 'fulfilled' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'fulfilled', 'changed', false);
    end if;
    if so.status not in ('submitted', 'received') then
      raise exception 'Only submitted or received stock orders can be fulfilled.';
    end if;

    if p_source_location is not null then
      select * into src_loc from public.stock_locations where id = p_source_location and active;
      if not found then
        raise exception 'Selected source warehouse/contractor is not active.';
      end if;
    end if;

    n := coalesce(so.fulfil_count, 0) + 1;

    if p_source_location is not null then
      for line in
        select l.id, l.product_id, l.units, pr.fragrance
        from public.stock_order_lines l
        join public.products pr on pr.id = l.product_id
        where l.stock_order_id = so.id
        order by l.product_id
      loop
        perform pg_advisory_xact_lock(hashtextextended(p_source_location::text || ':' || line.product_id::text, 52));
        select coalesce(sum(delta), 0)::integer into src_stock
        from public.company_stock_movements
        where location_id = p_source_location and product_id = line.product_id;
        if src_stock < line.units then
          raise exception 'Not enough % at % (on hand: % boxes, needed: % boxes). Record inward stock first or fulfil without deducting company stock.',
            line.fragrance, src_loc.name, src_stock, line.units;
        end if;
      end loop;

      insert into public.stock_order_dispatches (
        request_key, stock_order_id, source_location_id, challan_ref, note, dispatched_by
      ) values (
        format('stock_order:%s:fulfil:%s', so.id, n),
        so.id, p_source_location, clean_challan, clean_reason, auth.uid()
      ) returning id into new_dispatch_id;
    end if;

    for line in
      select l.id, l.product_id, l.units
      from public.stock_order_lines l
      where l.stock_order_id = so.id
      order by l.product_id
    loop
      if new_dispatch_id is not null then
        insert into public.stock_order_dispatch_lines (dispatch_id, stock_order_line_id, product_id, units)
        values (new_dispatch_id, line.id, line.product_id, line.units);

        insert into public.company_stock_movements (
          request_key, location_id, product_id, delta, reason, challan_ref,
          distributor_id, stock_order_id, dispatch_id, note, created_by
        ) values (
          format('stock_order:%s:line:%s:out:%s', so.id, line.id, n),
          p_source_location, line.product_id, -line.units, 'dispatch_to_distributor',
          clean_challan, so.distributor_id, so.id, new_dispatch_id,
          coalesce(clean_reason, format('Fulfilled %s for %s', so.order_number, dist_name)),
          auth.uid()
        ) on conflict (request_key) do nothing;
      end if;

      insert into public.stock_movements (
        distributor_id, product_id, delta, reason, source_key, stock_order_id,
        created_by, actor_role, actor_name, note
      ) values (
        so.distributor_id, line.product_id, line.units, 'received',
        format('stock_order:%s:line:%s:fulfil:%s', so.id, line.id, n),
        so.id,
        auth.uid(), 'admin', actor_lbl,
        coalesce(
          clean_reason,
          format('Stock order %s fulfilled%s%s',
            so.order_number,
            case when src_loc.id is not null then ' from ' || src_loc.name else '' end,
            case when clean_challan is not null then ' · ' || clean_challan else '' end
          )
        )
      ) on conflict (source_key) do nothing;
    end loop;

    update public.stock_orders
    set status = 'fulfilled',
        received_at = coalesce(received_at, now()),
        fulfilled_at = now(),
        fulfil_count = n
    where id = so.id;
    perform private.stamp_stock_order(
      so.id, 'fulfilled', so.status, 'fulfilled',
      coalesce(clean_reason, case when src_loc.id is not null then 'Dispatched from ' || src_loc.name else null end)
    );
    perform private.write_audit_log(
      'stock_orders', 'fulfil_stock_order', 'stock_orders', so.id::text,
      format('Fulfilled stock order %s for %s%s', so.order_number, dist_name, case when src_loc.id is not null then ' from ' || src_loc.name else '' end),
      clean_reason,
      null,
      jsonb_build_object('source_location', src_loc.name, 'challan_ref', clean_challan)
    );
    return jsonb_build_object(
      'id', so.id,
      'order_number', so.order_number,
      'status', 'fulfilled',
      'changed', true,
      'source_location', src_loc.name,
      'challan_ref', clean_challan
    );

  elsif clean_action = 'undo_fulfil' then
    if so.status = 'received' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'received', 'changed', false);
    end if;
    if so.status <> 'fulfilled' then
      raise exception 'Only fulfilled stock orders can be undone.';
    end if;

    n := greatest(coalesce(so.fulfil_count, 1), 1);

    for line in
      select l.id, l.product_id, l.units, pr.fragrance
      from public.stock_order_lines l
      join public.products pr on pr.id = l.product_id
      where l.stock_order_id = so.id
    loop
      select coalesce(sum(delta), 0)::integer into cur_stock
      from public.stock_movements
      where distributor_id = so.distributor_id and product_id = line.product_id;
      if cur_stock - line.units < 0 then
        raise exception 'Cannot undo fulfilment: distributor already sold or adjusted % (current stock: %, order qty: %).',
          line.fragrance, cur_stock, line.units;
      end if;
    end loop;

    for line in
      select l.id, l.product_id, l.units
      from public.stock_order_lines l
      where l.stock_order_id = so.id
    loop
      insert into public.stock_movements (
        distributor_id, product_id, delta, reason, source_key, stock_order_id,
        created_by, actor_role, actor_name, note
      ) values (
        so.distributor_id, line.product_id, -line.units, 'fulfilment_reversed',
        format('stock_order:%s:line:%s:undo:%s', so.id, line.id, n),
        so.id,
        auth.uid(), 'admin', actor_lbl,
        coalesce(clean_reason, format('Stock order %s fulfilment undone', so.order_number))
      ) on conflict (source_key) do nothing;
    end loop;

    for disp in
      select * from public.stock_order_dispatches
      where stock_order_id = so.id and reversed_at is null
    loop
      if disp.source_location_id is not null then
        for line in
          select dl.id, dl.product_id, dl.units
          from public.stock_order_dispatch_lines dl
          where dl.dispatch_id = disp.id
        loop
          insert into public.company_stock_movements (
            request_key, location_id, product_id, delta, reason, challan_ref,
            distributor_id, stock_order_id, dispatch_id, note, created_by
          ) values (
            format('stock_order:%s:disp:%s:dline:%s:rev', so.id, disp.id, line.id),
            disp.source_location_id, line.product_id, line.units, 'dispatch_reversed',
            disp.challan_ref, so.distributor_id, so.id, disp.id,
            coalesce(clean_reason, format('Stock order %s fulfilment undone', so.order_number)),
            auth.uid()
          ) on conflict (request_key) do nothing;
        end loop;
      end if;
      update public.stock_order_dispatches
      set reversed_at = now(), reversed_by = auth.uid(), reverse_reason = clean_reason
      where id = disp.id;
    end loop;

    update public.stock_orders
    set status = 'received', fulfilled_at = null
    where id = so.id;
    perform private.stamp_stock_order(so.id, 'fulfilment_reversed', so.status, 'received', clean_reason);
    perform private.write_audit_log(
      'stock_orders', 'undo_fulfil_stock_order', 'stock_orders', so.id::text,
      format('Undid fulfilment of stock order %s (%s)', so.order_number, dist_name),
      clean_reason
    );
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'received', 'changed', true);

  else
    if so.status = 'cancelled' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'cancelled', 'changed', false);
    end if;
    if so.status = 'fulfilled' then
      raise exception 'Undo fulfilment before cancelling a fulfilled stock order.';
    end if;
    update public.stock_orders set status = 'cancelled' where id = so.id;
    perform private.stamp_stock_order(so.id, 'cancelled', so.status, 'cancelled', clean_reason);
    perform private.write_audit_log(
      'stock_orders', 'cancel_stock_order', 'stock_orders', so.id::text,
      format('Cancelled stock order %s (%s)', so.order_number, dist_name),
      clean_reason
    );
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'cancelled', 'changed', true);
  end if;
end
$$;

-- Update my_stock_orders to include placed_by_admin, created_by_role, created_by_name
create or replace function public.my_stock_orders(
  p_limit integer default 50,
  p_distributor uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  lim integer := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    return '[]'::jsonb;
  end if;
  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(item order by item ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', so.id,
        'order_number', so.order_number,
        'distributor_id', so.distributor_id,
        'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'status', so.status,
        'note', so.note,
        'created_at', so.created_at,
        'created_by_role', so.created_by_role,
        'created_by_name', so.created_by_name,
        'placed_by_admin', coalesce(so.created_by_role, '') = 'admin',
        'edited_at', so.edited_at,
        'edit_count', so.edit_count,
        'received_at', so.received_at,
        'fulfilled_at', so.fulfilled_at,
        'status_changed_at', so.status_changed_at,
        'status_changed_by', so.status_changed_by_name,
        'status_note', so.status_note,
        'line_count', (select count(*)::int from public.stock_order_lines l where l.stock_order_id = so.id),
        'units', coalesce((select sum(l.units)::int from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'total', coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id,
            'product_id', l.product_id,
            'collection', btrim(pc.name),
            'fragrance', btrim(pr.fragrance),
            'sku', btrim(pr.sku),
            'requested_unit', l.requested_unit,
            'requested_qty', l.requested_qty,
            'units', l.units,
            'unit_price', l.unit_price
          ) order by pc.sort_order, lower(btrim(pc.name)), lower(btrim(pr.fragrance)))
          from public.stock_order_lines l
          join public.products pr on pr.id = l.product_id
          join public.product_collections pc on pc.id = pr.collection_id
          where l.stock_order_id = so.id
        ), '[]'::jsonb),
        'history', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', h.id,
            'event', h.event,
            'from_status', h.from_status,
            'to_status', h.to_status,
            'changed_by_name', h.changed_by_name,
            'changed_by_role', h.changed_by_role,
            'note', h.note,
            'created_at', h.created_at
          ) order by h.created_at desc, h.id desc)
          from public.stock_order_history h
          where h.stock_order_id = so.id
        ), '[]'::jsonb)
      ) as item
      from public.stock_orders so
      join public.distributors d on d.id = so.distributor_id
      where so.distributor_id = dist_id
      order by so.created_at desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$$;

-- Admin distributor stocking history grouped by date (IST) -> entry -> product -> fragrance
create or replace function public.admin_distributor_stock_history(
  p_distributor uuid,
  p_from date default null,
  p_to date default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 30), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  total_entries integer := 0;
  days_json jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view distributor stocking history.';
  end if;
  if p_distributor is null then
    raise exception 'Choose a distributor.';
  end if;

  with base as (
    select
      m.id,
      m.created_at,
      (timezone('Asia/Kolkata', m.created_at))::date as ist_day,
      m.product_id,
      coalesce(nullif(btrim(p.sku), ''), 'SKU') as sku,
      coalesce(nullif(btrim(c.name), ''), nullif(btrim(m.collection_name), ''), 'Product') as collection_name,
      coalesce(c.sort_order, 999) as collection_sort_order,
      coalesce(nullif(btrim(p.fragrance), ''), 'Item') as fragrance,
      m.delta,
      m.reason,
      m.note,
      m.batch_key,
      m.stock_order_id,
      so.order_number,
      coalesce(so.created_by_role, '') as so_created_by_role,
      coalesce(m.actor_role, prof.role, 'unknown') as eff_actor_role,
      coalesce(nullif(btrim(m.actor_name), ''), private.actor_display_name(m.created_by), 'Unknown') as eff_actor_name,
      case
        when m.stock_order_id is not null then
          'so:' || m.stock_order_id::text || ':' || case when m.reason = 'fulfilment_reversed' then 'undo' else 'fulfil' end || ':' || to_char(date_trunc('minute', m.created_at), 'YYYYMMDDHH24MI')
        when m.batch_key is not null then
          'batch:' || m.batch_key
        else
          'mov:' || m.id::text
      end as entry_key
    from public.stock_movements m
    left join public.products p on p.id = m.product_id
    left join public.product_collections c on c.id = p.collection_id
    left join public.stock_orders so on so.id = m.stock_order_id
    left join public.profiles prof on prof.user_id = m.created_by
    where m.distributor_id = p_distributor
      and (
        m.reason in ('opening', 'received', 'adjustment', 'count', 'fulfilment_reversed')
        or m.stock_order_id is not null
      )
      and (p_from is null or (timezone('Asia/Kolkata', m.created_at))::date >= p_from)
      and (p_to is null or (timezone('Asia/Kolkata', m.created_at))::date <= p_to)
  ),
  entry_headers as (
    select
      b.entry_key,
      max(b.ist_day) as ist_day,
      max(b.created_at) as at,
      max(b.stock_order_id::text)::uuid as stock_order_id,
      max(b.order_number) as order_number,
      max(b.reason) as reason,
      max(b.note) as note,
      max(b.eff_actor_name) as actor_name,
      max(b.eff_actor_role) as actor_role,
      case
        when max(b.stock_order_id::text) is not null and max(b.reason) = 'fulfilment_reversed' then 'fulfilment_reversed'
        when max(b.stock_order_id::text) is not null and max(b.so_created_by_role) = 'admin' then 'admin_on_behalf_order'
        when max(b.stock_order_id::text) is not null then 'distributor_order'
        when max(b.eff_actor_role) = 'admin' then 'admin_adjustment'
        else 'distributor_adjustment'
      end as source_kind,
      sum(b.delta)::int as total_units,
      count(distinct b.collection_name)::int as product_count,
      count(*)::int as fragrance_count
    from base b
    group by b.entry_key
  ),
  counted as (
    select count(*)::int as cnt from entry_headers
  ),
  paged_entries as (
    select *
    from entry_headers
    order by at desc, entry_key desc
    limit lim offset off
  ),
  entry_products as (
    select
      b.entry_key,
      b.collection_name,
      min(b.collection_sort_order) as sort_order,
      sum(b.delta)::int as total_units,
      count(*)::int as fragrance_count,
      jsonb_agg(jsonb_build_object(
        'product_id', b.product_id,
        'sku', b.sku,
        'fragrance', b.fragrance,
        'delta', b.delta,
        'reason', b.reason,
        'note', b.note
      ) order by lower(b.fragrance), b.id) as fragrances
    from base b
    join paged_entries pe on pe.entry_key = b.entry_key
    group by b.entry_key, b.collection_name
  ),
  built_entries as (
    select
      pe.ist_day,
      pe.at,
      pe.entry_key,
      pe.total_units,
      jsonb_build_object(
        'entry_key', pe.entry_key,
        'day', pe.ist_day,
        'at', pe.at,
        'source_kind', pe.source_kind,
        'source_label', case pe.source_kind
          when 'admin_on_behalf_order' then 'Admin on-behalf order'
          when 'distributor_order' then 'Distributor stock order'
          when 'fulfilment_reversed' then 'Fulfilment reversed'
          when 'admin_adjustment' then 'Admin stock adjustment'
          else 'Distributor adjustment'
        end,
        'reason', pe.reason,
        'actor_name', pe.actor_name,
        'actor_role', pe.actor_role,
        'order_number', pe.order_number,
        'stock_order_id', pe.stock_order_id,
        'note', pe.note,
        'total_units', pe.total_units,
        'product_count', pe.product_count,
        'fragrance_count', pe.fragrance_count,
        'products', coalesce((
          select jsonb_agg(jsonb_build_object(
            'collection', ep.collection_name,
            'total_units', ep.total_units,
            'fragrance_count', ep.fragrance_count,
            'fragrances', ep.fragrances
          ) order by ep.sort_order, lower(ep.collection_name))
          from entry_products ep
          where ep.entry_key = pe.entry_key
        ), '[]'::jsonb)
      ) as entry_json
    from paged_entries pe
  )
  select
    (select cnt from counted),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.ist_day,
        'entry_count', d.entry_count,
        'total_units', d.total_units,
        'entries', d.entries
      ) order by d.ist_day desc)
      from (
        select
          be.ist_day,
          count(*)::int as entry_count,
          sum(be.total_units)::int as total_units,
          jsonb_agg(be.entry_json order by be.at desc, be.entry_key desc) as entries
        from built_entries be
        group by be.ist_day
      ) d
    ), '[]'::jsonb)
  into total_entries, days_json;

  return jsonb_build_object(
    'distributor_id', p_distributor,
    'total_entries', total_entries,
    'limit', lim,
    'offset', off,
    'has_more', (off + lim) < total_entries,
    'days', days_json
  );
end
$$;

grant execute on function public.admin_distributor_stock_history(uuid, date, date, integer, integer) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. DATE RANGE + SERVER-SIDE PAGING ON ALL ORDER LISTS (Request B)
-- ═════════════════════════════════════════════════════════════════════════════

-- Replace admin_stock_orders with p_offset + total_count + has_more + placed_by_admin metadata
drop function if exists public.admin_stock_orders(text, uuid, date, date, integer);

create or replace function public.admin_stock_orders(
  p_status text default null,
  p_distributor uuid default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  lim integer := greatest(1, least(coalesce(p_limit, 25), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  clean_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  total_cnt integer := 0;
  orders_json jsonb := '[]'::jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can view all distributor stock orders.';
  end if;

  with filtered as (
    select so.*, d.business_name, d.name as dist_plain_name, d.phone as dist_phone, d.territory as dist_territory
    from public.stock_orders so
    join public.distributors d on d.id = so.distributor_id
    where (p_distributor is null or so.distributor_id = p_distributor)
      and (
        clean_status is null or clean_status = 'all'
        or (clean_status = 'pending' and so.status in ('submitted', 'received'))
        or so.status = clean_status
      )
      and (p_from is null or (timezone('Asia/Kolkata', so.created_at))::date >= p_from)
      and (p_to is null or (timezone('Asia/Kolkata', so.created_at))::date <= p_to)
  ),
  paged as (
    select *
    from filtered
    order by created_at desc, id desc
    limit lim offset off
  )
  select
    (select count(*)::int from filtered),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', so.id,
        'order_number', so.order_number,
        'distributor_id', so.distributor_id,
        'distributor_name', coalesce(nullif(btrim(so.business_name), ''), so.dist_plain_name),
        'distributor_phone', so.dist_phone,
        'distributor_territory', so.dist_territory,
        'status', so.status,
        'note', so.note,
        'created_at', so.created_at,
        'created_by_role', so.created_by_role,
        'created_by_name', so.created_by_name,
        'placed_by_admin', coalesce(so.created_by_role, '') = 'admin',
        'edited_at', so.edited_at,
        'edit_count', so.edit_count,
        'received_at', so.received_at,
        'fulfilled_at', so.fulfilled_at,
        'status_changed_at', so.status_changed_at,
        'status_changed_by', so.status_changed_by_name,
        'status_note', so.status_note,
        'dispatch', (
          select jsonb_build_object(
            'source_location_name', sl.name,
            'challan_ref', disp.challan_ref,
            'dispatched_at', disp.dispatched_at
          )
          from public.stock_order_dispatches disp
          left join public.stock_locations sl on sl.id = disp.source_location_id
          where disp.stock_order_id = so.id and disp.reversed_at is null
          order by disp.dispatched_at desc limit 1
        ),
        'line_count', (select count(*)::int from public.stock_order_lines l where l.stock_order_id = so.id),
        'units', coalesce((select sum(l.units)::int from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'total', coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id,
            'product_id', l.product_id,
            'collection', btrim(pc.name),
            'fragrance', btrim(pr.fragrance),
            'sku', btrim(pr.sku),
            'requested_unit', l.requested_unit,
            'requested_qty', l.requested_qty,
            'units', l.units,
            'unit_price', l.unit_price
          ) order by pc.sort_order, lower(btrim(pc.name)), lower(btrim(pr.fragrance)))
          from public.stock_order_lines l
          join public.products pr on pr.id = l.product_id
          join public.product_collections pc on pc.id = pr.collection_id
          where l.stock_order_id = so.id
        ), '[]'::jsonb),
        'history', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', h.id,
            'event', h.event,
            'from_status', h.from_status,
            'to_status', h.to_status,
            'changed_by_name', h.changed_by_name,
            'changed_by_role', h.changed_by_role,
            'note', h.note,
            'created_at', h.created_at
          ) order by h.created_at desc, h.id desc)
          from public.stock_order_history h
          where h.stock_order_id = so.id
        ), '[]'::jsonb)
      ) order by so.created_at desc, so.id desc)
      from paged so
    ), '[]'::jsonb)
  into total_cnt, orders_json;

  return jsonb_build_object(
    'total_count', total_cnt,
    'limit', lim,
    'offset', off,
    'has_more', (off + lim) < total_cnt,
    'locations', public.admin_list_stock_locations(false),
    'distributors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'territory', d.territory
      ) order by coalesce(nullif(btrim(d.business_name), ''), d.name))
      from public.distributors d
      where d.active
    ), '[]'::jsonb),
    'orders', orders_json
  );
end
$$;

grant execute on function public.admin_stock_orders(text, uuid, date, date, integer, integer) to authenticated;

-- Unified role-scoped server-side paginated orders RPC for Distributor, Salesman, Retailer, and Admin
create or replace function public.list_my_orders(
  p_from date default null,
  p_to date default null,
  p_status text default null,
  p_query text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  lim integer := greatest(1, least(coalesce(p_limit, 25), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  clean_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  clean_q text := nullif(lower(btrim(coalesce(p_query, ''))), '');
  use_delivered_date boolean := clean_status = 'delivered_history';
  total_cnt integer := 0;
  summary_json jsonb;
  orders_json jsonb := '[]'::jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;

  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'Start date cannot be after end date.';
  end if;

  with scoped as (
    select
      o.*,
      om.discount as m_discount,
      om.units as m_units,
      om.delivered_units as m_delivered_units,
      om.net_amount as m_net_amount,
      om.delivered_amount as m_delivered_amount,
      om.is_active as m_is_active,
      om.is_open as m_is_open,
      om.is_not_delivered as m_is_not_delivered,
      om.is_partially_delivered as m_is_partially_delivered,
      om.is_delivered as m_is_delivered,
      case
        when o.kind = 'replenishment' then 'Stock order'
        when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then 'Shop'
        else coalesce(nullif(btrim(r.name), ''), 'Shop')
      end as eff_shop,
      case
        when o.kind = 'replenishment' then null
        when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then null
        else r.phone
      end as eff_phone,
      case
        when o.kind = 'replenishment' then null
        when actor.role = 'distributor' and r.distributor_id is distinct from actor.distributor_id then null
        else r.area
      end as eff_area,
      coalesce(nullif(btrim(d.business_name), ''), d.name) as eff_distributor,
      d.phone as eff_distributor_phone,
      e.name as eff_salesman
    from public.orders o
    join private.retail_order_metrics om on om.id = o.id
    left join public.retailers r on r.id = o.retailer_id
    left join public.distributors d on d.id = o.distributor_id
    left join public.employees e on e.id = o.employee_id
    where (
        actor.role = 'admin'
        or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id and o.kind = 'retail')
        or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = actor.user_id))
        or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
      )
      and (
        clean_status is null or clean_status = 'all'
        or (clean_status = 'open' and o.status in ('pending', 'approved', 'partially_delivered'))
        or (clean_status = 'pending' and o.status in ('pending', 'approved'))
        or (clean_status in ('delivered', 'delivered_history') and o.status = 'delivered')
        or (clean_status = 'cancelled' and o.status in ('cancelled', 'declined'))
        or o.status = clean_status
      )
      and (
        p_from is null
        or (
          case when use_delivered_date
            then (timezone('Asia/Kolkata', coalesce(o.delivered_at, o.created_at)))::date >= p_from
            else (timezone('Asia/Kolkata', o.created_at))::date >= p_from
          end
        )
      )
      and (
        p_to is null
        or (
          case when use_delivered_date
            then (timezone('Asia/Kolkata', coalesce(o.delivered_at, o.created_at)))::date <= p_to
            else (timezone('Asia/Kolkata', o.created_at))::date <= p_to
          end
        )
      )
  ),
  filtered as (
    select *
    from scoped s
    where clean_q is null
      or lower(coalesce(s.eff_shop, '')) like '%' || clean_q || '%'
      or lower(coalesce(s.eff_area, '')) like '%' || clean_q || '%'
      or lower(coalesce(s.eff_phone, '')) like '%' || clean_q || '%'
      or lower(coalesce(s.eff_distributor, '')) like '%' || clean_q || '%'
      or lower(coalesce(s.eff_salesman, '')) like '%' || clean_q || '%'
      or lower(s.id::text) like clean_q || '%'
  ),
  paged as (
    select *
    from filtered
    order by
      case when use_delivered_date then coalesce(delivered_at, created_at) else created_at end desc,
      id desc
    limit lim offset off
  )
  select
    (select count(*)::int from filtered),
    (
      select jsonb_build_object(
        'orders', count(*) filter (where kind = 'retail' and m_is_active),
        'pending', count(*) filter (where kind = 'retail' and m_is_open),
        'not_delivered', count(*) filter (where kind = 'retail' and m_is_not_delivered),
        'partially_delivered', count(*) filter (where kind = 'retail' and m_is_partially_delivered),
        'delivered', count(*) filter (where kind = 'retail' and m_is_delivered),
        'cancelled_or_declined', count(*) filter (where kind = 'retail' and not m_is_active),
        'units', coalesce(sum(m_units) filter (where kind = 'retail' and m_is_active), 0),
        'delivered_units', coalesce(sum(m_delivered_units) filter (where kind = 'retail' and m_is_active), 0),
        'pending_units', coalesce(sum(greatest(0, m_units - m_delivered_units)) filter (where kind = 'retail' and m_is_active), 0),
        'amount', coalesce(sum(m_net_amount) filter (where kind = 'retail' and m_is_active), 0),
        'delivered_amount', coalesce(sum(m_delivered_amount) filter (where kind = 'retail' and m_is_active), 0),
        'pending_amount', coalesce(sum(greatest(0::numeric, m_net_amount - m_delivered_amount)) filter (where kind = 'retail' and m_is_active), 0)
      )
      from filtered
    ),
    coalesce((
      select jsonb_agg(jsonb_build_object(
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
        'distributor_phone', o.eff_distributor_phone,
        'shop', o.eff_shop,
        'phone', o.eff_phone,
        'area', o.eff_area,
        'distributor', o.eff_distributor,
        'salesman', o.eff_salesman,
        'note', o.field_note,
        'discount', o.m_discount,
        'units', o.m_units,
        'delivered_units', o.m_delivered_units,
        'total', o.m_net_amount,
        'delivered_amount', o.m_delivered_amount,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id,
            'product_id', l.product_id,
            'collection', btrim(pc.name),
            'fragrance', btrim(pr.fragrance),
            'sku', btrim(pr.sku),
            'quantity', l.quantity,
            'delivered_quantity', l.delivered_quantity,
            'unit_price', l.unit_price,
            'added_by_role', l.added_by_role,
            'original_unit_price', l.original_unit_price,
            'price_edited', l.price_edited
          ) order by pc.sort_order, lower(btrim(pc.name)), lower(btrim(pr.fragrance)))
          from public.order_lines l
          join public.products pr on pr.id = l.product_id
          join public.product_collections pc on pc.id = pr.collection_id
          where l.order_id = o.id
        ), '[]'::jsonb),
        'mix', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', m.id,
            'collection', btrim(m.collection_name),
            'quantity', m.quantity,
            'delivered_quantity', m.delivered_quantity,
            'unit_price', m.unit_price,
            'added_by_role', m.added_by_role,
            'original_unit_price', m.original_unit_price,
            'price_edited', m.price_edited
          ) order by lower(btrim(m.collection_name)))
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
      ) order by
        case when use_delivered_date then coalesce(o.delivered_at, o.created_at) else o.created_at end desc,
        o.id desc)
      from paged o
    ), '[]'::jsonb)
  into total_cnt, summary_json, orders_json;

  return jsonb_build_object(
    'total_count', total_cnt,
    'limit', lim,
    'offset', off,
    'has_more', (off + lim) < total_cnt,
    'from', p_from,
    'to', p_to,
    'status', coalesce(clean_status, 'all'),
    'summary', summary_json,
    'orders', orders_json
  );
end
$$;

grant execute on function public.list_my_orders(date, date, text, text, integer, integer) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. ADMIN TEAM PAYOUTS: EDIT & VOID WITH AUDIT LOGS (Request D)
-- ═════════════════════════════════════════════════════════════════════════════

alter table public.employee_payments
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by uuid references auth.users(id),
  add column if not exists edited_by_name text,
  add column if not exists edit_count integer not null default 0,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id),
  add column if not exists voided_by_name text,
  add column if not exists void_reason text;

create index if not exists employee_payments_active_idx
  on public.employee_payments (employee_id, paid_on desc)
  where voided_at is null;

-- Tighten RLS: admins can see all payout rows (including voided for audit), employees see only their own active (non-voided) payouts
drop policy if exists employee_payment_read on public.employee_payments;
create policy employee_payment_read on public.employee_payments
  for select to authenticated
  using (private.is_admin() or (private.is_employee(employee_id) and voided_at is null));

-- Ensure authenticated cannot directly insert/update/delete employee_payments (all mutations via admin RPCs)
revoke insert, update, delete on public.employee_payments from authenticated;

-- Update private.record_payout to stamp created_by and write admin_audit_logs
create or replace function private.record_payout(
  p_request uuid,
  p_employee uuid,
  p_amount numeric,
  p_category text,
  p_paid_on date,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing uuid;
  created uuid;
  emp_name text;
  clean_notes text := nullif(btrim(coalesce(p_notes, '')), '');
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

  select coalesce(nullif(btrim(display_name), ''), name) into emp_name
  from public.employees where id = p_employee;
  if not found then
    raise exception 'Employee unavailable';
  end if;

  insert into public.employee_payments (
    employee_id, amount, category, paid_on, notes, request_key, created_by
  ) values (
    p_employee, round(p_amount, 2), p_category, p_paid_on, clean_notes, p_request, auth.uid()
  ) returning id into created;

  perform private.write_audit_log(
    'payouts',
    'payout_recorded',
    'employee_payment',
    created::text,
    format('Recorded %s payout of ₹%s for %s (%s)', p_category, round(p_amount, 2), emp_name, p_paid_on),
    clean_notes,
    null,
    jsonb_build_object(
      'employee_id', p_employee,
      'employee_name', emp_name,
      'amount', round(p_amount, 2),
      'category', p_category,
      'paid_on', p_paid_on,
      'notes', clean_notes
    )
  );

  return created;
end
$$;

-- Admin-only RPC to edit an existing payout (exact same validation rules as record_payout + full audit log)
create or replace function public.admin_update_payout(
  p_id uuid,
  p_employee uuid,
  p_amount numeric,
  p_category text,
  p_paid_on date,
  p_notes text default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.employee_payments%rowtype;
  old_emp_name text;
  new_emp_name text;
  clean_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  actor_lbl text;
  now_ts timestamptz := now();
  before_obj jsonb;
  after_obj jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can edit a payout';
  end if;

  if p_id is null then
    raise exception 'Payout not found';
  end if;

  select * into cur from public.employee_payments where id = p_id for update;
  if not found then
    raise exception 'Payout not found';
  end if;
  if cur.voided_at is not null then
    raise exception 'Cannot edit a voided payout';
  end if;

  -- Exact same validation rules as creating a payout
  if p_employee is null or p_amount is null or p_amount <= 0 or p_amount > 10000000
    or p_category not in ('salary', 'allowance', 'advance', 'expense', 'bonus')
    or p_paid_on is null or p_paid_on > (timezone('Asia/Kolkata', now()))::date
    or char_length(coalesce(p_notes, '')) > 500
    or char_length(coalesce(p_reason, '')) > 300 then
    raise exception 'Invalid payout';
  end if;

  select coalesce(nullif(btrim(display_name), ''), name) into new_emp_name
  from public.employees where id = p_employee;
  if not found then
    raise exception 'Employee unavailable';
  end if;

  select coalesce(nullif(btrim(display_name), ''), name) into old_emp_name
  from public.employees where id = cur.employee_id;

  actor_lbl := private.actor_display_name(auth.uid());

  before_obj := jsonb_build_object(
    'employee_id', cur.employee_id,
    'employee_name', old_emp_name,
    'amount', cur.amount,
    'category', cur.category,
    'paid_on', cur.paid_on,
    'notes', cur.notes
  );

  update public.employee_payments
  set employee_id = p_employee,
      amount = round(p_amount, 2),
      category = p_category,
      paid_on = p_paid_on,
      notes = clean_notes,
      edited_at = now_ts,
      edited_by = auth.uid(),
      edited_by_name = actor_lbl,
      edit_count = edit_count + 1
  where id = cur.id;

  after_obj := jsonb_build_object(
    'employee_id', p_employee,
    'employee_name', new_emp_name,
    'amount', round(p_amount, 2),
    'category', p_category,
    'paid_on', p_paid_on,
    'notes', clean_notes,
    'edited_at', now_ts,
    'edited_by', auth.uid(),
    'edited_by_name', actor_lbl,
    'edit_count', cur.edit_count + 1
  );

  perform private.write_audit_log(
    'payouts',
    'payout_edited',
    'employee_payment',
    cur.id::text,
    format('Edited payout for %s: ₹%s -> ₹%s (%s)', new_emp_name, cur.amount, round(p_amount, 2), p_category),
    clean_reason,
    before_obj,
    after_obj
  );

  return jsonb_build_object(
    'id', cur.id,
    'employee_id', p_employee,
    'employee_name', new_emp_name,
    'amount', round(p_amount, 2),
    'category', p_category,
    'paid_on', p_paid_on,
    'notes', clean_notes,
    'edited_at', now_ts,
    'edited_by', auth.uid(),
    'edited_by_name', actor_lbl,
    'edit_count', cur.edit_count + 1
  );
end
$$;

grant execute on function public.admin_update_payout(uuid, uuid, numeric, text, date, text, text) to authenticated;

-- Admin-only RPC to void a payout (soft-void so audit trail is preserved; excluded from all totals)
create or replace function public.admin_void_payout(
  p_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.employee_payments%rowtype;
  emp_name text;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  actor_lbl text;
  now_ts timestamptz := now();
  before_obj jsonb;
  after_obj jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can void a payout';
  end if;

  if p_id is null then
    raise exception 'Payout not found';
  end if;
  if char_length(coalesce(p_reason, '')) > 300 then
    raise exception 'Void reason is too long';
  end if;

  select * into cur from public.employee_payments where id = p_id for update;
  if not found then
    raise exception 'Payout not found';
  end if;
  if cur.voided_at is not null then
    raise exception 'Payout is already voided';
  end if;

  select coalesce(nullif(btrim(display_name), ''), name) into emp_name
  from public.employees where id = cur.employee_id;

  actor_lbl := private.actor_display_name(auth.uid());

  before_obj := jsonb_build_object(
    'employee_id', cur.employee_id,
    'employee_name', emp_name,
    'amount', cur.amount,
    'category', cur.category,
    'paid_on', cur.paid_on,
    'notes', cur.notes,
    'voided_at', null
  );

  update public.employee_payments
  set voided_at = now_ts,
      voided_by = auth.uid(),
      voided_by_name = actor_lbl,
      void_reason = clean_reason
  where id = cur.id;

  after_obj := jsonb_build_object(
    'employee_id', cur.employee_id,
    'employee_name', emp_name,
    'amount', cur.amount,
    'category', cur.category,
    'paid_on', cur.paid_on,
    'notes', cur.notes,
    'voided_at', now_ts,
    'voided_by', auth.uid(),
    'voided_by_name', actor_lbl,
    'void_reason', clean_reason
  );

  perform private.write_audit_log(
    'payouts',
    'payout_voided',
    'employee_payment',
    cur.id::text,
    format('Voided %s payout of ₹%s for %s (%s)', cur.category, cur.amount, emp_name, cur.paid_on),
    clean_reason,
    before_obj,
    after_obj
  );

  return jsonb_build_object(
    'id', cur.id,
    'voided_at', now_ts,
    'voided_by', auth.uid(),
    'voided_by_name', actor_lbl,
    'void_reason', clean_reason
  );
end
$$;

grant execute on function public.admin_void_payout(uuid, text) to authenticated;

-- Update admin_payroll_and_payouts: exclude voided payouts from ALL totals & active list, expose edited_at/edited_by & voided_payouts
create or replace function public.admin_payroll_and_payouts(
  p_month text default null,
  p_employee uuid default null,
  p_category text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  target_month text;
  m_start date;
  m_end date;
  days_in_month integer;
  clean_cat text := nullif(lower(btrim(coalesce(p_category, ''))), '');
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view payroll and payouts';
  end if;
  if p_month is not null and p_month ~ '^\d{4}-\d{2}$' then target_month := p_month;
  elsif p_month is not null and p_month ~ '^\d{4}-\d{2}-\d{2}$' then target_month := substr(p_month, 1, 7);
  else target_month := to_char(ist_today, 'YYYY-MM');
  end if;
  m_start := to_date(target_month || '-01', 'YYYY-MM-DD');
  m_end := (m_start + interval '1 month - 1 day')::date;
  days_in_month := extract(day from m_end)::integer;

  return jsonb_build_object(
    'month', target_month,
    'days_in_month', days_in_month,
    'summaries', coalesce((
      select jsonb_agg(item order by lower(item ->> 'name')) from (
        select
          e.id,
          coalesce(nullif(btrim(e.display_name), ''), e.name) as emp_name,
          e.monthly_salary,
          e.daily_allowance,
          e.allowance_basis,
          e.unpaid_leave_deduct,
          (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'present') as present_days,
          (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'present' and a.market_visit) as market_days,
          (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'unpaid_leave') as unpaid_days,
          coalesce((
            select sum(ep.amount)
            from public.employee_payments ep
            where ep.employee_id = e.id
              and ep.voided_at is null
              and coalesce(ep.paid_on, ist_today) between m_start and m_end
          ), 0) as paid_total
        from public.employees e
        where e.active and (p_employee is null or e.id = p_employee)
      ) s,
      lateral (
        select jsonb_build_object(
          'employee_id', s.id,
          'name', s.emp_name,
          'monthly_salary', s.monthly_salary,
          'daily_allowance', s.daily_allowance,
          'allowance_basis', s.allowance_basis,
          'present_days', s.present_days,
          'market_days', s.market_days,
          'unpaid_days', s.unpaid_days,
          'unpaid_deduction', case when s.unpaid_leave_deduct then round((s.monthly_salary / greatest(days_in_month, 1)) * s.unpaid_days, 2) else 0 end,
          'earned_allowance', (case when s.allowance_basis = 'market' then s.market_days else s.present_days end) * s.daily_allowance,
          'paid_total', s.paid_total,
          'estimated_remaining', round(
            s.monthly_salary
            - (case when s.unpaid_leave_deduct then (s.monthly_salary / greatest(days_in_month, 1)) * s.unpaid_days else 0 end)
            + ((case when s.allowance_basis = 'market' then s.market_days else s.present_days end) * s.daily_allowance)
            - s.paid_total,
            2
          )
        ) as item
      ) calc
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ep.id,
        'employee_id', ep.employee_id,
        'employee_name', coalesce(nullif(btrim(e.display_name), ''), e.name),
        'category', ep.category,
        'amount', ep.amount,
        'paid_on', ep.paid_on,
        'notes', ep.notes,
        'edited_at', ep.edited_at,
        'edited_by', ep.edited_by,
        'edited_by_name', ep.edited_by_name,
        'edit_count', ep.edit_count
      ) order by ep.paid_on desc nulls last, ep.created_at desc, ep.id desc)
      from public.employee_payments ep
      join public.employees e on e.id = ep.employee_id
      where ep.voided_at is null
        and coalesce(ep.paid_on, ist_today) between m_start and m_end
        and (p_employee is null or ep.employee_id = p_employee)
        and (clean_cat is null or clean_cat = 'all' or ep.category = clean_cat)
    ), '[]'::jsonb),
    'voided_payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ep.id,
        'employee_id', ep.employee_id,
        'employee_name', coalesce(nullif(btrim(e.display_name), ''), e.name),
        'category', ep.category,
        'amount', ep.amount,
        'paid_on', ep.paid_on,
        'notes', ep.notes,
        'voided_at', ep.voided_at,
        'voided_by', ep.voided_by,
        'voided_by_name', ep.voided_by_name,
        'void_reason', ep.void_reason
      ) order by ep.voided_at desc, ep.id desc)
      from public.employee_payments ep
      join public.employees e on e.id = ep.employee_id
      where ep.voided_at is not null
        and coalesce(ep.paid_on, ist_today) between m_start and m_end
        and (p_employee is null or ep.employee_id = p_employee)
        and (clean_cat is null or clean_cat = 'all' or ep.category = clean_cat)
    ), '[]'::jsonb)
  );
end
$$;

-- Update my_pay so salesmen never see voided payouts or include them in paid_this_month
create or replace function public.my_pay()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  emp public.employees%rowtype;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see your pay';
  end if;
  if actor.employee_id is null then
    return jsonb_build_object('employee', null, 'paid_this_month', 0, 'payments', '[]'::jsonb);
  end if;
  select * into emp from public.employees where id = actor.employee_id;
  return jsonb_build_object(
    'employee', jsonb_build_object(
      'name', coalesce(nullif(btrim(emp.display_name), ''), emp.name),
      'monthly_salary', emp.monthly_salary,
      'daily_allowance', emp.daily_allowance,
      'allowance_basis', emp.allowance_basis
    ),
    'paid_this_month', coalesce((
      select sum(p.amount)
      from public.employee_payments p
      where p.employee_id = actor.employee_id
        and p.voided_at is null
        and p.paid_on >= month_start
    ), 0),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id,
        'paid_on', x.paid_on,
        'amount', x.amount,
        'category', x.category,
        'notes', x.notes,
        'edited_at', x.edited_at
      ) order by x.paid_on desc nulls last, x.id)
      from (
        select p.*
        from public.employee_payments p
        where p.employee_id = actor.employee_id
          and p.voided_at is null
        order by p.paid_on desc nulls last, p.id
        limit 60
      ) x
    ), '[]'::jsonb)
  );
end
$$;
