-- 0.1.21 Phase 2: Company Warehouse & Contractor Stock (finished SKUs),
-- stock_order_dispatches, UNIQUE(stock_order_id, product_id), atomic transfers,
-- concurrency-safe physical count reconciliation, and upgraded stock-order fulfillment.
-- Distributor stock_movements remains strictly distributor-scoped (0.1.19/0.1.20 safe).

-- ============================================================
-- 1. Extend suppliers & procurement + admin-only RLS
-- ============================================================
alter table public.suppliers
  add column if not exists code text,
  add column if not exists contact_person text,
  add column if not exists city text,
  add column if not exists gstin text,
  add column if not exists arrangement text,
  add column if not exists active boolean not null default true,
  add column if not exists notes text,
  add column if not exists created_at timestamptz not null default now();

create unique index if not exists suppliers_code_uidx on public.suppliers (code) where code is not null;

alter table public.suppliers drop constraint if exists suppliers_arrangement_check;
alter table public.suppliers add constraint suppliers_arrangement_check
  check (arrangement is null or arrangement in ('job_work', 'finished', 'packing'));

alter table public.procurement drop constraint if exists procurement_arrangement_check;
alter table public.procurement add constraint procurement_arrangement_check
  check (arrangement is null or arrangement in ('finished', 'job_work', 'packing'));

grant select on public.suppliers, public.procurement, public.procurement_lines to authenticated;
drop policy if exists suppliers_admin_read on public.suppliers;
create policy suppliers_admin_read on public.suppliers for select to authenticated using (private.is_admin());
drop policy if exists procurement_admin_read on public.procurement;
create policy procurement_admin_read on public.procurement for select to authenticated using (private.is_admin());
drop policy if exists procurement_lines_admin_read on public.procurement_lines;
create policy procurement_lines_admin_read on public.procurement_lines for select to authenticated using (private.is_admin());

