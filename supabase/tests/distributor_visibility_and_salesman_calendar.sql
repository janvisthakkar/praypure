-- Verify distributor data isolation (retailers, phone numbers, areas, stock views, day_sheet, order_inbox, admin_roster)
-- and salesman attendance calendar / today's sales RPC.
begin;

do $$
declare
  admin_u uuid := 'a0000000-0000-0000-0000-000000000001';
  sales_u uuid := 'a0000000-0000-0000-0000-000000000002';
  dist1_u uuid := 'a0000000-0000-0000-0000-000000000003';
  dist2_u uuid := 'a0000000-0000-0000-0000-000000000004';
  emp_id uuid := 'b0000000-0000-0000-0000-000000000001';
  dist1_id uuid := 'c0000000-0000-0000-0000-000000000001';
  dist2_id uuid := 'c0000000-0000-0000-0000-000000000002';
  city1_id uuid := 'd0000000-0000-0000-0000-000000000001';
  city2_id uuid := 'd0000000-0000-0000-0000-000000000002';
  shop1_id uuid := 'e0000000-0000-0000-0000-000000000001';
  shop2_id uuid := 'e0000000-0000-0000-0000-000000000002';
  shop_null_id uuid := 'e0000000-0000-0000-0000-000000000003';
  col_id uuid := 'f0000000-0000-0000-0000-000000000001';
  prod_id uuid := 'f0000000-0000-0000-0000-000000000002';
  ord_cross uuid := 'f1000000-0000-0000-0000-000000000001';
  ord_own uuid := 'f1000000-0000-0000-0000-000000000002';
  ord_cancel uuid := 'f1000000-0000-0000-0000-000000000003';
  cnt integer;
  j jsonb;
  denied boolean;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
