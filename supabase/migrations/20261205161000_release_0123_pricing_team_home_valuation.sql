-- Release 0.1.23 part 2:
-- 1. Per-distributor pricing (distributor_product_prices + distributor_price_history + RLS + editable rates on stock orders & batch adjustments).
-- 2. Payout allowance breakdown parity (daily_allowance x payable_days + allowance_paid/remaining on admin_payroll_and_payouts & my_pay).
-- 3. Team sales by timeframe on admin_list_employees & admin_list_distributors (0.1.22 retail_order_metrics parity).
-- 4. Admin Home sales overview rework (Secondary vs Primary sales for Today / MTD / YTD) + Company stock valuation
--    (MRP default, single switchable business_settings 'stock_valuation_basis' + nullable cost_price on product_collections).

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. PER-DISTRIBUTOR PRICING
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.distributor_product_prices (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references public.distributors(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  unit_price numeric(12,2) not null check (unit_price >= 0 and unit_price <= 1000000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  updated_by_name text,
  note text,
  unique (distributor_id, product_id)
);

create index if not exists distributor_product_prices_dist_idx
  on public.distributor_product_prices (distributor_id);

create table if not exists public.distributor_price_history (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references public.distributors(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  old_price numeric(12,2),
  new_price numeric(12,2) not null,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id),
  changed_by_name text,
  source text not null default 'rate_sheet' check (source in ('rate_sheet', 'stock_order', 'stock_adjustment')),
  note text
);

create index if not exists distributor_price_history_dist_idx
  on public.distributor_price_history (distributor_id, changed_at desc);

alter table public.distributor_product_prices enable row level security;
alter table public.distributor_price_history enable row level security;

grant select on public.distributor_product_prices, public.distributor_price_history to authenticated;
revoke insert, update, delete on public.distributor_product_prices, public.distributor_price_history from authenticated;

drop policy if exists distributor_product_prices_read on public.distributor_product_prices;
create policy distributor_product_prices_read on public.distributor_product_prices
  for select to authenticated
  using (
    private.is_admin()
    or exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.active and p.role = 'distributor' and p.distributor_id = distributor_product_prices.distributor_id
    )
  );

drop policy if exists distributor_price_history_read on public.distributor_price_history;
create policy distributor_price_history_read on public.distributor_price_history
  for select to authenticated
  using (private.is_admin());

alter table public.stock_movements
  add column if not exists unit_price numeric(12,2);

-- Update private.catalogue() so distributors see their own distributor-specific rate (never alters retail prices)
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
    case
      when u.role = 'distributor' then coalesce(dpp.unit_price, c.distributor_price)
      else c.retailer_price
    end as unit_price
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  join public.profiles u on u.user_id = auth.uid() and u.active
  left join public.distributor_product_prices dpp
    on u.role = 'distributor'
   and dpp.distributor_id = u.distributor_id
   and dpp.product_id = s.id
  where s.active
    and c.active
    and nullif(btrim(coalesce(c.name, '')), '') is not null
    and nullif(btrim(coalesce(s.fragrance, '')), '') is not null
    and nullif(btrim(coalesce(s.sku, '')), '') is not null
  order by c.sort_order, lower(btrim(c.name)), lower(btrim(s.fragrance))
$$;

-- Update private.order_catalogue() so replenishment orders use that distributor's custom rate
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
    case
      when o.kind = 'replenishment' then coalesce(dpp.unit_price, c.distributor_price)
      else c.retailer_price
    end as unit_price
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  left join public.distributor_product_prices dpp
    on o.kind = 'replenishment'
   and dpp.distributor_id = o.distributor_id
   and dpp.product_id = s.id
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

-- Admin distributor catalogue accepting optional p_distributor to return distributor-specific rates
drop function if exists public.admin_distributor_catalogue();

create or replace function public.admin_distributor_catalogue(p_distributor uuid default null)
returns table(
  id uuid,
  sku text,
  collection_name text,
  fragrance text,
  mrp numeric,
  unit_price numeric,
  default_price numeric,
  is_custom_price boolean,
  price_updated_at timestamptz,
  price_updated_by text
)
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
    coalesce(dpp.unit_price, c.distributor_price) as unit_price,
    c.distributor_price as default_price,
    (dpp.unit_price is not null) as is_custom_price,
    dpp.updated_at as price_updated_at,
    dpp.updated_by_name as price_updated_by
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  left join public.distributor_product_prices dpp
    on p_distributor is not null
   and dpp.distributor_id = p_distributor
   and dpp.product_id = s.id
  where s.active
    and c.active
    and nullif(btrim(coalesce(c.name, '')), '') is not null
    and nullif(btrim(coalesce(s.fragrance, '')), '') is not null
    and nullif(btrim(coalesce(s.sku, '')), '') is not null
  order by c.sort_order, lower(btrim(c.name)), lower(btrim(s.fragrance));
end
$$;

grant execute on function public.admin_distributor_catalogue(uuid) to authenticated;

-- Update private.distributor_stock to reflect per-distributor rate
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
        'distributor_price', coalesce(dpp.unit_price, pc.distributor_price),
        'default_price', pc.distributor_price,
        'is_custom_price', (dpp.unit_price is not null),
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
      left join public.distributor_product_prices dpp
        on dpp.distributor_id = d and dpp.product_id = s.product_id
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
        'sku', r.sku, 'fragrance', r.fragrance, 'collection', r.collection, 'unit_price', r.unit_price
      ) order by r.created_at desc)
      from (
        select m.id, m.created_at, m.delta, m.reason, m.note, m.unit_price, p.sku, p.fragrance,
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

-- Admin RPC to batch set/reset per-distributor rates (audited + history)
create or replace function public.admin_set_distributor_prices(
  p_distributor uuid,
  p_items jsonb,
  p_note text default null,
  p_source text default 'rate_sheet'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_source text := lower(coalesce(nullif(btrim(p_source), ''), 'rate_sheet'));
  dist_name text;
  actor_lbl text;
  item jsonb;
  prod_id uuid;
  new_price numeric;
  def_price numeric;
  old_eff numeric;
  prod_label text;
  changed_count integer := 0;
  before_items jsonb := '[]'::jsonb;
  after_items jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can update distributor rates.';
  end if;
  if p_distributor is null then
    raise exception 'Choose a distributor.';
  end if;
  if clean_source not in ('rate_sheet', 'stock_order', 'stock_adjustment') then
    raise exception 'Unsupported pricing source.';
  end if;
  if char_length(coalesce(clean_note, '')) > 300 then
    raise exception 'Note is too long.';
  end if;
  select coalesce(nullif(btrim(business_name), ''), name) into dist_name
  from public.distributors where id = p_distributor and active;
  if not found then
    raise exception 'Distributor is not active.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Provide at least one product rate.';
  end if;

  actor_lbl := private.actor_display_name(auth.uid());

  for item in select * from jsonb_array_elements(p_items) loop
    prod_id := (item ->> 'product_id')::uuid;
    new_price := case
      when item ? 'unit_price' and item ->> 'unit_price' is not null and btrim(item ->> 'unit_price') <> ''
      then round((item ->> 'unit_price')::numeric, 2)
      else null
    end;

    if prod_id is null then
      raise exception 'Product is required.';
    end if;
    if new_price is not null and (new_price < 0 or new_price > 1000000) then
      raise exception 'Rate must be between 0 and 10,00,000.';
    end if;

    select c.distributor_price, btrim(c.name) || ' · ' || btrim(p.fragrance)
    into def_price, prod_label
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    select coalesce(dpp.unit_price, def_price) into old_eff
    from (select 1) dummy
    left join public.distributor_product_prices dpp
      on dpp.distributor_id = p_distributor and dpp.product_id = prod_id;

    if new_price is null or new_price = def_price then
      -- Reset back to catalogue default if custom row exists
      if exists (select 1 from public.distributor_product_prices where distributor_id = p_distributor and product_id = prod_id) then
        delete from public.distributor_product_prices
        where distributor_id = p_distributor and product_id = prod_id;

        insert into public.distributor_price_history (
          distributor_id, product_id, old_price, new_price, changed_by, changed_by_name, source, note
        ) values (
          p_distributor, prod_id, old_eff, def_price, auth.uid(), actor_lbl, clean_source,
          coalesce(clean_note, 'Reset to catalogue distributor rate')
        );

        before_items := before_items || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'label', prod_label, 'unit_price', old_eff));
        after_items := after_items || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'label', prod_label, 'unit_price', def_price, 'is_custom', false));
        changed_count := changed_count + 1;
      end if;
    elsif old_eff is distinct from new_price then
      insert into public.distributor_product_prices (
        distributor_id, product_id, unit_price, updated_at, updated_by, updated_by_name, note
      ) values (
        p_distributor, prod_id, new_price, now(), auth.uid(), actor_lbl, clean_note
      )
      on conflict (distributor_id, product_id)
      do update set
        unit_price = excluded.unit_price,
        updated_at = now(),
        updated_by = auth.uid(),
        updated_by_name = actor_lbl,
        note = excluded.note;

      insert into public.distributor_price_history (
        distributor_id, product_id, old_price, new_price, changed_by, changed_by_name, source, note
      ) values (
        p_distributor, prod_id, old_eff, new_price, auth.uid(), actor_lbl, clean_source, clean_note
      );

      before_items := before_items || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'label', prod_label, 'unit_price', old_eff));
      after_items := after_items || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'label', prod_label, 'unit_price', new_price, 'is_custom', true));
      changed_count := changed_count + 1;
    end if;
  end loop;

  if changed_count > 0 then
    perform private.write_audit_log(
      'distributors',
      'distributor_prices_updated',
      'distributor',
      p_distributor::text,
      format('Updated %s distributor rate(s) for %s', changed_count, dist_name),
      clean_note,
      before_items,
      after_items
    );
  end if;

  return jsonb_build_object(
    'distributor_id', p_distributor,
    'changed_count', changed_count
  );