-- ============================================================
-- 2. Company Warehouses & Contractors (stock_locations)
-- ============================================================
create table if not exists public.stock_locations (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null check (char_length(btrim(name)) between 1 and 140),
  kind text not null check (kind in ('company_warehouse', 'contractor')),
  supplier_id uuid unique references public.suppliers (id),
  contact_person text,
  phone text,
  city text,
  address text,
  arrangement text check (arrangement is null or arrangement in ('job_work', 'finished', 'packing')),
  gstin text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Seed default company warehouse if none exists yet.
insert into public.stock_locations (code, name, kind, city, active)
select 'MAIN-WH', 'PrayPure Main Warehouse', 'company_warehouse', 'Ahmedabad', true
where not exists (select 1 from public.stock_locations where kind = 'company_warehouse');

alter table public.stock_locations enable row level security;
revoke all on public.stock_locations from public, anon, authenticated;
grant select on public.stock_locations to authenticated;
drop policy if exists stock_locations_admin_read on public.stock_locations;
create policy stock_locations_admin_read on public.stock_locations for select to authenticated using (private.is_admin());

-- ============================================================
-- 3. Company/Contractor Stock Movements & Reorder Levels
-- ============================================================
create table if not exists public.stock_order_dispatches (
  id uuid primary key default gen_random_uuid(),
  request_key text unique not null,
  stock_order_id uuid not null references public.stock_orders (id) on delete cascade,
  source_location_id uuid references public.stock_locations (id),
  challan_ref text,
  note text,
  dispatched_by uuid not null references auth.users (id),
  dispatched_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references auth.users (id),
  reverse_reason text
);

create table if not exists public.stock_order_dispatch_lines (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.stock_order_dispatches (id) on delete cascade,
  stock_order_line_id uuid references public.stock_order_lines (id) on delete set null,
  product_id uuid not null references public.products (id),
  units integer not null check (units > 0)
);

alter table public.stock_order_dispatches enable row level security;
alter table public.stock_order_dispatch_lines enable row level security;
revoke all on public.stock_order_dispatches, public.stock_order_dispatch_lines from public, anon, authenticated;
grant select on public.stock_order_dispatches, public.stock_order_dispatch_lines to authenticated;

drop policy if exists so_dispatches_read on public.stock_order_dispatches;
create policy so_dispatches_read on public.stock_order_dispatches for select to authenticated
using (
  private.is_admin()
  or exists (
    select 1 from public.stock_orders so
    where so.id = stock_order_dispatches.stock_order_id
      and private.stock_owner(so.distributor_id)
  )
);

drop policy if exists so_dispatch_lines_read on public.stock_order_dispatch_lines;
create policy so_dispatch_lines_read on public.stock_order_dispatch_lines for select to authenticated
using (
  private.is_admin()
  or exists (
    select 1 from public.stock_order_dispatches d
    join public.stock_orders so on so.id = d.stock_order_id
    where d.id = stock_order_dispatch_lines.dispatch_id
      and private.stock_owner(so.distributor_id)
  )
);

create table if not exists public.company_stock_movements (
  id uuid primary key default gen_random_uuid(),
  request_key text unique not null,
  location_id uuid not null references public.stock_locations (id),
  product_id uuid not null references public.products (id),
  delta integer not null check (delta <> 0),
  reason text not null check (reason in (
    'opening', 'production_inward', 'purchase_inward',
    'transfer_in', 'transfer_out',
    'dispatch_to_distributor', 'dispatch_reversed',
    'wastage', 'damage', 'sample', 'adjustment', 'count_reconciliation'
  )),
  batch_ref text,
  challan_ref text,
  counterparty_location_id uuid references public.stock_locations (id),
  distributor_id uuid references public.distributors (id),
  stock_order_id uuid references public.stock_orders (id),
  dispatch_id uuid references public.stock_order_dispatches (id),
  unit_cost numeric(12,2) check (unit_cost is null or unit_cost >= 0),
  note text,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create index if not exists company_stock_mov_loc_prod_idx on public.company_stock_movements (location_id, product_id);
create index if not exists company_stock_mov_prod_created_idx on public.company_stock_movements (product_id, created_at desc);

create table if not exists public.company_stock_levels (
  location_id uuid not null references public.stock_locations (id),
  product_id uuid not null references public.products (id),
  reorder_level integer not null default 0 check (reorder_level >= 0),
  updated_at timestamptz not null default now(),
  primary key (location_id, product_id)
);

alter table public.company_stock_movements enable row level security;
alter table public.company_stock_levels enable row level security;
revoke all on public.company_stock_movements, public.company_stock_levels from public, anon, authenticated;
grant select on public.company_stock_movements, public.company_stock_levels to authenticated;

drop policy if exists company_stock_mov_admin_read on public.company_stock_movements;
create policy company_stock_mov_admin_read on public.company_stock_movements for select to authenticated using (private.is_admin());
drop policy if exists company_stock_lvl_admin_read on public.company_stock_levels;
create policy company_stock_lvl_admin_read on public.company_stock_levels for select to authenticated using (private.is_admin());

-- Enforce unique (stock_order_id, product_id) on stock_order_lines (P0.4).
create unique index if not exists stock_order_lines_order_product_uidx
  on public.stock_order_lines (stock_order_id, product_id);

-- Per-location SKU balance view (admin-only via security_invoker).
create or replace view public.company_stock_by_location_sku
with (security_invoker = true) as
select
  m.location_id,
  sl.code as location_code,
  sl.name as location_name,
  sl.kind as location_kind,
  m.product_id,
  coalesce(sum(m.delta), 0)::integer as current_stock,
  coalesce(l.reorder_level, 0)::integer as reorder_level
from public.company_stock_movements m
join public.stock_locations sl on sl.id = m.location_id
left join public.company_stock_levels l on l.location_id = m.location_id and l.product_id = m.product_id
group by m.location_id, sl.code, sl.name, sl.kind, m.product_id, l.reorder_level;

revoke all on public.company_stock_by_location_sku from public, anon;
grant select on public.company_stock_by_location_sku to authenticated;

-- ============================================================
-- 4. Stock Locations CRUD RPCs
-- ============================================================
create or replace function public.admin_list_stock_locations(p_include_inactive boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view stock locations';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sl.id,
      'code', sl.code,
      'name', sl.name,
      'kind', sl.kind,
      'contact_person', sl.contact_person,
      'phone', sl.phone,
      'city', sl.city,
      'address', sl.address,
      'arrangement', sl.arrangement,
      'gstin', sl.gstin,
      'notes', sl.notes,
      'active', sl.active,
      'sku_count', (
        select count(*)::int from (
          select m.product_id from public.company_stock_movements m
          where m.location_id = sl.id group by m.product_id having sum(m.delta) > 0
        ) x
      ),
      'total_units', coalesce((
        select sum(m.delta)::int from public.company_stock_movements m where m.location_id = sl.id
      ), 0)
    ) order by sl.active desc, case when sl.kind = 'company_warehouse' then 0 else 1 end, lower(sl.name))
    from public.stock_locations sl
    where coalesce(p_include_inactive, false) or sl.active
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_list_stock_locations(boolean) from public, anon;
grant execute on function public.admin_list_stock_locations(boolean) to authenticated;

create or replace function public.admin_upsert_stock_location(
  p_id uuid default null,
  p_name text default null,
  p_kind text default 'contractor',
  p_contact_person text default null,
  p_phone text default null,
  p_city text default null,
  p_address text default null,
  p_arrangement text default null,
  p_gstin text default null,
  p_notes text default null,
  p_active boolean default true
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_kind text := lower(btrim(coalesce(p_kind, 'contractor')));
  clean_arr text := nullif(lower(btrim(coalesce(p_arrangement, ''))), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  cur public.stock_locations%rowtype;
  out_id uuid;
  gen_code text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can manage warehouses and contractors';
  end if;
  if clean_name is null or char_length(clean_name) > 140 then
    raise exception 'Enter a valid name';
  end if;
  if clean_kind not in ('company_warehouse', 'contractor') then
    raise exception 'Choose Company Warehouse or Contractor';
  end if;
  if clean_arr is not null and clean_arr not in ('job_work', 'finished', 'packing') then
    raise exception 'Invalid contractor arrangement';
  end if;

  if p_id is null then
    gen_code := (case when clean_kind = 'company_warehouse' then 'WH-' else 'CON-' end)
      || upper(substr(regexp_replace(clean_name, '[^a-zA-Z0-9]', '', 'g'), 1, 5))
      || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
    insert into public.stock_locations (
      code, name, kind, contact_person, phone, city, address, arrangement, gstin, notes, active
    ) values (
      gen_code, clean_name, clean_kind,
      nullif(btrim(coalesce(p_contact_person, '')), ''),
      clean_phone,
      nullif(btrim(coalesce(p_city, '')), ''),
      nullif(btrim(coalesce(p_address, '')), ''),
      case when clean_kind = 'contractor' then coalesce(clean_arr, 'job_work') else null end,
      nullif(upper(btrim(coalesce(p_gstin, ''))), ''),
      nullif(btrim(coalesce(p_notes, '')), ''),
      coalesce(p_active, true)
    ) returning id into out_id;

    perform private.write_audit_log(
      'company_stock', 'create_location', 'stock_locations', out_id::text,
      format('Added %s "%s"', case when clean_kind = 'company_warehouse' then 'warehouse' else 'contractor' end, clean_name)
    );
    return out_id;
  else
    select * into cur from public.stock_locations where id = p_id for update;
    if not found then raise exception 'Location not found'; end if;

    update public.stock_locations
    set name = clean_name,
        kind = clean_kind,
        contact_person = nullif(btrim(coalesce(p_contact_person, '')), ''),
        phone = clean_phone,
        city = nullif(btrim(coalesce(p_city, '')), ''),
        address = nullif(btrim(coalesce(p_address, '')), ''),
        arrangement = case when clean_kind = 'contractor' then coalesce(clean_arr, cur.arrangement, 'job_work') else null end,
        gstin = nullif(upper(btrim(coalesce(p_gstin, ''))), ''),
        notes = nullif(btrim(coalesce(p_notes, '')), ''),
        active = coalesce(p_active, true)
    where id = p_id;

    perform private.write_audit_log(
      'company_stock', 'update_location', 'stock_locations', p_id::text,
      format('Updated %s "%s"', case when clean_kind = 'company_warehouse' then 'warehouse' else 'contractor' end, clean_name),
      null,
      jsonb_build_object('name', cur.name, 'active', cur.active),
      jsonb_build_object('name', clean_name, 'active', coalesce(p_active, true))
    );
    return p_id;
  end if;
end
$fn$;

revoke all on function public.admin_upsert_stock_location(uuid, text, text, text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.admin_upsert_stock_location(uuid, text, text, text, text, text, text, text, text, text, boolean) to authenticated;

-- ============================================================
-- 5. Company & Contractor Stock Overview, Inward, Transfer, Count, History
-- ============================================================
create or replace function public.admin_company_stock_overview(
  p_location uuid default null,
  p_collection text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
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
      sl.name as location_name,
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
      pr.sku,
      pc.id as collection_id,
      pc.name as collection_name,
      pr.fragrance,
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
      ) order by lower(s.collection_name), lower(s.fragrance))
      from sku_rows s
    ), '[]'::jsonb)
  ) into res;

  return res;
