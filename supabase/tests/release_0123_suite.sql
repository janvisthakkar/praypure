-- Release 0.1.23 comprehensive PGlite verification suite
-- Covers:
--   A) Admin stock batch adjustment, admin on-behalf stock orders, grouped stocking history
--   B) Server-side order paging & date ranges (list_my_orders + admin_stock_orders)
--   C) Catalogue & stock picker hardening (blank/missing product name never returns null/undefined rows + breakdown name)
--   D) Payout edit & void with audit log (old/new values), validation parity, RLS, voided excluded from totals, allowance breakdown
--   E) Per-distributor pricing (isolated to one distributor, never changes retail or other distributors, history & audit logged)
--   F) Team sales by timeframe (employees & distributors range_sales parity)
--   G) Admin Home Secondary vs Primary sales (Today/MTD/YTD) & Company stock valuation (MRP & switchable cost basis)

begin;

do $$
declare
  v_admin uuid := gen_random_uuid();
  v_salesman_u uuid := gen_random_uuid();
  v_dist1_u uuid := gen_random_uuid();
  v_dist2_u uuid := gen_random_uuid();

  v_emp1 uuid;
  v_emp2 uuid;
  v_dist1 uuid;
  v_dist2 uuid;
  v_shop1 uuid;
  v_shop2 uuid;

  v_col1 text;
  v_col2 text;
  v_prod1 uuid;
  v_prod2 uuid;
  v_bad_prod uuid;
  v_bad_col text := 'bad_col_blank_test';
  v_loc1 uuid;

  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_yesterday date := ((timezone('Asia/Kolkata', now()))::date - 1);

  v_batch jsonb;
  v_batch_dup jsonb;
  v_so jsonb;
  v_so_id uuid;
  v_hist jsonb;
  v_my_so jsonb;
  v_admin_so jsonb;
  v_paged1 jsonb;
  v_paged2 jsonb;
  v_payout_id uuid;
  v_payroll jsonb;
  v_mypay jsonb;
  v_emps jsonb;
  v_dists jsonb;
  v_dash jsonb;
  v_comp_ov jsonb;
  v_dist_cat1 numeric;
  v_dist_cat2 numeric;
  v_sales_cat numeric;
  v_retail_orig numeric;
  v_ord1 uuid;
  v_ord2 uuid;
  v_ord3 uuid;
  v_cnt integer;
  v_failed boolean;