end
$$;

grant execute on function public.admin_set_distributor_prices(uuid, jsonb, text, text) to authenticated;

create or replace function public.admin_distributor_price_history(
  p_distributor uuid,
  p_product uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view distributor price history.';
  end if;
  if p_distributor is null then
    raise exception 'Choose a distributor.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'product_id', h.product_id,
      'sku', btrim(p.sku),
      'collection', btrim(c.name),
      'fragrance', btrim(p.fragrance),
      'old_price', h.old_price,
      'new_price', h.new_price,
      'changed_at', h.changed_at,
      'changed_by_name', h.changed_by_name,
      'source', h.source,
      'note', h.note
    ) order by h.changed_at desc, h.id desc)
    from (
      select * from public.distributor_price_history
      where distributor_id = p_distributor
        and (p_product is null or product_id = p_product)
      order by changed_at desc, id desc
      limit lim
    ) h
    join public.products p on p.id = h.product_id
    join public.product_collections c on c.id = p.collection_id
  ), '[]'::jsonb);
end
$$;

grant execute on function public.admin_distributor_price_history(uuid, uuid, integer) to authenticated;

-- Update place_stock_order: use per-distributor rates, allow admin to edit rate per line (and optionally save to distributor rate sheet)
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
  req_price numeric;
  save_rate boolean;
  base_units integer;
  def_price numeric;
  cur_eff_price numeric;
  trade_price numeric;
  total_units integer := 0;
  total_amount numeric := 0;
  line_count integer := 0;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  actor_lbl text;
  rate_updates jsonb := '[]'::jsonb;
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
    req_price := case
      when actor.role = 'admin' and item ? 'unit_price' and item ->> 'unit_price' is not null and btrim(item ->> 'unit_price') <> ''
      then round((item ->> 'unit_price')::numeric, 2)
      else null
    end;
    save_rate := actor.role = 'admin' and coalesce((item ->> 'save_rate')::boolean, false);

    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or req_qty <= 0 or req_qty > 100000 then
      raise exception 'Invalid quantity for stock order.';
    end if;
    if req_price is not null and (req_price < 0 or req_price > 1000000) then
      raise exception 'Invalid unit price for stock order.';
    end if;

    select c.distributor_price, coalesce(dpp.unit_price, c.distributor_price)
    into def_price, cur_eff_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    left join public.distributor_product_prices dpp
      on dpp.distributor_id = dist_id and dpp.product_id = p.id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    trade_price := coalesce(req_price, cur_eff_price);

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

    if save_rate and req_price is not null and req_price is distinct from cur_eff_price then
      rate_updates := rate_updates || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'unit_price', req_price));
    end if;

    total_units := total_units + base_units;
    total_amount := total_amount + (base_units * trade_price);
    line_count := line_count + 1;
  end loop;

  if line_count = 0 then
    raise exception 'Add at least one product to order stock.';
  end if;

  if jsonb_array_length(rate_updates) > 0 then
    perform public.admin_set_distributor_prices(
      dist_id,
      rate_updates,
      coalesce(clean_note, 'Updated while placing stock order ' || ord_no),
      'stock_order'
    );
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