end
$fn$;

revoke all on function public.admin_company_stock_overview(uuid, text) from public, anon;
grant execute on function public.admin_company_stock_overview(uuid, text) to authenticated;

create or replace function public.admin_record_company_stock_batch(
  p_request text,
  p_location uuid,
  p_reason text,
  p_lines jsonb,
  p_batch_ref text default null,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  loc public.stock_locations%rowtype;
  clean_req text := nullif(btrim(coalesce(p_request, '')), '');
  clean_reason text := lower(btrim(coalesce(p_reason, '')));
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  elem jsonb;
  v_pid uuid;
  v_delta integer;
  v_cost numeric;
  v_idx integer := 0;
  v_cur integer;
  v_posted integer := 0;
  v_total_abs integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can record company stock';
  end if;
  if clean_req is null or char_length(clean_req) > 120 then
    raise exception 'Invalid request key';
  end if;
  if clean_reason not in ('opening', 'production_inward', 'purchase_inward', 'wastage', 'damage', 'sample', 'adjustment') then
    raise exception 'Invalid stock movement reason';
  end if;
  if clean_reason in ('wastage', 'damage', 'sample', 'adjustment') and char_length(coalesce(clean_note, '')) < 3 then
    raise exception 'Enter a short reason for wastage, damage, sample, or adjustment';
  end if;
  select * into loc from public.stock_locations where id = p_location and active;
  if not found then
    raise exception 'Choose an active warehouse or contractor';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 100 then
    raise exception 'Add at least 1 product line';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(clean_req, 51));
  if exists (select 1 from public.company_stock_movements where request_key like clean_req || ':%') then
    return jsonb_build_object('posted', 0, 'duplicate', true);
  end if;

  for elem in select value from jsonb_array_elements(p_lines) loop
    v_idx := v_idx + 1;
    v_pid := nullif(elem ->> 'product_id', '')::uuid;
    v_delta := (elem ->> 'delta')::integer;
    v_cost := nullif(elem ->> 'unit_cost', '')::numeric;

    if v_pid is null or not exists (select 1 from public.products where id = v_pid) then
      raise exception 'Unknown product in line %', v_idx;
    end if;
    if v_delta is null or v_delta = 0 or abs(v_delta) > 500000 then
      raise exception 'Enter a valid non-zero quantity';
    end if;
    if clean_reason in ('opening', 'production_inward', 'purchase_inward') and v_delta < 0 then
      raise exception 'Inward quantities must be positive';
    end if;
    if clean_reason in ('wastage', 'damage', 'sample') and v_delta > 0 then
      v_delta := -v_delta;
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_location::text || ':' || v_pid::text, 52));
    if v_delta < 0 then
      select coalesce(sum(delta), 0)::integer into v_cur
      from public.company_stock_movements
      where location_id = p_location and product_id = v_pid;
      if v_cur + v_delta < 0 then
        raise exception 'Not enough stock at % (on hand: % boxes)', loc.name, v_cur;
      end if;
    end if;

    insert into public.company_stock_movements (
      request_key, location_id, product_id, delta, reason, batch_ref, unit_cost, note, created_by
    ) values (
      clean_req || ':' || v_idx,
      p_location, v_pid, v_delta, clean_reason,
      nullif(btrim(coalesce(p_batch_ref, '')), ''),
      v_cost, clean_note, auth.uid()
    );
    v_posted := v_posted + 1;
    v_total_abs := v_total_abs + abs(v_delta);
  end loop;

  perform private.write_audit_log(
    'company_stock', clean_reason, 'stock_locations', p_location::text,
    format('Recorded %s at %s (%s SKU lines, %s boxes)', replace(clean_reason, '_', ' '), loc.name, v_posted, v_total_abs),
    clean_note,
    null,
    jsonb_build_object('location', loc.name, 'reason', clean_reason, 'lines', v_posted, 'boxes', v_total_abs, 'batch_ref', p_batch_ref)
  );

  return jsonb_build_object('posted', v_posted, 'boxes', v_total_abs, 'duplicate', false);
