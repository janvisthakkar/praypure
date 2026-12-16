-- 0.1.22 Parity Test: Verify identical counts, statuses, units, and delivered amounts
-- across Distributor Profile/Home (my_distributor_profile), Orders tab (day_sheet & order_inbox),
-- Admin Dashboard (admin_dashboard_summary), Admin Orders (admin_list_orders),
-- and Salesman Attendance/Home (my_attendance_month), including partially_delivered orders
-- with multiple delivery batches, discounts, and cancelled/declined orders.

do $$
declare
  v_admin uuid := '40000000-0000-4000-8000-000000000001';
  v_dist_u uuid := '40000000-0000-4000-8000-000000000002';
  v_sales_u uuid := '40000000-0000-4000-8000-000000000003';
  v_dist uuid;
  v_emp uuid;
  v_shop uuid;
  v_prod_a uuid;
  v_prod_b uuid;
  v_o_pend uuid;
  v_o_part uuid;
  v_o_deliv uuid;
  v_o_cancel uuid;
  v_o_decl uuid;
  v_del1 uuid;
  v_del2 uuid;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
  cur_month text := to_char((timezone('Asia/Kolkata', now()))::date, 'YYYY-MM');

  j_prof jsonb;
  j_day jsonb;
  j_open jsonb;
  j_inbox jsonb;
  j_adm_dash jsonb;
  j_adm_list jsonb;
  j_att jsonb;
  j_att_day jsonb;
  v_inbox_active int;
  v_inbox_open int;
  v_inbox_part int;
  v_inbox_deliv int;
  v_inbox_units int;
  v_inbox_del_units int;
  v_inbox_amt numeric;
  v_inbox_del_amt numeric;
