-- Rolled-back check that orders store a recorded delivery location and that bad input is rejected.
-- Run against a database that has the order_delivery_location migration. Nothing is kept.
begin;

do $test$
declare
  actor uuid;
  emp uuid;
  dist uuid;
  prod uuid;
  o_with uuid;
  o_without uuid;
  o_field uuid;
  stored record;
  inbox jsonb;
  failed boolean := false;
begin
  select p.user_id, p.employee_id, a.distributor_id into actor, emp, dist
  from public.profiles p
  join public.sales_assignments a on a.employee_id = p.employee_id and a.status = 'active'
  where p.role = 'salesman' and p.active
  limit 1;
  select id into prod from public.products where active limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true);
  set local role authenticated;

  o_with := public.book_order(
    gen_random_uuid(), dist, null, 'Location test shop', null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod, 'quantity', 1)), 'retail',
    jsonb_build_object('lat', 23.0225, 'lng', 72.5714, 'accuracy_m', 12.34, 'at', now())
  );
  select delivery_lat, delivery_lng, delivery_accuracy_m, delivery_located_at into stored
  from public.orders where id = o_with;
  assert stored.delivery_lat = 23.0225 and stored.delivery_lng = 72.5714, 'book_order stores lat/lng';
  assert stored.delivery_accuracy_m = 12.3, 'accuracy is rounded to one decimal';
  assert stored.delivery_located_at is not null, 'time is stored';

  o_without := public.book_order(
    gen_random_uuid(), dist, null, 'No location shop', null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod, 'quantity', 1)), 'retail'
  );
  assert (select delivery_lat is null and delivery_lng is null from public.orders where id = o_without),
    'older call shape books without a location';

  o_field := public.book_field_order(
    gen_random_uuid(), dist, null, 'Field location shop', null, null,
    jsonb_build_array(jsonb_build_object('product_id', prod, 'quantity', 1)), 'retail', '[]'::jsonb,
    jsonb_build_object('lat', -33.8688, 'lng', 151.2093)
  );
  assert (select delivery_lat = -33.8688 and delivery_lng = 151.2093 and delivery_accuracy_m is null
          from public.orders where id = o_field), 'book_field_order stores a location without accuracy';

  begin
    perform public.book_order(
      gen_random_uuid(), dist, null, 'Bad location shop', null, null,
      jsonb_build_array(jsonb_build_object('product_id', prod, 'quantity', 1)), 'retail',
      jsonb_build_object('lat', 123, 'lng', 72)
    );
  exception when others then
    failed := true;
  end;
  assert failed, 'out-of-range latitude is rejected';

  inbox := public.order_inbox(50);
  assert exists (
    select 1 from jsonb_array_elements(inbox) e
    where e ->> 'id' = o_with::text and (e -> 'location' ->> 'lat')::numeric = 23.0225
  ), 'order_inbox exposes the location';
  assert exists (
    select 1 from jsonb_array_elements(public.day_sheet(null) -> 'orders') e
    where e ->> 'id' = o_with::text and (e -> 'location' ->> 'lng')::numeric = 72.5714
  ), 'day_sheet exposes the location';
end
$test$;

rollback;