end
$fn$;

revoke all on function public.admin_record_company_stock_batch(text, uuid, text, jsonb, text, text) from public, anon;
grant execute on function public.admin_record_company_stock_batch(text, uuid, text, jsonb, text, text) to authenticated;

create or replace function public.admin_transfer_company_stock(
  p_request text,
  p_from_location uuid,
  p_to_kind text,
  p_to_location uuid default null,
  p_to_distributor uuid default null,
  p_lines jsonb default '[]'::jsonb,
  p_challan_ref text default null,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  src public.stock_locations%rowtype;
  dst_loc public.stock_locations%rowtype;
  dst_dist public.distributors%rowtype;
  clean_req text := nullif(btrim(coalesce(p_request, '')), '');
  clean_kind text := lower(btrim(coalesce(p_to_kind, '')));
  clean_challan text := nullif(btrim(coalesce(p_challan_ref, '')), '');
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  elem jsonb;
  v_pid uuid;
  v_units integer;
  v_cur integer;
  v_idx integer := 0;
  v_total integer := 0;
  dst_label text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can transfer company stock';
  end if;
  if clean_req is null or char_length(clean_req) > 120 then
    raise exception 'Invalid request key';
  end if;
  select * into src from public.stock_locations where id = p_from_location and active;
  if not found then raise exception 'Choose an active source location'; end if;

  if clean_kind = 'location' then
    if p_to_location is null or p_to_location = p_from_location then
      raise exception 'Choose a different destination warehouse or contractor';
    end if;
    select * into dst_loc from public.stock_locations where id = p_to_location and active;
    if not found then raise exception 'Destination location not found'; end if;
    dst_label := dst_loc.name;
  elsif clean_kind = 'distributor' then
    select * into dst_dist from public.distributors where id = p_to_distributor and active;
    if not found then raise exception 'Choose an active distributor'; end if;
    dst_label := coalesce(nullif(btrim(dst_dist.business_name), ''), dst_dist.name);
  else
    raise exception 'Invalid transfer destination type';
  end if;

  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 100 then
    raise exception 'Add at least 1 product line';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(clean_req, 53));
  if exists (select 1 from public.company_stock_movements where request_key like clean_req || ':%') then
    return jsonb_build_object('transferred', 0, 'duplicate', true);
  end if;

  for elem in
    select value from jsonb_array_elements(p_lines) order by value ->> 'product_id'
  loop
    v_idx := v_idx + 1;
    v_pid := nullif(elem ->> 'product_id', '')::uuid;
    v_units := (elem ->> 'units')::integer;
    if v_pid is null or not exists (select 1 from public.products where id = v_pid) then
      raise exception 'Unknown product in transfer line';
    end if;
    if v_units is null or v_units < 1 or v_units > 500000 then
      raise exception 'Enter a valid quantity (> 0)';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_from_location::text || ':' || v_pid::text, 52));
    select coalesce(sum(delta), 0)::integer into v_cur
    from public.company_stock_movements
    where location_id = p_from_location and product_id = v_pid;
    if v_cur < v_units then
      raise exception 'Insufficient stock at % (on hand: % boxes, requested: % boxes)', src.name, v_cur, v_units;
    end if;

    if clean_kind = 'location' then
      insert into public.company_stock_movements (
        request_key, location_id, product_id, delta, reason, challan_ref,
        counterparty_location_id, note, created_by
      ) values (
        clean_req || ':' || v_idx || ':out', p_from_location, v_pid, -v_units, 'transfer_out',
        clean_challan, p_to_location, clean_note, auth.uid()
      );
      insert into public.company_stock_movements (
        request_key, location_id, product_id, delta, reason, challan_ref,
        counterparty_location_id, note, created_by
      ) values (
        clean_req || ':' || v_idx || ':in', p_to_location, v_pid, v_units, 'transfer_in',
        clean_challan, p_from_location, clean_note, auth.uid()
      );
    else
      insert into public.company_stock_movements (
        request_key, location_id, product_id, delta, reason, challan_ref,
        distributor_id, note, created_by
      ) values (
        clean_req || ':' || v_idx || ':out', p_from_location, v_pid, -v_units, 'dispatch_to_distributor',
        clean_challan, p_to_distributor, clean_note, auth.uid()
      );
      -- Credit distributor stock using reason = 'received' so stock_by_distributor_sku stays balanced.
      insert into public.stock_movements (
        distributor_id, product_id, delta, reason, source_key, created_by, note
      ) values (
        p_to_distributor, v_pid, v_units, 'received',
        'company_transfer:' || clean_req || ':' || v_idx,
        auth.uid(),
        coalesce(clean_note, format('Dispatched from %s%s', src.name, case when clean_challan is not null then ' · ' || clean_challan else '' end))
      ) on conflict (source_key) do nothing;
    end if;
    v_total := v_total + v_units;
  end loop;

  perform private.write_audit_log(
    'company_stock',
    case when clean_kind = 'distributor' then 'dispatch_to_distributor' else 'transfer_stock' end,
    'stock_locations', p_from_location::text,
    format('Transferred %s boxes (%s SKUs) from %s to %s', v_total, v_idx, src.name, dst_label),
    clean_note,
    null,
    jsonb_build_object('from', src.name, 'to', dst_label, 'to_kind', clean_kind, 'boxes', v_total, 'challan_ref', clean_challan)
  );

  return jsonb_build_object('transferred', v_idx, 'boxes', v_total, 'duplicate', false);
