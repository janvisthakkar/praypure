-- Rolled-back check of the data path behind "+ New shop" in the order shop picker:
-- a salesman saves a shop (with and without a distributor), tags its city, and the picker's City/Area filtered list
-- (list_shops_in_city) shows it, and an order can be booked for the shop straight away. Nothing is kept.
begin;

do $test$
declare
  sal uuid;
  emp uuid;
  dist uuid := gen_random_uuid();
  city_a uuid := gen_random_uuid();
  city_b uuid := gen_random_uuid();
  prod uuid;
  shop1 uuid;
  shop2 uuid;
  order1 uuid;
  found_count integer;
begin
  select p.user_id, p.employee_id into sal, emp
  from public.profiles p where p.role = 'salesman' and p.active and p.employee_id is not null limit 1;
  select id into prod from public.products where active order by sku limit 1;
  assert sal is not null and prod is not null, 'needs a salesman and a product';

  insert into public.distributors (id, code, name, business_name, active) values (dist, 'T-NSHOP', 'New Shop Dist', 'New Shop Dist', true);
  insert into public.sales_assignments (employee_id, distributor_id, status) values (emp, dist, 'active');
  insert into public.cities (id, name, sort_order) values (city_a, 'Testcity A', 90), (city_b, 'Testcity B', 91);

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Same sequence as NewShopScreen: register (distributor chosen), then set the city.
  shop1 := public.register_retailer(gen_random_uuid(), dist, 'Picker New Shop', '9111111111', 'Navrangpura', null, null, null);
  perform public.set_shop_city(shop1, city_a);

  select count(*) into found_count from public.list_shops_in_city(null, city_a, 'Navrangpura') where id = shop1;
  assert found_count = 1, 'the new shop shows under its city and area';
  select count(*) into found_count from public.list_shops_in_city('Picker', city_a, 'navrangpura') where id = shop1;
  assert found_count = 1, 'search plus city and area still finds it (area is case-insensitive)';
  select count(*) into found_count from public.list_shops_in_city(null, city_a, null) where id = shop1;
  assert found_count = 1, 'it shows with All areas';
  select count(*) into found_count from public.list_shops_in_city(null, city_b, 'Navrangpura') where id = shop1;
  assert found_count = 0, 'another city does not show it';
  select count(*) into found_count from public.list_shops_in_city(null, city_a, 'Satellite') where id = shop1;
  assert found_count = 0, 'another area does not show it';

  -- A shop saved without a distributor is still visible to the salesman and filterable by city.
  shop2 := public.save_shop(gen_random_uuid(), 'Picker Loose Shop', '9222222222', 'Satellite', null, null);
  perform public.set_shop_city(shop2, city_a);
  select count(*) into found_count from public.list_shops_in_city(null, city_a, 'Satellite') where id = shop2;
  assert found_count = 1, 'a shop with no distributor shows under its city and area';

  -- The order can be booked for the new shop right away (the picker returns to the order with it selected).
  order1 := public.book_order(gen_random_uuid(), dist, shop1, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod, 'quantity', 12)), 'retail');
  assert (select retailer_id from public.orders where id = order1) = shop1, 'the order is for the new shop';
end
$test$;

rollback;
