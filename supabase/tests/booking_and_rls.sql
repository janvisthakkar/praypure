-- Run on an isolated database after applying all migrations.
-- Fixtures are synthetic and rolled back at the end.

begin;

insert into auth.users(id) values
 ('a0000000-0000-4000-8000-000000000001'),
 ('a0000000-0000-4000-8000-000000000002'),
 ('a0000000-0000-4000-8000-000000000003'),
 ('a0000000-0000-4000-8000-000000000004'),
 ('a0000000-0000-4000-8000-000000000005');
insert into public.distributors(id, code, name) values
 ('b0000000-0000-4000-8000-000000000001', 'test-first', 'First'),
 ('b0000000-0000-4000-8000-000000000002', 'test-second', 'Second');
insert into public.employees(id, code, name, joining_date, monthly_salary, daily_allowance, allowance_basis)
values ('c0000000-0000-4000-8000-000000000001', 'test-salesman', 'Salesman', '2026-01-01', 1000, 10, 'attendance');
insert into public.sales_assignments values
 ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'active'),
 ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'planned');
insert into public.retailers(id, name, distributor_id, provisional) values
 ('d0000000-0000-4000-8000-000000000001', 'Retailer', 'b0000000-0000-4000-8000-000000000001', false),
 ('d0000000-0000-4000-8000-000000000002', 'Other retailer', 'b0000000-0000-4000-8000-000000000002', false);
insert into public.profiles(user_id, role, employee_id, distributor_id, retailer_id) values
 ('a0000000-0000-4000-8000-000000000001', 'salesman', 'c0000000-0000-4000-8000-000000000001', null, null),
 ('a0000000-0000-4000-8000-000000000002', 'distributor', null, 'b0000000-0000-4000-8000-000000000001', null),
 ('a0000000-0000-4000-8000-000000000003', 'retailer', null, null, 'd0000000-0000-4000-8000-000000000001'),
 ('a0000000-0000-4000-8000-000000000004', 'admin', null, null, null);
insert into public.product_collections values ('test-collection', 'Test collection', 150, 80, 100, 1);
insert into public.products(id, sku, collection_id, fragrance, purchase_cost)
values ('e0000000-0000-4000-8000-000000000001', 'test-sku', 'test-collection', 'Fragrance', 40);

insert into public.business_settings(key, value) values ('order_booking_enabled', 'false'::jsonb)
on conflict (key) do update set value = 'false'::jsonb;

set local role anon;
do $$
begin
  begin
    perform public.catalogue();
    raise exception 'Anonymous catalogue access was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.book_order(null, null, null, null, null, null, null, null);
    raise exception 'Anonymous booking was allowed';
  exception when insufficient_privilege then null;
  end;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000005', true);
do $$
begin
  if exists (select 1 from public.catalogue()) then
    raise exception 'User without a profile could access catalogue';
  end if;
  begin
    perform public.book_order('f0000000-0000-4000-8000-000000000001', null, null, null, null, null, '[]', 'retail');
    raise exception 'User without a profile could book an order';
  exception when raise_exception then
    if sqlerrm <> 'Unauthorized or invalid request' then raise; end if;
  end;
end
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
do $$
declare
  distributor_id constant uuid := 'b0000000-0000-4000-8000-000000000001';
  request_key constant uuid := 'f0000000-0000-4000-8000-000000000001';
  items constant jsonb := '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":2}]';
begin
  begin
    perform public.book_order(request_key, distributor_id, null, 'Disabled shop', null, null, items, 'retail');
    raise exception 'Booking succeeded before the rollout setting was enabled';
  exception when raise_exception then
    if sqlerrm <> 'Order booking is disabled' then raise; end if;
  end;
  if exists (select 1 from public.orders) or exists (select 1 from public.retailers where name = 'Disabled shop') then
    raise exception 'Disabled booking left partial rows';
  end if;
  begin
    insert into public.business_settings(key, value) values ('order_booking_enabled', 'true');
    raise exception 'Authenticated role can change the booking rollout setting';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;
