-- 0.1.22: Canonical retail order totals & partial-delivery status parity across
-- Distributor (Profile / Home / Orders), Salesman (Home / Attendance / Orders / Today),
-- and Admin (Dashboard / Orders).
--
-- Canonical rule:
--   Active retail orders: kind = 'retail' AND status NOT IN ('cancelled', 'declined').
--   Each active order is counted ONCE in `orders` (never per delivery batch).
--   Mutually exclusive status buckets:
--     * not_delivered        : status IN ('pending', 'approved')
--     * partially_delivered  : status = 'partially_delivered'
--     * delivered            : status = 'delivered'
--   Open / Pending bucket:
--     * pending (open)       : status IN ('pending', 'approved', 'partially_delivered')
--                              = not_delivered + partially_delivered
--   Invariants:
--     * orders = pending + delivered
--     * pending = not_delivered + partially_delivered
--     * units = delivered_units + pending_units
--     * amount = delivered_amount + pending_amount
--   Delivered quantity & amount reflect BOTH fully delivered orders AND delivered
--   lines/mix on partially_delivered orders (with order discount pro-rated proportionally
--   when discount > 0).

create or replace view private.retail_order_metrics as
select
  base.id,
  base.kind,
  base.status,
  base.distributor_id,
  base.retailer_id,
  base.employee_id,
  base.created_by,
  base.created_at,
  base.delivered_at,
  base.order_day_ist,
  base.discount,
  base.units,
  base.gross_amount,
  base.net_amount,
  (base.status not in ('cancelled', 'declined')) as is_active,
  (base.status in ('pending', 'approved', 'partially_delivered')) as is_open,
  (base.status in ('pending', 'approved')) as is_not_delivered,
  (base.status = 'partially_delivered') as is_partially_delivered,
  (base.status = 'delivered') as is_delivered,
  case
    when base.status = 'delivered' then base.units
    when base.status = 'partially_delivered' then least(base.units, greatest(0, base.raw_delivered_units))
    else 0
  end::integer as delivered_units,
  case
    when base.status = 'delivered' then base.net_amount
    when base.status = 'partially_delivered' then
      case
        when base.discount = 0 then least(base.net_amount, round(base.gross_delivered_amount, 2))
        when base.gross_amount > 0 then least(base.net_amount, round(base.net_amount * (base.gross_delivered_amount / base.gross_amount), 2))
        else 0::numeric
      end
    else 0::numeric
  end as delivered_amount
