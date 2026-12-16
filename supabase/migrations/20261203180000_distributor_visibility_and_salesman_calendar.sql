-- Enforce strict distributor data isolation across views, RLS policies, and RPCs,
-- remove client-side roster exposure via an admin-only RPC, and add own-data
-- attendance calendar + daily sales summary RPC for salesmen.

-- 1. Restrict city_areas direct reads to admin and salesmen (prevent cross-territory area leaks).
-- Note: stock_by_distributor_sku and stock_restock_summary intentionally filter via
-- private.stock_owner(k.distributor_id) while joining public.products (which authenticated cannot read directly).
drop policy if exists city_area_read on public.city_areas;
create policy city_area_read on public.city_areas
  for select using (
    exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid()
        and p.active
        and p.role in ('admin', 'salesman')
    )
  );

-- 3. Scope list_cities and list_city_areas for distributor logins strictly to their own shops/areas.
create or replace function public.list_cities()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see cities';
  end if;
  if actor.role = 'distributor' then
    return coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', btrim(c.name)) order by c.sort_order, lower(c.name))
      from public.cities c
      where c.active
        and (
          exists (
            select 1 from public.retailers r
            where r.city_id = c.id and r.distributor_id = actor.distributor_id
          )
          or exists (
            select 1 from public.areas a
            where a.city_id = c.id and a.distributor_id = actor.distributor_id
          )
        )
    ), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'name', btrim(c.name)) order by c.sort_order, lower(c.name))
    from public.cities c
    where c.active
  ), '[]'::jsonb);
end
$$;

create or replace function public.list_city_areas(p_city uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see areas';
  end if;
  if actor.role = 'distributor' then
    return coalesce((
      select jsonb_agg(d.area order by lower(d.area))
      from (
        select distinct on (lower(s.area)) s.area
        from (
          select btrim(a.name) as area
          from public.areas a
          where a.city_id = p_city and a.distributor_id = actor.distributor_id
          union all
          select btrim(r.area)
          from public.retailers r
          where r.city_id = p_city
            and r.distributor_id = actor.distributor_id
            and btrim(coalesce(r.area, '')) <> ''
        ) s
        where s.area <> ''
        order by lower(s.area), s.area
      ) d
    ), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(d.area order by lower(d.area))
    from (
      select distinct on (lower(s.area)) s.area
      from (
        select btrim(a.name) as area from public.areas a where a.city_id = p_city
        union all
        select btrim(ca.name) from public.city_areas ca where ca.city_id = p_city
        union all
        select btrim(r.area) from public.retailers r where r.city_id = p_city and btrim(coalesce(r.area, '')) <> ''
      ) s
      where s.area <> ''
      order by lower(s.area), s.area
    ) d
  ), '[]'::jsonb);
end
$$;

-- 4. Enforce strict shop-contact isolation for distributors in day_sheet and order_inbox:
--    a distributor only ever sees shop name, phone, and area for retailers where r.distributor_id = actor.distributor_id.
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
$$;

create or replace function public.order_inbox(p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
      'discount', coalesce(o.discount, 0),
      'status_changed_at', coalesce(o.status_changed_at, o.created_at),
      'status_changed_by', o.status_changed_by_name,
      'edited_at', o.edited_at,
      'delivered_at', o.delivered_at,
      'created_at', o.created_at,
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
      'distributor', coalesce(d.business_name, d.name),
      'distributor_phone', d.phone,
      'distributor_id', o.distributor_id,
      'salesman', e.name,
      'note', o.field_note,
      'location', case when o.delivery_lat is null then null else jsonb_build_object('lat', o.delivery_lat, 'lng', o.delivery_lng, 'accuracy_m', o.delivery_accuracy_m, 'at', o.delivery_located_at) end,
      'units', coalesce((select sum(l.quantity) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity) from public.order_mix_lines m where m.order_id = o.id), 0),
      'total', greatest(0,
        coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
        - coalesce(o.discount, 0)
      )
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
$$;

