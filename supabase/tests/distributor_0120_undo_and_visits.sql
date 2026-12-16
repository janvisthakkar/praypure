-- Rolled-back test for 0.1.20:
-- 1. Distributor undo delivery + reopen declined/cancelled retail orders.
-- 2. Per-distributor salesman visit days (orders, visits, new shops, daily distributor selection; no attendance leak).
-- 3. Stock orders full lifecycle: submit, edit (before fulfilled, with Edited flag & history), cancel,
--    admin receive, admin fulfil (+stock), admin undo_fulfil (-stock + negative-stock guard), idempotency, and RLS isolation.
begin;

do $test$
declare
  sal uuid;
  emp uuid;
  dist_a uuid := gen_random_uuid();
  dist_b uuid := gen_random_uuid();
  dist_a_user uuid := gen_random_uuid();
  dist_b_user uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid();
  shop_a uuid := gen_random_uuid();
  shop_b uuid := gen_random_uuid();
  prod1 uuid;
  prod2 uuid;
  o1 uuid;
  o2 uuid;
  so1 uuid;
  so2 uuid;
  res jsonb;
  v_a jsonb;
  v_b jsonb;
  stock_now integer;
  stock_p2 integer;
  failed boolean;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
  ym text := to_char(today_ist, 'YYYY-MM');
  d_day date;
