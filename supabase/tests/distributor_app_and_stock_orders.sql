-- Verify 0.1.19 distributor backend: enriched order_inbox(),
-- stock_orders (BX/DZ only) with strict isolation, my_distributor_profile(), and distributor_salesman_visit_days().
begin;

do $$
declare
  admin_u uuid := 'a1000000-0000-0000-0000-000000000001';
  sales_u uuid := 'a1000000-0000-0000-0000-000000000002';
  dist1_u uuid := 'a1000000-0000-0000-0000-000000000003';
  dist2_u uuid := 'a1000000-0000-0000-0000-000000000004';
  emp_id uuid := 'b1000000-0000-0000-0000-000000000001';
  dist1_id uuid := 'c1000000-0000-0000-0000-000000000001';
  dist2_id uuid := 'c1000000-0000-0000-0000-000000000002';
  shop1_id uuid := 'd1000000-0000-0000-0000-000000000001';
  shop2_id uuid := 'd1000000-0000-0000-0000-000000000002';
  col_10 uuid := 'f1000000-0000-0000-0000-000000000001';
  col_100 uuid := 'f1000000-0000-0000-0000-000000000002';
  prod_10 uuid := 'f1000000-0000-0000-0000-000000000011';
  prod_100 uuid := 'f1000000-0000-0000-0000-000000000012';
  ord_id uuid := 'e1000000-0000-0000-0000-000000000001';
  j jsonb;
  cnt int;
  rejected boolean := false;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
