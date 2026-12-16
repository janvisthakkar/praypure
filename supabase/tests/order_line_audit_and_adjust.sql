-- Rolled-back check of order line audit, distributor adjustment, free items, discount and isolation.
-- Needs the order_line_audit_and_adjust migration. Nothing is kept.
begin;

do $test$
declare
  sal uuid;
  emp uuid;
  sal2 uuid := gen_random_uuid();
  emp2 uuid;
  dist_a uuid := gen_random_uuid();
  dist_b uuid := gen_random_uuid();
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  shop uuid := gen_random_uuid();
  prod1 uuid;
  prod2 uuid;
  prod3 uuid;
  cat1 numeric;
  cat2 numeric;
  o1 uuid;
  o2 uuid;
  res jsonb;
  failed boolean;
  qty integer;
  total numeric;
begin
  select p.user_id, p.employee_id into sal, emp
  from public.profiles p where p.role = 'salesman' and p.active and p.employee_id is not null limit 1;
  select id into prod1 from public.products where active order by sku limit 1;
  select id into prod2 from public.products where active order by sku desc limit 1;
  select id into prod3 from public.products where active and id not in (prod1, prod2) order by sku limit 1;
  if prod3 is null then
    insert into public.products (sku, collection_id, fragrance, quick_quantity, carton_quantity)
    select 'T-AUD-3', collection_id, 'Audit scent', 12, 144 from public.products where id = prod1 returning id into prod3;
  end if;
  assert sal is not null and prod1 is not null and prod2 is not null and prod3 is not null, 'needs a salesman and three products';
  select c.retailer_price into cat1 from public.products s join public.product_collections c on c.id = s.collection_id where s.id = prod1;
  select c.retailer_price into cat2 from public.products s join public.product_collections c on c.id = s.collection_id where s.id = prod2;

  insert into public.distributors (id, code, name, business_name, active)
  values (dist_a, 'T-AUD-A', 'Audit Distributor A', 'Audit Distributor A', true),
         (dist_b, 'T-AUD-B', 'Audit Distributor B', 'Audit Distributor B', true);
  insert into public.sales_assignments (employee_id, distributor_id, status) values (emp, dist_a, 'active'), (emp, dist_b, 'active');
  insert into auth.users (id, email) values (user_a, 'aud-a@example.invalid'), (user_b, 'aud-b@example.invalid'), (sal2, 'aud-sal2@example.invalid');
  insert into public.profiles (user_id, role, distributor_id, active) values (user_a, 'distributor', dist_a, true), (user_b, 'distributor', dist_b, true);
  insert into public.employees (id, code, name, joining_date, monthly_salary, daily_allowance, allowance_basis) values (gen_random_uuid(), 'T-AUD-S2', 'Other Salesman', current_date, 1, 1, 'attendance') returning id into emp2;
  insert into public.profiles (user_id, role, employee_id, active) values (sal2, 'salesman', emp2, true);
  insert into public.sales_assignments (employee_id, distributor_id, status) values (emp2, dist_a, 'active');
  insert into public.retailers (id, name, distributor_id, provisional) values (shop, 'Audit shop', dist_a, false);

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  o1 := public.book_order(gen_random_uuid(), dist_a, shop, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 24)), 'retail');
  o2 := public.book_order(gen_random_uuid(), dist_b, shop, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 12)), 'retail');
  assert (select added_by_role is null and not price_edited from public.order_lines where order_id = o1), 'placed lines are not marked';

  -- A salesman who did not place the order cannot edit it.
  perform set_config('request.jwt.claims', json_build_object('sub', sal2, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.amend_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'another salesman cannot amend the order';
  failed := false;
  begin perform public.order_catalogue(o1); exception when others then failed := true; end;
  assert failed, 'another salesman cannot read the order catalogue';

  -- Distributor B cannot see or adjust distributor A's order, lines, changes or stock.
  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.adjust_order(o1, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1)), '[]'::jsonb, 0); exception when others then failed := true; end;
  assert failed, 'distributor B cannot adjust A order';
  failed := false;
  begin perform public.order_catalogue(o1); exception when others then failed := true; end;
  assert failed, 'distributor B cannot read the catalogue for A order';
  assert not exists (select 1 from public.orders where id = o1), 'distributor B does not see A order';
  assert not exists (select 1 from public.order_lines where order_id = o1), 'distributor B does not see A lines';

  -- Distributor A adjusts: adds a product at the catalogue price, sells prod1 cheaper, takes a discount.
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  assert (select unit_price from public.order_catalogue(o1) where id = prod2) = cat2, 'order catalogue gives the retail price for a retail order';
  res := public.adjust_order(o1,
    jsonb_build_array(
      jsonb_build_object('product_id', prod1, 'quantity', 24, 'unit_price', 5),
      jsonb_build_object('product_id', prod2, 'quantity', 6)),
    '[]'::jsonb, 10);
  assert (res ->> 'changed')::boolean and res ->> 'status' = 'pending', 'adjusting keeps the status';
  assert (select discount from public.orders where id = o1) = 10, 'discount is stored';
  assert (select price_edited and original_unit_price = cat1 and unit_price = 5 from public.order_lines where order_id = o1 and product_id = prod1), 'price edit is marked with the original price';
  assert (select added_by_role = 'distributor' and added_by_name is not null and original_unit_price = cat2 and not price_edited and unit_price = cat2
          from public.order_lines where order_id = o1 and product_id = prod2), 'added line is marked as added by the distributor';
  assert exists (select 1 from public.order_line_changes where order_id = o1 and change = 'added' and product_id = prod2 and changed_by_role = 'distributor' and changed_by_name is not null and new_quantity = 6 and not free), 'added is audited';
  assert exists (select 1 from public.order_line_changes where order_id = o1 and change = 'price_changed' and product_id = prod1 and old_price = cat1 and new_price = 5), 'price change is audited with old and new';
  assert exists (select 1 from public.order_line_changes where order_id = o1 and change = 'discount_changed' and old_price = 0 and new_price = 10), 'discount change is audited';
  assert exists (select 1 from public.order_status_history where order_id = o1 and event = 'adjusted' and from_status = 'pending' and to_status = 'pending' and note like '%added%'), 'history has an adjusted entry';
  res := public.adjust_order(o1,
    jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 24, 'unit_price', 5), jsonb_build_object('product_id', prod2, 'quantity', 6)),
    '[]'::jsonb, 10);
  assert not (res ->> 'changed')::boolean, 'sending the same lines changes nothing';
  assert (select count(*) from public.order_line_changes where order_id = o1) = 3, 'no duplicate audit rows';

  failed := false;
  begin perform public.adjust_order(o1, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1, 'unit_price', 1)), '[]'::jsonb, 999999); exception when others then failed := true; end;
  assert failed, 'discount above the total is refused';
  failed := false;
  begin perform public.adjust_order(o1, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1)), '[]'::jsonb, -1); exception when others then failed := true; end;
  assert failed, 'negative discount is refused';
  failed := false;
  begin perform public.edit_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'distributor still cannot call edit_order';
  failed := false;
  begin perform public.amend_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'distributor cannot call amend_order';

  -- The salesman can see the audit, and adds a free item and changes a price. The order goes back to Placed.
  perform public.change_order_status(o1, 'accept');
  assert (select status from public.orders where id = o1) = 'approved', 'accepted';
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.order_line_changes where order_id = o1) = 3, 'the salesman sees the distributor changes';
  res := public.amend_order(o1, null,
    jsonb_build_array(
      jsonb_build_object('product_id', prod1, 'quantity', 24, 'unit_price', 5),
      jsonb_build_object('product_id', prod2, 'quantity', 6, 'unit_price', 4),
      jsonb_build_object('product_id', prod3, 'quantity', 1, 'unit_price', 0)),
    '[]'::jsonb, null, null, null, 10);
  assert res ->> 'status' = 'pending' and res ->> 'was' = 'approved', 'a salesman amendment re-places the order';
  assert (select unit_price = 0 and added_by_role = 'salesman' from public.order_lines where order_id = o1 and product_id = prod3), 'free line is stored at zero and marked salesman';
  assert exists (select 1 from public.order_line_changes where order_id = o1 and change = 'added' and product_id = prod3 and free and changed_by_role = 'salesman'), 'free line is audited as free';
  assert exists (select 1 from public.order_line_changes where order_id = o1 and change = 'price_changed' and product_id = prod2 and old_price = cat2 and new_price = 4 and changed_by_role = 'salesman'), 'salesman price change is audited';
  assert (select price_edited from public.order_lines where order_id = o1 and product_id = prod2), 'price is marked edited';
  assert (select discount from public.orders where id = o1) = 10, 'discount is kept when the salesman does not change it';
  assert exists (select 1 from public.order_status_history where order_id = o1 and event = 'edited' and note like '%added%'), 'edit history names what changed';
  -- Old-style edit (no discount argument) keeps the discount and records line changes.
  res := public.edit_order(o1, null, jsonb_build_array(
      jsonb_build_object('product_id', prod1, 'quantity', 24, 'unit_price', 5),
      jsonb_build_object('product_id', prod2, 'quantity', 6, 'unit_price', 4),
      jsonb_build_object('product_id', prod3, 'quantity', 1, 'unit_price', 0)));
  assert (select discount from public.orders where id = o1) = 10, 'edit_order keeps the discount';
  res := public.amend_order(o1, null, jsonb_build_array(
      jsonb_build_object('product_id', prod1, 'quantity', 24, 'unit_price', 5),
      jsonb_build_object('product_id', prod2, 'quantity', 6, 'unit_price', 4),
      jsonb_build_object('product_id', prod3, 'quantity', 1, 'unit_price', 0)),
    '[]'::jsonb, null, null, null, 25);
  assert (select discount from public.orders where id = o1) = 25, 'the salesman can set the final amount discount';

  -- Distributor accepts, delivers: stock uses the final lines, including the free and added ones.
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  perform public.change_order_status(o1, 'accept');
  perform public.change_order_status(o1, 'deliver');
  select coalesce(sum(delta), 0) into qty from public.stock_movements where distributor_id = dist_a and product_id = prod1;
  assert qty = -24, 'stock deducted for the original line';
  select coalesce(sum(delta), 0) into qty from public.stock_movements where distributor_id = dist_a and product_id = prod2;
  assert qty = -6, 'stock deducted for the added line';
  select coalesce(sum(delta), 0) into qty from public.stock_movements where distributor_id = dist_a and product_id = prod3;
  assert qty = -1, 'stock deducted for the free line';

  -- A delivered order cannot be changed by anyone.
  failed := false;
  begin perform public.adjust_order(o1, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1)), '[]'::jsonb, 0); exception when others then failed := true; end;
  assert failed, 'delivered order cannot be adjusted';
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.amend_order(o1, null, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 1))); exception when others then failed := true; end;
  assert failed, 'delivered order cannot be amended';

  -- Day sheet carries the discount and marks.
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  assert exists (
    select 1 from jsonb_array_elements(public.day_sheet(null, null) -> 'orders') e
    where e ->> 'id' = o1::text and (e ->> 'discount')::numeric = 25
      and exists (select 1 from jsonb_array_elements(e -> 'lines') l where (l ->> 'unit_price')::numeric = 0 and l ->> 'added_by_role' = 'salesman')
  ), 'day sheet has the discount and the free line';

  -- Stock isolation.
  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.stock_movements where distributor_id = dist_a), 'distributor B cannot see A stock movements';
  assert not exists (select 1 from public.order_line_changes where order_id = o1), 'distributor B cannot see A changes';
  failed := false;
  begin perform public.record_stock(gen_random_uuid(), dist_a, prod1, 1, 'box', 'received'); exception when others then failed := true; end;
  assert failed, 'distributor B cannot record stock for A';
  -- B can still work its own order.
  res := public.adjust_order(o2, jsonb_build_array(jsonb_build_object('product_id', prod1, 'quantity', 12), jsonb_build_object('product_id', prod3, 'quantity', 3)), '[]'::jsonb, 0);
  assert (res ->> 'changed')::boolean, 'distributor B adjusts its own order';
end
$test$;

rollback;