begin
  -- Seed users & profiles
  insert into auth.users (id, email) values
    (v_admin, 'admin_0122@praypure.test'),
    (v_dist_u, 'dist_0122@praypure.test'),
    (v_sales_u, 'sales_0122@praypure.test');

  insert into public.distributors (code, name, business_name, phone, active)
  values ('D0122', 'Parity Dist', 'Parity Enterprise', '9800000122', true)
  returning id into v_dist;

  insert into public.employees (code, name, joining_date, monthly_salary, daily_allowance, allowance_basis)
  values ('E0122', 'Parity Salesman', current_date, 15000, 300, 'attendance')
  returning id into v_emp;

  insert into public.sales_assignments (employee_id, distributor_id, status)
  values (v_emp, v_dist, 'active');

  insert into public.profiles (user_id, role, distributor_id, employee_id, active) values
    (v_admin, 'admin', null, null, true),
    (v_dist_u, 'distributor', v_dist, null, true),
    (v_sales_u, 'salesman', null, v_emp, true);

  insert into public.retailers (name, phone, area, distributor_id, active)
  values ('Parity Shop', '9800000999', 'Main Road', v_dist, true)
  returning id into v_shop;

  select id into v_prod_a from public.products where active order by sku limit 1;
  select id into v_prod_b from public.products where active and id <> v_prod_a order by sku limit 1;
  assert v_prod_a is not null and v_prod_b is not null, 'Need 2 active products';

  -- Stock distributor generously (50 boxes each)
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist_u::text, 'role', 'authenticated')::text, true);
  perform public.record_stock('41000000-0000-4000-8000-000000000001'::uuid, v_dist, v_prod_a, 50, 'box', 'opening', 'Opening A');
  perform public.record_stock('41000000-0000-4000-8000-000000000002'::uuid, v_dist, v_prod_b, 50, 'box', 'opening', 'Opening B');

  -- Salesman books 5 retail orders today:
  -- 1) o_pend: 10 x A @ 10 = 100 (stays pending)
  -- 2) o_part: 6 x A @ 10 + 4 x B @ 20 = 140, discount = 0 -> partial deliver 2 x A (20) then 1 x B (20) = 3 bx / 40 delivered
  -- 3) o_deliv: 5 x A @ 10 = 50, discount = 5 -> net 45, fully delivered
  -- 4) o_cancel: 4 x A @ 10 = 40 -> cancelled (must be excluded everywhere)
  -- 5) o_decl: 3 x A @ 10 = 30 -> declined (must be excluded everywhere)
  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);

  v_o_pend := public.book_field_order(
    '42000000-0000-4000-8000-000000000001'::uuid,
    v_dist, v_shop, null, null, 'Main Road',
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 10, 'unit_price', 10)),
    'retail', '[]'::jsonb, null
  );

  v_o_part := public.book_field_order(
    '42000000-0000-4000-8000-000000000002'::uuid,
    v_dist, v_shop, null, null, 'Main Road',
    jsonb_build_array(
      jsonb_build_object('product_id', v_prod_a, 'quantity', 6, 'unit_price', 10),
      jsonb_build_object('product_id', v_prod_b, 'quantity', 4, 'unit_price', 20)
    ),
    'retail', '[]'::jsonb, null
  );

  v_o_deliv := public.book_field_order(
    '42000000-0000-4000-8000-000000000003'::uuid,
    v_dist, v_shop, null, null, 'Main Road',
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 5, 'unit_price', 10)),
    'retail', '[]'::jsonb, null
  );
  update public.orders set discount = 5 where id = v_o_deliv;

  v_o_cancel := public.book_field_order(
    '42000000-0000-4000-8000-000000000004'::uuid,
    v_dist, v_shop, null, null, 'Main Road',
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 4, 'unit_price', 10)),
    'retail', '[]'::jsonb, null
  );

  v_o_decl := public.book_field_order(
    '42000000-0000-4000-8000-000000000005'::uuid,
    v_dist, v_shop, null, null, 'Main Road',
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 3, 'unit_price', 10)),
    'retail', '[]'::jsonb, null
  );

  -- Cancel o_cancel as salesman
  perform public.change_order_status(v_o_cancel, 'cancel', 'Shop cancelled');

  -- As distributor: decline o_decl, fully deliver o_deliv, and make TWO partial delivery batches on o_part!
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist_u::text, 'role', 'authenticated')::text, true);
  perform public.change_order_status(v_o_decl, 'decline', 'Out of route');
  perform public.change_order_status(v_o_deliv, 'deliver', null);

  v_del1 := (public.deliver_order_lines(
    '43000000-0000-4000-8000-000000000001'::uuid,
    v_o_part,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 2)),
    '[]'::jsonb,
    'Batch 1'
  ) ->> 'delivery_id')::uuid;

  v_del2 := (public.deliver_order_lines(
    '43000000-0000-4000-8000-000000000002'::uuid,
    v_o_part,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_b, 'quantity', 1)),
    '[]'::jsonb,
    'Batch 2'
  ) ->> 'delivery_id')::uuid;

  -- Expected canonical numbers across EVERY source:
  --   active orders         = 3 (o_pend + o_part + o_deliv; o_part counted ONCE despite 2 batches!)
  --   pending (open)        = 2 (o_pend + o_part)
  --   not_delivered         = 1 (o_pend)
  --   partially_delivered   = 1 (o_part)
  --   delivered             = 1 (o_deliv)
  --   units                 = 10 + 10 + 5 = 25
  --   delivered_units       = 0 + 3 + 5 = 8
  --   pending_units         = 17
  --   amount                = 100 + 140 + 45 = 285
  --   delivered_amount      = 0 + (2*10 + 1*20) + 45 = 85
  --   pending_amount        = 200

  -- 1) Distributor Profile & Home (my_distributor_profile)
  j_prof := public.my_distributor_profile();
  assert (j_prof #>> '{totals,today,orders}')::int = 3, 'profile today orders=' || (j_prof #>> '{totals,today,orders}');
  assert (j_prof #>> '{totals,today,pending}')::int = 2, 'profile today pending=' || (j_prof #>> '{totals,today,pending}');
  assert (j_prof #>> '{totals,today,not_delivered}')::int = 1, 'profile today not_delivered=' || (j_prof #>> '{totals,today,not_delivered}');
  assert (j_prof #>> '{totals,today,partially_delivered}')::int = 1, 'profile today partially_delivered=' || (j_prof #>> '{totals,today,partially_delivered}');
  assert (j_prof #>> '{totals,today,delivered}')::int = 1, 'profile today delivered=' || (j_prof #>> '{totals,today,delivered}');
  assert (j_prof #>> '{totals,today,units}')::int = 25, 'profile today units=' || (j_prof #>> '{totals,today,units}');
  assert (j_prof #>> '{totals,today,delivered_units}')::int = 8, 'profile today delivered_units=' || (j_prof #>> '{totals,today,delivered_units}');
  assert (j_prof #>> '{totals,today,amount}')::numeric = 285, 'profile today amount=' || (j_prof #>> '{totals,today,amount}');
  assert (j_prof #>> '{totals,today,delivered_amount}')::numeric = 85, 'profile today delivered_amount=' || (j_prof #>> '{totals,today,delivered_amount}');
  assert (j_prof #>> '{totals,today,pending_amount}')::numeric = 200, 'profile today pending_amount=' || (j_prof #>> '{totals,today,pending_amount}');
  -- Month and Year match Today identically in clean test DB
  assert (j_prof -> 'totals' -> 'month') = (j_prof -> 'totals' -> 'today'), 'profile month != today';
  assert (j_prof -> 'totals' -> 'year') = (j_prof -> 'totals' -> 'today'), 'profile year != today';

  -- 2) Distributor Orders tab - Today (day_sheet(today_ist, null))
  j_day := public.day_sheet(today_ist, null);
  assert (j_day #>> '{summary,orders}')::int = 3, 'day_sheet summary orders=' || (j_day #>> '{summary,orders}');
  assert (j_day #>> '{summary,pending}')::int = 2, 'day_sheet summary pending=' || (j_day #>> '{summary,pending}');
  assert (j_day #>> '{summary,not_delivered}')::int = 1, 'day_sheet summary not_delivered';
  assert (j_day #>> '{summary,partially_delivered}')::int = 1, 'day_sheet summary partially_delivered';
  assert (j_day #>> '{summary,delivered}')::int = 1, 'day_sheet summary delivered';
  assert (j_day #>> '{summary,cancelled_or_declined}')::int = 2, 'day_sheet summary cancelled_or_declined';
  assert (j_day #>> '{summary,units}')::int = 25, 'day_sheet summary units';
  assert (j_day #>> '{summary,delivered_units}')::int = 8, 'day_sheet summary delivered_units';
  assert (j_day #>> '{summary,amount}')::numeric = 285, 'day_sheet summary amount';
  assert (j_day #>> '{summary,delivered_amount}')::numeric = 85, 'day_sheet summary delivered_amount';

  -- 3) Distributor Orders tab - Open (day_sheet(null, 'open'))
  j_open := public.day_sheet(null, 'open');
  assert jsonb_array_length(j_open -> 'orders') = 2, 'day_sheet(open) must return 2 open orders (pending + partially_delivered)';
  assert (j_open #>> '{summary,pending}')::int = 2, 'day_sheet(open) summary pending=2';
  assert (j_open #>> '{summary,partially_delivered}')::int = 1, 'day_sheet(open) summary partially_delivered=1';
  assert (j_open #>> '{summary,delivered_units}')::int = 3, 'day_sheet(open) delivered_units=3';
  assert (j_open #>> '{summary,delivered_amount}')::numeric = 40, 'day_sheet(open) delivered_amount=40';

  -- 4) Distributor Orders tab - All recent & Home inbox (order_inbox)
  j_inbox := public.order_inbox(50);
  select
    count(*) filter (where e ->> 'status' not in ('cancelled', 'declined'))::int,
    count(*) filter (where e ->> 'status' in ('pending', 'approved', 'partially_delivered'))::int,
    count(*) filter (where e ->> 'status' = 'partially_delivered')::int,
    count(*) filter (where e ->> 'status' = 'delivered')::int,
    coalesce(sum((e ->> 'units')::int) filter (where e ->> 'status' not in ('cancelled', 'declined')), 0)::int,
    coalesce(sum((e ->> 'delivered_units')::int) filter (where e ->> 'status' not in ('cancelled', 'declined')), 0)::int,
    coalesce(sum((e ->> 'total')::numeric) filter (where e ->> 'status' not in ('cancelled', 'declined')), 0),
    coalesce(sum((e ->> 'delivered_amount')::numeric) filter (where e ->> 'status' not in ('cancelled', 'declined')), 0)
  into v_inbox_active, v_inbox_open, v_inbox_part, v_inbox_deliv, v_inbox_units, v_inbox_del_units, v_inbox_amt, v_inbox_del_amt
  from jsonb_array_elements(j_inbox) e;

  assert v_inbox_active = 3, 'inbox active=' || v_inbox_active;
  assert v_inbox_open = 2, 'inbox open=' || v_inbox_open;
  assert v_inbox_part = 1, 'inbox part=' || v_inbox_part;
  assert v_inbox_deliv = 1, 'inbox deliv=' || v_inbox_deliv;
  assert v_inbox_units = 25, 'inbox units=' || v_inbox_units;
  assert v_inbox_del_units = 8, 'inbox del_units=' || v_inbox_del_units;
  assert v_inbox_amt = 285, 'inbox amt=' || v_inbox_amt;
  assert v_inbox_del_amt = 85, 'inbox del_amt=' || v_inbox_del_amt;

  -- 5) Admin Dashboard filtered to v_dist (admin_dashboard_summary)
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  j_adm_dash := public.admin_dashboard_summary(v_dist);
  assert (j_adm_dash #>> '{sales,today,orders}')::int = 3, 'admin dash orders';
  assert (j_adm_dash #>> '{sales,today,pending_count}')::int = 2, 'admin dash pending_count';
  assert (j_adm_dash #>> '{sales,today,partially_delivered_count}')::int = 1, 'admin dash partially_delivered_count';
  assert (j_adm_dash #>> '{sales,today,delivered_count}')::int = 1, 'admin dash delivered_count';
  assert (j_adm_dash #>> '{sales,today,units}')::int = 25, 'admin dash units';
  assert (j_adm_dash #>> '{sales,today,delivered_units}')::int = 8, 'admin dash delivered_units';
  assert (j_adm_dash #>> '{sales,today,booked}')::numeric = 285, 'admin dash booked';
  assert (j_adm_dash #>> '{sales,today,delivered}')::numeric = 85, 'admin dash delivered';

  -- 6) Admin Orders list filtered to v_dist & today (admin_list_orders)
  j_adm_list := public.admin_list_orders(today_ist, today_ist, null, v_dist);
  assert (j_adm_list #>> '{summary,active_orders}')::int = 3, 'admin list active_orders';
  assert (j_adm_list #>> '{summary,pending_count}')::int = 2, 'admin list pending_count';
  assert (j_adm_list #>> '{summary,partially_delivered_count}')::int = 1, 'admin list partially_delivered_count';
  assert (j_adm_list #>> '{summary,delivered_count}')::int = 1, 'admin list delivered_count';
  assert (j_adm_list #>> '{summary,units}')::int = 25, 'admin list units';
  assert (j_adm_list #>> '{summary,delivered_units}')::int = 8, 'admin list delivered_units';
  assert (j_adm_list #>> '{summary,net_total}')::numeric = 285, 'admin list net_total';
  assert (j_adm_list #>> '{summary,delivered_total}')::numeric = 85, 'admin list delivered_total';

  -- 7) Salesman Home & Attendance (my_attendance_month)
  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);
  j_att := public.my_attendance_month(cur_month);
  assert (j_att ->> 'today_orders')::int = 3, 'salesman att today_orders';
  assert (j_att ->> 'today_pending')::int = 2, 'salesman att today_pending';
  assert (j_att ->> 'today_partially_delivered')::int = 1, 'salesman att today_partially_delivered';
  assert (j_att ->> 'today_delivered')::int = 1, 'salesman att today_delivered';
  assert (j_att ->> 'today_units')::int = 25, 'salesman att today_units';
  assert (j_att ->> 'today_delivered_units')::int = 8, 'salesman att today_delivered_units';
  assert (j_att ->> 'today_sales')::numeric = 285, 'salesman att today_sales';
  assert (j_att ->> 'today_delivered_sales')::numeric = 85, 'salesman att today_delivered_sales';

  select d into j_att_day
  from jsonb_array_elements(j_att -> 'days') d
  where d ->> 'day' = to_char(today_ist, 'YYYY-MM-DD');
  assert (j_att_day ->> 'order_count')::int = 3, 'salesman att day order_count';
  assert (j_att_day ->> 'pending_count')::int = 2, 'salesman att day pending_count';
  assert (j_att_day ->> 'partially_delivered_count')::int = 1, 'salesman att day partially_delivered_count';
  assert (j_att_day ->> 'delivered_count')::int = 1, 'salesman att day delivered_count';
  assert (j_att_day ->> 'delivered_sales')::numeric = 85, 'salesman att day delivered_sales';

  -- 8) Undo batch #2 on o_part -> delivered_units drops 8->7, delivered_amount drops 85->65, counts stay 3/2/1/1!
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist_u::text, 'role', 'authenticated')::text, true);
  perform public.undo_order_delivery(v_o_part, v_del2, 'Returned 1 box');
  j_prof := public.my_distributor_profile();
  j_day := public.day_sheet(today_ist, null);
  assert (j_prof #>> '{totals,today,orders}')::int = 3, 'after undo batch2 orders=3';
  assert (j_prof #>> '{totals,today,pending}')::int = 2, 'after undo batch2 pending=2';
  assert (j_prof #>> '{totals,today,partially_delivered}')::int = 1, 'after undo batch2 part=1';
  assert (j_prof #>> '{totals,today,delivered_units}')::int = 7, 'after undo batch2 del_units=7';
  assert (j_prof #>> '{totals,today,delivered_amount}')::numeric = 65, 'after undo batch2 del_amt=65';
  assert (j_day #>> '{summary,delivered_units}')::int = 7, 'day_sheet after undo batch2 del_units=7';
  assert (j_day #>> '{summary,delivered_amount}')::numeric = 65, 'day_sheet after undo batch2 del_amt=65';

  -- 9) Verify proportional discount on partial delivery: add 14 discount (10%) on o_part (gross 140, net 126; delivered 20 -> 18.00)
  update public.orders set discount = 14 where id = v_o_part;
  j_prof := public.my_distributor_profile();
  j_day := public.day_sheet(today_ist, null);
  assert (j_prof #>> '{totals,today,amount}')::numeric = 271, 'discount pro-ration amount=271';
  assert (j_prof #>> '{totals,today,delivered_amount}')::numeric = 63, 'discount pro-ration delivered_amount=63 (45 + 18)';
  assert (j_day #>> '{summary,delivered_amount}')::numeric = 63, 'day_sheet discount pro-ration delivered_amount=63';

  raise notice 'ALL 0.1.22 ORDER TOTALS PARITY TESTS PASSED!';
end $$;