from (
  select
    o.id,
    o.kind,
    o.status,
    o.distributor_id,
    o.retailer_id,
    o.employee_id,
    o.created_by,
    o.created_at,
    o.delivered_at,
    (timezone('Asia/Kolkata', o.created_at))::date as order_day_ist,
    coalesce(o.discount, 0)::numeric as discount,
    (
      coalesce((select sum(l.quantity) from public.order_lines l where l.order_id = o.id), 0)
      + coalesce((select sum(m.quantity) from public.order_mix_lines m where m.order_id = o.id), 0)
    )::integer as units,
    (
      coalesce((select sum(l.delivered_quantity) from public.order_lines l where l.order_id = o.id), 0)
      + coalesce((select sum(m.delivered_quantity) from public.order_mix_lines m where m.order_id = o.id), 0)
    )::integer as raw_delivered_units,
    (
      coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
      + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
    )::numeric as gross_amount,
    (
      coalesce((select sum(l.delivered_quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
      + coalesce((select sum(m.delivered_quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
    )::numeric as gross_delivered_amount,
    greatest(
      0::numeric,
      coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
      + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
      - coalesce(o.discount, 0)
    ) as net_amount
  from public.orders o
) base;

-- ============================================================
-- 1. my_distributor_profile() — canonical totals for Today / Month / Year
-- ============================================================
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
  enc_pw text;
  default_pw text;
  areas_j jsonb;
  totals_j jsonb;
  stock_j jsonb;
  pending_stock_orders_cnt integer := 0;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Only distributors or administrators can read distributor profile.';
  end if;

  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then
    raise exception 'Distributor account is required.';
  end if;

  select * into dist from public.distributors where id = dist_id;
  if dist.id is null then
    raise exception 'Distributor record not found.';
  end if;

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
    select *
    from private.retail_order_metrics m
    where m.distributor_id = dist.id
      and m.kind = 'retail'
      and m.is_active
      and m.order_day_ist >= year_start
  )
  select jsonb_build_object(
    'today', jsonb_build_object(
      'orders', count(*) filter (where order_day_ist = today_ist),
      'pending', count(*) filter (where order_day_ist = today_ist and is_open),
      'not_delivered', count(*) filter (where order_day_ist = today_ist and is_not_delivered),
      'partially_delivered', count(*) filter (where order_day_ist = today_ist and is_partially_delivered),
      'delivered', count(*) filter (where order_day_ist = today_ist and is_delivered),
      'units', coalesce(sum(units) filter (where order_day_ist = today_ist), 0),
      'delivered_units', coalesce(sum(delivered_units) filter (where order_day_ist = today_ist), 0),
      'pending_units', coalesce(sum(greatest(0, units - delivered_units)) filter (where order_day_ist = today_ist), 0),
      'amount', coalesce(sum(net_amount) filter (where order_day_ist = today_ist), 0),
      'delivered_amount', coalesce(sum(delivered_amount) filter (where order_day_ist = today_ist), 0),
      'pending_amount', coalesce(sum(greatest(0::numeric, net_amount - delivered_amount)) filter (where order_day_ist = today_ist), 0)
    ),
    'month', jsonb_build_object(
      'orders', count(*) filter (where order_day_ist >= month_start),
      'pending', count(*) filter (where order_day_ist >= month_start and is_open),
      'not_delivered', count(*) filter (where order_day_ist >= month_start and is_not_delivered),
      'partially_delivered', count(*) filter (where order_day_ist >= month_start and is_partially_delivered),
      'delivered', count(*) filter (where order_day_ist >= month_start and is_delivered),
      'units', coalesce(sum(units) filter (where order_day_ist >= month_start), 0),
      'delivered_units', coalesce(sum(delivered_units) filter (where order_day_ist >= month_start), 0),
      'pending_units', coalesce(sum(greatest(0, units - delivered_units)) filter (where order_day_ist >= month_start), 0),
      'amount', coalesce(sum(net_amount) filter (where order_day_ist >= month_start), 0),
      'delivered_amount', coalesce(sum(delivered_amount) filter (where order_day_ist >= month_start), 0),
      'pending_amount', coalesce(sum(greatest(0::numeric, net_amount - delivered_amount)) filter (where order_day_ist >= month_start), 0)
    ),
    'year', jsonb_build_object(
      'orders', count(*),
      'pending', count(*) filter (where is_open),
      'not_delivered', count(*) filter (where is_not_delivered),
      'partially_delivered', count(*) filter (where is_partially_delivered),
      'delivered', count(*) filter (where is_delivered),
      'units', coalesce(sum(units), 0),
      'delivered_units', coalesce(sum(delivered_units), 0),
      'pending_units', coalesce(sum(greatest(0, units - delivered_units)), 0),
      'amount', coalesce(sum(net_amount), 0),
      'delivered_amount', coalesce(sum(delivered_amount), 0),
      'pending_amount', coalesce(sum(greatest(0::numeric, net_amount - delivered_amount)), 0)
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

  select count(*)::integer
  into pending_stock_orders_cnt
  from public.stock_orders
  where distributor_id = dist.id
    and status in ('submitted', 'received');

  return jsonb_build_object(
    'today', to_char(today_ist, 'YYYY-MM-DD'),
    'password_needs_change', weak_pw,
    'pending_stock_orders', pending_stock_orders_cnt,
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

-- ============================================================
-- 2. order_inbox() — canonical delivered_units + delivered_amount, retail-only for distributor
-- ============================================================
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
        'discount', om.discount,
        'units', om.units,
        'delivered_units', om.delivered_units,
        'total', om.net_amount,
        'delivered_amount', om.delivered_amount,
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
      order by o.created_at desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.order_inbox(integer) from public, anon;
grant execute on function public.order_inbox(integer) to authenticated;

-- ============================================================
-- 3. day_sheet() — canonical delivered_amount + summary, retail-only for distributor
-- ============================================================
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

  with scoped as (
    select
      o.*,
      om.units as m_units,
      om.delivered_units as m_delivered_units,
      om.net_amount as m_net_amount,
      om.delivered_amount as m_delivered_amount,
      om.is_active as m_is_active,
      om.is_open as m_is_open,
      om.is_not_delivered as m_is_not_delivered,
      om.is_partially_delivered as m_is_partially_delivered,
      om.is_delivered as m_is_delivered
    from public.orders o
    join private.retail_order_metrics om on om.id = o.id
    where (
      case when p_status = 'open' then o.status in ('pending', 'approved', 'partially_delivered')
           else o.created_at >= start_at and o.created_at < end_at end
    )
      and (
        actor.role = 'admin'
        or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id and o.kind = 'retail')
        or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = auth.uid()))
        or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
      )
    order by o.created_at
    limit 200
  )
  select jsonb_build_object(
    'day', target_day,
    'salesman', (select e.name from public.employees e where e.id = actor.employee_id),
    'role', actor.role,
    'summary', (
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
      from scoped
    ),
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
          'units', o.m_units,
          'delivered_units', o.m_delivered_units,
          'total', o.m_net_amount,
          'delivered_amount', o.m_delivered_amount,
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
        from scoped o
        left join public.distributors d on d.id = o.distributor_id
        left join public.retailers r on r.id = o.retailer_id
        left join public.employees e on e.id = o.employee_id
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

revoke all on function public.day_sheet(date, text) from public, anon;
grant execute on function public.day_sheet(date, text) to authenticated;

-- ============================================================
-- 4. admin_dashboard_summary() — canonical Today / Month / Year parity
-- ============================================================
create or replace function public.admin_dashboard_summary(p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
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
  so_year as (
    select
      so.id,
      so.status,
      so.created_at,
      so.fulfilled_at,
      coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0) as total
    from public.stock_orders so
    where (p_distributor is null or so.distributor_id = p_distributor)
      and (so.created_at >= year_ts or so.status in ('submitted', 'received'))
  ),
  comp_bal as (
    select
      pr.id as product_id,
      coalesce((select sum(m.delta) from public.company_stock_movements m where m.product_id = pr.id), 0)::integer as owned,
      coalesce((select sum(l.reorder_level) from public.company_stock_levels l where l.product_id = pr.id), 0)::integer as reorder
    from public.products pr
    join public.product_collections pc on pc.id = pr.collection_id
    where pr.active and pc.active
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
      'today', jsonb_build_object(
        'orders', (select count(*)::int from ord where order_day_ist = ist_today),
        'pending_count', (select count(*)::int from ord where order_day_ist = ist_today and is_open),
        'not_delivered_count', (select count(*)::int from ord where order_day_ist = ist_today and is_not_delivered),
        'partially_delivered_count', (select count(*)::int from ord where order_day_ist = ist_today and is_partially_delivered),
        'delivered_count', (select count(*)::int from ord where order_day_ist = ist_today and is_delivered),
        'units', coalesce((select sum(units)::int from ord where order_day_ist = ist_today), 0),
        'delivered_units', coalesce((select sum(delivered_units)::int from ord where order_day_ist = ist_today), 0),
        'booked', coalesce((select sum(net_amount) from ord where order_day_ist = ist_today), 0),
        'delivered', coalesce((select sum(delivered_amount) from ord where order_day_ist = ist_today), 0),
        'pending_amount', coalesce((select sum(greatest(0::numeric, net_amount - delivered_amount)) from ord where order_day_ist = ist_today), 0),
        'stock_orders_count', (select count(*)::int from so_year where status = 'fulfilled' and fulfilled_at >= today_ts),
        'stock_orders_total', coalesce((select sum(total) from so_year where status = 'fulfilled' and fulfilled_at >= today_ts), 0)
      ),
      'month', jsonb_build_object(
        'orders', (select count(*)::int from ord where order_day_ist >= month_start),
        'pending_count', (select count(*)::int from ord where order_day_ist >= month_start and is_open),
        'not_delivered_count', (select count(*)::int from ord where order_day_ist >= month_start and is_not_delivered),
        'partially_delivered_count', (select count(*)::int from ord where order_day_ist >= month_start and is_partially_delivered),
        'delivered_count', (select count(*)::int from ord where order_day_ist >= month_start and is_delivered),
        'units', coalesce((select sum(units)::int from ord where order_day_ist >= month_start), 0),
        'delivered_units', coalesce((select sum(delivered_units)::int from ord where order_day_ist >= month_start), 0),
        'booked', coalesce((select sum(net_amount) from ord where order_day_ist >= month_start), 0),
        'delivered', coalesce((select sum(delivered_amount) from ord where order_day_ist >= month_start), 0),
        'pending_amount', coalesce((select sum(greatest(0::numeric, net_amount - delivered_amount)) from ord where order_day_ist >= month_start), 0),
        'stock_orders_count', (select count(*)::int from so_year where status = 'fulfilled' and fulfilled_at >= month_ts),
        'stock_orders_total', coalesce((select sum(total) from so_year where status = 'fulfilled' and fulfilled_at >= month_ts), 0)
      ),
      'year', jsonb_build_object(
        'orders', (select count(*)::int from ord),
        'pending_count', (select count(*)::int from ord where is_open),
        'not_delivered_count', (select count(*)::int from ord where is_not_delivered),
        'partially_delivered_count', (select count(*)::int from ord where is_partially_delivered),
        'delivered_count', (select count(*)::int from ord where is_delivered),
        'units', coalesce((select sum(units)::int from ord), 0),
        'delivered_units', coalesce((select sum(delivered_units)::int from ord), 0),
        'booked', coalesce((select sum(net_amount) from ord), 0),
        'delivered', coalesce((select sum(delivered_amount) from ord), 0),
        'pending_amount', coalesce((select sum(greatest(0::numeric, net_amount - delivered_amount)) from ord), 0),
        'stock_orders_count', (select count(*)::int from so_year where status = 'fulfilled' and fulfilled_at >= year_ts),
        'stock_orders_total', coalesce((select sum(total) from so_year where status = 'fulfilled' and fulfilled_at >= year_ts), 0)
      )
    ),
    'alerts', jsonb_build_object(
      'pending_stock_orders', (select count(*)::int from so_year where status in ('submitted', 'received')),
      'pending_stock_value', coalesce((select sum(total) from so_year where status in ('submitted', 'received')), 0),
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
$fn$;

revoke all on function public.admin_dashboard_summary(uuid) from public, anon;
grant execute on function public.admin_dashboard_summary(uuid) to authenticated;

-- ============================================================
-- 5. admin_list_orders() — canonical delivered_total / delivered_units / partial counts
-- ============================================================
create or replace function public.admin_list_orders(
  p_from date default null,
  p_to date default null,
  p_status text default null,
  p_distributor uuid default null,
  p_salesman uuid default null,
  p_city uuid default null,
  p_area text default null,
  p_query text default null,
  p_price_edited boolean default false,
  p_free_only boolean default false,
  p_discount_only boolean default false,
  p_adjusted_only boolean default false,
  p_aging_only boolean default false,
  p_limit integer default 25,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 25), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  clean_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  clean_area text := nullif(lower(btrim(coalesce(p_area, ''))), '');
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  res jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view all orders';
  end if;

  with base as (
    select
      o.id,
      o.created_at,
      o.delivered_at,
      o.status,
      o.kind,
      om.discount,
      o.field_note,
      o.status_note,
      o.distributor_id,
      coalesce(nullif(btrim(d.business_name), ''), d.name) as distributor_name,
      d.phone as distributor_phone,
      o.retailer_id,
      coalesce(nullif(btrim(r.name), ''), 'Shop') as shop_name,
      r.phone as shop_phone,
      r.area as shop_area,
      r.city_id as shop_city_id,
      o.employee_id,
      coalesce(nullif(btrim(e.display_name), ''), e.name) as salesman_name,
      om.units,
      om.delivered_units,
      om.gross_amount as subtotal,
      om.net_amount as net_total,
      om.delivered_amount,
      om.is_active,
      om.is_open,
      om.is_not_delivered,
      om.is_partially_delivered,
      om.is_delivered,
      coalesce((select count(*) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select count(*) from public.order_mix_lines m where m.order_id = o.id), 0) as line_count,
      coalesce((
        select sum(l.quantity * coalesce(l.original_unit_price, pc.retailer_price, 0))
        from public.order_lines l
        join public.products pr on pr.id = l.product_id
        join public.product_collections pc on pc.id = pr.collection_id
        where l.order_id = o.id and l.unit_price = 0
      ), 0) + coalesce((
        select sum(m.quantity * coalesce(m.original_unit_price, pc.retailer_price, 0))
        from public.order_mix_lines m
        left join public.product_collections pc on pc.name = m.collection_name
        where m.order_id = o.id and m.unit_price = 0
      ), 0) as free_value,
      (
        exists (select 1 from public.order_lines l where l.order_id = o.id and l.original_unit_price is not null and l.unit_price <> l.original_unit_price and l.unit_price > 0)
        or exists (select 1 from public.order_mix_lines m where m.order_id = o.id and m.original_unit_price is not null and m.unit_price <> m.original_unit_price and m.unit_price > 0)
        or exists (select 1 from public.order_line_changes c where c.order_id = o.id and c.change = 'price_changed')
      ) as has_price_edit,
      (
        exists (select 1 from public.order_lines l where l.order_id = o.id and l.unit_price = 0)
        or exists (select 1 from public.order_mix_lines m where m.order_id = o.id and m.unit_price = 0)
      ) as has_free,
      exists (select 1 from public.order_status_history h where h.order_id = o.id and h.event = 'adjusted') as was_adjusted,
      (select count(*)::int from public.order_status_history h where h.order_id = o.id and h.event in ('edited', 'adjusted')) as edit_count
    from public.orders o
    join private.retail_order_metrics om on om.id = o.id
    left join public.distributors d on d.id = o.distributor_id
    left join public.retailers r on r.id = o.retailer_id
    left join public.employees e on e.id = o.employee_id
    where o.kind = 'retail'
      and (p_from is null or om.order_day_ist >= p_from)
      and (p_to is null or om.order_day_ist <= p_to)
      and (
        clean_status is null or clean_status = 'all'
        or (clean_status = 'open' and om.is_open)
        or o.status = clean_status
      )
      and (p_distributor is null or o.distributor_id = p_distributor)
      and (p_salesman is null or o.employee_id = p_salesman)
      and (p_city is null or r.city_id = p_city)
      and (clean_area is null or lower(btrim(coalesce(r.area, ''))) = clean_area)
      and (
        needle is null
        or coalesce(r.name, '') ilike '%' || needle || '%'
        or coalesce(r.phone, '') ilike '%' || needle || '%'
        or coalesce(d.name, '') ilike '%' || needle || '%'
        or coalesce(d.business_name, '') ilike '%' || needle || '%'
        or o.id::text ilike needle || '%'
      )
      and (not coalesce(p_aging_only, false) or (om.is_open and o.created_at < now() - interval '24 hours'))
  ),
  filtered as (
    select *
    from base
    where (not coalesce(p_price_edited, false) or has_price_edit)
      and (not coalesce(p_free_only, false) or has_free)
      and (not coalesce(p_discount_only, false) or coalesce(discount, 0) > 0)
      and (not coalesce(p_adjusted_only, false) or was_adjusted)
  )
  select jsonb_build_object(
    'total_count', (select count(*)::int from filtered),
    'summary', jsonb_build_object(
      'orders', (select count(*)::int from filtered),
      'active_orders', (select count(*)::int from filtered where is_active),
      'pending_count', (select count(*)::int from filtered where is_open),
      'not_delivered_count', (select count(*)::int from filtered where is_not_delivered),
      'partially_delivered_count', (select count(*)::int from filtered where is_partially_delivered),
      'delivered_count', (select count(*)::int from filtered where is_delivered),
      'units', coalesce((select sum(units)::int from filtered where is_active), 0),
      'delivered_units', coalesce((select sum(delivered_units)::int from filtered where is_active), 0),
      'net_total', coalesce((select sum(net_total) from filtered where is_active), 0),
      'delivered_total', coalesce((select sum(delivered_amount) from filtered where is_active), 0),
      'pending_total', coalesce((select sum(greatest(0::numeric, net_total - delivered_amount)) from filtered where is_active), 0),
      'free_value', coalesce((select sum(free_value) from filtered where is_active), 0)
    ),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'created_at', f.created_at,
        'delivered_at', f.delivered_at,
        'status', f.status,
        'discount', coalesce(f.discount, 0),
        'subtotal', f.subtotal,
        'net_total', f.net_total,
        'delivered_amount', f.delivered_amount,
        'units', f.units,
        'delivered_units', f.delivered_units,
        'line_count', f.line_count,
        'field_note', f.field_note,
        'status_note', f.status_note,
        'distributor_id', f.distributor_id,
        'distributor_name', f.distributor_name,
        'distributor_phone', f.distributor_phone,
        'retailer_id', f.retailer_id,
        'shop_name', f.shop_name,
        'shop_phone', f.shop_phone,
        'shop_area', f.shop_area,
        'salesman_name', f.salesman_name,
        'has_price_edit', f.has_price_edit,
        'has_free', f.has_free,
        'was_adjusted', f.was_adjusted,
        'edit_count', f.edit_count,
        'free_value', f.free_value
      ) order by f.created_at desc, f.id desc)
      from (select * from filtered order by created_at desc, id desc limit lim offset off) f
    ), '[]'::jsonb)
  ) into res;

  return res;
end
$fn$;

revoke all on function public.admin_list_orders(date, date, text, uuid, uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, integer, integer) from public, anon;
grant execute on function public.admin_list_orders(date, date, text, uuid, uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, integer, integer) to authenticated;

-- ============================================================
-- 6. my_attendance_month() — canonical retail metrics + partial delivery breakdown
-- ============================================================
create or replace function public.my_attendance_month(p_month text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
  month_key text := coalesce(nullif(trim(p_month), ''), to_char(today_ist, 'YYYY-MM'));
  month_start date;
  month_end date;
  today_orders integer := 0;
  today_pending integer := 0;
  today_not_delivered integer := 0;
  today_partially_delivered integer := 0;
  today_delivered integer := 0;
  today_units integer := 0;
  today_delivered_units integer := 0;
  today_sales numeric := 0;
  today_delivered_sales numeric := 0;
  target numeric := null;
  days_json jsonb := '[]'::jsonb;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in required';
  end if;
  if month_key !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid month format';
  end if;
  month_start := to_date(month_key || '-01', 'YYYY-MM-DD');
  month_end := (month_start + interval '1 month')::date;

  if actor.role = 'salesman' and actor.employee_id is not null then
    select e.monthly_target into target from public.employees e where e.id = actor.employee_id;
  end if;

  with scoped_orders as (
    select *
    from private.retail_order_metrics m
    where m.kind = 'retail'
      and m.is_active
      and (
        (m.order_day_ist >= month_start and m.order_day_ist < month_end)
        or m.order_day_ist = today_ist
      )
      and (
        actor.role = 'admin'
        or (actor.role = 'distributor' and m.distributor_id = actor.distributor_id)
        or (actor.role = 'salesman' and (m.employee_id = actor.employee_id or m.created_by = auth.uid()))
        or (actor.role = 'retailer' and m.retailer_id = actor.retailer_id)
      )
  )
  select
    count(*) filter (where order_day_ist = today_ist)::integer,
    count(*) filter (where order_day_ist = today_ist and is_open)::integer,
    count(*) filter (where order_day_ist = today_ist and is_not_delivered)::integer,
    count(*) filter (where order_day_ist = today_ist and is_partially_delivered)::integer,
    count(*) filter (where order_day_ist = today_ist and is_delivered)::integer,
    coalesce(sum(units) filter (where order_day_ist = today_ist), 0)::integer,
    coalesce(sum(delivered_units) filter (where order_day_ist = today_ist), 0)::integer,
    coalesce(sum(net_amount) filter (where order_day_ist = today_ist), 0),
    coalesce(sum(delivered_amount) filter (where order_day_ist = today_ist), 0)
  into
    today_orders, today_pending, today_not_delivered, today_partially_delivered,
    today_delivered, today_units, today_delivered_units, today_sales, today_delivered_sales
  from scoped_orders;

  with month_orders as (
    select
      m.order_day_ist as day,
      count(*)::integer as order_count,
      count(*) filter (where m.is_open)::integer as pending_count,
      count(*) filter (where m.is_not_delivered)::integer as not_delivered_count,
      count(*) filter (where m.is_partially_delivered)::integer as partially_delivered_count,
      count(*) filter (where m.is_delivered)::integer as delivered_count,
      coalesce(sum(m.units), 0)::integer as units,
      coalesce(sum(m.delivered_units), 0)::integer as delivered_units,
      coalesce(sum(m.net_amount), 0) as net_sales,
      coalesce(sum(m.delivered_amount), 0) as delivered_sales
    from private.retail_order_metrics m
    where m.kind = 'retail'
      and m.is_active
      and m.order_day_ist >= month_start
      and m.order_day_ist < month_end
      and (
        actor.role = 'admin'
        or (actor.role = 'distributor' and m.distributor_id = actor.distributor_id)
        or (actor.role = 'salesman' and (m.employee_id = actor.employee_id or m.created_by = auth.uid()))
        or (actor.role = 'retailer' and m.retailer_id = actor.retailer_id)
      )
    group by 1
  ),
  month_att as (
    select a.day, a.status
    from public.attendance a
    where actor.role = 'salesman'
      and actor.employee_id is not null
      and a.employee_id = actor.employee_id
      and a.day >= month_start
      and a.day < month_end
  ),
  combined as (
    select
      coalesce(a.day, s.day) as day,
      a.status,
      coalesce(s.order_count, 0) as order_count,
      coalesce(s.pending_count, 0) as pending_count,
      coalesce(s.not_delivered_count, 0) as not_delivered_count,
      coalesce(s.partially_delivered_count, 0) as partially_delivered_count,
      coalesce(s.delivered_count, 0) as delivered_count,
      coalesce(s.units, 0) as units,
      coalesce(s.delivered_units, 0) as delivered_units,
      coalesce(s.net_sales, 0) as net_sales,
      coalesce(s.delivered_sales, 0) as delivered_sales
    from month_att a
    full outer join month_orders s on s.day = a.day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', to_char(c.day, 'YYYY-MM-DD'),
    'status', c.status,
    'order_count', c.order_count,
    'pending_count', c.pending_count,
    'not_delivered_count', c.not_delivered_count,
    'partially_delivered_count', c.partially_delivered_count,
    'delivered_count', c.delivered_count,
    'units', c.units,
    'delivered_units', c.delivered_units,
    'net_sales', c.net_sales,
    'delivered_sales', c.delivered_sales
  ) order by c.day), '[]'::jsonb)
  into days_json
  from combined c;

  return jsonb_build_object(
    'month', month_key,
    'today', to_char(today_ist, 'YYYY-MM-DD'),
    'today_orders', today_orders,
    'today_pending', today_pending,
    'today_not_delivered', today_not_delivered,
    'today_partially_delivered', today_partially_delivered,
    'today_delivered', today_delivered,
    'today_units', today_units,
    'today_delivered_units', today_delivered_units,
    'today_sales', today_sales,
    'today_delivered_sales', today_delivered_sales,
    'monthly_target', target,
    'days', days_json
  );
end
$$;

revoke all on function public.my_attendance_month(text) from public, anon;
grant execute on function public.my_attendance_month(text) to authenticated;

notify pgrst, 'reload schema';
