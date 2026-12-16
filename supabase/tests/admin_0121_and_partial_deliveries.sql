-- 0.1.21 Comprehensive PGlite Test: Admin Role + Company Stock + Partial Deliveries + Stock Gate + RLS

do $$
declare
  v_admin uuid := '10000000-0000-4000-8000-000000000001';
  v_dist1_u uuid := '10000000-0000-4000-8000-000000000002';
  v_dist2_u uuid := '10000000-0000-4000-8000-000000000003';
  v_sales_u uuid := '10000000-0000-4000-8000-000000000004';
  v_city uuid;
  v_dist1 uuid;
  v_dist2 uuid;
  v_emp uuid;
  v_shop1 uuid;
  v_shop2 uuid;
  v_prod_a uuid;
  v_prod_b uuid;
  v_coll_name text;
  v_wh uuid;
  v_contractor uuid;
  v_so uuid;
  v_ord uuid;
  v_res jsonb;
  v_del1 uuid;
  v_del2 uuid;
  v_stock_a integer;
  v_stock_b integer;
  v_wh_a integer;
  v_err text;
  v_req1 uuid := '20000000-0000-4000-8000-000000000001';
  v_req2 uuid := '20000000-0000-4000-8000-000000000002';
  v_req3 uuid := '20000000-0000-4000-8000-000000000003';
