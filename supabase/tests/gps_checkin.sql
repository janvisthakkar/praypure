-- Run on an isolated database after applying migrations. Fixtures roll back.
begin;

insert into auth.users(id) values
  ('11000000-0000-4000-8000-000000000001'),
  ('11000000-0000-4000-8000-000000000002'),
  ('11000000-0000-4000-8000-000000000003');
insert into public.employees(id, code, name, joining_date, monthly_salary, daily_allowance, allowance_basis)
values
  ('12000000-0000-4000-8000-000000000001', 'checkin-one', 'Check-in test one', '2026-01-01', 1000, 10, 'attendance'),
  ('12000000-0000-4000-8000-000000000002', 'checkin-two', 'Check-in test two', '2026-01-01', 1000, 10, 'attendance');
insert into public.profiles(user_id, role, employee_id) values
  ('11000000-0000-4000-8000-000000000001', 'salesman', '12000000-0000-4000-8000-000000000001'),
  ('11000000-0000-4000-8000-000000000002', 'salesman', '12000000-0000-4000-8000-000000000002'),
  ('11000000-0000-4000-8000-000000000003', 'admin', null);

set local role anon;
do $$
begin
  perform public.record_gps_checkin(0, 0, '13000000-0000-4000-8000-000000000001');
  raise exception 'Anonymous caller could check in';
exception when insufficient_privilege then null;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
do $$
begin
  begin
    perform public.record_gps_checkin(23, 72, '13000000-0000-4000-8000-000000000001');
    raise exception 'Check-in was enabled by default';
  exception when raise_exception then
    if sqlerrm <> 'GPS check-in is disabled' then raise; end if;
  end;
  begin
    perform latitude from public.gps_points;
    raise exception 'Authenticated caller could read raw locations';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.gps_points(employee_id, recorded_at, latitude, longitude)
    values ('12000000-0000-4000-8000-000000000001', clock_timestamp(), 0, 0);
    raise exception 'Authenticated caller could directly write raw locations';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;
insert into public.business_settings(key, value) values ('gps_checkin_enabled', 'true'::jsonb);
set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
do $$
begin
  perform public.record_gps_checkin(23, 72, '13000000-0000-4000-8000-000000000001');
  raise exception 'Admin caller could check in as a salesman';
exception when raise_exception then
  if sqlerrm <> 'Check-in is available only to an active salesman with a request ID' then raise; end if;
end
$$;

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
do $$
declare
  request_id constant uuid := '13000000-0000-4000-8000-000000000001';
begin
  begin
    perform public.record_gps_checkin(90.000000001, 72, request_id);
    raise exception 'Out-of-range latitude was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid check-in coordinates' then raise; end if;
  end;
  begin
    perform public.record_gps_checkin(23, 'NaN'::numeric, request_id);
    raise exception 'Non-finite longitude was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid check-in coordinates' then raise; end if;
  end;
  if public.record_gps_checkin(23.1298764, 72.5543214, request_id) is distinct from request_id then
    raise exception 'An authorized initial check-in did not return its request ID';
  end if;
  if public.record_gps_checkin(24, 73, request_id) is distinct from request_id then
    raise exception 'An authorized replay did not return its request ID';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
do $$
begin
  perform public.record_gps_checkin(23, 72, '13000000-0000-4000-8000-000000000001');
  raise exception 'Another employee could claim the check-in ID';
exception when raise_exception then
  if sqlerrm <> 'Invalid check-in request ID' then raise; end if;
end
$$;

reset role;
update public.business_settings set value = 'false'::jsonb where key = 'gps_checkin_enabled';
set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
do $$
declare
  request_id constant uuid := '13000000-0000-4000-8000-000000000001';
begin
  if public.record_gps_checkin(null, null, request_id) is distinct from request_id then
    raise exception 'Disabling new check-ins prevented an authorized receipt recovery';
  end if;
  perform public.record_gps_checkin(23, 72, '13000000-0000-4000-8000-000000000002');
  raise exception 'A new check-in was accepted after disabling the feature';
exception when raise_exception then
  if sqlerrm <> 'GPS check-in is disabled' then raise; end if;
end
$$;

reset role;
update public.profiles set active = false where user_id = '11000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
  perform public.record_gps_checkin(null, null, '13000000-0000-4000-8000-000000000001');
  raise exception 'An inactive employee could recover a check-in receipt';
exception when raise_exception then
  if sqlerrm <> 'Check-in is available only to an active salesman with a request ID' then raise; end if;
end
$$;

reset role;
do $$
begin
  if (select count(*) from public.gps_points) <> 1 or not exists (
    select 1 from public.gps_points
    where id = '13000000-0000-4000-8000-000000000001'
      and employee_id = '12000000-0000-4000-8000-000000000001'
      and latitude = 23.129876 and longitude = 72.554321
      and recorded_at between transaction_timestamp() and clock_timestamp()
  ) then
    raise exception 'Check-in did not preserve actor, server timestamp, coordinates, and one-row retry semantics';
  end if;
end
$$;

rollback;
