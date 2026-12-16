-- Dedicated distributor app backend support:
-- 1. Enrich order_inbox() with line items, mix lines, shop area/phone (strictly own-distributor scoped), and net total.
-- 2. Add stock_orders + stock_order_lines tables and place_stock_order / my_stock_orders RPCs (BX / DZ only).
-- 3. Add my_distributor_profile() RPC (own details, Today/Month/Year totals, stock summary, weak-default-password flag).
-- 4. Add distributor_salesman_visit_days(p_month) RPC (privacy-scoped own-territory visit days for assigned salesmen).

-- 1. Enrich order_inbox() with full line items, mix lines, own-shop phone/area, discount, and net total.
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
        'location', case when o.delivery_lat is null then null else jsonb_build_object('lat', o.delivery_lat, 'lng', o.delivery_lng, 'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at) end,
        'discount', coalesce(o.discount, 0),
        'units', coalesce((select sum(l.quantity) from public.order_lines l where l.order_id = o.id), 0)
          + coalesce((select sum(m.quantity) from public.order_mix_lines m where m.order_id = o.id), 0),
        'total', greatest(0,
          coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
          + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
          - coalesce(o.discount, 0)
        ),
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'product_id', l.product_id,
            'collection', pc.name,
            'fragrance', pr.fragrance,
            'sku', pr.sku,
            'quantity', l.quantity,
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
            'collection', m.collection_name,
            'quantity', m.quantity,
            'unit_price', m.unit_price,
            'added_by_role', m.added_by_role,
            'original_unit_price', m.original_unit_price,
            'price_edited', m.price_edited
          ) order by m.collection_name)
          from public.order_mix_lines m
          where m.order_id = o.id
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

revoke all on function public.order_inbox(integer) from public, anon;
grant execute on function public.order_inbox(integer) to authenticated;

-- 3. Stock orders (distributor replenishment requests in BX / DZ / CRD).
create table if not exists public.stock_orders (
  id uuid primary key default gen_random_uuid(),
  request_key text unique not null,
  distributor_id uuid not null references public.distributors,
  created_by uuid not null references auth.users,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'dispatched', 'received', 'cancelled')),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.stock_order_lines (
  id uuid primary key default gen_random_uuid(),
  stock_order_id uuid not null references public.stock_orders on delete cascade,
  product_id uuid not null references public.products,
  requested_unit text not null check (requested_unit in ('box', 'dozen')),
  requested_qty numeric(10,2) not null check (requested_qty > 0),
  units integer not null check (units > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0)
);

create index if not exists stock_orders_distributor_created_idx on public.stock_orders (distributor_id, created_at desc);
create index if not exists stock_order_lines_order_idx on public.stock_order_lines (stock_order_id);

alter table public.stock_orders enable row level security;
alter table public.stock_order_lines enable row level security;

drop policy if exists stock_orders_owner on public.stock_orders;
create policy stock_orders_owner on public.stock_orders
  for select using (private.stock_owner(distributor_id));

drop policy if exists stock_order_lines_owner on public.stock_order_lines;
create policy stock_order_lines_owner on public.stock_order_lines
  for select using (
    exists (
      select 1 from public.stock_orders so
      where so.id = stock_order_lines.stock_order_id
        and private.stock_owner(so.distributor_id)
    )
  );

revoke all on public.stock_orders, public.stock_order_lines from public, anon, authenticated;
grant select on public.stock_orders, public.stock_order_lines to authenticated;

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
as $fn$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  existing_id uuid;
  order_id uuid;
  item jsonb;
  prod_id uuid;
  req_unit text;
  req_qty numeric;
  base_units integer;
  trade_price numeric;
  total_units integer := 0;
  total_amount numeric := 0;
  line_count integer := 0;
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

  if nullif(btrim(coalesce(p_request, '')), '') is null then
    raise exception 'Request key is required.';
  end if;

  -- Idempotency check
  select id into existing_id from public.stock_orders where request_key = btrim(p_request);
  if existing_id is not null then
    if not exists (select 1 from public.stock_orders where id = existing_id and distributor_id = dist_id) then
      raise exception 'Request key belongs to another account.';
    end if;
    return (
      select jsonb_build_object(
        'id', so.id,
        'status', so.status,
        'units', coalesce(sum(l.units), 0),
        'total', coalesce(sum(l.units * l.unit_price), 0)
      )
      from public.stock_orders so
      left join public.stock_order_lines l on l.stock_order_id = so.id
      where so.id = existing_id
      group by so.id, so.status
    );
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product to order stock.';
  end if;

  insert into public.stock_orders (request_key, distributor_id, created_by, status, note)
  values (btrim(p_request), dist_id, actor.user_id, 'submitted', nullif(btrim(coalesce(p_note, '')), ''))
  returning id into order_id;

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
    where p.id = prod_id and p.active;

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

  return jsonb_build_object(
    'id', order_id,
    'status', 'submitted',
    'units', total_units,
    'total', total_amount
  );