end
$fn$;

revoke all on function public.admin_transfer_company_stock(text, uuid, text, uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.admin_transfer_company_stock(text, uuid, text, uuid, uuid, jsonb, text, text) to authenticated;

create or replace function public.admin_reconcile_company_stock(
  p_request text,
  p_location uuid,
  p_counts jsonb,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  loc public.stock_locations%rowtype;
  clean_req text := nullif(btrim(coalesce(p_request, '')), '');
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  elem jsonb;
  v_pid uuid;
  v_counted integer;
  v_expected integer;
  v_book integer;
  v_delta integer;
  v_idx integer := 0;
  v_adjusted integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can reconcile company stock';
  end if;
  if clean_req is null or char_length(clean_req) > 120 then raise exception 'Invalid request key'; end if;
  select * into loc from public.stock_locations where id = p_location and active;
  if not found then raise exception 'Choose an active location'; end if;
  if jsonb_typeof(p_counts) is distinct from 'array' or jsonb_array_length(p_counts) < 1 then
    raise exception 'Enter at least one SKU count';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(clean_req, 54));
  if exists (select 1 from public.company_stock_movements where request_key like clean_req || ':%') then
    return jsonb_build_object('adjusted', 0, 'duplicate', true);
  end if;

  for elem in select value from jsonb_array_elements(p_counts) order by value ->> 'product_id' loop
    v_idx := v_idx + 1;
    v_pid := nullif(elem ->> 'product_id', '')::uuid;
    v_counted := (elem ->> 'counted_units')::integer;
    v_expected := nullif(elem ->> 'expected_book_units', '')::integer;

    if v_pid is null or v_counted is null or v_counted < 0 or v_counted > 500000 then
      raise exception 'Invalid count entry';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_location::text || ':' || v_pid::text, 52));
    select coalesce(sum(delta), 0)::integer into v_book
    from public.company_stock_movements
    where location_id = p_location and product_id = v_pid;

    if v_expected is not null and v_expected <> v_book then
      raise exception 'Stock changed while you were counting (expected % boxes, now % boxes). Refresh and review counts before saving.', v_expected, v_book;
    end if;

    v_delta := v_counted - v_book;
    if v_delta <> 0 then
      insert into public.company_stock_movements (
        request_key, location_id, product_id, delta, reason, note, created_by
      ) values (
        clean_req || ':' || v_idx,
        p_location, v_pid, v_delta, 'count_reconciliation',
        coalesce(clean_note, format('Physical count: %s -> %s boxes', v_book, v_counted)),
        auth.uid()
      );
      v_adjusted := v_adjusted + 1;
    end if;
  end loop;

  perform private.write_audit_log(
    'company_stock', 'count_reconciliation', 'stock_locations', p_location::text,
    format('Physical stock count at %s (%s SKUs adjusted)', loc.name, v_adjusted),
    clean_note
  );

  return jsonb_build_object('adjusted', v_adjusted, 'duplicate', false);