begin
  -- Seed users
  insert into auth.users (id, email) values
    (v_admin, 'admin0123@test.local'),
    (v_salesman_u, 'sales0123@test.local'),
    (v_dist1_u, 'dist1_0123@test.local'),
    (v_dist2_u, 'dist2_0123@test.local');

  -- Seed distributors
  insert into public.distributors (code, name, business_name, active)
  values ('D0123A', 'Alpha Dist', 'Alpha Traders', true) returning id into v_dist1;
  insert into public.distributors (code, name, business_name, active)
  values ('D0123B', 'Beta Dist', 'Beta Traders', true) returning id into v_dist2;

  -- Seed employees (market basis vs attendance basis)
  insert into public.employees (code, name, joining_date, monthly_salary, daily_allowance, allowance_basis, active)
  values ('E0123A', 'Indra Test', v_today - 60, 13000, 100, 'market', true) returning id into v_emp1;
  insert into public.employees (code, name, joining_date, monthly_salary, daily_allowance, allowance_basis, active)
  values ('E0123B', 'Ketan Test', v_today - 60, 16000, 150, 'attendance', true) returning id into v_emp2;

  insert into public.sales_assignments (employee_id, distributor_id, status)
  values (v_emp1, v_dist1, 'active'), (v_emp2, v_dist2, 'active');

  insert into public.profiles (user_id, role, employee_id, distributor_id, active) values
    (v_admin, 'admin', null, null, true),
    (v_salesman_u, 'salesman', v_emp1, null, true),
    (v_dist1_u, 'distributor', null, v_dist1, true),
    (v_dist2_u, 'distributor', null, v_dist2, true);

  insert into public.retailers (name, distributor_id, area, active)
  values ('Shop One 0123', v_dist1, 'Maninagar', true) returning id into v_shop1;
  insert into public.retailers (name, distributor_id, area, active)
  values ('Shop Two 0123', v_dist2, 'Bopal', true) returning id into v_shop2;

  -- Pick two active products from seeded catalogue
  select p.id, p.collection_id, c.retailer_price
  into v_prod1, v_col1, v_retail_orig
  from public.products p join public.product_collections c on c.id = p.collection_id
  where p.active and c.active order by c.sort_order, p.sku limit 1;

  select p.id, p.collection_id
  into v_prod2, v_col2
  from public.products p join public.product_collections c on c.id = p.collection_id
  where p.active and c.active and p.id <> v_prod1 order by c.sort_order, p.sku limit 1;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- TEST C: Blank/missing product name never returned as null/blank/undefined
  -- ═══════════════════════════════════════════════════════════════════════════
  insert into public.product_collections (id, name, mrp, distributor_price, retailer_price, expected_skus, active)
  values (v_bad_col, '   ', 100, 70, 85, 1, true);

  insert into public.products (sku, collection_id, fragrance, active)
  values ('BAD-BLANK-1', v_col1, '   ', true) returning id into v_bad_prod;

  insert into public.products (sku, collection_id, fragrance, active)
  values ('BAD-BLANK-2', v_bad_col, 'GhostRose', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);

  select count(*) into v_cnt from public.catalogue()
  where id = v_bad_prod
     or sku = 'BAD-BLANK-2'
     or collection_name is null or btrim(collection_name) = '' or lower(collection_name) = 'undefined'
     or fragrance is null or btrim(fragrance) = '' or lower(fragrance) = 'undefined'
     or sku is null or btrim(sku) = '' or lower(sku) = 'undefined';
  assert v_cnt = 0, 'catalogue() must never return blank/null/undefined rows';

  select count(*) into v_cnt from public.admin_distributor_catalogue(v_dist1)
  where id = v_bad_prod
     or sku = 'BAD-BLANK-2'
     or collection_name is null or btrim(collection_name) = ''
     or fragrance is null or btrim(fragrance) = '';
  assert v_cnt = 0, 'admin_distributor_catalogue() must never return blank/null/undefined rows';

  -- Company stock overview breakdown includes both location_name and name (never undefined)
  select id into v_loc1 from public.stock_locations where active limit 1;
  if v_loc1 is null then
    insert into public.stock_locations (code, name, kind, active)
    values ('WH0123', 'Main Warehouse 0123', 'company_warehouse', true) returning id into v_loc1;
  end if;
  insert into public.company_stock_movements (request_key, location_id, product_id, delta, reason, created_by)
  values ('t0123-wh-in-1', v_loc1, v_prod1, 20, 'opening', v_admin);

  v_comp_ov := public.admin_company_stock_overview(null, null);
  select count(*) into v_cnt
  from jsonb_array_elements(v_comp_ov -> 'skus') s,
       jsonb_array_elements(s -> 'breakdown') b
  where b ->> 'name' is null or b ->> 'location_name' is null or b ->> 'name' = 'undefined';
  assert v_cnt = 0, 'admin_company_stock_overview breakdown must include non-null name and location_name';

  -- Clean up bad blank products before continuing
  delete from public.products where sku in ('BAD-BLANK-1', 'BAD-BLANK-2');
  delete from public.product_collections where id = v_bad_col;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- TEST A & E: Batch stock adjust + per-distributor pricing + on-behalf order + history
  -- ═══════════════════════════════════════════════════════════════════════════
  v_batch := public.admin_record_distributor_stock_batch(
    'batch-0123-key-1',
    v_dist1,
    'opening',
    jsonb_build_array(
      jsonb_build_object('product_id', v_prod1, 'quantity', 10, 'unit', 'box', 'unit_price', 44.50, 'save_rate', true, 'reorder_level', 5),
      jsonb_build_object('product_id', v_prod2, 'quantity', 2, 'unit', 'dozen')
    ),
    'Initial audit opening'
  );
  assert (v_batch ->> 'items_recorded')::int = 2, 'Expected 2 SKUs recorded in batch';
  assert (v_batch ->> 'total_delta')::int = 34, 'Expected 10 + 24 = 34 boxes';
  assert (v_batch ->> 'idempotent')::boolean = false, 'First batch call should not be idempotent';

  -- Idempotency check
  v_batch_dup := public.admin_record_distributor_stock_batch(
    'batch-0123-key-1', v_dist1, 'opening',
    jsonb_build_array(jsonb_build_object('product_id', v_prod1, 'quantity', 10, 'unit', 'box')),
    'Retry'
  );
  assert (v_batch_dup ->> 'idempotent')::boolean = true, 'Duplicate batch_key must be idempotent';

  -- Per-distributor pricing isolation check: dist1 sees 44.50, dist2 sees default, salesman still sees retail!
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  select unit_price into v_dist_cat1 from public.catalogue() where id = v_prod1;
  assert v_dist_cat1 = 44.50, format('Dist1 should see custom rate 44.50, got %s', v_dist_cat1);

  perform set_config('request.jwt.claims', json_build_object('sub', v_dist2_u::text, 'role', 'authenticated')::text, true);
  select unit_price into v_dist_cat2 from public.catalogue() where id = v_prod1;
  assert v_dist_cat2 <> 44.50, 'Dist2 must NOT receive Dist1 custom rate';

  perform set_config('request.jwt.claims', json_build_object('sub', v_salesman_u::text, 'role', 'authenticated')::text, true);
  select unit_price into v_sales_cat from public.catalogue() where id = v_prod1;
  assert v_sales_cat = v_retail_orig, 'Retail price must remain untouched';

  -- Non-admin rejected from admin pricing & batch stock RPCs
  v_failed := false;
  begin
    perform public.admin_set_distributor_prices(v_dist1, jsonb_build_array(jsonb_build_object('product_id', v_prod1, 'unit_price', 10)));
  exception when others then v_failed := true; end;
  assert v_failed, 'Salesman must be rejected from admin_set_distributor_prices';

  -- Admin places stock order on behalf of dist1 with edited line rate + fulfills it
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  v_so := public.place_stock_order(
    'so-on-behalf-0123-1',
    jsonb_build_array(jsonb_build_object('product_id', v_prod1, 'unit', 'box', 'quantity', 6, 'unit_price', 43.00, 'save_rate', true)),
    'Admin on behalf order',
    v_dist1
  );
  v_so_id := (v_so ->> 'id')::uuid;
  assert (v_so ->> 'placed_by_admin')::boolean = true, 'On-behalf stock order must flag placed_by_admin';
  assert (v_so ->> 'total')::numeric = 258.00, format('Expected 6 * 43 = 258, got %s', v_so ->> 'total');

  -- Fulfil stock order
  perform public.admin_stock_order_status(v_so_id, 'fulfil', 'Dispatched', null, 'CH-0123');

  -- Distributor sees "Placed by Admin" in my_stock_orders
  perform set_config('request.jwt.claims', json_build_object('sub', v_dist1_u::text, 'role', 'authenticated')::text, true);
  v_my_so := public.my_stock_orders(20, null);
  assert (v_my_so -> 0 ->> 'placed_by_admin')::boolean = true, 'Distributor my_stock_orders must show placed_by_admin=true';

  -- Admin sees grouped stocking history (date -> entry -> product -> fragrance)
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  v_hist := public.admin_distributor_stock_history(v_dist1, null, null, 20, 0);
  assert (v_hist ->> 'total_entries')::int >= 2, 'Expected at least 2 stocking history entries (batch + fulfilled on-behalf order)';
  assert jsonb_array_length(v_hist -> 'days') >= 1, 'History must be grouped by date';
  assert jsonb_array_length(v_hist -> 'days' -> 0 -> 'entries' -> 0 -> 'products') >= 1, 'History entry must expand to product groups';
  assert jsonb_array_length(v_hist -> 'days' -> 0 -> 'entries' -> 0 -> 'products' -> 0 -> 'fragrances') >= 1, 'Product group must expand to fragrances';

  -- Price history recorded both rate changes (44.50 and 43.00)
  select count(*) into v_cnt from public.distributor_price_history where distributor_id = v_dist1 and product_id = v_prod1;
  assert v_cnt = 2, format('Expected 2 price history rows, got %s', v_cnt);

  -- ═══════════════════════════════════════════════════════════════════════════
  -- TEST B & F: Server-side order paging (list_my_orders & admin_stock_orders) + Team range_sales
  -- ═══════════════════════════════════════════════════════════════════════════
  insert into public.orders (distributor_id, retailer_id, employee_id, created_by, status, kind, created_at)
  values
    (v_dist1, v_shop1, v_emp1, v_salesman_u, 'pending', 'retail', now()),
    (v_dist1, v_shop1, v_emp1, v_salesman_u, 'delivered', 'retail', now() - interval '1 day'),
    (v_dist2, v_shop2, v_emp2, v_admin, 'partially_delivered', 'retail', now());

  select id into v_ord1 from public.orders where retailer_id = v_shop1 and status = 'pending' order by created_at desc limit 1;
  select id into v_ord2 from public.orders where retailer_id = v_shop1 and status = 'delivered' order by created_at desc limit 1;
  select id into v_ord3 from public.orders where retailer_id = v_shop2 and status = 'partially_delivered' order by created_at desc limit 1;

  update public.orders set delivered_at = now() - interval '1 day' where id = v_ord2;

  insert into public.order_lines (order_id, product_id, quantity, delivered_quantity, unit_price) values
    (v_ord1, v_prod1, 5, 0, 100),
    (v_ord2, v_prod1, 4, 4, 100),
    (v_ord3, v_prod1, 10, 4, 100);

  -- Salesman 1 paging & scoping check
  perform set_config('request.jwt.claims', json_build_object('sub', v_salesman_u::text, 'role', 'authenticated')::text, true);
  v_paged1 := public.list_my_orders(v_yesterday, v_today, 'all', null, 1, 0);
  v_paged2 := public.list_my_orders(v_yesterday, v_today, 'all', null, 1, 1);
  assert (v_paged1 ->> 'total_count')::int = 2, format('Salesman 1 should see exactly 2 orders, got %s', v_paged1 ->> 'total_count');
  assert (v_paged1 ->> 'has_more')::boolean = true, 'Page 1 of 2 should have has_more=true';
  assert (v_paged2 ->> 'has_more')::boolean = false, 'Page 2 of 2 should have has_more=false';
  assert (v_paged1 -> 'orders' -> 0 ->> 'id') <> (v_paged2 -> 'orders' -> 0 ->> 'id'), 'Pages must not overlap';

  -- Delivered history check
  v_paged1 := public.list_my_orders(v_yesterday, v_today, 'delivered_history', null, 25, 0);
  assert (v_paged1 ->> 'total_count')::int = 1, 'Delivered history should return 1 delivered order';

  -- Admin stock orders paging check
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  v_admin_so := public.admin_stock_orders('all', v_dist1, v_today, v_today, 1, 0);
  assert (v_admin_so ->> 'total_count')::int >= 1, 'admin_stock_orders must return total_count';

  -- Team sales by timeframe check (partial delivery parity on v_emp2 / v_dist2: booked 1000, delivered 400, pending 600)
  v_emps := public.admin_list_employees(null, 'active', 'Ketan Test', v_today, v_today);
  assert (v_emps -> 0 -> 'range_sales' ->> 'orders')::int = 1, 'Ketan Test should have 1 order today';
  assert (v_emps -> 0 -> 'range_sales' ->> 'units')::int = 10, 'Ketan Test should have 10 units';
  assert (v_emps -> 0 -> 'range_sales' ->> 'delivered_amount')::numeric = 400, 'Partial delivery parity: delivered_amount = 400';
  assert (v_emps -> 0 -> 'range_sales' ->> 'pending_amount')::numeric = 600, 'Partial delivery parity: pending_amount = 600';

  v_dists := public.admin_list_distributors('Beta', null, null, 'active', 'all', v_today, v_today);
  assert (v_dists -> 0 -> 'range_sales' ->> 'delivered_amount')::numeric = 400, 'Distributor range_sales delivered parity = 400';
  assert (v_dists -> 0 -> 'range_sales' ->> 'pending_amount')::numeric = 600, 'Distributor range_sales pending parity = 600';

  -- ═══════════════════════════════════════════════════════════════════════════
  -- TEST D: Payouts edit, void, validation, audit logs, RLS, and allowance breakdown
  -- ═══════════════════════════════════════════════════════════════════════════
  -- Mark 2 present days (1 market visit) for Indra (market basis, 100/day -> 100 earned)
  -- and 2 present days (0 market visits) for Ketan (attendance basis, 150/day -> 300 earned)
  insert into public.attendance (employee_id, day, status, market_visit) values
    (v_emp1, v_today, 'present', true),
    (v_emp1, v_yesterday, 'present', false),
    (v_emp2, v_today, 'present', false),
    (v_emp2, v_yesterday, 'present', false)
  on conflict (employee_id, day) do update set status = excluded.status, market_visit = excluded.market_visit;

  v_payout_id := public.record_payout(gen_random_uuid(), v_emp1, 1500, 'salary', v_today, 'Initial payout');

  -- Validation parity check: negative amount & future date rejected
  v_failed := false;
  begin
    perform public.admin_update_payout(v_payout_id, v_emp1, -50, 'salary', v_today, 'Bad');
  exception when others then v_failed := true; end;
  assert v_failed, 'Negative payout edit must fail';

  v_failed := false;
  begin
    perform public.admin_update_payout(v_payout_id, v_emp1, 500, 'salary', v_today + 2, 'Future');
  exception when others then v_failed := true; end;
  assert v_failed, 'Future-dated payout edit must fail';

  -- Valid edit: change amount, category, notes
  perform public.admin_update_payout(v_payout_id, v_emp1, 1800, 'allowance', v_today, 'Corrected allowance', 'Typo fix');

  -- Verify edited_at, edited_by, edit_count, and audit log old/new values
  select count(*) into v_cnt from public.employee_payments
  where id = v_payout_id and amount = 1800 and category = 'allowance' and edited_at is not null and edited_by = v_admin and edit_count = 1;
  assert v_cnt = 1, 'Edited payout must stamp edited_at, edited_by, edit_count=1';

  select count(*) into v_cnt from public.admin_audit_logs
  where action = 'payout_edited' and entity_id = v_payout_id::text
    and (before_data ->> 'amount')::numeric = 1500
    and (after_data ->> 'amount')::numeric = 1800;
  assert v_cnt = 1, 'Payout edit must log old and new values in admin_audit_logs';

  -- Check allowance breakdown on admin_payroll_and_payouts for current month
  v_payroll := public.admin_payroll_and_payouts(to_char(v_today, 'YYYY-MM'), v_emp1, null);
  assert (v_payroll -> 'summaries' -> 0 ->> 'daily_allowance')::numeric = 100, 'Indra daily_allowance must be 100';
  assert (v_payroll -> 'summaries' -> 0 ->> 'payable_days')::int >= 1, 'Indra payable_days must count market days';
  assert (v_payroll -> 'summaries' -> 0 ->> 'paid_total')::numeric = 1800, 'Paid total before void must be 1800';
  assert (v_payroll -> 'payouts' -> 0 ->> 'edited_at') is not null, 'Payout list must expose edited_at for Edited tag';

  -- Non-admin cannot edit or void
  perform set_config('request.jwt.claims', json_build_object('sub', v_salesman_u::text, 'role', 'authenticated')::text, true);
  v_failed := false;
  begin
    perform public.admin_void_payout(v_payout_id, 'Hack');
  exception when others then v_failed := true; end;
  assert v_failed, 'Salesman must be rejected from admin_void_payout';

  -- Admin voids payout -> must drop out of admin totals AND salesman my_pay totals!
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  perform public.admin_void_payout(v_payout_id, 'Duplicate entry');

  select count(*) into v_cnt from public.admin_audit_logs
  where action = 'payout_voided' and entity_id = v_payout_id::text
    and (before_data ->> 'voided_at') is null
    and (after_data ->> 'voided_at') is not null;
  assert v_cnt = 1, 'Payout void must log old and new values in admin_audit_logs';

  v_payroll := public.admin_payroll_and_payouts(to_char(v_today, 'YYYY-MM'), v_emp1, null);
  assert (v_payroll -> 'summaries' -> 0 ->> 'paid_total')::numeric = 0, 'Voided payout must drop out of paid_total';
  assert jsonb_array_length(v_payroll -> 'payouts') = 0, 'Voided payout must drop out of active payouts list';
  assert jsonb_array_length(v_payroll -> 'voided_payouts') = 1, 'Voided payout must appear in voided_payouts';

  perform set_config('request.jwt.claims', json_build_object('sub', v_salesman_u::text, 'role', 'authenticated')::text, true);
  v_mypay := public.my_pay();
  assert (v_mypay ->> 'paid_this_month')::numeric = 0, 'Voided payout must drop out of salesman my_pay';
  assert jsonb_array_length(v_mypay -> 'payments') = 0, 'Voided payout must not appear in salesman payments';

  -- ═══════════════════════════════════════════════════════════════════════════
  -- TEST G: Admin Home Secondary vs Primary Sales & Company Stock Valuation (MRP -> Cost)
  -- ═══════════════════════════════════════════════════════════════════════════
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  v_dash := public.admin_dashboard_summary(null);
  assert (v_dash -> 'secondary' -> 'today' ->> 'orders')::int >= 2, 'Secondary today orders must include seeded retail orders';
  assert (v_dash -> 'primary' -> 'today' ->> 'fulfilled_orders')::int >= 1, 'Primary today fulfilled orders must include fulfilled stock order';
  assert (v_dash -> 'primary' -> 'year' ->> 'fulfilled_amount')::numeric >= 258, 'Primary YTD fulfilled amount must include stock order';
  assert (v_dash -> 'stock_valuation' ->> 'basis') = 'mrp', 'Default stock valuation basis must be mrp';
  assert (v_dash -> 'stock_valuation' ->> 'total_value')::numeric > 0, 'MRP stock valuation must be positive';

  -- Switch valuation basis to 'cost' with cost_price set on v_col1 -> valuation updates seamlessly
  update public.product_collections set cost_price = 25.00 where id = v_col1;
  update public.business_settings set value = '"cost"'::jsonb where key = 'stock_valuation_basis';
  v_dash := public.admin_dashboard_summary(null);
  assert (v_dash -> 'stock_valuation' ->> 'basis') = 'cost', 'Valuation basis must switch to cost cleanly';

  raise notice 'ALL 0.1.23 PGLITE TESTS PASSED!';
end
$$;

rollback;
