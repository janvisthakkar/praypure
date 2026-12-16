-- Rolled back: cities, city areas, city-aware shop list, city assignment rules, old calls unchanged.
begin;

do $test$
declare
  sal uuid := gen_random_uuid();
  adm uuid := gen_random_uuid();
  emp uuid := gen_random_uuid();
  amd uuid;
  pune uuid;
  old_shop uuid := gen_random_uuid();
  pune_shop uuid := gen_random_uuid();
  made uuid;
  areas jsonb;
  n integer;
  failed boolean;
begin
  insert into public.employees (id, code, name, joining_date, monthly_salary, daily_allowance, allowance_basis)
  values (emp, 'T-CTY', 'City Tester', current_date, 1, 1, 'attendance');
  insert into auth.users (id, email) values (sal, 'cty-sal@example.invalid'), (adm, 'cty-adm@example.invalid');
  insert into public.profiles (user_id, role, employee_id, active) values (sal, 'salesman', emp, true);
  insert into public.profiles (user_id, role, active) values (adm, 'admin', true);

  select id into amd from public.cities where name = 'Ahmedabad';
  assert amd is not null, 'Ahmedabad is seeded';
  assert (select count(*) from public.areas where city_id is null) = 0, 'every area has a city';
  assert (select count(*) from public.retailers where city_id is null) = 0, 'every shop has a city';

  insert into public.retailers (id, name, area, created_at) values (old_shop, 'Old Ahmedabad shop', 'Shela', now() - interval '5 days');
  assert (select city_id from public.retailers where id = old_shop) = amd, 'a new shop defaults to the first city';

  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  pune := public.add_city('  Pune ');
  assert pune is not null and public.add_city('pune') = pune, 'adding a city twice returns the same city';
  perform public.add_city_area(pune, 'Kothrud');
  perform public.add_city_area(pune, 'kothrud');
  perform public.add_city_area(amd, 'Satellite');
  reset role;
  assert (select count(*) from public.city_areas where city_id = pune) = 1, 'a duplicate area name is not added twice';

  insert into public.retailers (id, name, area, city_id) values (pune_shop, 'Pune shop', 'Baner', pune);

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;

  assert jsonb_array_length(public.list_cities()) = 2, 'both cities are listed';
  assert (public.list_cities() -> 0 ->> 'name') = 'Ahmedabad', 'cities come in sort order';

  areas := public.list_city_areas(amd);
  assert areas ? 'Shela' and areas ? 'Satellite' and not areas ? 'Kothrud' and not areas ? 'Baner', 'Ahmedabad areas: ' || areas::text;
  areas := public.list_city_areas(pune);
  assert areas ? 'Kothrud' and areas ? 'Baner' and not areas ? 'Shela', 'Pune areas: ' || areas::text;

  select count(*) into n from public.list_shops_in_city(null, amd, null) where name in ('Old Ahmedabad shop', 'Pune shop');
  assert n = 1, 'the city filter keeps only that city';
  select count(*) into n from public.list_shops_in_city(null, null, null) where name in ('Old Ahmedabad shop', 'Pune shop');
  assert n = 2, 'no city means all cities';
  select count(*) into n from public.list_shops_in_city(null, pune, 'baner');
  assert n = 1, 'the area filter is case-insensitive inside a city';
  select count(*) into n from public.list_shops_in_city('Pune', amd, null);
  assert n = 0, 'a search inside another city finds nothing';

  select count(*) into n from public.list_shops('Old Ahmedabad', null);
  assert n = 1, 'the old list_shops call still works';

  failed := false;
  begin perform public.add_city('Surat'); exception when others then failed := true; end;
  assert failed, 'a salesman cannot add a city';
  failed := false;
  begin perform public.add_city_area(pune, 'Aundh'); exception when others then failed := true; end;
  assert failed, 'a salesman cannot add an area';

  made := public.save_shop(gen_random_uuid(), 'Fresh shop', null, 'Shela', null, null);
  assert (select city_id from public.retailers where id = made) = amd, 'a shop saved by an old build gets the default city';
  assert public.set_shop_city(made, pune) = made, 'the salesman sets the city of a shop they just made';
  assert (select city_id from public.retailers where id = made) = pune, 'the city was changed';

  failed := false;
  begin perform public.set_shop_city(old_shop, pune); exception when others then failed := true; end;
  assert failed, 'a salesman cannot move an older shop';
  failed := false;
  begin perform public.set_shop_city(made, gen_random_uuid()); exception when others then failed := true; end;
  assert failed, 'an unknown city is refused';

  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert public.set_shop_city(old_shop, pune) = old_shop, 'an administrator can move an older shop';
  reset role;
end
$test$;

rollback;