end
$fn$;

revoke all on function public.admin_reconcile_company_stock(text, uuid, jsonb, text) from public, anon;
grant execute on function public.admin_reconcile_company_stock(text, uuid, jsonb, text) to authenticated;

create or replace function public.admin_set_company_reorder_level(
  p_location uuid,
  p_product uuid,
  p_level integer
) returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can set reorder levels';
  end if;
  if p_level is null or p_level < 0 or p_level > 500000 then
    raise exception 'Reorder level must be 0 or higher';
  end if;
  insert into public.company_stock_levels (location_id, product_id, reorder_level, updated_at)
  values (p_location, p_product, p_level, now())
  on conflict (location_id, product_id) do update
  set reorder_level = excluded.reorder_level, updated_at = now();
  return p_level;
end
$fn$;

revoke all on function public.admin_set_company_reorder_level(uuid, uuid, integer) from public, anon;
grant execute on function public.admin_set_company_reorder_level(uuid, uuid, integer) to authenticated;

create or replace function public.admin_company_stock_history(
  p_product uuid default null,
  p_location uuid default null,
  p_limit integer default 60
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 60), 150));
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view company stock history';
  end if;
  return coalesce((
    select jsonb_agg(item order by item ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', m.id,
        'location_id', m.location_id,
        'location_name', sl.name,
        'location_kind', sl.kind,
        'product_id', m.product_id,
        'sku', pr.sku,
        'collection', pc.name,
        'fragrance', pr.fragrance,
        'delta', m.delta,
        'reason', m.reason,
        'batch_ref', m.batch_ref,
        'challan_ref', m.challan_ref,
        'counterparty_name', cp.name,
        'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'note', m.note,
        'created_by_name', private.actor_display_name(m.created_by),
        'created_at', m.created_at
      ) as item
      from public.company_stock_movements m
      join public.stock_locations sl on sl.id = m.location_id
      join public.products pr on pr.id = m.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      left join public.stock_locations cp on cp.id = m.counterparty_location_id
      left join public.distributors d on d.id = m.distributor_id
      where (p_product is null or m.product_id = p_product)
        and (p_location is null or m.location_id = p_location)
      order by m.created_at desc, m.id desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_company_stock_history(uuid, uuid, integer) from public, anon;
grant execute on function public.admin_company_stock_history(uuid, uuid, integer) to authenticated;

-- ============================================================
-- 6. Upgrade admin_stock_order_status & admin_stock_orders
--    to link with Company Warehouse / Contractor stock cleanly
-- ============================================================
drop function if exists public.admin_stock_order_status(uuid, text, text);

create or replace function public.admin_stock_order_status(
  p_order uuid,
  p_action text,
  p_reason text default null,
  p_source_location uuid default null,
  p_challan_ref text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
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

    -- Pre-check company stock availability when fulfilling from a specific warehouse/contractor.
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

      -- Credit distributor stock via reason = 'received' (preserves stock_by_distributor_sku invariant).
      insert into public.stock_movements (
        distributor_id, product_id, delta, reason, source_key, created_by, note
      ) values (
        so.distributor_id, line.product_id, line.units, 'received',
        format('stock_order:%s:line:%s:fulfil:%s', so.id, line.id, n),
        auth.uid(),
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

    -- Prevent negative distributor stock surprises on undo.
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
        distributor_id, product_id, delta, reason, source_key, created_by, note
      ) values (
        so.distributor_id, line.product_id, -line.units, 'fulfilment_reversed',
        format('stock_order:%s:line:%s:undo:%s', so.id, line.id, n),
        auth.uid(),
        coalesce(clean_reason, format('Stock order %s fulfilment undone', so.order_number))
      ) on conflict (source_key) do nothing;
    end loop;

    -- Also reverse any linked company warehouse/contractor dispatch atomically!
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
$fn$;

revoke all on function public.admin_stock_order_status(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.admin_stock_order_status(uuid, text, text, uuid, text) to authenticated;

-- Enrich admin_stock_orders with stock_locations and latest dispatch metadata.
create or replace function public.admin_stock_orders(
  p_status text default null,
  p_distributor uuid default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 100
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  lim integer := greatest(1, least(coalesce(p_limit, 100), 200));
  clean_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can view all distributor stock orders.';
  end if;

  return jsonb_build_object(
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
    'orders', coalesce((
      select jsonb_agg(item order by item ->> 'created_at' desc) from (
        select jsonb_build_object(
          'id', so.id,
          'order_number', so.order_number,
          'distributor_id', so.distributor_id,
          'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
          'distributor_phone', d.phone,
          'distributor_territory', d.territory,
          'status', so.status,
          'note', so.note,
          'created_at', so.created_at,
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
              'collection', pc.name,
              'fragrance', pr.fragrance,
              'sku', pr.sku,
              'requested_unit', l.requested_unit,
              'requested_qty', l.requested_qty,
              'units', l.units,
              'unit_price', l.unit_price
            ) order by pc.name, pr.fragrance)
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
        where (p_distributor is null or so.distributor_id = p_distributor)
          and (
            clean_status is null or clean_status = 'all'
            or (clean_status = 'pending' and so.status in ('submitted', 'received'))
            or so.status = clean_status
          )
          and (p_from is null or (timezone('Asia/Kolkata', so.created_at))::date >= p_from)
          and (p_to is null or (timezone('Asia/Kolkata', so.created_at))::date <= p_to)
        order by so.created_at desc
        limit lim
      ) q
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_stock_orders(text, uuid, date, date, integer) from public, anon;
grant execute on function public.admin_stock_orders(text, uuid, date, date, integer) to authenticated;