begin
  insert into auth.users (id, email) values
    (admin_u, 'admin@test.local'),
    (sales_u, 'sales@test.local'),
    (dist1_u, 'dist1@test.local'),
    (dist2_u, 'dist2@test.local')
  on conflict do nothing;

  insert into public.distributors (id, code, name, business_name, phone, active) values
    (dist1_id, 'D1', 'Dist One', 'One Traders', '+919111111111', true),
    (dist2_id, 'D2', 'Dist Two', 'Two Traders', '+919222222222', true);

  insert into public.employees (id, code, name, phone, joining_date, monthly_salary, daily_allowance, allowance_basis, monthly_target) values
    (emp_id, 'E1', 'Test Salesman', '+919333333333', '2026-01-01', 15000, 150, 'market', 200000);

  insert into public.sales_assignments (employee_id, distributor_id, status) values
    (emp_id, dist1_id, 'active'),
    (emp_id, dist2_id, 'active');

  insert into public.profiles (user_id, role, employee_id, distributor_id, active) values
    (admin_u, 'admin', null, null, true),
    (sales_u, 'salesman', emp_id, null, true),
    (dist1_u, 'distributor', null, dist1_id, true),
    (dist2_u, 'distributor', null, dist2_id, true);

  insert into public.cities (id, name, active, sort_order) values
    (city1_id, 'TestCity1', true, 1),
    (city2_id, 'TestCity2', true, 2);

  insert into public.city_areas (city_id, name) values
    (city1_id, 'SecretGlobalArea'),
    (city2_id, 'OtherCityArea');

  insert into public.areas (distributor_id, city_id, name) values
    (dist1_id, city1_id, 'Dist1Area'),
    (dist2_id, city1_id, 'Dist2SecretArea');

  insert into public.retailers (id, name, phone, area, address, distributor_id, city_id) values
    (shop1_id, 'Dist1 Shop', '+919000000001', 'Dist1Area', 'Addr 1', dist1_id, city1_id),
    (shop2_id, 'Dist2 Private Shop', '+919000000002', 'Dist2SecretArea', 'Secret Addr 2', dist2_id, city1_id),
    (shop_null_id, 'Unassigned Shop', '+919000000003', 'PublicArea', 'Addr 3', null, city2_id);

  insert into public.product_collections (id, name, mrp, distributor_price, retailer_price, expected_skus) values
    (col_id, '10 Sticks Dhoop', 10, 7, 8, 1);
  insert into public.products (id, collection_id, sku, fragrance, active) values
    (prod_id, col_id, 'T-01', 'Rose', true);

  insert into public.stock_movements (source_key, distributor_id, product_id, delta, reason) values
    ('11111111-1111-1111-1111-111111111111', dist1_id, prod_id, 10, 'opening'),
    ('22222222-2222-2222-2222-222222222222', dist2_id, prod_id, 99, 'opening');

  -- Orders: one own-shop order for dist1, one cross-distributor order (order=dist1, shop=dist2!), one cancelled order
  insert into public.orders (id, request_key, distributor_id, retailer_id, employee_id, created_by, status, kind, discount) values
    (ord_own, '33333333-3333-3333-3333-333333333331', dist1_id, shop1_id, emp_id, sales_u, 'approved', 'retail', 10),
    (ord_cross, '33333333-3333-3333-3333-333333333332', dist1_id, shop2_id, emp_id, sales_u, 'pending', 'retail', 0),
    (ord_cancel, '33333333-3333-3333-3333-333333333333', dist1_id, shop1_id, emp_id, sales_u, 'cancelled', 'retail', 0);

  insert into public.order_lines (order_id, product_id, quantity, unit_price, original_unit_price) values
    (ord_own, prod_id, 10, 8, 8),       -- gross 80, discount 10 -> net 70
    (ord_cross, prod_id, 5, 8, 8),      -- gross 40, net 40
    (ord_cancel, prod_id, 20, 8, 8);    -- cancelled -> excluded from sales

  insert into public.attendance (employee_id, day, status) values
    (emp_id, today_ist, 'present');

  -- ACT AS DISTRIBUTOR 1
  perform set_config('request.jwt.claims', json_build_object('sub', dist1_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Direct retailers table: only shop1
  select count(*) into cnt from public.retailers;
  if cnt <> 1 then raise exception 'dist1 saw % retailers, expected 1', cnt; end if;

  -- list_shops & list_shops_in_city: only shop1
  select count(*) into cnt from public.list_shops(null, null);
  if cnt <> 1 then raise exception 'dist1 list_shops saw %, expected 1', cnt; end if;
  select count(*) into cnt from public.list_shops_in_city(null, city1_id, null);
  if cnt <> 1 then raise exception 'dist1 list_shops_in_city saw %, expected 1', cnt; end if;

  -- city_areas direct read: 0 rows for distributor
  select count(*) into cnt from public.city_areas;
  if cnt <> 0 then raise exception 'dist1 read % city_areas directly, expected 0', cnt; end if;

  -- list_city_areas: must NOT include Dist2SecretArea or SecretGlobalArea
  j := public.list_city_areas(city1_id);
  if j::text like '%Dist2SecretArea%' or j::text like '%SecretGlobalArea%' then
    raise exception 'dist1 list_city_areas leaked areas: %', j;
  end if;

  -- list_cities: must only see city1 (not city2)
  j := public.list_cities();
  if j::text like '%TestCity2%' then
    raise exception 'dist1 list_cities leaked city2: %', j;
  end if;

  -- stock_by_distributor_sku view: must only see dist1 stock (1 row, not dist2's 99)
  select count(*) into cnt from public.stock_by_distributor_sku where distributor_id = dist2_id;
  if cnt <> 0 then raise exception 'dist1 saw dist2 stock via view! count=%', cnt; end if;

  -- day_sheet: cross-distributor order must NOT leak Dist2 Private Shop name/phone/area
  j := public.day_sheet(today_ist, null);
  if j::text like '%Dist2 Private Shop%' or j::text like '%9000000002%' or j::text like '%Dist2SecretArea%' then
    raise exception 'dist1 day_sheet leaked other distributor shop contact: %', j;
  end if;
  if j::text not like '%Dist1 Shop%' or j::text not like '%9000000001%' then
    raise exception 'dist1 day_sheet missing own shop details: %', j;
  end if;

  -- order_inbox: cross-distributor order must NOT leak Dist2 Private Shop name/phone/area
  j := public.order_inbox(25);
  if j::text like '%Dist2 Private Shop%' or j::text like '%9000000002%' or j::text like '%Dist2SecretArea%' then
    raise exception 'dist1 order_inbox leaked other distributor shop contact: %', j;
  end if;

  -- admin_roster: denied for distributor
  denied := false;
  begin
    perform public.admin_roster();
  exception when others then
    denied := true;
  end;
  if not denied then raise exception 'dist1 was allowed to call admin_roster!'; end if;

  -- ACT AS SALESMAN
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', sales_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Salesman still sees all 3 shops (assigned dist1, assigned dist2, and unassigned)
  select count(*) into cnt from public.list_shops(null, null);
  if cnt <> 3 then raise exception 'salesman list_shops saw %, expected 3', cnt; end if;

  -- Salesman sees city_areas
  select count(*) into cnt from public.city_areas;
  if cnt < 2 then raise exception 'salesman city_areas saw %, expected >= 2', cnt; end if;

  -- my_attendance_month: today_orders=2 (own + cross, excluding cancelled), today_sales=110 (70 + 40)
  j := public.my_attendance_month(to_char(today_ist, 'YYYY-MM'));
  if (j ->> 'today_orders')::int <> 2 or (j ->> 'today_sales')::numeric <> 110 then
    raise exception 'salesman my_attendance_month wrong totals: %', j;
  end if;
  if j::text not like '%"status": "present"%' and j::text not like '%"status":"present"%' then
    raise exception 'salesman attendance status missing: %', j;
  end if;

  -- ACT AS ADMIN
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  j := public.admin_roster();
  if jsonb_array_length(j -> 'distributors') < 2 or jsonb_array_length(j -> 'salesmen') < 1 then
    raise exception 'admin_roster incomplete: %', j;
  end if;

  raise notice 'ALL DISTRIBUTOR ISOLATION AND CALENDAR CHECKS PASSED';
end $$;

rollback;