-- Update edit_stock_order: use per-distributor rates and allow admin to edit rate per line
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
  req_price numeric;
  save_rate boolean;
  base_units integer;
  cur_eff_price numeric;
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
  rate_updates jsonb := '[]'::jsonb;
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
    req_price := case
      when actor.role = 'admin' and item ? 'unit_price' and item ->> 'unit_price' is not null and btrim(item ->> 'unit_price') <> ''
      then round((item ->> 'unit_price')::numeric, 2)
      else null
    end;
    save_rate := actor.role = 'admin' and coalesce((item ->> 'save_rate')::boolean, false);

    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or req_qty <= 0 or req_qty > 100000 then
      raise exception 'Invalid quantity for stock order.';
    end if;
    if req_price is not null and (req_price < 0 or req_price > 1000000) then
      raise exception 'Invalid unit price for stock order.';
    end if;

    select coalesce(dpp.unit_price, c.distributor_price)
    into cur_eff_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    left join public.distributor_product_prices dpp
      on dpp.distributor_id = so.distributor_id and dpp.product_id = p.id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    trade_price := coalesce(req_price, cur_eff_price);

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

    if save_rate and req_price is not null and req_price is distinct from cur_eff_price then
      rate_updates := rate_updates || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'unit_price', req_price));
    end if;

    total_units := total_units + base_units;
    total_amount := total_amount + (base_units * trade_price);
    line_count := line_count + 1;
  end loop;

  if line_count = 0 then
    raise exception 'Keep at least one product on the stock order, or cancel it.';
  end if;

  if jsonb_array_length(rate_updates) > 0 then
    perform public.admin_set_distributor_prices(
      so.distributor_id,
      rate_updates,
      coalesce(clean_reason, 'Updated while editing stock order ' || so.order_number),
      'stock_order'
    );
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