begin
  -- Seed auth users & actors
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values
    (v_admin, 'admin@praypure.test', extensions.crypt('Admin@1234', extensions.gen_salt('bf')), now(), '{"provider":"email"}', '{}', 'authenticated', 'authenticated'),
    (v_dist1_u, '9111111111@login.praypure.internal', extensions.crypt('Dist1@1234', extensions.gen_salt('bf')), now(), '{"provider":"email"}', '{}', 'authenticated', 'authenticated'),
    (v_dist2_u, '9222222222@login.praypure.internal', extensions.crypt('Dist2@1234', extensions.gen_salt('bf')), now(), '{"provider":"email"}', '{}', 'authenticated', 'authenticated'),
    (v_sales_u, '9333333333@login.praypure.internal', extensions.crypt('Sales@1234', extensions.gen_salt('bf')), now(), '{"provider":"email"}', '{}', 'authenticated', 'authenticated');

  insert into public.cities (name) values ('TestCity') returning id into v_city;

  insert into public.distributors (code, name, business_name, phone, active)
  values
    ('DT-1', 'Dist One', 'Dist One Traders', '9111111111', true),
    ('DT-2', 'Dist Two', 'Dist Two Traders', '9222222222', true);
  select id into v_dist1 from public.distributors where code = 'DT-1';
  select id into v_dist2 from public.distributors where code = 'DT-2';

  insert into public.employees (code, name, display_name, phone, joining_date, monthly_salary, daily_allowance, allowance_basis)
  values ('EMP-1', 'Ravi Sales', 'Ravi', '9333333333', current_date, 15000, 200, 'attendance')
  returning id into v_emp;

  insert into public.sales_assignments (employee_id, distributor_id, status)
  values (v_emp, v_dist1, 'active');

  insert into public.profiles (user_id, role, active, distributor_id, employee_id)
  values
    (v_admin, 'admin', true, null, null),
    (v_dist1_u, 'distributor', true, v_dist1, null),
    (v_dist2_u, 'distributor', true, v_dist2, null),
    (v_sales_u, 'salesman', true, null, v_emp);

  insert into public.retailers (name, phone, area, city_id, distributor_id)
  values
    ('Shree Ram Kirana', '9800000001', 'Bopal', v_city, v_dist1),
    ('Shree Ram Kirana Dup', '9800000001', 'Bopal', v_city, v_dist1);
  select id into v_shop1 from public.retailers where name = 'Shree Ram Kirana';
  select id into v_shop2 from public.retailers where name = 'Shree Ram Kirana Dup';

  -- Pick two products from same collection
  select p.id, c.name into v_prod_a, v_coll_name
  from public.products p join public.product_collections c on c.id = p.collection_id
  where p.active order by p.sku limit 1;

  select p.id into v_prod_b
  from public.products p join public.product_collections c on c.id = p.collection_id
  where p.active and c.name = v_coll_name and p.id <> v_prod_a
  order by p.sku limit 1;

  assert v_prod_a is not null and v_prod_b is not null, 'Need 2 active SKUs in one collection';

  -- ============================================================
  -- TEST 1: RLS Isolation (Distributor & Salesman blocked from Admin RPCs)
  -- ============================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_dashboard_summary(null);
    raise exception 'Distributor should not call admin_dashboard_summary';
  exception when others then
    assert sqlerrm like '%administrator%', 'Unexpected error: ' || sqlerrm;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_company_stock_overview(null, null);
    raise exception 'Salesman should not call admin_company_stock_overview';
  exception when others then
    assert sqlerrm like '%administrator%', 'Unexpected error: ' || sqlerrm;
  end;

  -- ============================================================
  -- TEST 2: Admin settings (order_booking_enabled rejected) & Audit Log
  -- ============================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_update_tracking_setting('order_booking_enabled', 'false', 'test');
    raise exception 'order_booking_enabled must be rejected';
  exception when others then
    assert sqlerrm like '%cannot be changed%' or sqlerrm like '%Unsupported%', 'Unexpected setting error: ' || sqlerrm;
  end;

  perform public.admin_update_tracking_setting('tracking_interval_minutes', '20'::jsonb, 'Field check');
  assert (select value from public.business_settings where key = 'tracking_interval_minutes') = '20'::jsonb, 'Setting not updated';
  assert exists (select 1 from public.admin_audit_logs where domain = 'settings' and action = 'update_setting'), 'Audit log missing';

  -- ============================================================
  -- TEST 3: Company Stock (Contractor -> Warehouse -> Stock Order Dispatch -> Distributor)
  -- ============================================================
  select id into v_wh from public.stock_locations where code = 'MAIN-WH';
  assert v_wh is not null, 'MAIN-WH should be seeded';

  v_contractor := public.admin_upsert_stock_location(
    p_name => 'Test Contractor Plant',
    p_kind => 'contractor',
    p_contact_person => 'Ramesh',
    p_phone => '9999999999',
    p_city => 'Rajkot',
    p_arrangement => 'finished',
    p_active => true
  );
  perform public.admin_record_company_stock_batch(
    '30000000-0000-4000-8000-000000000001',
    v_contractor,
    'production_inward',
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'delta', 50)),
    'BATCH-01',
    'Batch 1 from plant'
  );
  perform public.admin_transfer_company_stock(
    '30000000-0000-4000-8000-000000000002',
    v_contractor,
    'location',
    v_wh,
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'units', 30)),
    'CH-01',
    'Moved to main warehouse'
  );

  -- Distributor places a stock order for 10 boxes of SKU A
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  v_res := public.place_stock_order(
    '30000000-0000-4000-8000-000000000003',
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 10, 'unit', 'box')),
    'Need stock'
  );
  v_so := (v_res ->> 'id')::uuid;

  -- Admin receives & fulfills from MAIN-WH (deducts MAIN-WH 30->20, credits dist1 0->10)
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  perform public.admin_stock_order_status(v_so, 'receive', 'Preparing', null, null);
  perform public.admin_stock_order_status(v_so, 'fulfil', 'Dispatched', v_wh, 'DC-001');

  select coalesce(sum(delta), 0) into v_wh_a from public.company_stock_movements where location_id = v_wh and product_id = v_prod_a;
  select coalesce(sum(delta), 0) into v_stock_a from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_a;
  assert v_wh_a = 20, format('Expected MAIN-WH stock 20, got %s', v_wh_a);
  assert v_stock_a = 10, format('Expected Dist1 stock 10, got %s', v_stock_a);
  assert exists (select 1 from public.stock_order_dispatches where stock_order_id = v_so), 'Dispatch record missing';

  -- ============================================================
  -- TEST 4: Soft-Merge Shop Safety (Redirect orders + Hide inactive)
  -- ============================================================
  v_res := public.admin_merge_shops(v_shop1, v_shop2, '{}'::jsonb, 'Duplicate phone merge');
  assert (select active from public.retailers where id = v_shop2) = false, 'Merged shop should be inactive';
  assert (select merged_into_id from public.retailers where id = v_shop2) = v_shop1, 'merged_into_id not set';

  -- Salesman books order referencing merged shop -> transparently resolves to v_shop1!
  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);
  v_ord := public.book_field_order(
    '30000000-0000-4000-8000-000000000004'::uuid,
    v_dist1,
    v_shop2,
    null,
    null,
    'Bopal',
    jsonb_build_array(
      jsonb_build_object('product_id', v_prod_a, 'quantity', 5),
      jsonb_build_object('product_id', v_prod_b, 'quantity', 4)
    ),
    'retail',
    jsonb_build_array(
      jsonb_build_object('collection_name', v_coll_name, 'quantity', 2)
    ),
    null
  );
  assert (select retailer_id from public.orders where id = v_ord) = v_shop1, 'book_field_order must follow merged_into_id';

  -- ============================================================
  -- TEST 5: Attendance Override Protection (P0.6)
  -- ============================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  perform public.admin_set_attendance(v_emp, (timezone('Asia/Kolkata', now()))::date, 'paid_leave', false, 'Approved sick leave');

  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);
  begin
    perform public.mark_attendance('present');
    raise exception 'Salesman must not overwrite admin attendance override';
  exception when others then
    assert sqlerrm like '%administrator%', 'Unexpected attendance error: ' || sqlerrm;
  end;

  -- ============================================================
  -- TEST 6: Stock-Gated Full Delivery & Atomic Partial Delivery!
  --   Current Dist1 stock: SKU A = 10, SKU B = 0.
  --   Order v_ord has: SKU A qty 5, SKU B qty 4, Mix qty 2.
  -- ============================================================
  -- 6a. Full delivery via change_order_status('deliver') MUST BE BLOCKED (SKU B is short!)
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  begin
    perform public.change_order_status(v_ord, 'deliver', null);
    raise exception 'Full delivery should fail when SKU B has 0 stock';
  exception when others then
    v_err := sqlerrm;
    assert v_err like '%insufficient stock%', 'Expected insufficient stock error, got: ' || v_err;
  end;
  assert (select status from public.orders where id = v_ord) = 'pending', 'Order status must remain pending after failed deliver';
  select coalesce(sum(delta), 0) into v_stock_a from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_a;
  assert v_stock_a = 10, 'SKU A stock must remain 10 after blocked full deliver';

  -- 6b. Partial delivery attempting to include short SKU B MUST FAIL ATOMICALLY
  begin
    perform public.deliver_order_lines(
      v_req1, v_ord,
      jsonb_build_array(
        jsonb_build_object('product_id', v_prod_a, 'quantity', 5),
        jsonb_build_object('product_id', v_prod_b, 'quantity', 4)
      ),
      '[]'::jsonb, 'Attempt with short SKU'
    );
    raise exception 'Partial delivery including short SKU B should fail';
  exception when others then
    assert sqlerrm like '%insufficient stock%', 'Expected insufficient stock error, got: ' || sqlerrm;
  end;
  select coalesce(sum(delta), 0) into v_stock_a from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_a;
  assert v_stock_a = 10, 'SKU A stock must not deduct when batch fails';

  -- 6c. Unauthorized distributor (Dist2) & Salesman MUST BE BLOCKED from delivering Dist1 order
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist2_u::text, 'role', 'authenticated')::text, true);
  begin
    perform public.deliver_order_lines(v_req1, v_ord, jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 5)), '[]'::jsonb, null);
    raise exception 'Other distributor must not deliver this order';
  exception when others then
    assert sqlerrm like '%assigned distributor%', 'Unexpected cross-dist error: ' || sqlerrm;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);
  begin
    perform public.deliver_order_lines(v_req1, v_ord, jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 5)), '[]'::jsonb, null);
    raise exception 'Salesman must not deliver order';
  exception when others then
    assert sqlerrm like '%assigned distributor%', 'Unexpected salesman deliver error: ' || sqlerrm;
  end;

  -- 6d. Dist1 delivers ONLY in-stock SKU A (qty 5) -> status = partially_delivered!
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  v_res := public.deliver_order_lines(
    v_req1, v_ord,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 5)),
    '[]'::jsonb,
    'Delivering in-stock SKU A first'
  );
  assert v_res ->> 'status' = 'partially_delivered', 'Expected partially_delivered, got ' || (v_res ->> 'status');
  assert (v_res ->> 'changed')::boolean = true, 'Expected changed=true';
  assert (v_res ->> 'remaining_units')::int = 6, 'Expected 6 remaining units (4 SKU B + 2 Mix)';
  v_del1 := (v_res ->> 'delivery_id')::uuid;

  select coalesce(sum(delta), 0) into v_stock_a from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_a;
  assert v_stock_a = 5, format('Expected SKU A stock 5 after partial deliver, got %s', v_stock_a);
  assert (select delivered_quantity from public.order_lines where order_id = v_ord and product_id = v_prod_a) = 5, 'SKU A delivered_quantity should be 5';
  assert (select delivered_quantity from public.order_lines where order_id = v_ord and product_id = v_prod_b) = 0, 'SKU B delivered_quantity should be 0';
  assert exists (select 1 from public.order_status_history where order_id = v_ord and event = 'partially_delivered'), 'Status history missing partially_delivered';
  assert exists (select 1 from public.order_line_changes where order_id = v_ord and change = 'delivered' and product_id = v_prod_a), 'Line history missing delivered';

  -- 6e. Idempotency: repeating v_req1 does NOT double-deduct stock!
  v_res := public.deliver_order_lines(
    v_req1, v_ord,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_a, 'quantity', 5)),
    '[]'::jsonb,
    'Duplicate retry'
  );
  assert (v_res ->> 'changed')::boolean = false, 'Duplicate request should return changed=false';
  select coalesce(sum(delta), 0) into v_stock_a from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_a;
  assert v_stock_a = 5, 'Duplicate request must not double-deduct stock';

  -- 6f. Salesman sees partially_delivered in day_sheet(open) & order_inbox (read-only)!
  perform set_config('request.jwt.claims', json_build_object('sub', v_sales_u::text, 'role', 'authenticated')::text, true);
  v_res := public.day_sheet(null, 'open');
  assert exists (
    select 1 from jsonb_array_elements(v_res -> 'orders') o
    where (o ->> 'id')::uuid = v_ord and o ->> 'status' = 'partially_delivered' and (o ->> 'delivered_units')::int = 5
  ), 'Salesman day_sheet(open) must show partially_delivered order with delivered_units=5';

  -- 6g. Dist1 adds stock for SKU B (6 boxes), then delivers remaining SKU B (4) + Mix (2) -> delivered!
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  perform public.record_stock('30000000-0000-4000-8000-000000000005'::uuid, v_dist1, v_prod_b, 6, 'box', 'received', 'Restocked SKU B');

  v_res := public.deliver_order_lines(
    v_req2, v_ord,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_b, 'quantity', 4)),
    jsonb_build_array(jsonb_build_object('collection_name', v_coll_name, 'quantity', 2)),
    'Delivering remaining items'
  );
  assert v_res ->> 'status' = 'delivered', 'Expected delivered after remaining items, got ' || (v_res ->> 'status');
  assert (v_res ->> 'remaining_units')::int = 0, 'Expected 0 remaining units';
  v_del2 := (v_res ->> 'delivery_id')::uuid;

  select coalesce(sum(delta), 0) into v_stock_b from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_b;
  assert v_stock_b = 2, format('Expected SKU B stock 2 after delivering 4 of 6, got %s', v_stock_b);
  assert (select delivered_quantity from public.order_mix_lines where order_id = v_ord) = 2, 'Mix delivered_quantity should be 2';

  -- 6h. Per-batch Undo: undo ONLY batch #2 -> status reverts to partially_delivered, SKU B stock 2->6, SKU A untouched!
  v_res := public.undo_order_delivery(v_ord, v_del2, 'Shop closed for second drop');
  assert v_res ->> 'status' = 'partially_delivered', 'Expected partially_delivered after undoing batch #2, got ' || (v_res ->> 'status');
  select coalesce(sum(delta), 0) into v_stock_b from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_b;
  assert v_stock_b = 6, format('Expected SKU B stock restored to 6, got %s', v_stock_b);
  assert (select delivered_quantity from public.order_lines where order_id = v_ord and product_id = v_prod_a) = 5, 'SKU A should still be delivered (5)';
  assert (select delivered_quantity from public.order_lines where order_id = v_ord and product_id = v_prod_b) = 0, 'SKU B delivered_quantity should revert to 0';
  assert (select delivered_quantity from public.order_mix_lines where order_id = v_ord) = 0, 'Mix delivered_quantity should revert to 0';

  -- 6i. Undo idempotency: repeating undo of v_del2 must NOT double-restore stock!
  v_res := public.undo_order_delivery(v_ord, v_del2, 'Retry undo');
  assert (v_res ->> 'changed')::boolean = false, 'Repeated undo of same batch should return changed=false';
  select coalesce(sum(delta), 0) into v_stock_b from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_b;
  assert v_stock_b = 6, 'Repeated undo must not double-restore stock';

  -- 6j. Full reverse via change_order_status('reverse') on partially_delivered -> reverses batch #1 back to approved!
  v_res := public.change_order_status(v_ord, 'reverse', 'Order cancelled by shop');
  assert v_res ->> 'status' = 'approved', 'Expected approved after full reverse, got ' || (v_res ->> 'status');
  select coalesce(sum(delta), 0) into v_stock_a from public.stock_movements where distributor_id = v_dist1 and product_id = v_prod_a;
  assert v_stock_a = 10, format('Expected SKU A stock restored to 10, got %s', v_stock_a);
  assert (select delivered_quantity from public.order_lines where order_id = v_ord and product_id = v_prod_a) = 0, 'SKU A delivered_quantity should be 0';

  -- 6k. Re-deliver ALL via change_order_status('deliver') now that stock is sufficient (SKU A=10>=5, SKU B=6>=4, Coll total=16-9=7>=2)!
  v_res := public.change_order_status(v_ord, 'deliver', null);
  assert v_res ->> 'status' = 'delivered', 'Expected full deliver to succeed once stocked';

  -- ============================================================
  -- TEST 7: Admin Dashboard & Order Detail & Catalog Price History
  -- ============================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  v_res := public.admin_dashboard_summary(null);
  assert (v_res -> 'sales' -> 'today' ->> 'orders')::int >= 1, 'Dashboard should include today order';
  v_res := public.admin_get_order_detail(v_ord);
  assert jsonb_array_length(v_res -> 'deliveries') >= 3, 'Order detail should include all delivery batches';

  raise notice 'ALL 0.1.21 ADMIN + PARTIAL DELIVERY + STOCK GATE + RLS TESTS PASSED!';
end $$;