begin
  select p.user_id, p.employee_id into sal, emp
  from public.profiles p
  where p.role = 'salesman' and p.active and p.employee_id is not null
  limit 1;
  select id into prod1 from public.products where active order by sku limit 1;
  select id into prod2 from public.products where active order by sku desc limit 1;
  assert sal is not null and emp is not null and prod1 is not null and prod2 is not null and prod1 <> prod2, 'needs salesman and 2 products';

  insert into public.distributors (id, code, name, business_name, active)
  values (dist_a, 'T-0120-A', 'Test Dist A', 'Test Dist A', true),
         (dist_b, 'T-0120-B', 'Test Dist B', 'Test Dist B', true);
  insert into public.sales_assignments (employee_id, distributor_id, status)
  values (emp, dist_a, 'active'), (emp, dist_b, 'active');
  insert into auth.users (id, email)
  values (dist_a_user, 't0120-a@example.invalid'),
         (dist_b_user, 't0120-b@example.invalid'),
         (admin_user, 't0120-admin@example.invalid');
  insert into public.profiles (user_id, role, distributor_id, active)
  values (dist_a_user, 'distributor', dist_a, true),
         (dist_b_user, 'distributor', dist_b, true),
         (admin_user, 'admin', null, true);
  insert into public.retailers (id, name, distributor_id, provisional)
  values (shop_a, 'Shop A', dist_a, false),
         (shop_b, 'Shop B', dist_b, false);

  insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key)
  values (dist_a, prod1, 50, 'received', 't0120:seed:' || dist_a::text);

  -- =====================================================
  -- 1. Undo delivery + Reopen retail order
  -- =====================================================
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  o1 := public.book_order(
    gen_random_uuid(), dist_a, shop_a, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 12)), 'retail'
  );

  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  perform public.change_order_status(o1, 'accept');
  perform public.change_order_status(o1, 'deliver');
  select coalesce(sum(delta), 0) into stock_now from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert stock_now = 38, 'delivery deducted 12 from 50 -> 38';

  perform set_config('request.jwt.claims', json_build_object('sub', dist_b_user, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.change_order_status(o1, 'reverse'); exception when others then failed := true; end;
  assert failed, 'other distributor cannot undo delivery';

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.change_order_status(o1, 'reverse'); exception when others then failed := true; end;
  assert failed, 'salesman cannot undo delivery';

  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  res := public.change_order_status(o1, 'reverse');
  assert res ->> 'status' = 'approved' and (res ->> 'changed')::boolean, 'undo moves back to approved';
  select coalesce(sum(delta), 0) into stock_now from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert stock_now = 50, 'stock restored to 50';
  res := public.change_order_status(o1, 'reverse', 'second tap');
  assert res ->> 'status' = 'approved' and not (res ->> 'changed')::boolean, 'second undo is idempotent';

  perform public.change_order_status(o1, 'deliver');
  res := public.change_order_status(o1, 'reverse', 'Wrong shop');
  assert res ->> 'status' = 'approved' and (res ->> 'changed')::boolean, 're-deliver then undo works cleanly';
  select coalesce(sum(delta), 0) into stock_now from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert stock_now = 50, 'stock restored to 50 after second undo';

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  o2 := public.book_order(
    gen_random_uuid(), dist_a, shop_a, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 6)), 'retail'
  );
  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  perform public.change_order_status(o2, 'decline', 'Mistake');
  res := public.change_order_status(o2, 'reopen', 'Stock arrived');
  assert res ->> 'status' = 'pending' and (res ->> 'changed')::boolean, 'declined order reopened';
  res := public.change_order_status(o2, 'reopen');
  assert not (res ->> 'changed')::boolean, 'reopen is idempotent';
  perform public.change_order_status(o2, 'cancel');
  res := public.change_order_status(o2, 'reopen');
  assert res ->> 'status' = 'pending' and (res ->> 'changed')::boolean, 'cancelled order reopened';
  perform public.change_order_status(o2, 'cancel');

  -- =====================================================
  -- 2. Salesman visit days isolation & multi-distributor same day
  -- =====================================================
  reset role;
  d_day := date_trunc('month', today_ist)::date;
  if d_day = today_ist then d_day := today_ist + 1; end if;
  delete from public.attendance where employee_id = emp and day = d_day;
  insert into public.attendance (employee_id, day, status) values (emp, d_day, 'present');

  perform set_config('request.jwt.claims', json_build_object('sub', dist_b_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_b := public.distributor_salesman_visit_days(ym);
  assert jsonb_array_length(v_b -> 'days') = 0, format('dist_b must have 0 days, got %s', v_b);

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  perform public.set_today_distributor(dist_a);
  perform public.set_today_distributor(dist_b);
  perform public.record_shop_visit(gen_random_uuid(), shop_a, null, null, 'Checked stock shelves', null, null);
  perform public.save_shop(gen_random_uuid(), 'Brand New Shop B', '9999001122', 'North', 'Near temple', dist_b);

  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  v_a := public.distributor_salesman_visit_days(ym);
  assert jsonb_array_length(v_a -> 'days') = 1, format('dist_a expects 1 day, got %s', v_a);
  assert (v_a -> 'days' -> 0 ->> 'orders_count')::int = 1, 'dist_a counts 1 active order';
  assert (v_a -> 'days' -> 0 ->> 'visits_count')::int = 1, 'dist_a counts 1 visit';
  assert (v_a -> 'days' -> 0 ->> 'new_shops_count')::int = 0, 'dist_a does not count dist_b shop';
  assert (v_a -> 'days' -> 0 ->> 'selected_day')::boolean = true, 'dist_a keeps morning route selection';

  perform set_config('request.jwt.claims', json_build_object('sub', dist_b_user, 'role', 'authenticated')::text, true);
  v_b := public.distributor_salesman_visit_days(ym);
  assert jsonb_array_length(v_b -> 'days') = 1, format('dist_b expects 1 day, got %s', v_b);
  assert (v_b -> 'days' -> 0 ->> 'orders_count')::int = 0, 'dist_b counts day with 0 orders';
  assert (v_b -> 'days' -> 0 ->> 'new_shops_count')::int = 1, 'dist_b counts 1 new shop';
  assert (v_b -> 'days' -> 0 ->> 'selected_day')::boolean = true, 'dist_b counts route selection';

  -- =====================================================
  -- 3. Stock Orders Full Lifecycle + Admin Inbox + RLS
  -- =====================================================
  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  res := public.place_stock_order(
    't0120-so-1',
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'unit', 'dozen', 'quantity', 2)),
    'Urgent restock'
  );
  so1 := (res ->> 'id')::uuid;
  assert (res ->> 'order_number') like 'SO-%', 'order_number assigned';
  assert res ->> 'status' = 'submitted' and (res ->> 'units')::int = 24, '2 DZ = 24 boxes submitted';

  -- Pending stock order shows up in my_distributor_profile()
  res := public.my_distributor_profile();
  assert (res ->> 'pending_stock_orders')::int = 1, 'profile shows 1 pending stock order';

  -- RLS: dist_b cannot see dist_a stock order, cannot edit, cannot cancel, cannot call admin RPCs.
  perform set_config('request.jwt.claims', json_build_object('sub', dist_b_user, 'role', 'authenticated')::text, true);
  assert jsonb_array_length(public.my_stock_orders(20)) = 0, 'dist_b sees 0 stock orders';
  failed := false;
  begin perform public.edit_stock_order(so1, jsonb_build_array(jsonb_build_object('product_id', prod1, 'unit', 'box', 'quantity', 5))); exception when others then failed := true; end;
  assert failed, 'dist_b cannot edit dist_a stock order';
  failed := false;
  begin perform public.cancel_stock_order(so1); exception when others then failed := true; end;
  assert failed, 'dist_b cannot cancel dist_a stock order';
  failed := false;
  begin perform public.admin_stock_orders(); exception when others then failed := true; end;
  assert failed, 'distributor cannot call admin_stock_orders';
  failed := false;
  begin perform public.admin_stock_order_status(so1, 'receive'); exception when others then failed := true; end;
  assert failed, 'distributor cannot call admin_stock_order_status';

  -- Admin receives the stock order (idempotent).
  perform set_config('request.jwt.claims', json_build_object('sub', admin_user, 'role', 'authenticated')::text, true);
  res := public.admin_stock_order_status(so1, 'receive', 'Acknowledged');
  assert res ->> 'status' = 'received' and (res ->> 'changed')::boolean, 'admin marks received';
  res := public.admin_stock_order_status(so1, 'receive');
  assert not (res ->> 'changed')::boolean, 'receive is idempotent';

  -- Distributor edits order EVEN AFTER Received (still allowed until Fulfilled!): adds prod2 + changes prod1 to 3 DZ (36 bx).
  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  res := public.edit_stock_order(
    so1,
    jsonb_build_array(
      jsonb_build_object('product_id', prod1, 'unit', 'dozen', 'quantity', 3),
      jsonb_build_object('product_id', prod2, 'unit', 'box', 'quantity', 10)
    ),
    'Updated urgent restock',
    'Added second fragrance'
  );
  assert (res ->> 'units')::int = 46 and (res ->> 'edit_count')::int = 1 and (res ->> 'edited_at') is not null, 'edit updated lines and flagged Edited';

  -- Admin immediately sees edited flag + new lines in admin_stock_orders().
  perform set_config('request.jwt.claims', json_build_object('sub', admin_user, 'role', 'authenticated')::text, true);
  res := public.admin_stock_orders('received', dist_a, today_ist, today_ist, 50);
  assert jsonb_array_length(res -> 'orders') = 1, 'admin filter finds 1 received order for dist_a';
  assert (res -> 'orders' -> 0 ->> 'edit_count')::int = 1, 'admin sees edit_count = 1';
  assert (res -> 'orders' -> 0 ->> 'units')::int = 46, 'admin sees updated 46 units';

  -- Admin fulfils stock order: adds +36 prod1 (50->86) and +10 prod2 (0->10), idempotent on repeat.
  res := public.admin_stock_order_status(so1, 'fulfil', 'Dispatched & delivered');
  assert res ->> 'status' = 'fulfilled' and (res ->> 'changed')::boolean, 'admin fulfils';
  select coalesce(sum(delta), 0) into stock_now from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  select coalesce(sum(delta), 0) into stock_p2 from public.stock_movements where distributor_id = dist_a and product_id = prod2;
  assert stock_now = 86 and stock_p2 = 10, format('stock added: prod1=%s prod2=%s', stock_now, stock_p2);

  res := public.admin_stock_order_status(so1, 'fulfil');
  assert not (res ->> 'changed')::boolean, 'fulfil twice is idempotent';
  select coalesce(sum(delta), 0) into stock_now from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert stock_now = 86, 'no double stock count on repeat fulfil';

  -- Distributor CANNOT edit or cancel after Fulfilled.
  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.edit_stock_order(so1, jsonb_build_array(jsonb_build_object('product_id', prod1, 'unit', 'box', 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'cannot edit fulfilled stock order';
  failed := false;
  begin perform public.cancel_stock_order(so1); exception when others then failed := true; end;
  assert failed, 'cannot cancel fulfilled stock order';

  -- Admin undoes fulfilment -> back to received, stock returns 86->50 & 10->0, idempotent on repeat.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_user, 'role', 'authenticated')::text, true);
  res := public.admin_stock_order_status(so1, 'undo_fulfil', 'Marked by mistake');
  assert res ->> 'status' = 'received' and (res ->> 'changed')::boolean, 'undo_fulfil returns to received';
  select coalesce(sum(delta), 0) into stock_now from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  select coalesce(sum(delta), 0) into stock_p2 from public.stock_movements where distributor_id = dist_a and product_id = prod2;
  assert stock_now = 50 and stock_p2 = 0, format('undo restored stock: prod1=%s prod2=%s', stock_now, stock_p2);
  res := public.admin_stock_order_status(so1, 'undo_fulfil');
  assert not (res ->> 'changed')::boolean, 'undo_fulfil twice is idempotent';

  -- Re-fulfil -> deliver out 5 of prod2 -> undo_fulfil must block to prevent negative stock!
  res := public.admin_stock_order_status(so1, 'fulfil');
  assert res ->> 'status' = 'fulfilled' and (res ->> 'changed')::boolean, 're-fulfil works cleanly';
  reset role;
  insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key)
  values (dist_a, prod2, -5, 'delivered', 't0120:out:prod2');
  perform set_config('request.jwt.claims', json_build_object('sub', admin_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  failed := false;
  begin perform public.admin_stock_order_status(so1, 'undo_fulfil'); exception when others then failed := true; end;
  assert failed, 'undo_fulfil blocks when stock would go negative';

  -- Distributor can place and cancel a second stock order (idempotent).
  perform set_config('request.jwt.claims', json_build_object('sub', dist_a_user, 'role', 'authenticated')::text, true);
  res := public.place_stock_order('t0120-so-2', jsonb_build_array(jsonb_build_object('product_id', prod1, 'unit', 'box', 'quantity', 5)));
  so2 := (res ->> 'id')::uuid;
  res := public.cancel_stock_order(so2, 'No longer needed');
  assert res ->> 'status' = 'cancelled' and (res ->> 'changed')::boolean, 'distributor cancels own stock order';
  res := public.cancel_stock_order(so2);
  assert not (res ->> 'changed')::boolean, 'cancel_stock_order is idempotent';
end
$test$;

rollback;