-- Update admin_record_distributor_stock_batch to support editable unit_price & optional save_rate per line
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
  req_price numeric;
  save_rate boolean;
  reorder_lvl integer;
  base_units integer;
  current_qty integer;
  delta_qty integer;
  cur_eff_price numeric;
  eff_rate numeric;
  recorded_count integer := 0;
  total_delta integer := 0;
  audit_items jsonb := '[]'::jsonb;
  rate_updates jsonb := '[]'::jsonb;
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
    req_price := case
      when item ? 'unit_price' and item ->> 'unit_price' is not null and btrim(item ->> 'unit_price') <> ''
      then round((item ->> 'unit_price')::numeric, 2)
      else null
    end;
    save_rate := coalesce((item ->> 'save_rate')::boolean, false);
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
    if req_price is not null and (req_price < 0 or req_price > 1000000) then
      raise exception 'Invalid rate in batch.';
    end if;
    if reorder_lvl is not null and (reorder_lvl < 0 or reorder_lvl > 100000) then
      raise exception 'Invalid reorder level.';
    end if;

    select btrim(c.name) || ' · ' || btrim(p.fragrance), coalesce(dpp.unit_price, c.distributor_price)
    into prod_label, cur_eff_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    left join public.distributor_product_prices dpp
      on dpp.distributor_id = p_distributor and dpp.product_id = p.id
    where p.id = prod_id and p.active and c.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    eff_rate := coalesce(req_price, cur_eff_price);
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
        created_by, actor_role, actor_name, note, unit_price
      ) values (
        p_distributor, prod_id, delta_qty, clean_kind,
        format('admin-batch:%s:%s', clean_key, prod_id),
        clean_key,
        auth.uid(), 'admin', actor_lbl, clean_note, eff_rate
      ) on conflict (source_key) do nothing;

      recorded_count := recorded_count + 1;
      total_delta := total_delta + delta_qty;
      audit_items := audit_items || jsonb_build_array(jsonb_build_object(
        'product_id', prod_id,
        'label', prod_label,
        'delta', delta_qty,
        'unit_price', eff_rate,
        'new_stock', current_qty + delta_qty
      ));
    end if;

    if save_rate and req_price is not null and req_price is distinct from cur_eff_price then
      rate_updates := rate_updates || jsonb_build_array(jsonb_build_object('product_id', prod_id, 'unit_price', req_price));
    end if;

    if reorder_lvl is not null then
      insert into public.stock_levels (distributor_id, product_id, reorder_level, updated_at)
      values (p_distributor, prod_id, reorder_lvl, now())
      on conflict (distributor_id, product_id)
      do update set reorder_level = excluded.reorder_level, updated_at = now();
    end if;
  end loop;

  if jsonb_array_length(rate_updates) > 0 then
    perform public.admin_set_distributor_prices(
      p_distributor,
      rate_updates,
      coalesce(clean_note, 'Updated during stock adjustment'),
      'stock_adjustment'
    );
  end if;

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

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. PAYOUT ALLOWANCE BREAKDOWN PARITY
-- ═════════════════════════════════════════════════════════════════════════════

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
          ), 0) as paid_total,
          coalesce((
            select sum(ep.amount)
            from public.employee_payments ep
            where ep.employee_id = e.id
              and ep.voided_at is null
              and ep.category = 'allowance'
              and coalesce(ep.paid_on, ist_today) between m_start and m_end
          ), 0) as allowance_paid
        from public.employees e
        where e.active and (p_employee is null or e.id = p_employee)
      ) s,
      lateral (
        select
          case when s.allowance_basis = 'market' then s.market_days else s.present_days end as payable_days,
          round((case when s.allowance_basis = 'market' then s.market_days else s.present_days end) * s.daily_allowance, 2) as earned_allowance,
          case when s.unpaid_leave_deduct then round((s.monthly_salary / greatest(days_in_month, 1)) * s.unpaid_days, 2) else 0 end as unpaid_deduction
      ) dcalc,
      lateral (
        select jsonb_build_object(
          'employee_id', s.id,
          'name', s.emp_name,
          'monthly_salary', s.monthly_salary,
          'daily_allowance', s.daily_allowance,
          'allowance_basis', s.allowance_basis,
          'present_days', s.present_days,
          'market_days', s.market_days,
          'payable_days', dcalc.payable_days,
          'unpaid_days', s.unpaid_days,
          'unpaid_deduction', dcalc.unpaid_deduction,
          'earned_allowance', dcalc.earned_allowance,
          'allowance_paid', s.allowance_paid,
          'allowance_remaining', round(greatest(0::numeric, dcalc.earned_allowance - s.allowance_paid), 2),
          'paid_total', s.paid_total,
          'estimated_remaining', round(
            s.monthly_salary - dcalc.unpaid_deduction + dcalc.earned_allowance - s.paid_total,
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
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  present_d integer := 0;
  market_d integer := 0;
  payable_d integer := 0;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see your pay';
  end if;
  if actor.employee_id is null then
    return jsonb_build_object('employee', null, 'paid_this_month', 0, 'payments', '[]'::jsonb);
  end if;
  select * into emp from public.employees where id = actor.employee_id;

  select
    count(*) filter (where status = 'present')::int,
    count(*) filter (where status = 'present' and market_visit)::int
  into present_d, market_d
  from public.attendance
  where employee_id = actor.employee_id and day between month_start and ist_today;

  payable_d := case when emp.allowance_basis = 'market' then market_d else present_d end;

  return jsonb_build_object(
    'employee', jsonb_build_object(
      'name', coalesce(nullif(btrim(emp.display_name), ''), emp.name),
      'monthly_salary', emp.monthly_salary,
      'daily_allowance', emp.daily_allowance,
      'allowance_basis', emp.allowance_basis,
      'present_days', present_d,
      'market_days', market_d,
      'payable_days', payable_d,
      'earned_allowance', round(payable_d * emp.daily_allowance, 2)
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. TEAM SALES BY TIMEFRAME (DISTRIBUTORS & SALESMEN, 0.1.22 PARITY)
-- ═════════════════════════════════════════════════════════════════════════════

drop function if exists public.admin_list_employees(uuid, text, text);

create or replace function public.admin_list_employees(
  p_distributor uuid default null,
  p_active text default 'active',
  p_query text default null,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  year_start date := date_trunc('year', timezone('Asia/Kolkata', now()))::date;
  eff_from date := coalesce(p_from, month_start);
  eff_to date := coalesce(p_to, ist_today);
  month_ts timestamptz := month_start::timestamp at time zone 'Asia/Kolkata';
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view team roster';
  end if;
  if eff_from > eff_to then
    raise exception 'Start date cannot be after end date.';
  end if;

  return coalesce((
    select jsonb_agg(item order by (item ->> 'active')::boolean desc, lower(item ->> 'display_name')) from (
      select jsonb_build_object(
        'id', e.id,
        'code', e.code,
        'name', e.name,
        'display_name', coalesce(nullif(btrim(e.display_name), ''), e.name),
        'phone', e.phone,
        'joining_date', e.joining_date,
        'monthly_salary', e.monthly_salary,
        'daily_allowance', e.daily_allowance,
        'allowance_basis', e.allowance_basis,
        'monthly_target', coalesce(e.monthly_target, 0),
        'work_start', to_char(coalesce(e.work_start, time '09:00'), 'HH24:MI'),
        'work_end', to_char(coalesce(e.work_end, time '19:00'), 'HH24:MI'),
        'weekly_holiday', e.weekly_holiday,
        'unpaid_leave_deduct', e.unpaid_leave_deduct,
        'active', e.active,
        'user_id', p.user_id,
        'login_email', u.email,
        'login_active', coalesce(p.active, false),
        'distributors', coalesce((
          select jsonb_agg(jsonb_build_object(
            'distributor_id', sa.distributor_id,
            'name', coalesce(nullif(btrim(d.business_name), ''), d.name),
            'status', sa.status
          ) order by d.name)
          from public.sales_assignments sa
          join public.distributors d on d.id = sa.distributor_id
          where sa.employee_id = e.id
        ), '[]'::jsonb),
        'mtd_orders', (
          select count(*)::int from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= month_start
        ),
        'mtd_sales', coalesce((
          select sum(m.net_amount) from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= month_start
        ), 0),
        'mtd_delivered', coalesce((
          select sum(m.delivered_amount) from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= month_start
        ), 0),
        'mtd_visits', (
          select count(*)::int from public.shop_visits v
          where v.employee_id = e.id and v.created_at >= month_ts
        ),
        'mtd_unique_shops', (
          select count(distinct m.retailer_id)::int from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= month_start
        ),
        'ytd_sales', coalesce((
          select sum(m.net_amount) from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= year_start
        ), 0),
        'range_sales', (
          select jsonb_build_object(
            'from', eff_from,
            'to', eff_to,
            'orders', count(*)::int,
            'delivered_count', count(*) filter (where m.is_delivered)::int,
            'pending_count', count(*) filter (where m.is_open)::int,
            'partially_delivered_count', count(*) filter (where m.is_partially_delivered)::int,
            'units', coalesce(sum(m.units)::int, 0),
            'delivered_units', coalesce(sum(m.delivered_units)::int, 0),
            'pending_units', coalesce(sum(greatest(0, m.units - m.delivered_units))::int, 0),
            'amount', coalesce(sum(m.net_amount), 0),
            'delivered_amount', coalesce(sum(m.delivered_amount), 0),
            'pending_amount', coalesce(sum(greatest(0::numeric, m.net_amount - m.delivered_amount)), 0),
            'unique_shops', count(distinct m.retailer_id)::int,
            'visits', (
              select count(*)::int from public.shop_visits v
              where v.employee_id = e.id
                and (timezone('Asia/Kolkata', v.created_at))::date between eff_from and eff_to
            )
          )
          from private.retail_order_metrics m
          where m.employee_id = e.id
            and m.kind = 'retail'
            and m.is_active
            and m.order_day_ist between eff_from and eff_to
        )
      ) as item
      from public.employees e
      left join public.profiles p on p.employee_id = e.id and p.role = 'salesman'
      left join auth.users u on u.id = p.user_id
      where (
        p_active is null or p_active = 'all'
        or (p_active = 'active' and e.active)
        or (p_active = 'inactive' and not e.active)
      )
      and (p_distributor is null or exists (select 1 from public.sales_assignments sa where sa.employee_id = e.id and sa.distributor_id = p_distributor))
      and (
        needle is null
        or e.name ilike '%' || needle || '%'
        or coalesce(e.display_name, '') ilike '%' || needle || '%'
        or coalesce(e.phone, '') ilike '%' || needle || '%'
        or e.code ilike '%' || needle || '%'
      )
    ) q
  ), '[]'::jsonb);
end
$$;

grant execute on function public.admin_list_employees(uuid, text, text, date, date) to authenticated;

drop function if exists public.admin_list_distributors(text, uuid, uuid, text, text);

create or replace function public.admin_list_distributors(
  p_query text default null,
  p_city uuid default null,
  p_salesman uuid default null,
  p_active text default 'active',
  p_login_filter text default 'all',
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  eff_from date := coalesce(p_from, month_start);
  eff_to date := coalesce(p_to, ist_today);
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view distributors';
  end if;
  if eff_from > eff_to then
    raise exception 'Start date cannot be after end date.';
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
          select sum(m.net_amount) from private.retail_order_metrics m
          where m.distributor_id = d.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= month_start
        ), 0),
        'mtd_delivered', coalesce((
          select sum(m.delivered_amount) from private.retail_order_metrics m
          where m.distributor_id = d.id and m.kind = 'retail' and m.is_active and m.order_day_ist >= month_start
        ), 0),
        'range_sales', (
          select jsonb_build_object(
            'from', eff_from,
            'to', eff_to,
            'orders', count(*)::int,
            'delivered_count', count(*) filter (where m.is_delivered)::int,
            'pending_count', count(*) filter (where m.is_open)::int,
            'partially_delivered_count', count(*) filter (where m.is_partially_delivered)::int,
            'units', coalesce(sum(m.units)::int, 0),
            'delivered_units', coalesce(sum(m.delivered_units)::int, 0),
            'pending_units', coalesce(sum(greatest(0, m.units - m.delivered_units))::int, 0),
            'amount', coalesce(sum(m.net_amount), 0),
            'delivered_amount', coalesce(sum(m.delivered_amount), 0),
            'pending_amount', coalesce(sum(greatest(0::numeric, m.net_amount - m.delivered_amount)), 0)
          )
          from private.retail_order_metrics m
          where m.distributor_id = d.id
            and m.kind = 'retail'
            and m.is_active
            and m.order_day_ist between eff_from and eff_to
        ),
        'custom_rates_count', (
          select count(*)::int from public.distributor_product_prices dpp where dpp.distributor_id = d.id
        ),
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
$$;

grant execute on function public.admin_list_distributors(text, uuid, uuid, text, text, date, date) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. COMPANY STOCK VALUATION + ADMIN HOME SALES OVERVIEW REWORK
-- ═════════════════════════════════════════════════════════════════════════════

-- Nullable cost_price on product_collections (do NOT invent costs!)
alter table public.product_collections
  add column if not exists cost_price numeric(12,2) check (cost_price is null or cost_price >= 0);

-- Single switchable valuation basis setting ('mrp' by default; switch to 'cost' later with zero screen changes)
insert into public.business_settings (key, value)
values ('stock_valuation_basis', '"mrp"'::jsonb)
on conflict (key) do nothing;

create or replace function private.stock_valuation_basis()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when lower(coalesce((select value #>> '{}' from public.business_settings where key = 'stock_valuation_basis'), 'mrp')) = 'cost'
    then 'cost'
    else 'mrp'
  end
$$;

create or replace function private.company_stock_valuation(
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
  basis text := private.stock_valuation_basis();
  clean_coll text := nullif(btrim(coalesce(p_collection, '')), '');
  res jsonb;
begin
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
  sku_val as (
    select
      pr.id as product_id,
      pc.id as collection_id,
      btrim(pc.name) as collection_name,
      pc.sort_order,
      pc.mrp,
      pc.cost_price,
      case when basis = 'cost' and pc.cost_price is not null then pc.cost_price else pc.mrp end as unit_rate,
      (basis = 'cost' and pc.cost_price is null) as cost_missing,
      greatest(0, coalesce((select sum(lb.qty) from loc_bal lb where lb.product_id = pr.id), 0))::integer as units
    from public.products pr
    join public.product_collections pc on pc.id = pr.collection_id
    where pr.active
      and pc.active
      and nullif(btrim(coalesce(pc.name, '')), '') is not null
      and (clean_coll is null or pc.name = clean_coll)
  ),
  loc_val as (
    select
      lb.location_id,
      lb.location_name,
      lb.location_kind,
      sum(greatest(0, lb.qty))::integer as units,
      round(sum(greatest(0, lb.qty) * (case when basis = 'cost' and pc.cost_price is not null then pc.cost_price else pc.mrp end)), 2) as value
    from loc_bal lb
    join public.products pr on pr.id = lb.product_id and pr.active
    join public.product_collections pc on pc.id = pr.collection_id and pc.active
    where clean_coll is null or pc.name = clean_coll
    group by lb.location_id, lb.location_name, lb.location_kind
    having sum(greatest(0, lb.qty)) > 0
  )
  select jsonb_build_object(
    'basis', basis,
    'basis_label', case when basis = 'cost' then 'Cost price' else 'MRP' end,
    'total_units', coalesce((select sum(units)::int from sku_val), 0),
    'total_value', coalesce((select round(sum(units * unit_rate), 2) from sku_val), 0),
    'cost_missing_skus', (select count(*)::int from sku_val where cost_missing and units > 0),
    'by_collection', coalesce((
      select jsonb_agg(jsonb_build_object(
        'collection_id', c.collection_id,
        'collection', c.collection_name,
        'units', c.units,
        'unit_rate', c.unit_rate,
        'mrp', c.mrp,
        'cost_price', c.cost_price,
        'value', c.val
      ) order by c.sort_order, lower(c.collection_name))
      from (
        select
          collection_id,
          collection_name,
          min(sort_order) as sort_order,
          max(mrp) as mrp,
          max(cost_price) as cost_price,
          max(unit_rate) as unit_rate,
          sum(units)::int as units,
          round(sum(units * unit_rate), 2) as val
        from sku_val
        group by collection_id, collection_name
      ) c
    ), '[]'::jsonb),
    'by_location', coalesce((
      select jsonb_agg(jsonb_build_object(
        'location_id', l.location_id,
        'location_name', l.location_name,
        'kind', l.location_kind,
        'units', l.units,
        'value', l.value
      ) order by case when l.location_kind = 'company_warehouse' then 0 else 1 end, lower(l.location_name))
      from loc_val l
    ), '[]'::jsonb)
  ) into res;

  return res;
end
$$;

-- Include valuation fields inside admin_company_stock_overview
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
  basis text := private.stock_valuation_basis();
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
      pc.mrp,
      pc.cost_price,
      pc.distributor_price,
      case when basis = 'cost' and pc.cost_price is not null then pc.cost_price else pc.mrp end as valuation_rate,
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
    'valuation', private.company_stock_valuation(p_location, clean_coll),
    'summary', jsonb_build_object(
      'owned', coalesce((select sum(owned)::int from sku_rows), 0),
      'at_warehouse', coalesce((select sum(at_warehouse)::int from sku_rows), 0),
      'at_contractors', coalesce((select sum(at_contractors)::int from sku_rows), 0),
      'reserved', coalesce((select sum(reserved)::int from sku_rows), 0),
      'atp', coalesce((select sum(greatest(0, owned - reserved))::int from sku_rows), 0),
      'low_skus', (select count(*)::int from sku_rows where owned > 0 and reorder_level > 0 and owned <= reorder_level),
      'out_skus', (select count(*)::int from sku_rows where owned <= 0),
      'valuation_basis', basis,
      'total_value', coalesce((select round(sum(greatest(0, owned) * valuation_rate), 2) from sku_rows), 0)
    ),
    'skus', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', s.product_id,
        'sku', s.sku,
        'collection_id', s.collection_id,
        'collection', s.collection_name,
        'fragrance', s.fragrance,
        'mrp', s.mrp,
        'cost_price', s.cost_price,
        'distributor_price', s.distributor_price,
        'valuation_rate', s.valuation_rate,
        'valuation_value', round(greatest(0, s.owned) * s.valuation_rate, 2),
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

-- Rework admin_dashboard_summary:
-- Secondary sales (salesmen -> shops, 0.1.22 retail_order_metrics parity)
-- Primary sales (stock orders -> distributors, booked vs fulfilled vs pending, Today / MTD / YTD)
-- Stock valuation (MRP default via single switchable setting)
create or replace function public.admin_dashboard_summary(p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  year_start date := date_trunc('year', timezone('Asia/Kolkata', now()))::date;
  today_ts timestamptz := ist_today::timestamp at time zone 'Asia/Kolkata';
  month_ts timestamptz := month_start::timestamp at time zone 'Asia/Kolkata';
  year_ts timestamptz := year_start::timestamp at time zone 'Asia/Kolkata';
  dow integer := extract(dow from ist_today)::integer;
  res jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view the admin dashboard';
  end if;

  with ord as (
    select *
    from private.retail_order_metrics m
    where m.kind = 'retail'
      and m.is_active
      and m.order_day_ist >= year_start
      and (p_distributor is null or m.distributor_id = p_distributor)
  ),
  so_all as (
    select
      so.id,
      so.status,
      so.created_at,
      so.fulfilled_at,
      (timezone('Asia/Kolkata', so.created_at))::date as created_day_ist,
      (timezone('Asia/Kolkata', coalesce(so.fulfilled_at, so.created_at)))::date as fulfilled_day_ist,
      coalesce((select sum(l.units)::int from public.stock_order_lines l where l.stock_order_id = so.id), 0) as units,
      coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0) as total
    from public.stock_orders so
    where (p_distributor is null or so.distributor_id = p_distributor)
      and so.status <> 'cancelled'
      and (
        (timezone('Asia/Kolkata', so.created_at))::date >= year_start
        or (so.fulfilled_at is not null and (timezone('Asia/Kolkata', so.fulfilled_at))::date >= year_start)
        or so.status in ('submitted', 'received')
      )
  ),
  comp_bal as (
    select
      pr.id as product_id,
      coalesce((select sum(m.delta) from public.company_stock_movements m where m.product_id = pr.id), 0)::integer as owned,
      coalesce((select sum(l.reorder_level) from public.company_stock_levels l where l.product_id = pr.id), 0)::integer as reorder
    from public.products pr
    join public.product_collections pc on pc.id = pr.collection_id
    where pr.active and pc.active
  ),
  sec_today as (
    select jsonb_build_object(
      'orders', count(*)::int,
      'pending_count', count(*) filter (where is_open)::int,
      'not_delivered_count', count(*) filter (where is_not_delivered)::int,
      'partially_delivered_count', count(*) filter (where is_partially_delivered)::int,
      'delivered_count', count(*) filter (where is_delivered)::int,
      'units', coalesce(sum(units)::int, 0),
      'delivered_units', coalesce(sum(delivered_units)::int, 0),
      'pending_units', coalesce(sum(greatest(0, units - delivered_units))::int, 0),
      'booked', coalesce(sum(net_amount), 0),
      'delivered', coalesce(sum(delivered_amount), 0),
      'pending_amount', coalesce(sum(greatest(0::numeric, net_amount - delivered_amount)), 0),
      'stock_orders_count', (select count(*)::int from so_all where status = 'fulfilled' and fulfilled_day_ist = ist_today),
      'stock_orders_total', coalesce((select sum(total) from so_all where status = 'fulfilled' and fulfilled_day_ist = ist_today), 0)
    ) as obj
    from ord where order_day_ist = ist_today
  ),
  sec_month as (
    select jsonb_build_object(
      'orders', count(*)::int,
      'pending_count', count(*) filter (where is_open)::int,
      'not_delivered_count', count(*) filter (where is_not_delivered)::int,
      'partially_delivered_count', count(*) filter (where is_partially_delivered)::int,
      'delivered_count', count(*) filter (where is_delivered)::int,
      'units', coalesce(sum(units)::int, 0),
      'delivered_units', coalesce(sum(delivered_units)::int, 0),
      'pending_units', coalesce(sum(greatest(0, units - delivered_units))::int, 0),
      'booked', coalesce(sum(net_amount), 0),
      'delivered', coalesce(sum(delivered_amount), 0),
      'pending_amount', coalesce(sum(greatest(0::numeric, net_amount - delivered_amount)), 0),
      'stock_orders_count', (select count(*)::int from so_all where status = 'fulfilled' and fulfilled_day_ist >= month_start),
      'stock_orders_total', coalesce((select sum(total) from so_all where status = 'fulfilled' and fulfilled_day_ist >= month_start), 0)
    ) as obj
    from ord where order_day_ist >= month_start
  ),
  sec_year as (
    select jsonb_build_object(
      'orders', count(*)::int,
      'pending_count', count(*) filter (where is_open)::int,
      'not_delivered_count', count(*) filter (where is_not_delivered)::int,
      'partially_delivered_count', count(*) filter (where is_partially_delivered)::int,
      'delivered_count', count(*) filter (where is_delivered)::int,
      'units', coalesce(sum(units)::int, 0),
      'delivered_units', coalesce(sum(delivered_units)::int, 0),
      'pending_units', coalesce(sum(greatest(0, units - delivered_units))::int, 0),
      'booked', coalesce(sum(net_amount), 0),
      'delivered', coalesce(sum(delivered_amount), 0),
      'pending_amount', coalesce(sum(greatest(0::numeric, net_amount - delivered_amount)), 0),
      'stock_orders_count', (select count(*)::int from so_all where status = 'fulfilled' and fulfilled_day_ist >= year_start),
      'stock_orders_total', coalesce((select sum(total) from so_all where status = 'fulfilled' and fulfilled_day_ist >= year_start), 0)
    ) as obj
    from ord
  ),
  pri_today as (
    select jsonb_build_object(
      'booked_orders', (select count(*)::int from so_all where created_day_ist = ist_today),
      'booked_units', coalesce((select sum(units)::int from so_all where created_day_ist = ist_today), 0),
      'booked_amount', coalesce((select sum(total) from so_all where created_day_ist = ist_today), 0),
      'fulfilled_orders', (select count(*)::int from so_all where status = 'fulfilled' and fulfilled_day_ist = ist_today),
      'fulfilled_units', coalesce((select sum(units)::int from so_all where status = 'fulfilled' and fulfilled_day_ist = ist_today), 0),
      'fulfilled_amount', coalesce((select sum(total) from so_all where status = 'fulfilled' and fulfilled_day_ist = ist_today), 0),
      'pending_orders', (select count(*)::int from so_all where status in ('submitted', 'received') and created_day_ist = ist_today),
      'pending_units', coalesce((select sum(units)::int from so_all where status in ('submitted', 'received') and created_day_ist = ist_today), 0),
      'pending_amount', coalesce((select sum(total) from so_all where status in ('submitted', 'received') and created_day_ist = ist_today), 0)
    ) as obj
  ),
  pri_month as (
    select jsonb_build_object(
      'booked_orders', (select count(*)::int from so_all where created_day_ist >= month_start),
      'booked_units', coalesce((select sum(units)::int from so_all where created_day_ist >= month_start), 0),
      'booked_amount', coalesce((select sum(total) from so_all where created_day_ist >= month_start), 0),
      'fulfilled_orders', (select count(*)::int from so_all where status = 'fulfilled' and fulfilled_day_ist >= month_start),
      'fulfilled_units', coalesce((select sum(units)::int from so_all where status = 'fulfilled' and fulfilled_day_ist >= month_start), 0),
      'fulfilled_amount', coalesce((select sum(total) from so_all where status = 'fulfilled' and fulfilled_day_ist >= month_start), 0),
      'pending_orders', (select count(*)::int from so_all where status in ('submitted', 'received') and created_day_ist >= month_start),
      'pending_units', coalesce((select sum(units)::int from so_all where status in ('submitted', 'received') and created_day_ist >= month_start), 0),
      'pending_amount', coalesce((select sum(total) from so_all where status in ('submitted', 'received') and created_day_ist >= month_start), 0)
    ) as obj
  ),
  pri_year as (
    select jsonb_build_object(
      'booked_orders', (select count(*)::int from so_all where created_day_ist >= year_start),
      'booked_units', coalesce((select sum(units)::int from so_all where created_day_ist >= year_start), 0),
      'booked_amount', coalesce((select sum(total) from so_all where created_day_ist >= year_start), 0),
      'fulfilled_orders', (select count(*)::int from so_all where status = 'fulfilled' and fulfilled_day_ist >= year_start),
      'fulfilled_units', coalesce((select sum(units)::int from so_all where status = 'fulfilled' and fulfilled_day_ist >= year_start), 0),
      'fulfilled_amount', coalesce((select sum(total) from so_all where status = 'fulfilled' and fulfilled_day_ist >= year_start), 0),
      'pending_orders', (select count(*)::int from so_all where status in ('submitted', 'received') and created_day_ist >= year_start),
      'pending_units', coalesce((select sum(units)::int from so_all where status in ('submitted', 'received') and created_day_ist >= year_start), 0),
      'pending_amount', coalesce((select sum(total) from so_all where status in ('submitted', 'received') and created_day_ist >= year_start), 0)
    ) as obj
  )
  select jsonb_build_object(
    'today_ist', ist_today,
    'generated_at', now(),
    'distributors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'territory', d.territory
      ) order by lower(coalesce(nullif(btrim(d.business_name), ''), d.name)))
      from public.distributors d where d.active
    ), '[]'::jsonb),
    'sales', jsonb_build_object(
      'today', (select obj from sec_today),
      'month', (select obj from sec_month),
      'year', (select obj from sec_year)
    ),
    'secondary', jsonb_build_object(
      'today', (select obj from sec_today),
      'month', (select obj from sec_month),
      'year', (select obj from sec_year)
    ),
    'primary', jsonb_build_object(
      'today', (select obj from pri_today),
      'month', (select obj from pri_month),
      'year', (select obj from pri_year)
    ),
    'stock_valuation', private.company_stock_valuation(null, null),
    'alerts', jsonb_build_object(
      'pending_stock_orders', (select count(*)::int from so_all where status in ('submitted', 'received')),
      'pending_stock_value', coalesce((select sum(total) from so_all where status in ('submitted', 'received')), 0),
      'company_low', (select count(*)::int from comp_bal where owned > 0 and reorder > 0 and owned <= reorder),
      'company_out', (select count(*)::int from comp_bal where owned <= 0),
      'distributor_low', (
        select count(*)::int from public.stock_by_distributor_sku s
        where (p_distributor is null or s.distributor_id = p_distributor)
          and s.current_stock > 0 and s.needs_restock
      ),
      'distributor_out', (
        select count(*)::int from public.stock_by_distributor_sku s
        where (p_distributor is null or s.distributor_id = p_distributor)
          and s.current_stock <= 0
      ),
      'aging_retail_orders', (
        select count(*)::int from public.orders o
        where o.kind = 'retail'
          and o.status in ('pending', 'approved', 'partially_delivered')
          and o.created_at < now() - interval '24 hours'
          and (p_distributor is null or o.distributor_id = p_distributor)
      )
    ),
    'pending_stock_preview', coalesce((
      select jsonb_agg(item order by item ->> 'created_at' asc) from (
        select jsonb_build_object(
          'id', so.id,
          'order_number', so.order_number,
          'distributor_id', so.distributor_id,
          'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
          'status', so.status,
          'placed_by_admin', coalesce(so.created_by_role, '') = 'admin',
          'edited_at', so.edited_at,
          'created_at', so.created_at,
          'line_count', (select count(*)::int from public.stock_order_lines l where l.stock_order_id = so.id),
          'units', coalesce((select sum(l.units)::int from public.stock_order_lines l where l.stock_order_id = so.id), 0),
          'total', coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0)
        ) as item
        from public.stock_orders so
        join public.distributors d on d.id = so.distributor_id
        where so.status in ('submitted', 'received')
          and (p_distributor is null or so.distributor_id = p_distributor)
        order by so.created_at asc
        limit 3
      ) q
    ), '[]'::jsonb),
    'team_today', coalesce((
      select jsonb_agg(jsonb_build_object(
        'employee_id', e.id,
        'name', coalesce(nullif(btrim(e.display_name), ''), e.name),
        'attendance', coalesce(a.status, case when e.weekly_holiday = dow then 'weekly_off' else 'unmarked' end),
        'today_orders', (
          select count(*)::int from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail'
            and m.is_active and m.order_day_ist = ist_today
        ),
        'today_sales', coalesce((
          select sum(m.net_amount) from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail'
            and m.is_active and m.order_day_ist = ist_today
        ), 0),
        'today_delivered_sales', coalesce((
          select sum(m.delivered_amount) from private.retail_order_metrics m
          where m.employee_id = e.id and m.kind = 'retail'
            and m.is_active and m.order_day_ist = ist_today
        ), 0),
        'last_ping_at', (
          select max(lp.recorded_at) from public.location_pings lp
          where lp.employee_id = e.id and lp.recorded_at >= today_ts
        )
      ) order by lower(coalesce(nullif(btrim(e.display_name), ''), e.name)))
      from public.employees e
      left join public.attendance a on a.employee_id = e.id and a.day = ist_today
      where e.active
    ), '[]'::jsonb),
    'recent_audit', coalesce((
      select jsonb_agg(item order by item ->> 'created_at' desc) from (
        select jsonb_build_object(
          'id', l.id,
          'domain', l.domain,
          'action', l.action,
          'actor_name', l.actor_name,
          'summary', l.summary,
          'created_at', l.created_at
        ) as item
        from public.admin_audit_logs l
        order by l.created_at desc, l.id desc
        limit 6
      ) q
    ), '[]'::jsonb),
    'hygiene', jsonb_build_object(
      'distributors_total', (select count(*)::int from public.distributors where active),
      'distributors_no_login', (
        select count(*)::int from public.distributors d
        where d.active and not exists (select 1 from public.profiles p where p.distributor_id = d.id and p.role = 'distributor')
      ),
      'provisional_shops', (select count(*)::int from public.retailers where active and provisional),
      'active_skus', (select count(*)::int from public.products pr join public.product_collections pc on pc.id = pr.collection_id where pr.active and pc.active),
      'starter_passwords', (
        select count(*)::int
        from public.profiles p
        join auth.users u on u.id = p.user_id
        join public.distributors d on d.id = p.distributor_id
        where p.active and p.role = 'distributor' and u.encrypted_password is not null
          and extensions.crypt(
            initcap(split_part(regexp_replace(btrim(d.name), '[^a-zA-Z ]', '', 'g'), ' ', 1)) || '@1234',
            u.encrypted_password
          ) = u.encrypted_password
      )
    )
  ) into res;

  return res;
end
$$;