begin
  insert into auth.users (id, email) values
    (admin_u, 'admin2@test.local'),
    (sales_u, 'sales2@test.local'),
    (dist1_u, 'dist1b@test.local'),
    (dist2_u, 'dist2b@test.local')
  on conflict (id) do nothing;

  insert into public.distributors (id, code, name, business_name, phone, territory, credit_days, active) values
    (dist1_id, 'DT1', 'Dist One', 'One Corp', '+919111111111', 'West', 15, true),
    (dist2_id, 'DT2', 'Dist Two', 'Two Corp', '+919222222222', 'East', 30, true);

  insert into public.employees (id, code, name, phone, joining_date, monthly_salary, daily_allowance, allowance_basis, monthly_target) values
    (emp_id, 'ET1', 'Ketan Test', '+919333333333', '2026-01-01', 16000, 150, 'attendance', 200000);

  insert into public.sales_assignments (employee_id, distributor_id, status) values
    (emp_id, dist1_id, 'active');

  insert into public.profiles (user_id, role, employee_id, distributor_id, active) values
    (admin_u, 'admin', null, null, true),
    (sales_u, 'salesman', emp_id, null, true),
    (dist1_u, 'distributor', null, dist1_id, true),
    (dist2_u, 'distributor', null, dist2_id, true);

  insert into public.retailers (id, name, phone, area, distributor_id) values
    (shop1_id, 'Own Shop 1', '9800000001', 'Paldi', dist1_id),
    (shop2_id, 'Other Shop 2', '9800000002', 'Bopal', dist2_id);

  insert into public.product_collections (id, name, mrp, distributor_price, retailer_price, expected_skus) values
    (col_10, '10 Sticks Dhoop', 10, 7, 8, 1),
    (col_100, '100 g Dhoop', 60, 40, 48, 1);

  insert into public.products (id, collection_id, sku, fragrance, active) values
    (prod_10, col_10, 'T10-1', 'Rose', true),
    (prod_100, col_100, 'T100-1', 'Chandan', true);

  insert into public.orders (id, request_key, distributor_id, retailer_id, employee_id, created_by, status, kind, discount) values
    (ord_id, '55555555-5555-5555-5555-555555555551', dist1_id, shop1_id, emp_id, sales_u, 'pending', 'retail', 10);

  insert into public.order_lines (order_id, product_id, quantity, unit_price, original_unit_price) values
    (ord_id, prod_10, 12, 8, 8); -- gross 96 - 10 = 86

  insert into public.shop_visits (request_key, employee_id, retailer_id, shop_name, note) values
    ('66666666-6666-6666-6666-666666666661', emp_id, shop1_id, 'Own Shop 1', 'Checked stock'),
    ('66666666-6666-6666-6666-666666666662', emp_id, shop2_id, 'Other Shop 2', 'Should not leak to dist1');

  insert into public.attendance (employee_id, day, status) values
    (emp_id, today_ist, 'present');

  -- ACT AS DIST 1
  perform set_config('request.jwt.claims', json_build_object('sub', dist1_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 1. order_inbox() includes lines and net total (86)
  j := public.order_inbox(10);
  if (j -> 0 ->> 'total')::numeric <> 86 or jsonb_array_length(j -> 0 -> 'lines') <> 1 then
    raise exception 'order_inbox missing lines or wrong total: %', j;
  end if;

  -- 2. place_stock_order rejects 'carton' (BX/DZ only)
  begin
    perform public.place_stock_order(
      'stk-req-bad',
      jsonb_build_array(jsonb_build_object('product_id', prod_10, 'unit', 'carton', 'quantity', 1)),
      null
    );
  exception when others then
    rejected := true;
  end;
  if not rejected then
    raise exception 'place_stock_order should reject carton unit!';
  end if;

  -- 3. place_stock_order in BX (10 bx of prod_10 = 10 * ₹7 = ₹70) + DZ (2 dz of prod_100 = 24 * ₹40 = ₹960) = ₹1030
  j := public.place_stock_order(
    'stk-req-1',
    jsonb_build_array(
      jsonb_build_object('product_id', prod_10, 'unit', 'box', 'quantity', 10),
      jsonb_build_object('product_id', prod_100, 'unit', 'dozen', 'quantity', 2)
    ),
    'Urgent restock'
  );
  if (j ->> 'units')::int <> 34 or (j ->> 'total')::numeric <> 1030 then
    raise exception 'place_stock_order wrong units/total: %', j;
  end if;

  -- Idempotency check
  j := public.place_stock_order(
    'stk-req-1',
    jsonb_build_array(jsonb_build_object('product_id', prod_10, 'unit', 'box', 'quantity', 10)),
    'Urgent restock'
  );
  if (j ->> 'units')::int <> 34 then raise exception 'place_stock_order not idempotent: %', j; end if;

  -- my_stock_orders returns 1 order
  j := public.my_stock_orders(10);
  if jsonb_array_length(j) <> 1 then raise exception 'my_stock_orders expected 1, got %', j; end if;

  -- 4. my_distributor_profile returns own details & today orders=1, amount=86
  j := public.my_distributor_profile();
  if (j -> 'distributor' ->> 'name') <> 'Dist One'
     or (j -> 'totals' -> 'today' ->> 'orders')::int <> 1
     or (j -> 'totals' -> 'today' ->> 'amount')::numeric <> 86 then
    raise exception 'my_distributor_profile unexpected: %', j;
  end if;

  -- 5. distributor_salesman_visit_days: sees Ketan Test with 1 order and ONLY 1 visit (not shop2!)
  j := public.distributor_salesman_visit_days(to_char(today_ist, 'YYYY-MM'));
  if (j -> 'days' -> 0 ->> 'orders_count')::int <> 1
     or (j -> 'days' -> 0 ->> 'visits_count')::int <> 1 then
    raise exception 'distributor_salesman_visit_days leaked or miscounted: %', j;
  end if;

  -- ACT AS DIST 2: must see ZERO of dist1's stock orders or visit days!
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', dist2_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into cnt from public.stock_orders;
  if cnt <> 0 then raise exception 'dist2 saw % stock_orders of dist1!', cnt; end if;
  j := public.my_stock_orders(10);
  if jsonb_array_length(j) <> 0 then raise exception 'dist2 my_stock_orders leaked: %', j; end if;
  j := public.distributor_salesman_visit_days(to_char(today_ist, 'YYYY-MM'));
  if jsonb_array_length(j -> 'days') <> 1
     or (j -> 'days' -> 0 ->> 'visits_count')::int <> 1
     or (j -> 'days' -> 0 ->> 'orders_count')::int <> 0 then
    raise exception 'dist2 salesman visit days unexpected (should show only own shop2 visit): %', j;
  end if;

  raise notice 'ALL 0.1.19 DISTRIBUTOR BACKEND CHECKS PASSED';
end $$;

rollback;