end
$fn$;

revoke all on function public.place_stock_order(text, jsonb, text, uuid) from public, anon;
grant execute on function public.place_stock_order(text, jsonb, text, uuid) to authenticated;

create or replace function public.my_stock_orders(p_limit integer default 25, p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  lim integer := greatest(1, least(coalesce(p_limit, 25), 50));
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
        'status', so.status,
        'note', so.note,
        'created_at', so.created_at,
        'units', coalesce((select sum(l.units) from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'total', coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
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
        ), '[]'::jsonb)
      ) as item
      from public.stock_orders so
      where so.distributor_id = dist_id
      order by so.created_at desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.my_stock_orders(integer, uuid) from public, anon;
grant execute on function public.my_stock_orders(integer, uuid) to authenticated;

-- 4. Distributor own profile + Today / Month / Year order & delivery totals + stock summary + weak-password check.
create or replace function public.my_distributor_profile(p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist public.distributors%rowtype;
  dist_id uuid;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  year_start date := date_trunc('year', timezone('Asia/Kolkata', now()))::date;
  weak_pw boolean := false;
  default_pw text;
  enc_pw text;
  areas_j jsonb;
  totals_j jsonb;
  stock_j jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Distributor profile is only available to distributor or admin accounts.';
  end if;

  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then
    raise exception 'No distributor is linked to this account.';
  end if;

  select * into dist from public.distributors where id = dist_id;
  if dist.id is null then
    raise exception 'Distributor record not found.';
  end if;

  -- Check safely if the signed-in user is still using the predictable <Name>@1234 default password.
  begin
    default_pw := initcap(regexp_replace(coalesce(dist.name, ''), '\s+', '', 'g')) || '@1234';
    execute 'select encrypted_password from auth.users where id = $1' into enc_pw using actor.user_id;
    if enc_pw is not null and default_pw <> '@1234' then
      weak_pw := (extensions.crypt(default_pw, enc_pw) = enc_pw);
    end if;
  exception when others then
    weak_pw := false;
  end;

  select coalesce(jsonb_agg(distinct a.name order by a.name), '[]'::jsonb)
  into areas_j
  from public.areas a
  where a.distributor_id = dist.id;

  with ord as (
    select
      o.id,
      o.status,
      (timezone('Asia/Kolkata', o.created_at))::date as ord_day,
      greatest(0,
        coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
        - coalesce(o.discount, 0)
      ) as net_amount
    from public.orders o
    where o.distributor_id = dist.id
      and o.kind = 'retail'
      and o.status not in ('cancelled', 'declined')
  )
  select jsonb_build_object(
    'today', jsonb_build_object(
      'orders', count(*) filter (where ord_day = today_ist),
      'delivered', count(*) filter (where ord_day = today_ist and status = 'delivered'),
      'pending', count(*) filter (where ord_day = today_ist and status = 'pending'),
      'amount', coalesce(sum(net_amount) filter (where ord_day = today_ist), 0),
      'delivered_amount', coalesce(sum(net_amount) filter (where ord_day = today_ist and status = 'delivered'), 0)
    ),
    'month', jsonb_build_object(
      'orders', count(*) filter (where ord_day >= month_start),
      'delivered', count(*) filter (where ord_day >= month_start and status = 'delivered'),
      'pending', count(*) filter (where ord_day >= month_start and status = 'pending'),
      'amount', coalesce(sum(net_amount) filter (where ord_day >= month_start), 0),
      'delivered_amount', coalesce(sum(net_amount) filter (where ord_day >= month_start and status = 'delivered'), 0)
    ),
    'year', jsonb_build_object(
      'orders', count(*) filter (where ord_day >= year_start),
      'delivered', count(*) filter (where ord_day >= year_start and status = 'delivered'),
      'pending', count(*) filter (where ord_day >= year_start and status = 'pending'),
      'amount', coalesce(sum(net_amount) filter (where ord_day >= year_start), 0),
      'delivered_amount', coalesce(sum(net_amount) filter (where ord_day >= year_start and status = 'delivered'), 0)
    )
  ) into totals_j
  from ord;

  with stk as (
    select
      p.id as product_id,
      coalesce((select sum(sm.delta) from public.stock_movements sm where sm.distributor_id = dist.id and sm.product_id = p.id), 0)::integer as current_stock,
      coalesce((select sl.reorder_level from public.stock_levels sl where sl.distributor_id = dist.id and sl.product_id = p.id), 0)::integer as reorder_level
    from public.products p
    where p.active
  )
  select jsonb_build_object(
    'total_skus', count(*),
    'in_stock_skus', count(*) filter (where current_stock > 0),
    'total_units', coalesce(sum(greatest(current_stock, 0)), 0),
    'low_stock_skus', count(*) filter (where reorder_level > 0 and current_stock > 0 and current_stock <= reorder_level),
    'out_of_stock_skus', count(*) filter (where current_stock <= 0)
  ) into stock_j
  from stk;

  return jsonb_build_object(
    'today', to_char(today_ist, 'YYYY-MM-DD'),
    'password_needs_change', weak_pw,
    'distributor', jsonb_build_object(
      'id', dist.id,
      'code', dist.code,
      'name', dist.name,
      'business_name', dist.business_name,
      'phone', dist.phone,
      'address', dist.address,
      'territory', dist.territory,
      'started_on', dist.start_date,
      'credit_days', dist.credit_days,
      'areas', areas_j
    ),
    'totals', totals_j,
    'stock', stock_j
  );
end
$fn$;

revoke all on function public.my_distributor_profile(uuid) from public, anon;
grant execute on function public.my_distributor_profile(uuid) to authenticated;

-- 5. Privacy-safe Salesman Visit Days view for distributors (own assigned salesmen & own territory ONLY).
create or replace function public.distributor_salesman_visit_days(p_month text default null, p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
  target_month text;
  month_start date;
  month_end date;
  salesmen_j jsonb;
  days_j jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Only distributors or administrators can read salesman visit days.';
  end if;

  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then
    raise exception 'Distributor account is required.';
  end if;

  if p_month is not null and p_month ~ '^\d{4}-\d{2}$' then
    target_month := p_month;
  else
    target_month := to_char(today_ist, 'YYYY-MM');
  end if;
  month_start := to_date(target_month || '-01', 'YYYY-MM-DD');
  month_end := (month_start + interval '1 month - 1 day')::date;

  -- Only salesmen actively assigned to this distributor (names only — no phone/salary/other territories).
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name) order by e.name), '[]'::jsonb)
  into salesmen_j
  from public.sales_assignments sa
  join public.employees e on e.id = sa.employee_id
  where sa.distributor_id = dist_id
    and sa.status = 'active';

  with assigned as (
    select sa.employee_id, e.name as salesman_name
    from public.sales_assignments sa
    join public.employees e on e.id = sa.employee_id
    where sa.distributor_id = dist_id
      and sa.status = 'active'
  ),
  own_orders as (
    select
      (timezone('Asia/Kolkata', o.created_at))::date as d,
      o.employee_id,
      count(*)::integer as orders_count
    from public.orders o
    where o.distributor_id = dist_id
      and o.employee_id in (select employee_id from assigned)
      and o.status not in ('cancelled', 'declined')
      and (timezone('Asia/Kolkata', o.created_at))::date between month_start and month_end
    group by 1, 2
  ),
  own_visits as (
    select
      (timezone('Asia/Kolkata', v.created_at))::date as d,
      v.employee_id,
      count(*)::integer as visits_count
    from public.shop_visits v
    join public.retailers r on r.id = v.retailer_id
    where r.distributor_id = dist_id
      and v.employee_id in (select employee_id from assigned)
      and (timezone('Asia/Kolkata', v.created_at))::date between month_start and month_end
    group by 1, 2
  ),
  keys as (
    select d, employee_id from own_orders
    union
    select d, employee_id from own_visits
    union
    select a.day as d, a.employee_id
    from public.attendance a
    where a.employee_id in (select employee_id from assigned)
      and a.status = 'present'
      and a.day between month_start and month_end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', to_char(k.d, 'YYYY-MM-DD'),
    'employee_id', k.employee_id,
    'salesman_name', ag.salesman_name,
    'orders_count', coalesce(oo.orders_count, 0),
    'visits_count', coalesce(ov.visits_count, 0),
    'worked', (coalesce(oo.orders_count, 0) > 0 or coalesce(ov.visits_count, 0) > 0 or att.status = 'present')
  ) order by k.d desc, ag.salesman_name), '[]'::jsonb)
  into days_j
  from keys k
  join assigned ag on ag.employee_id = k.employee_id
  left join own_orders oo on oo.d = k.d and oo.employee_id = k.employee_id
  left join own_visits ov on ov.d = k.d and ov.employee_id = k.employee_id
  left join public.attendance att on att.day = k.d and att.employee_id = k.employee_id;

  return jsonb_build_object(
    'month', target_month,
    'salesmen', salesmen_j,
    'days', days_j
  );
end
$fn$;

revoke all on function public.distributor_salesman_visit_days(text, uuid) from public, anon;
grant execute on function public.distributor_salesman_visit_days(text, uuid) to authenticated;