insert into public.business_settings(key, value) values ('order_booking_enabled', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;
set local role authenticated;
do $$
declare
  first_distributor constant uuid := 'b0000000-0000-4000-8000-000000000001';
  second_distributor constant uuid := 'b0000000-0000-4000-8000-000000000002';
  request_key constant uuid := 'f0000000-0000-4000-8000-000000000001';
  items constant jsonb := '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":2}]';
  booked_order_id uuid;
  repeated_id uuid;
begin
  if (select count(*) from public.distributors) <> 1 or exists (select 1 from public.distributors where id = second_distributor) then
    raise exception 'Salesman distributor access exceeds active assignments';
  end if;
  if (select unit_price from public.catalogue() where sku = 'test-sku') is distinct from 100 then
    raise exception 'Salesman catalogue price mismatch';
  end if;
  begin
    perform purchase_cost from public.products;
    raise exception 'Salesman can access purchase cost';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.book_order(request_key, second_distributor, null, null, null, null, items, 'retail');
    raise exception 'Booking to planned distributor was allowed';
  exception when raise_exception then
    if sqlerrm <> 'Distributor not assigned' then raise; end if;
  end;
  begin
    perform public.book_order(request_key, first_distributor, 'd0000000-0000-4000-8000-000000000002', null, null, null, items, 'retail');
    raise exception 'Booking to another distributor retailer was allowed';
  exception when raise_exception then
    if sqlerrm <> 'Retailer not assigned to distributor' then raise; end if;
  end;
  begin
    perform public.book_order(request_key, first_distributor, null, 'Rollback shop', null, null,
      items || '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":0}]'::jsonb, 'retail');
    raise exception 'Invalid line was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid quantity' then raise; end if;
  end;
  if exists (select 1 from public.orders) or exists (select 1 from public.retailers where name = 'Rollback shop') then
    raise exception 'Invalid booking left partial rows';
  end if;
  booked_order_id := public.book_order(request_key, first_distributor, null, null, null, null, items, 'retail');
  repeated_id := public.book_order(request_key, first_distributor, null, null, null, null, items, 'retail');
  if repeated_id is distinct from booked_order_id or (select count(*) from public.orders) <> 1 then
    raise exception 'Repeated booking created a duplicate';
  end if;
  if not exists (
    select 1 from public.orders o join public.retailers r on r.id = o.retailer_id
    join public.order_lines l on l.order_id = o.id
    where o.id = booked_order_id and r.provisional and r.name is null and r.phone is null and l.quantity = 2 and l.unit_price = 100
  ) then
    raise exception 'Provisional retailer or server-priced order line missing';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);
do $$
declare
  original_request constant uuid := 'f0000000-0000-4000-8000-000000000001';
  new_request constant uuid := 'f0000000-0000-4000-8000-000000000002';
  other_distributor constant uuid := 'b0000000-0000-4000-8000-000000000002';
  items constant jsonb := '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":2}]';
  booked_order_id uuid;
begin
  if (select unit_price from public.catalogue() where sku = 'test-sku') is distinct from 80 then
    raise exception 'Distributor catalogue price mismatch';
  end if;
  begin
    perform public.book_order(original_request, null, null, null, null, null, items, 'replenishment');
    raise exception 'Another creator reused an existing request key';
  exception when raise_exception then
    if sqlerrm <> 'Invalid request key' then raise; end if;
  end;
  booked_order_id := public.book_order(new_request, other_distributor, null, null, null, null, items, 'replenishment');
  if not exists (
    select 1 from public.orders o join public.order_lines l on l.order_id = o.id
    where o.id = booked_order_id and o.distributor_id = 'b0000000-0000-4000-8000-000000000001'
      and o.retailer_id is null and l.unit_price = 80
  ) then
    raise exception 'Replenishment distributor or server price mismatch';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000003', true);
do $$
declare
  own_retailer constant uuid := 'd0000000-0000-4000-8000-000000000001';
  other_retailer constant uuid := 'd0000000-0000-4000-8000-000000000002';
  other_distributor constant uuid := 'b0000000-0000-4000-8000-000000000002';
  new_request constant uuid := 'f0000000-0000-4000-8000-000000000003';
  items constant jsonb := '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":1}]';
  booked_order_id uuid;
begin
  if exists (select 1 from public.orders) or exists (select 1 from public.order_lines)
    or (select count(*) from public.retailers) <> 1 then
    raise exception 'Retailer accessed another retailer order, line, or profile';
  end if;
  booked_order_id := public.book_order(new_request, other_distributor, other_retailer, null, null, null, items, 'retail');
  if not exists (
    select 1 from public.orders o join public.order_lines l on l.order_id = o.id
    where o.id = booked_order_id and o.retailer_id = own_retailer and o.distributor_id <> other_distributor and l.unit_price = 100
  ) then
    raise exception 'Retail booking did not use the caller retailer profile';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000004', true);
