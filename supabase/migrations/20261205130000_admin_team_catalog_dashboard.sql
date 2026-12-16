-- 0.1.21 Phase 3: Team HR (employees.active, attendance overrides protected from salesman
-- overwrite, day timeline, payroll & payouts), Catalog & Pricing (product_collections.active,
-- UNIQUE(name), price history), and Admin Executive Dashboard summary RPC.
-- Strictly additive; 0.1.19/0.1.20 safe.

-- ============================================================
-- 1. Employees & Attendance Override Protection (P0.6)
-- ============================================================
alter table public.employees
  add column if not exists active boolean not null default true;

alter table public.attendance
  add column if not exists updated_by uuid references auth.users (id),
  add column if not exists updated_at timestamptz,
  add column if not exists override_note text;

-- Salesman self-attendance MUST NOT overwrite an Admin override (P0.6).
create or replace function public.mark_attendance(p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  today date := (timezone('Asia/Kolkata', now()))::date;
  existing_by uuid;
  existing_role text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'salesman' or actor.employee_id is null then
    raise exception 'Only a salesman can mark attendance';
  end if;
  if p_status not in ('present', 'unpaid_leave', 'paid_leave') then
    raise exception 'Choose present or a type of leave';
  end if;

  select a.updated_by into existing_by
  from public.attendance a
  where a.employee_id = actor.employee_id and a.day = today;

  if existing_by is not null and existing_by <> auth.uid() then
    select role into existing_role from public.profiles where user_id = existing_by;
    if existing_role = 'admin' then
      raise exception 'Today''s attendance was set by your administrator and cannot be changed here';
    end if;
  end if;

  insert into public.attendance (employee_id, day, status, market_visit, updated_by, updated_at)
  values (actor.employee_id, today, p_status, p_status = 'present', auth.uid(), now())
  on conflict (employee_id, day) do update
  set status = excluded.status,
      market_visit = excluded.market_visit,
      updated_by = auth.uid(),
      updated_at = now();
  return p_status;
end
$fn$;

-- ============================================================
-- 2. Catalog & Price History (P0.6: UNIQUE collection name)
-- ============================================================
alter table public.product_collections
  add column if not exists active boolean not null default true,
  add column if not exists sort_order integer not null default 0,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists product_collections_name_uidx
  on public.product_collections (lower(btrim(name)));

alter table public.products
  add column if not exists updated_at timestamptz not null default now();

-- Keep catalogue() & order_catalogue() honoring product_collections.active (same signatures!).
create or replace function private.catalogue()
returns table(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.sku, c.name, s.fragrance, c.mrp,
         case when u.role = 'distributor' then c.distributor_price else c.retailer_price end
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  join public.profiles u on u.user_id = auth.uid() and u.active
  where s.active and c.active
  order by c.sort_order, lower(c.name), lower(s.fragrance)
$$;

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
  select s.id, s.sku, c.name, s.fragrance, c.mrp,
         case when o.kind = 'replenishment' then c.distributor_price else c.retailer_price end
  from public.products s
  join public.product_collections c on c.id = s.collection_id
  where (s.active and c.active)
     or exists (select 1 from public.order_lines ol where ol.order_id = o.id and ol.product_id = s.id)
  order by c.sort_order, lower(c.name), lower(s.fragrance);
end
$fn$;

create table if not exists public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  collection_id text not null references public.product_collections (id),
  collection_name text not null,
  old_mrp numeric(10,2),
  new_mrp numeric(10,2) not null,
  old_distributor_price numeric(10,2),
  new_distributor_price numeric(10,2) not null,
  old_retailer_price numeric(10,2),
  new_retailer_price numeric(10,2) not null,
  reason text,
  changed_by uuid not null references auth.users (id),
  changed_by_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists product_price_history_created_idx on public.product_price_history (created_at desc);

alter table public.product_price_history enable row level security;
revoke all on public.product_price_history from public, anon, authenticated;
grant select on public.product_price_history to authenticated;
drop policy if exists price_history_admin_read on public.product_price_history;
create policy price_history_admin_read on public.product_price_history for select to authenticated using (private.is_admin());

-- ============================================================
-- 3. Admin Team RPCs (Roster, Attendance, Timeline, Payroll)
-- ============================================================
create or replace function public.admin_list_employees(
  p_distributor uuid default null,
  p_active text default 'active',
  p_query text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  month_start timestamptz := (date_trunc('month', timezone('Asia/Kolkata', now()))::date)::timestamp at time zone 'Asia/Kolkata';
  year_start timestamptz := (date_trunc('year', timezone('Asia/Kolkata', now()))::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view team roster';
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
          select count(*)::int from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined') and o.created_at >= month_start
        ),
        'mtd_sales', coalesce((
          select sum(greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          ))
          from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined') and o.created_at >= month_start
        ), 0),
        'mtd_delivered', coalesce((
          select sum(greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          ))
          from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status = 'delivered' and o.created_at >= month_start
        ), 0),
        'mtd_visits', (
          select count(*)::int from public.shop_visits v
          where v.employee_id = e.id and v.created_at >= month_start
        ),
        'mtd_unique_shops', (
          select count(distinct o.retailer_id)::int from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined') and o.created_at >= month_start
        ),
        'ytd_sales', coalesce((
          select sum(greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          ))
          from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined') and o.created_at >= year_start
        ), 0)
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
$fn$;

