-- Rolled-back check of the order lifecycle, edit/cancel rules, distributor override and the stock ledger.
-- Run against a database that has the order_lifecycle_and_stock migration. Nothing is kept.
-- It creates two temporary distributors, a temporary distributor login and a temporary admin, all rolled back.
begin;

do $test$
declare
  sal uuid;
  emp uuid;
  dist_a uuid := gen_random_uuid();
  dist_b uuid := gen_random_uuid();
  dist_user uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid();
  shop uuid := gen_random_uuid();
  prod1 uuid;
  prod2 uuid;
  o1 uuid;
  o2 uuid;
  o3 uuid;
  res jsonb;
  failed boolean;
  moves integer;
  qty1 integer;
  entry uuid;
  entry2 uuid;
  req uuid := gen_random_uuid();
  snapshot jsonb;
begin
  select p.user_id, p.employee_id into sal, emp
  from public.profiles p
  where p.role = 'salesman' and p.active and p.employee_id is not null
  limit 1;
  select id into prod1 from public.products where active order by sku limit 1;
  select id into prod2 from public.products where active order by sku desc limit 1;
  assert sal is not null and prod1 is not null and prod2 is not null and prod1 <> prod2, 'needs a salesman and two products';

  insert into public.distributors (id, code, name, business_name, active)
  values (dist_a, 'T-LIFE-A', 'Test Distributor A', 'Test Distributor A', true),
         (dist_b, 'T-LIFE-B', 'Test Distributor B', 'Test Distributor B', true);
  insert into public.sales_assignments (employee_id, distributor_id, status)
  values (emp, dist_a, 'active'), (emp, dist_b, 'active');
  insert into auth.users (id, email) values (dist_user, 'lifecycle-dist@example.invalid'), (admin_user, 'lifecycle-admin@example.invalid');
  insert into public.profiles (user_id, role, distributor_id, active) values (dist_user, 'distributor', dist_a, true);
  insert into public.profiles (user_id, role, active) values (admin_user, 'admin', true);
  insert into public.retailers (id, name, distributor_id, provisional) values (shop, 'Lifecycle shop', dist_a, false);

  -- Salesman books for the shop's usual distributor.
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  o1 := public.book_order(
    gen_random_uuid(), dist_a, shop, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 24), jsonb_build_object('product_id', prod2, 'quantity', 5)),
    'retail'
  );
  assert (select status from public.orders where id = o1) = 'pending', 'new order is Placed';
  assert exists (select 1 from public.order_status_history where order_id = o1 and event = 'placed'), 'placing writes history';
  assert (select status_changed_by_name from public.orders where id = o1) is not null, 'who placed it is stored';

  -- Another assigned distributor for this one order: allowed, the shop keeps its usual distributor.
  o3 := public.book_order(
    gen_random_uuid(), dist_b, shop, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 2)), 'retail'
  );
  assert (select distributor_id from public.orders where id = o3) = dist_b, 'order keeps the chosen distributor';
  reset role;
  assert (select distributor_id from public.retailers where id = shop) = dist_a, 'shop keeps its usual distributor';
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Salesman cannot accept, decline or deliver.
  failed := false;
  begin perform public.change_order_status(o1, 'accept'); exception when others then failed := true; end;
  assert failed, 'salesman cannot accept';
  failed := false;
  begin perform public.change_order_status(o1, 'deliver'); exception when others then failed := true; end;
  assert failed, 'salesman cannot mark delivered';

  -- Distributor accepts, twice (idempotent).
  perform set_config('request.jwt.claims', json_build_object('sub', dist_user, 'role', 'authenticated')::text, true);
  res := public.change_order_status(o1, 'accept');
  assert res ->> 'status' = 'approved' and (res ->> 'changed')::boolean, 'distributor accepts';
  res := public.change_order_status(o1, 'accept');
  assert not (res ->> 'changed')::boolean, 'accepting twice changes nothing';

  -- Distributor cannot edit an order they did not place.
  failed := false;
  begin
    perform public.edit_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1)));
  exception when others then failed := true; end;
  assert failed, 'distributor cannot edit the salesman order';

  -- Salesman edits after acceptance: allowed, goes back to Placed, history says so.
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  res := public.edit_order(
    o1, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 12, 'unit_price', 7.5)),
    '[]'::jsonb, 'New address', 'Edited note'
  );
  assert res ->> 'status' = 'pending' and res ->> 'was' = 'approved', 'edit after accept returns to Placed';
  assert (select count(*) from public.order_lines where order_id = o1) = 1, 'removed line is gone';
  assert (select unit_price from public.order_lines where order_id = o1) = 7.5, 'edited price is stored';
  assert (select quantity from public.order_lines where order_id = o1) = 12, 'edited quantity is stored';
  assert (select edited_at is not null and edit_count = 1 and delivery_address = 'New address' and field_note = 'Edited note'
          from public.orders where id = o1), 'edit stamps the order';
  assert exists (select 1 from public.order_status_history where order_id = o1 and event = 'edited' and from_status = 'approved'), 'edit is in history';

  -- Distributor declines with a reason; the salesman can fix it, which re-places it.
  perform set_config('request.jwt.claims', json_build_object('sub', dist_user, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.change_order_status(o1, 'decline'); exception when others then failed := true; end;
  assert failed, 'decline needs a reason';
  res := public.change_order_status(o1, 'decline', 'Out of stock');
  assert res ->> 'status' = 'declined', 'decline works';
  assert (select status_note from public.orders where id = o1) = 'Out of stock', 'decline reason is kept';
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  res := public.edit_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 12)));
  assert res ->> 'status' = 'pending', 'editing a declined order places it again';

  -- Salesman cancels a Placed order; nobody can edit or deliver it afterwards.
  res := public.change_order_status(o3, 'cancel', 'Wrong distributor');
  assert res ->> 'status' = 'cancelled', 'salesman cancels';
  failed := false;
  begin perform public.edit_order(o3, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'cancelled order cannot be edited';

  -- Deliver: stock goes down once.
  perform set_config('request.jwt.claims', json_build_object('sub', dist_user, 'role', 'authenticated')::text, true);
  perform public.change_order_status(o1, 'accept');
  res := public.change_order_status(o1, 'deliver');
  assert res ->> 'status' = 'delivered', 'distributor delivers';
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = -12, 'delivery reduces stock by the ordered quantity';
  res := public.change_order_status(o1, 'deliver');
  assert not (res ->> 'changed')::boolean, 'delivering twice changes nothing';
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = -12, 'stock is not deducted twice';
  assert (select delivered_quantity from public.order_lines where order_id = o1) = 12, 'delivered quantity is set';

  -- Delivered orders can no longer be cancelled or edited.
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.change_order_status(o1, 'cancel'); exception when others then failed := true; end;
  assert failed, 'salesman cannot cancel a delivered order';
  failed := false;
  begin perform public.edit_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'salesman cannot edit a delivered order';
  perform set_config('request.jwt.claims', json_build_object('sub', dist_user, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.change_order_status(o1, 'cancel'); exception when others then failed := true; end;
  assert failed, 'distributor cannot cancel a delivered order';

  -- Salesman cannot reverse a delivery.
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.change_order_status(o1, 'reverse', 'try'); exception when others then failed := true; end;
  assert failed, 'salesman cannot reverse a delivery';

  -- Distributor (or admin) reverses the delivery: stock returns once, idempotent on repeat, then a new delivery deducts once.
  perform set_config('request.jwt.claims', json_build_object('sub', dist_user, 'role', 'authenticated')::text, true);
  res := public.change_order_status(o1, 'reverse', 'Delivered by mistake');
  assert res ->> 'status' = 'approved' and (res ->> 'changed')::boolean, 'reversal puts the order back to Accepted';
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = 0, 'reversal returns the stock';
  res := public.change_order_status(o1, 'reverse', 'again');
  assert res ->> 'status' = 'approved' and not (res ->> 'changed')::boolean, 'reversing twice is idempotent';
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = 0, 'stock is not restored twice';
  select count(*) into moves from public.stock_movements where order_id = o1;
  perform public.change_order_status(o1, 'deliver');
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = -12, 'delivering again deducts once';
  assert (select count(*) from public.stock_movements where order_id = o1) = moves + 1, 'one new ledger row per line';

  -- Stock in: received, idempotent request, count, adjustment, reorder level, summary.
  entry := public.record_stock(req, dist_a, prod1, 2, 'dozen', 'received', 'First delivery from maker');
  entry2 := public.record_stock(req, dist_a, prod1, 2, 'dozen', 'received', 'First delivery from maker');
  assert entry = entry2, 'the same stock request is not recorded twice';
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = 12, 'two dozen received on top of 12 delivered out';
  perform public.record_stock(gen_random_uuid(), dist_a, prod1, 10, 'box', 'count', 'Stock take');
  select coalesce(sum(delta), 0) into qty1 from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty1 = 10, 'a count sets the current stock';
  perform public.record_stock(gen_random_uuid(), dist_a, prod1, -3, 'box', 'adjustment', 'Damaged');
  perform public.set_reorder_level(dist_a, prod1, 20);
  snapshot := public.distributor_stock();
  assert (snapshot -> 'skus' -> 0 ->> 'current')::int = 7, 'stock statement shows the current stock';
  assert (snapshot -> 'skus' -> 0 ->> 'needs_restock')::boolean, 'below the reorder level is flagged';
  assert (snapshot -> 'skus' -> 0 ->> 'shortfall')::int = 13, 'shortfall is reorder level minus stock';
  assert jsonb_array_length(snapshot -> 'recent') >= 4, 'movements are listed';
  assert exists (select 1 from public.stock_by_distributor_sku where distributor_id = dist_a and product_id = prod1 and needs_restock), 'stock view flags restock';
  assert exists (select 1 from public.stock_restock_summary where product_id = prod1 and distributors_low >= 1), 'restock summary rolls up';

  -- Others cannot touch this distributor's stock.
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.record_stock(gen_random_uuid(), dist_a, prod1, 1, 'box', 'received'); exception when others then failed := true; end;
  assert failed, 'salesman cannot record stock';
  failed := false;
  begin perform public.distributor_stock(dist_a); exception when others then failed := true; end;
  assert failed, 'salesman cannot read the stock statement';
  assert not exists (select 1 from public.stock_by_distributor_sku), 'salesman sees no stock rows';

  -- Day sheet and inbox expose status for the distributor, including the open filter.
  perform set_config('request.jwt.claims', json_build_object('sub', dist_user, 'role', 'authenticated')::text, true);
  assert exists (
    select 1 from jsonb_array_elements(public.day_sheet(null, null) -> 'orders') e
    where e ->> 'id' = o1::text and e ->> 'status' = 'delivered' and e ->> 'status_changed_by' is not null
  ), 'day_sheet shows status and who changed it';
  assert not exists (
    select 1 from jsonb_array_elements(public.day_sheet(null, 'open') -> 'orders') e where e ->> 'id' = o1::text
  ), 'open filter hides delivered orders';
  assert exists (
    select 1 from jsonb_array_elements(public.order_inbox(50)) e where e ->> 'id' = o1::text and e ->> 'status' = 'delivered'
  ), 'order_inbox shows status';
end
$test$;

rollback;