do $$
begin
  if (select count(*) from public.distributors) <> 2
    or (select count(*) from public.orders) <> 3
    or (select count(*) from public.order_lines) <> 3 then
    raise exception 'Admin could not see all expected test records';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
do $$
declare
  request_key constant uuid := 'f0000000-0000-4000-8000-000000000005';
  first_distributor constant uuid := 'b0000000-0000-4000-8000-000000000001';
  product constant uuid := 'e0000000-0000-4000-8000-000000000001';
  booked uuid;
begin
  if (select unit_price from public.catalogue() where sku = 'test-sku') is distinct from 100 then
    raise exception 'Catalogue price changed before the override check';
  end if;
  booked := public.book_order(
    request_key, first_distributor, null, 'Priced shop', null, null,
    jsonb_build_array(jsonb_build_object('product_id', product, 'quantity', 1, 'unit_price', 12.5)),
    'retail'
  );
  if (select unit_price from public.order_lines where order_id = booked) is distinct from 12.50 then
    raise exception 'Line price override was not stored';
  end if;
  if (select unit_price from public.catalogue() where sku = 'test-sku') is distinct from 100 then
    raise exception 'Line price override changed the catalogue price';
  end if;
  begin
    perform public.book_order(
      'f0000000-0000-4000-8000-000000000006', first_distributor, null, 'Bad price', null, null,
      jsonb_build_array(jsonb_build_object('product_id', product, 'quantity', 1, 'unit_price', -1)),
      'retail'
    );
    raise exception 'Negative price was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid price' then raise; end if;
  end;
  begin
    perform public.book_order(
      'f0000000-0000-4000-8000-000000000007', first_distributor, null, 'Bad price', null, null,
      '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":1,"unit_price":""}]'::jsonb,
      'retail'
    );
    raise exception 'Empty price was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid price' then raise; end if;
  end;
  begin
    perform public.book_order(
      'f0000000-0000-4000-8000-000000000008', first_distributor, null, 'Bad price', null, null,
      '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":1,"unit_price":"abc"}]'::jsonb,
      'retail'
    );
    raise exception 'Non-numeric price was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid price' then raise; end if;
  end;
  if exists (select 1 from public.retailers where name = 'Bad price') then
    raise exception 'Rejected price left a shop';
  end if;
end
$$;

reset role;
update public.business_settings set value = 'false'::jsonb where key = 'order_booking_enabled';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
do $$
declare
  original_request constant uuid := 'f0000000-0000-4000-8000-000000000001';
  new_request constant uuid := 'f0000000-0000-4000-8000-000000000004';
  first_distributor constant uuid := 'b0000000-0000-4000-8000-000000000001';
  items constant jsonb := '[{"product_id":"e0000000-0000-4000-8000-000000000001","quantity":2}]';
  booked_order_id uuid;
  repeated_id uuid;
  order_count bigint;
begin
  select id into strict booked_order_id from public.orders where request_key = original_request;
  select count(*) into order_count from public.orders;
  repeated_id := public.book_order(original_request, first_distributor, null, null, null, null, items, 'retail');
  if repeated_id is distinct from booked_order_id then
    raise exception 'Disabling booking blocked the original actor from recovering an existing order';
  end if;
  begin
    perform public.book_order(new_request, first_distributor, null, 'Disabled new shop', null, null, items, 'retail');
    raise exception 'A new order was booked after disabling booking';
  exception when raise_exception then
    if sqlerrm <> 'Order booking is disabled' then raise; end if;
  end;
  if (select count(*) from public.orders) <> order_count
    or exists (select 1 from public.retailers where name = 'Disabled new shop') then
    raise exception 'Disabling booking failed to prevent new rows';
  end if;
  perform set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);
  begin
    perform public.book_order(original_request, first_distributor, null, null, null, null, items, 'replenishment');
    raise exception 'Disabling booking allowed another actor to recover the original order';
  exception when raise_exception then
    if sqlerrm <> 'Invalid request key' then raise; end if;
  end;
end
$$;

rollback;