revoke all on function public.admin_list_employees(uuid, text, text) from public, anon;
grant execute on function public.admin_list_employees(uuid, text, text) to authenticated;

create or replace function public.admin_update_employee(
  p_id uuid,
  p_name text,
  p_display_name text default null,
  p_phone text default null,
  p_joining_date date default null,
  p_monthly_salary numeric default 0,
  p_daily_allowance numeric default 0,
  p_allowance_basis text default 'attendance',
  p_monthly_target numeric default 0,
  p_work_start text default '09:00',
  p_work_end text default '19:00',
  p_weekly_holiday integer default 0,
  p_unpaid_leave_deduct boolean default true,
  p_distributor_ids uuid[] default null,
  p_update_login_phone boolean default false,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cur public.employees%rowtype;
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  ws time;
  we time;
  did uuid;
  prof_uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can update salesmen';
  end if;
  select * into cur from public.employees where id = p_id for update;
  if not found then raise exception 'Salesman not found'; end if;
  if clean_name is null or char_length(clean_name) > 160 then
    raise exception 'Enter a valid name';
  end if;
  if coalesce(p_monthly_salary, 0) < 0 or coalesce(p_daily_allowance, 0) < 0 or coalesce(p_monthly_target, 0) < 0 then
    raise exception 'Salary, allowance, and target cannot be negative';
  end if;
  if p_allowance_basis not in ('attendance', 'market') then
    raise exception 'Allowance basis must be attendance or market';
  end if;
  if p_weekly_holiday is not null and p_weekly_holiday not between 0 and 6 then
    raise exception 'Weekly holiday must be 0 (Sun) to 6 (Sat)';
  end if;

  ws := coalesce(nullif(btrim(p_work_start), '')::time, time '09:00');
  we := coalesce(nullif(btrim(p_work_end), '')::time, time '19:00');
  if ws >= we then
    raise exception 'Work start time must be before work end time';
  end if;

  update public.employees
  set name = clean_name,
      display_name = nullif(btrim(coalesce(p_display_name, '')), ''),
      phone = clean_phone,
      joining_date = coalesce(p_joining_date, cur.joining_date),
      monthly_salary = coalesce(p_monthly_salary, 0),
      daily_allowance = coalesce(p_daily_allowance, 0),
      allowance_basis = p_allowance_basis,
      monthly_target = p_monthly_target,
      work_start = ws,
      work_end = we,
      weekly_holiday = p_weekly_holiday,
      unpaid_leave_deduct = coalesce(p_unpaid_leave_deduct, true)
  where id = p_id;

  if p_distributor_ids is not null then
    delete from public.sales_assignments where employee_id = p_id;
    foreach did in array p_distributor_ids loop
      if exists (select 1 from public.distributors where id = did) then
        insert into public.sales_assignments (employee_id, distributor_id, status)
        values (p_id, did, 'active')
        on conflict (employee_id, distributor_id) do update set status = 'active';
      end if;
    end loop;
  end if;

  if coalesce(p_update_login_phone, false) and clean_phone is not null then
    select user_id into prof_uid from public.profiles where employee_id = p_id and role = 'salesman';
    if prof_uid is not null then
      perform private.update_login_phone_email(prof_uid, clean_phone);
    end if;
  end if;

  perform private.write_audit_log(
    'team', 'update_employee', 'employees', p_id::text,
    format('Updated salesman %s', coalesce(nullif(btrim(p_display_name), ''), clean_name)),
    p_reason,
    jsonb_build_object('salary', cur.monthly_salary, 'allowance', cur.daily_allowance, 'target', cur.monthly_target),
    jsonb_build_object('salary', p_monthly_salary, 'allowance', p_daily_allowance, 'target', p_monthly_target)
  );
  return p_id;
end
$fn$;

revoke all on function public.admin_update_employee(uuid, text, text, text, date, numeric, numeric, text, numeric, text, text, integer, boolean, uuid[], boolean, text) from public, anon;
grant execute on function public.admin_update_employee(uuid, text, text, text, date, numeric, numeric, text, numeric, text, text, integer, boolean, uuid[], boolean, text) to authenticated;

create or replace function public.admin_set_employee_active(
  p_id uuid,
  p_active boolean,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cur public.employees%rowtype;
  prof_uid uuid;
begin
  if not private.is_admin() then raise exception 'Only an administrator can change salesman status'; end if;
  select * into cur from public.employees where id = p_id for update;
  if not found then raise exception 'Salesman not found'; end if;

  update public.employees set active = p_active where id = p_id;
  select user_id into prof_uid from public.profiles where employee_id = p_id and role = 'salesman';
  if prof_uid is not null then
    update public.profiles set active = p_active where user_id = prof_uid;
    if not p_active then perform private.revoke_sessions_for_user(prof_uid); end if;
  end if;

  perform private.write_audit_log(
    'team', case when p_active then 'activate_employee' else 'deactivate_employee' end,
    'employees', p_id::text,
    format('%s salesman %s', case when p_active then 'Activated' else 'Deactivated' end, coalesce(nullif(btrim(cur.display_name), ''), cur.name)),
    p_reason
  );
  return p_active;
end
$fn$;

revoke all on function public.admin_set_employee_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_employee_active(uuid, boolean, text) to authenticated;

create or replace function public.admin_attendance_month(
  p_month text default null,
  p_employee uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  target_month text;
  m_start date;
  m_end date;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view team attendance';
  end if;
  if p_month is not null and p_month ~ '^\d{4}-\d{2}$' then target_month := p_month;
  elsif p_month is not null and p_month ~ '^\d{4}-\d{2}-\d{2}$' then target_month := substr(p_month, 1, 7);
  else target_month := to_char(ist_today, 'YYYY-MM');
  end if;
  m_start := to_date(target_month || '-01', 'YYYY-MM-DD');
  m_end := (m_start + interval '1 month - 1 day')::date;

  return jsonb_build_object(
    'month', target_month,
    'team', coalesce((
      select jsonb_agg(jsonb_build_object(
        'employee_id', e.id,
        'name', coalesce(nullif(btrim(e.display_name), ''), e.name),
        'weekly_holiday', e.weekly_holiday,
        'today_status', (select a.status from public.attendance a where a.employee_id = e.id and a.day = ist_today),
        'present', (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'present'),
        'market_days', (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'present' and a.market_visit),
        'paid_leave', (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'paid_leave'),
        'unpaid_leave', (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'unpaid_leave'),
        'holiday', (select count(*)::int from public.attendance a where a.employee_id = e.id and a.day between m_start and m_end and a.status = 'holiday')
      ) order by lower(coalesce(nullif(btrim(e.display_name), ''), e.name)))
      from public.employees e
      where e.active and (p_employee is null or e.id = p_employee)
    ), '[]'::jsonb),
    'days', case when p_employee is null then '[]'::jsonb else coalesce((
      with gs as (
        select generate_series(m_start, m_end, interval '1 day')::date as d
      ),
      ord as (
        select
          (timezone('Asia/Kolkata', o.created_at))::date as d,
          count(*)::int as orders_count,
          coalesce(sum(greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          )), 0) as net_sales
        from public.orders o
        where o.employee_id = p_employee and o.kind = 'retail'
          and o.status not in ('cancelled', 'declined')
          and (timezone('Asia/Kolkata', o.created_at))::date between m_start and m_end
        group by 1
      ),
      vis as (
        select (timezone('Asia/Kolkata', v.created_at))::date as d, count(*)::int as visits_count
        from public.shop_visits v
        where v.employee_id = p_employee
          and (timezone('Asia/Kolkata', v.created_at))::date between m_start and m_end
        group by 1
      ),
      png as (
        select (timezone('Asia/Kolkata', lp.recorded_at))::date as d, count(*)::int as pings_count
        from public.location_pings lp
        where lp.employee_id = p_employee
          and (timezone('Asia/Kolkata', lp.recorded_at))::date between m_start and m_end
        group by 1
      )
      select jsonb_agg(jsonb_build_object(
        'day', gs.d,
        'status', a.status,
        'market_visit', coalesce(a.market_visit, false),
        'override_note', a.override_note,
        'updated_by_admin', (a.updated_by is not null and exists (select 1 from public.profiles pr where pr.user_id = a.updated_by and pr.role = 'admin')),
        'orders_count', coalesce(ord.orders_count, 0),
        'net_sales', coalesce(ord.net_sales, 0),
        'visits_count', coalesce(vis.visits_count, 0),
        'pings_count', coalesce(png.pings_count, 0)
      ) order by gs.d)
      from gs
      left join public.attendance a on a.employee_id = p_employee and a.day = gs.d
      left join ord on ord.d = gs.d
      left join vis on vis.d = gs.d
      left join png on png.d = gs.d
    ), '[]'::jsonb) end
  );
end
$fn$;

revoke all on function public.admin_attendance_month(text, uuid) from public, anon;
grant execute on function public.admin_attendance_month(text, uuid) to authenticated;

create or replace function public.admin_set_attendance(
  p_employee uuid,
  p_day date,
  p_status text,
  p_market_visit boolean default true,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  emp public.employees%rowtype;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  old_status text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can override attendance';
  end if;
  select * into emp from public.employees where id = p_employee;
  if not found then raise exception 'Salesman not found'; end if;
  if p_day is null then raise exception 'Choose a date'; end if;
  if p_status not in ('present', 'paid_leave', 'unpaid_leave', 'holiday') then
    raise exception 'Choose Present, Paid leave, Unpaid leave, or Holiday';
  end if;
  if clean_reason is null or char_length(clean_reason) < 3 then
    raise exception 'Enter a short reason for this attendance override';
  end if;

  select status into old_status from public.attendance where employee_id = p_employee and day = p_day;

  insert into public.attendance (employee_id, day, status, market_visit, updated_by, updated_at, override_note)
  values (p_employee, p_day, p_status, (p_status = 'present' and coalesce(p_market_visit, true)), auth.uid(), now(), clean_reason)
  on conflict (employee_id, day) do update
  set status = excluded.status,
      market_visit = excluded.market_visit,
      updated_by = auth.uid(),
      updated_at = now(),
      override_note = excluded.override_note;

  perform private.write_audit_log(
    'attendance', 'override_attendance', 'attendance', p_employee::text || ':' || p_day::text,
    format('Set %s attendance on %s to %s', coalesce(nullif(btrim(emp.display_name), ''), emp.name), p_day, p_status),
    clean_reason,
    jsonb_build_object('status', old_status),
    jsonb_build_object('status', p_status, 'market_visit', (p_status = 'present' and coalesce(p_market_visit, true)))
  );
  return jsonb_build_object('employee_id', p_employee, 'day', p_day, 'status', p_status);
end
$fn$;

revoke all on function public.admin_set_attendance(uuid, date, text, boolean, text) from public, anon;
grant execute on function public.admin_set_attendance(uuid, date, text, boolean, text) to authenticated;

create or replace function public.admin_salesman_day_timeline(
  p_employee uuid,
  p_day date default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  emp public.employees%rowtype;
  d date := coalesce(p_day, (timezone('Asia/Kolkata', now()))::date);
  start_ts timestamptz := d::timestamp at time zone 'Asia/Kolkata';
  end_ts timestamptz := (d + 1)::timestamp at time zone 'Asia/Kolkata';
  att_status text;
  dow integer := extract(dow from d)::integer;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view salesman timelines';
  end if;
  select * into emp from public.employees where id = p_employee;
  if not found then raise exception 'Salesman not found'; end if;

  select status into att_status from public.attendance where employee_id = p_employee and day = d;

  return jsonb_build_object(
    'day', d,
    'employee_id', emp.id,
    'name', coalesce(nullif(btrim(emp.display_name), ''), emp.name),
    'attendance', att_status,
    'is_weekly_off', (emp.weekly_holiday is not null and emp.weekly_holiday = dow),
    'work_start', to_char(coalesce(emp.work_start, time '09:00'), 'HH24:MI'),
    'work_end', to_char(coalesce(emp.work_end, time '19:00'), 'HH24:MI'),
    'pings_count', (select count(*)::int from public.location_pings lp where lp.employee_id = p_employee and lp.recorded_at >= start_ts and lp.recorded_at < end_ts),
    'visits_count', (select count(*)::int from public.shop_visits v where v.employee_id = p_employee and v.created_at >= start_ts and v.created_at < end_ts),
    'orders_count', (select count(*)::int from public.orders o where o.employee_id = p_employee and o.kind = 'retail' and o.status not in ('cancelled', 'declined') and o.created_at >= start_ts and o.created_at < end_ts),
    'events', coalesce((
      select jsonb_agg(ev order by ev ->> 'at' asc) from (
        select jsonb_build_object(
          'kind', 'ping',
          'at', lp.recorded_at,
          'lat', lp.latitude,
          'lng', lp.longitude,
          'accuracy_m', lp.accuracy_m,
          'label', 'GPS checkpoint'
        ) as ev
        from public.location_pings lp
        where lp.employee_id = p_employee and lp.recorded_at >= start_ts and lp.recorded_at < end_ts
        union all
        select jsonb_build_object(
          'kind', 'visit',
          'at', v.created_at,
          'lat', v.latitude,
          'lng', v.longitude,
          'accuracy_m', v.accuracy_m,
          'label', coalesce(nullif(btrim(r.name), ''), nullif(btrim(v.shop_name), ''), 'Shop visit'),
          'detail', coalesce(v.reason, v.note),
          'note', v.note
        ) as ev
        from public.shop_visits v
        left join public.retailers r on r.id = v.retailer_id
        where v.employee_id = p_employee and v.created_at >= start_ts and v.created_at < end_ts
        union all
        select jsonb_build_object(
          'kind', 'order',
          'at', o.created_at,
          'lat', o.delivery_lat,
          'lng', o.delivery_lng,
          'accuracy_m', o.delivery_accuracy_m,
          'order_id', o.id,
          'status', o.status,
          'label', coalesce(nullif(btrim(r.name), ''), 'Order'),
          'amount', greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          )
        ) as ev
        from public.orders o
        left join public.retailers r on r.id = o.retailer_id
        where o.employee_id = p_employee and o.kind = 'retail' and o.created_at >= start_ts and o.created_at < end_ts
      ) all_ev
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_salesman_day_timeline(uuid, date) from public, anon;
grant execute on function public.admin_salesman_day_timeline(uuid, date) to authenticated;

create or replace function public.admin_payroll_and_payouts(
  p_month text default null,
  p_employee uuid default null,
  p_category text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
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
          coalesce((select sum(ep.amount) from public.employee_payments ep where ep.employee_id = e.id and coalesce(ep.paid_on, ist_today) between m_start and m_end), 0) as paid_total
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
        'notes', ep.notes
      ) order by ep.paid_on desc nulls last, ep.id desc)
      from public.employee_payments ep
      join public.employees e on e.id = ep.employee_id
      where coalesce(ep.paid_on, ist_today) between m_start and m_end
        and (p_employee is null or ep.employee_id = p_employee)
        and (clean_cat is null or clean_cat = 'all' or ep.category = clean_cat)
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_payroll_and_payouts(text, uuid, text) from public, anon;
grant execute on function public.admin_payroll_and_payouts(text, uuid, text) to authenticated;

-- ============================================================
-- 4. Admin Catalog & Pricing RPCs
-- ============================================================
create or replace function public.admin_list_catalog(
  p_collection text default null,
  p_active text default 'active',
  p_query text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  clean_coll text := nullif(btrim(coalesce(p_collection, '')), '');
  needle text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can manage the product catalog';
  end if;

  return jsonb_build_object(
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pc.id,
        'name', pc.name,
        'mrp', pc.mrp,
        'distributor_price', pc.distributor_price,
        'retailer_price', pc.retailer_price,
        'expected_skus', pc.expected_skus,
        'active', pc.active,
        'sort_order', pc.sort_order,
        'active_skus', (select count(*)::int from public.products pr where pr.collection_id = pc.id and pr.active),
        'total_skus', (select count(*)::int from public.products pr where pr.collection_id = pc.id)
      ) order by pc.active desc, pc.sort_order asc, lower(pc.name) asc)
      from public.product_collections pc
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pr.id,
        'sku', pr.sku,
        'collection_id', pr.collection_id,
        'collection_name', pc.name,
        'collection_active', pc.active,
        'fragrance', pr.fragrance,
        'mrp', pc.mrp,
        'retailer_price', pc.retailer_price,
        'distributor_price', pc.distributor_price,
        'purchase_cost', pr.purchase_cost,
        'quick_quantity', pr.quick_quantity,
        'carton_quantity', pr.carton_quantity,
        'active', pr.active,
        'company_stock', coalesce((select sum(m.delta)::int from public.company_stock_movements m where m.product_id = pr.id), 0),
        'distributor_stock', coalesce((select sum(m.delta)::int from public.stock_movements m where m.product_id = pr.id), 0)
      ) order by pc.sort_order asc, lower(pc.name) asc, lower(pr.fragrance) asc)
      from public.products pr
      join public.product_collections pc on pc.id = pr.collection_id
      where (clean_coll is null or pr.collection_id = clean_coll or pc.name = clean_coll)
        and (
          p_active is null or p_active = 'all'
          or (p_active = 'active' and pr.active)
          or (p_active = 'archived' and not pr.active)
        )
        and (
          needle is null
          or pr.fragrance ilike '%' || needle || '%'
          or pr.sku ilike '%' || needle || '%'
          or pc.name ilike '%' || needle || '%'
        )
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_list_catalog(text, text, text) from public, anon;
grant execute on function public.admin_list_catalog(text, text, text) to authenticated;

create or replace function public.admin_upsert_collection(
  p_id text default null,
  p_name text default null,
  p_mrp numeric default null,
  p_distributor_price numeric default null,
  p_retailer_price numeric default null,
  p_expected_skus integer default 1,
  p_active boolean default true,
  p_sort_order integer default 0,
  p_reason text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_id text := nullif(btrim(coalesce(p_id, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  cur public.product_collections%rowtype;
  price_changed boolean := false;
begin
  if not private.is_admin() then raise exception 'Only an administrator can manage collections'; end if;
  if clean_name is null or char_length(clean_name) > 80 then raise exception 'Enter a valid collection name'; end if;
  if p_mrp is null or p_mrp <= 0 or coalesce(p_distributor_price, -1) < 0 or coalesce(p_retailer_price, -1) < 0 then
    raise exception 'Enter valid MRP, retailer rate, and distributor rate';
  end if;
  if coalesce(p_expected_skus, 0) < 1 then raise exception 'Expected SKUs must be at least 1'; end if;

  if clean_id is null then
    clean_id := lower(regexp_replace(clean_name, '[^a-zA-Z0-9]+', '_', 'g'));
    if exists (select 1 from public.product_collections where id = clean_id) then
      clean_id := clean_id || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
    end if;
    insert into public.product_collections (
      id, name, mrp, distributor_price, retailer_price, expected_skus, active, sort_order, updated_at
    ) values (
      clean_id, clean_name, p_mrp, p_distributor_price, p_retailer_price, p_expected_skus,
      coalesce(p_active, true), coalesce(p_sort_order, 0), now()
    );
    insert into public.product_price_history (
      collection_id, collection_name, old_mrp, new_mrp, old_distributor_price, new_distributor_price,
      old_retailer_price, new_retailer_price, reason, changed_by, changed_by_name
    ) values (
      clean_id, clean_name, null, p_mrp, null, p_distributor_price, null, p_retailer_price,
      coalesce(clean_reason, 'Initial collection created'), auth.uid(), private.actor_display_name(auth.uid())
    );
    perform private.write_audit_log(
      'catalog', 'create_collection', 'product_collections', clean_id,
      format('Created collection "%s" (MRP ₹%s / Ret ₹%s / Dist ₹%s)', clean_name, p_mrp, p_retailer_price, p_distributor_price),
      clean_reason
    );
    return clean_id;
  else
    select * into cur from public.product_collections where id = clean_id for update;
    if not found then raise exception 'Collection not found'; end if;
    price_changed := (cur.mrp <> p_mrp or cur.distributor_price <> p_distributor_price or cur.retailer_price <> p_retailer_price);
    if price_changed and char_length(coalesce(clean_reason, '')) < 3 then
      raise exception 'Enter a short reason for changing collection pricing';
    end if;

    update public.product_collections
    set name = clean_name,
        mrp = p_mrp,
        distributor_price = p_distributor_price,
        retailer_price = p_retailer_price,
        expected_skus = p_expected_skus,
        active = coalesce(p_active, true),
        sort_order = coalesce(p_sort_order, cur.sort_order),
        updated_at = now()
    where id = clean_id;

    -- Safely cascade rename to text-coupled tables if collection name changed.
    if cur.name <> clean_name then
      update public.order_mix_lines set collection_name = clean_name where collection_name = cur.name;
      update public.stock_movements set collection_name = clean_name where collection_name = cur.name;
    end if;

    if price_changed then
      insert into public.product_price_history (
        collection_id, collection_name, old_mrp, new_mrp, old_distributor_price, new_distributor_price,
        old_retailer_price, new_retailer_price, reason, changed_by, changed_by_name
      ) values (
        clean_id, clean_name, cur.mrp, p_mrp, cur.distributor_price, p_distributor_price,
        cur.retailer_price, p_retailer_price, clean_reason, auth.uid(), private.actor_display_name(auth.uid())
      );
    end if;

    perform private.write_audit_log(
      'catalog', 'update_collection', 'product_collections', clean_id,
      format('Updated collection "%s" (MRP ₹%s / Ret ₹%s / Dist ₹%s)', clean_name, p_mrp, p_retailer_price, p_distributor_price),
      clean_reason,
      jsonb_build_object('name', cur.name, 'mrp', cur.mrp, 'retailer_price', cur.retailer_price, 'distributor_price', cur.distributor_price, 'active', cur.active),
      jsonb_build_object('name', clean_name, 'mrp', p_mrp, 'retailer_price', p_retailer_price, 'distributor_price', p_distributor_price, 'active', coalesce(p_active, true))
    );
    return clean_id;
  end if;
end
$fn$;

revoke all on function public.admin_upsert_collection(text, text, numeric, numeric, numeric, integer, boolean, integer, text) from public, anon;
grant execute on function public.admin_upsert_collection(text, text, numeric, numeric, numeric, integer, boolean, integer, text) to authenticated;

create or replace function public.admin_upsert_product(
  p_id uuid default null,
  p_sku text default null,
  p_collection_id text default null,
  p_fragrance text default null,
  p_purchase_cost numeric default null,
  p_quick_quantity integer default null,
  p_carton_quantity integer default null,
  p_active boolean default true,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean_sku text := upper(nullif(btrim(coalesce(p_sku, '')), ''));
  clean_frag text := nullif(btrim(coalesce(p_fragrance, '')), '');
  cur public.products%rowtype;
  out_id uuid;
begin
  if not private.is_admin() then raise exception 'Only an administrator can manage SKUs'; end if;
  if clean_sku is null or char_length(clean_sku) > 40 then raise exception 'Enter a valid SKU code'; end if;
  if clean_frag is null or char_length(clean_frag) > 100 then raise exception 'Enter a valid fragrance name'; end if;
  if not exists (select 1 from public.product_collections where id = p_collection_id) then
    raise exception 'Choose a valid collection';
  end if;
  if p_purchase_cost is not null and p_purchase_cost < 0 then raise exception 'Purchase cost cannot be negative'; end if;
  if p_quick_quantity is not null and p_quick_quantity <= 0 then raise exception 'Quick quantity must be > 0 or blank'; end if;
  if p_carton_quantity is not null and p_carton_quantity <= 0 then raise exception 'Carton quantity must be > 0 or blank'; end if;

  if p_id is null then
    insert into public.products (
      sku, collection_id, fragrance, purchase_cost, quick_quantity, carton_quantity, active, updated_at
    ) values (
      clean_sku, p_collection_id, clean_frag, p_purchase_cost, p_quick_quantity, p_carton_quantity,
      coalesce(p_active, true), now()
    ) returning id into out_id;

    perform private.write_audit_log(
      'catalog', 'create_sku', 'products', out_id::text,
      format('Added SKU %s (%s)', clean_sku, clean_frag),
      p_reason
    );
    return out_id;
  else
    select * into cur from public.products where id = p_id for update;
    if not found then raise exception 'SKU not found'; end if;
    update public.products
    set sku = clean_sku,
        collection_id = p_collection_id,
        fragrance = clean_frag,
        purchase_cost = p_purchase_cost,
        quick_quantity = p_quick_quantity,
        carton_quantity = p_carton_quantity,
        active = coalesce(p_active, true),
        updated_at = now()
    where id = p_id;

    perform private.write_audit_log(
      'catalog', 'update_sku', 'products', p_id::text,
      format('Updated SKU %s (%s)', clean_sku, clean_frag),
      p_reason,
      jsonb_build_object('sku', cur.sku, 'fragrance', cur.fragrance, 'cost', cur.purchase_cost, 'active', cur.active),
      jsonb_build_object('sku', clean_sku, 'fragrance', clean_frag, 'cost', p_purchase_cost, 'active', coalesce(p_active, true))
    );
    return p_id;
  end if;
end
$fn$;

revoke all on function public.admin_upsert_product(uuid, text, text, text, numeric, integer, integer, boolean, text) from public, anon;
grant execute on function public.admin_upsert_product(uuid, text, text, text, numeric, integer, integer, boolean, text) to authenticated;

create or replace function public.admin_set_product_active(
  p_id uuid,
  p_active boolean,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cur public.products%rowtype;
begin
  if not private.is_admin() then raise exception 'Only an administrator can archive or restore SKUs'; end if;
  select * into cur from public.products where id = p_id for update;
  if not found then raise exception 'SKU not found'; end if;
  update public.products set active = p_active, updated_at = now() where id = p_id;
  perform private.write_audit_log(
    'catalog', case when p_active then 'restore_sku' else 'archive_sku' end,
    'products', p_id::text,
    format('%s SKU %s (%s)', case when p_active then 'Restored' else 'Archived' end, cur.sku, cur.fragrance),
    p_reason
  );
  return p_active;
end
$fn$;

revoke all on function public.admin_set_product_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_product_active(uuid, boolean, text) to authenticated;

create or replace function public.admin_list_price_history(p_limit integer default 60)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 60), 150));
begin
  if not private.is_admin() then raise exception 'Only an administrator can view price history'; end if;
  return coalesce((
    select jsonb_agg(item order by item ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', h.id,
        'collection_id', h.collection_id,
        'collection_name', h.collection_name,
        'old_mrp', h.old_mrp,
        'new_mrp', h.new_mrp,
        'old_distributor_price', h.old_distributor_price,
        'new_distributor_price', h.new_distributor_price,
        'old_retailer_price', h.old_retailer_price,
        'new_retailer_price', h.new_retailer_price,
        'reason', h.reason,
        'changed_by_name', h.changed_by_name,
        'created_at', h.created_at
      ) as item
      from public.product_price_history h
      order by h.created_at desc, h.id desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_list_price_history(integer) from public, anon;
grant execute on function public.admin_list_price_history(integer) to authenticated;

-- ============================================================
-- 5. Admin Executive Dashboard Summary RPC (Home + Manage Badges)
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
  today_ts timestamptz := ist_today::timestamp at time zone 'Asia/Kolkata';
  month_ts timestamptz := (date_trunc('month', timezone('Asia/Kolkata', now()))::date)::timestamp at time zone 'Asia/Kolkata';
  year_ts timestamptz := (date_trunc('year', timezone('Asia/Kolkata', now()))::date)::timestamp at time zone 'Asia/Kolkata';
  dow integer := extract(dow from ist_today)::integer;
  res jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view the admin dashboard';
  end if;

  with ord as (
    select
      o.id,
      o.status,
      o.created_at,
      greatest(0,
        coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
        - coalesce(o.discount, 0)
      ) as net_total
    from public.orders o
    where o.kind = 'retail'
      and o.created_at >= year_ts
      and (p_distributor is null or o.distributor_id = p_distributor)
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
        'orders', (select count(*)::int from ord where created_at >= today_ts and status not in ('cancelled', 'declined')),
        'booked', coalesce((select sum(net_total) from ord where created_at >= today_ts and status not in ('cancelled', 'declined')), 0),
        'delivered_count', (select count(*)::int from ord where created_at >= today_ts and status = 'delivered'),
        'delivered', coalesce((select sum(net_total) from ord where created_at >= today_ts and status = 'delivered'), 0),
        'stock_orders_count', (select count(*)::int from so_year where status = 'fulfilled' and fulfilled_at >= today_ts),
        'stock_orders_total', coalesce((select sum(total) from so_year where status = 'fulfilled' and fulfilled_at >= today_ts), 0)
      ),
      'month', jsonb_build_object(
        'orders', (select count(*)::int from ord where created_at >= month_ts and status not in ('cancelled', 'declined')),
        'booked', coalesce((select sum(net_total) from ord where created_at >= month_ts and status not in ('cancelled', 'declined')), 0),
        'delivered_count', (select count(*)::int from ord where created_at >= month_ts and status = 'delivered'),
        'delivered', coalesce((select sum(net_total) from ord where created_at >= month_ts and status = 'delivered'), 0),
        'stock_orders_count', (select count(*)::int from so_year where status = 'fulfilled' and fulfilled_at >= month_ts),
        'stock_orders_total', coalesce((select sum(total) from so_year where status = 'fulfilled' and fulfilled_at >= month_ts), 0)
      ),
      'year', jsonb_build_object(
        'orders', (select count(*)::int from ord where status not in ('cancelled', 'declined')),
        'booked', coalesce((select sum(net_total) from ord where status not in ('cancelled', 'declined')), 0),
        'delivered_count', (select count(*)::int from ord where status = 'delivered'),
        'delivered', coalesce((select sum(net_total) from ord where status = 'delivered'), 0),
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
        where o.kind = 'retail' and o.status = 'pending'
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
          select count(*)::int from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined') and o.created_at >= today_ts
        ),
        'today_sales', coalesce((
          select sum(greatest(0,
            coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
            + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
            - coalesce(o.discount, 0)
          ))
          from public.orders o
          where o.employee_id = e.id and o.kind = 'retail'
            and o.status not in ('cancelled', 'declined') and o.created_at >= today_ts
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