-- 5. Admin-only roster RPC so sensitive distributor/salesman details are never compiled into the mobile JS bundle.
create or replace function public.admin_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can view the company roster';
  end if;
  return jsonb_build_object(
    'distributors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'name', d.name,
        'business_name', d.business_name,
        'phone', d.phone,
        'address', d.address,
        'territory', d.territory,
        'credit_days', d.credit_days,
        'start_date', d.start_date,
        'areas', coalesce((
          select jsonb_agg(a.name order by a.name)
          from public.areas a
          where a.distributor_id = d.id
        ), '[]'::jsonb),
        'salesmen', coalesce((
          select jsonb_agg(e.name order by e.name)
          from public.sales_assignments sa
          join public.employees e on e.id = sa.employee_id
          where sa.distributor_id = d.id and sa.status = 'active'
        ), '[]'::jsonb)
      ) order by d.name)
      from public.distributors d
      where d.active
    ), '[]'::jsonb),
    'salesmen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'code', e.code,
        'name', e.name,
        'phone', e.phone,
        'joining_date', e.joining_date,
        'monthly_salary', e.monthly_salary,
        'daily_allowance', e.daily_allowance,
        'allowance_basis', e.allowance_basis,
        'monthly_target', e.monthly_target,
        'work_start', to_char(e.work_start, 'HH24:MI'),
        'work_end', to_char(e.work_end, 'HH24:MI'),
        'weekly_holiday', e.weekly_holiday,
        'distributors', coalesce((
          select jsonb_agg(coalesce(d.business_name, d.name) order by d.name)
          from public.sales_assignments sa
          join public.distributors d on d.id = sa.distributor_id
          where sa.employee_id = e.id and sa.status = 'active'
        ), '[]'::jsonb)
      ) order by e.name)
      from public.employees e
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function public.admin_roster() from public;
grant execute on function public.admin_roster() to authenticated;

-- 6. Own-data monthly attendance + daily net sales RPC (for Salesman Home Today's sales & Attendance Calendar).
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
  start_ts timestamptz;
  end_ts timestamptz;
  today_start timestamptz := today_ist::timestamp at time zone 'Asia/Kolkata';
  today_end timestamptz := (today_ist + 1)::timestamp at time zone 'Asia/Kolkata';
  today_orders integer := 0;
  today_sales numeric := 0;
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
  start_ts := month_start::timestamp at time zone 'Asia/Kolkata';
  end_ts := month_end::timestamp at time zone 'Asia/Kolkata';

  if actor.role = 'salesman' and actor.employee_id is not null then
    select e.monthly_target into target from public.employees e where e.id = actor.employee_id;
  end if;

  with scoped_orders as (
    select
      o.id,
      (timezone('Asia/Kolkata', o.created_at))::date as order_day,
      o.created_at,
      greatest(0,
        coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
        - coalesce(o.discount, 0)
      ) as net_total
    from public.orders o
    where o.status not in ('cancelled', 'declined')
      and (
        (o.created_at >= start_ts and o.created_at < end_ts)
        or (o.created_at >= today_start and o.created_at < today_end)
      )
      and (
        actor.role = 'admin'
        or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id)
        or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = auth.uid()))
        or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
      )
  )
  select
    count(*) filter (where created_at >= today_start and created_at < today_end)::integer,
    coalesce(sum(net_total) filter (where created_at >= today_start and created_at < today_end), 0)
  into today_orders, today_sales
  from scoped_orders;

  with month_orders as (
    select
      (timezone('Asia/Kolkata', o.created_at))::date as day,
      count(*)::integer as order_count,
      coalesce(sum(greatest(0,
        coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
        - coalesce(o.discount, 0)
      )), 0) as net_sales
    from public.orders o
    where o.status not in ('cancelled', 'declined')
      and o.created_at >= start_ts
      and o.created_at < end_ts
      and (
        actor.role = 'admin'
        or (actor.role = 'distributor' and o.distributor_id = actor.distributor_id)
        or (actor.role = 'salesman' and (o.employee_id = actor.employee_id or o.created_by = auth.uid()))
        or (actor.role = 'retailer' and o.retailer_id = actor.retailer_id)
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
      coalesce(s.net_sales, 0) as net_sales
    from month_att a
    full outer join month_orders s on s.day = a.day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', to_char(c.day, 'YYYY-MM-DD'),
    'status', c.status,
    'order_count', c.order_count,
    'net_sales', c.net_sales
  ) order by c.day), '[]'::jsonb)
  into days_json
  from combined c;

  return jsonb_build_object(
    'month', month_key,
    'today', to_char(today_ist, 'YYYY-MM-DD'),
    'today_orders', today_orders,
    'today_sales', today_sales,
    'monthly_target', target,
    'days', days_json
  );
end
$$;

revoke all on function public.my_attendance_month(text) from public;
grant execute on function public.my_attendance_month(text) to authenticated;
