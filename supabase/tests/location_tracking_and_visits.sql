-- Rolled back: automatic location pings (hours, leave, weekly holiday, idempotence, RLS, admin views, retention)
-- and the visit note redesign (reason + location, old 5-argument call, beat list, day sheet).
begin;

do $test$
declare
  sal uuid := gen_random_uuid();
  adm uuid := gen_random_uuid();
  other_sal uuid := gen_random_uuid();
  emp uuid := gen_random_uuid();
  other_emp uuid := gen_random_uuid();
  shop uuid := gen_random_uuid();
  d1 date := (timezone('Asia/Kolkata', now()))::date - 1;
  d2 date := (timezone('Asia/Kolkata', now()))::date - 2;
  d3 date := (timezone('Asia/Kolkata', now()))::date - 3;
  p1 uuid := gen_random_uuid();
  p2 uuid := gen_random_uuid();
  p3 uuid := gen_random_uuid();
  res jsonb;
  cfg jsonb;
  failed boolean;
  n integer;
  visit uuid;
  old_visit uuid;
  sentinel uuid := gen_random_uuid();
begin
  insert into public.employees (id, code, name, joining_date, monthly_salary, daily_allowance, allowance_basis, work_start, work_end, weekly_holiday)
  values (emp, 'T-TRK', 'Tracking Tester', current_date, 1, 1, 'attendance', '10:00', '17:00', null),
         (other_emp, 'T-TRK2', 'Other Tester', current_date, 1, 1, 'attendance', '10:00', '17:00', null);
  insert into auth.users (id, email) values (sal, 'trk-sal@example.invalid'), (adm, 'trk-adm@example.invalid'), (other_sal, 'trk-sal2@example.invalid');
  insert into public.profiles (user_id, role, employee_id, active) values (sal, 'salesman', emp, true), (other_sal, 'salesman', other_emp, true);
  insert into public.profiles (user_id, role, active) values (adm, 'admin', true);
  insert into public.retailers (id, name, provisional) values (shop, 'Tracking shop', false);

  -- Config
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  cfg := public.tracking_config();
  assert (cfg ->> 'enabled')::boolean, 'tracking is on by default';
  assert (cfg ->> 'interval_minutes')::int = 15 and (cfg ->> 'min_distance_m')::int = 100, 'defaults are 15 min / 100 m';
  assert cfg ->> 'work_start' = '10:00' and cfg ->> 'work_end' = '17:00', 'working hours come from the employee record';

  -- In hours is stored; outside hours, duplicates and bad rows are not
  res := public.record_location_pings(jsonb_build_array(
    jsonb_build_object('id', p1, 'lat', 23.0225, 'lng', 72.5714, 'accuracy_m', 12.4, 'at', ((d1 + time '11:00') at time zone 'Asia/Kolkata'), 'source', 'background'),
    jsonb_build_object('id', gen_random_uuid(), 'lat', 23.03, 'lng', 72.58, 'at', ((d1 + time '22:00') at time zone 'Asia/Kolkata')),
    jsonb_build_object('id', gen_random_uuid(), 'lat', 123, 'lng', 72.58, 'at', ((d1 + time '12:00') at time zone 'Asia/Kolkata')),
    jsonb_build_object('id', gen_random_uuid(), 'lat', 23.03, 'lng', 72.58, 'at', now() + interval '2 hours'),
    jsonb_build_object('id', 'not-a-uuid', 'lat', 23.03, 'lng', 72.58, 'at', ((d1 + time '12:00') at time zone 'Asia/Kolkata'))
  ));
  assert (res ->> 'accepted')::int = 1, 'one in-hours ping is stored: ' || res::text;
  assert (res ->> 'skipped')::int = 1, 'outside hours is skipped: ' || res::text;
  assert (res ->> 'rejected')::int = 3, 'invalid, future and malformed rows are rejected: ' || res::text;

  res := public.record_location_pings(jsonb_build_array(
    jsonb_build_object('id', p1, 'lat', 23.0225, 'lng', 72.5714, 'at', ((d1 + time '11:00') at time zone 'Asia/Kolkata')),
    jsonb_build_object('id', p2, 'lat', 23.0300, 'lng', 72.5800, 'accuracy_m', 30, 'at', ((d1 + time '11:20') at time zone 'Asia/Kolkata'), 'source', 'heartbeat')
  ));
  assert (res ->> 'duplicates')::int = 1 and (res ->> 'accepted')::int = 1, 'a re-sent batch is idempotent: ' || res::text;

  failed := false;
  begin perform public.record_location_pings((select jsonb_agg(jsonb_build_object('id', gen_random_uuid())) from generate_series(1, 201))); exception when others then failed := true; end;
  assert failed, 'over 200 pings in a batch is refused';

  -- Leave day is skipped
  reset role;
  insert into public.attendance (employee_id, day, status, market_visit) values (emp, d2, 'paid_leave', false);
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  res := public.record_location_pings(jsonb_build_array(
    jsonb_build_object('id', p3, 'lat', 23.0225, 'lng', 72.5714, 'at', ((d2 + time '11:00') at time zone 'Asia/Kolkata'))
  ));
  assert (res ->> 'accepted')::int = 0 and (res ->> 'skipped')::int = 1, 'paid leave day is not tracked: ' || res::text;

  -- Weekly holiday is skipped
  reset role;
  update public.employees set weekly_holiday = extract(dow from d3)::int where id = emp;
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  res := public.record_location_pings(jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'lat', 23.0225, 'lng', 72.5714, 'at', ((d3 + time '11:00') at time zone 'Asia/Kolkata'))
  ));
  assert (res ->> 'accepted')::int = 0 and (res ->> 'skipped')::int = 1, 'weekly holiday is not tracked: ' || res::text;

  -- Marking leave today turns tracking off in the config
  reset role;
  insert into public.attendance (employee_id, day, status, market_visit)
  values (emp, (timezone('Asia/Kolkata', now()))::date, 'unpaid_leave', false)
  on conflict (employee_id, day) do update set status = excluded.status;
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (public.tracking_config() ->> 'on_leave_today')::boolean, 'config reports leave today';

  -- RLS: salesman sees only own pings; another salesman sees none; admin sees all
  assert (select count(*) from public.location_pings) = 2, 'salesman reads own pings';
  perform set_config('request.jwt.claims', json_build_object('sub', other_sal, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.location_pings) = 0, 'another salesman cannot read them';
  failed := false;
  begin perform public.team_locations(d1); exception when others then failed := true; end;
  assert failed, 'salesman cannot read team locations';
  failed := false;
  begin insert into public.location_pings (id, employee_id, user_id, latitude, longitude, recorded_at) values (gen_random_uuid(), emp, sal, 1, 1, now()); exception when others then failed := true; end;
  assert failed, 'direct inserts are not allowed, only the RPC';

  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.location_pings) = 2, 'admin reads all pings';
  res := public.team_locations(d1);
  assert exists (
    select 1 from jsonb_array_elements(res -> 'team') e
    where e ->> 'employee_id' = emp::text and (e ->> 'count')::int = 2
      and (e -> 'latest' ->> 'lat')::numeric = 23.03 and e ->> 'first_at' is not null and e ->> 'last_at' is not null
  ), 'team list shows count, first/last time and latest position';
  assert exists (select 1 from jsonb_array_elements(res -> 'team') e where e ->> 'employee_id' = other_emp::text and (e ->> 'count')::int = 0 and e -> 'latest' = 'null'::jsonb), 'a salesman with no pings is listed with zero';
  res := public.salesman_trail(emp, d1);
  assert (res ->> 'count')::int = 2 and jsonb_array_length(res -> 'points') = 2, 'trail has both points';
  assert (res -> 'points' -> 0 ->> 'at')::timestamptz < (res -> 'points' -> 1 ->> 'at')::timestamptz, 'trail is in time order';

  -- Retention
  reset role;
  insert into public.location_pings (id, employee_id, user_id, latitude, longitude, recorded_at)
  values (sentinel, emp, sal, 23, 72, now() - interval '100 days');
  n := private.purge_location_pings(true);
  assert n = 1, 'purge removes only the old ping: ' || n;
  assert not exists (select 1 from public.location_pings where id = sentinel) and (select count(*) from public.location_pings) = 2, 'recent pings stay';

  -- Visit notes: reason + location
  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  visit := public.record_shop_visit(gen_random_uuid(), shop, null, null, 'Bring 10 boxes next time', 'Come next time',
    jsonb_build_object('lat', 23.0225, 'lng', 72.5714, 'accuracy_m', 9.5, 'at', now()));
  assert (select reason from public.shop_visits where id = visit) = 'Come next time', 'reason is stored';
  assert (select latitude from public.shop_visits where id = visit) = 23.0225, 'location is stored with the note';
  assert visit = public.record_shop_visit((select request_key from public.shop_visits where id = visit), shop, null, null, 'x', null, null), 'repeating a request is idempotent';
  visit := public.record_shop_visit(gen_random_uuid(), shop, null, null, 'No location here', null, null);
  assert (select latitude from public.shop_visits where id = visit) is null, 'a missing location is fine';
  visit := public.record_shop_visit(gen_random_uuid(), shop, null, null, '', 'Payment pending', jsonb_build_object('lat', 'bad'));
  assert (select latitude from public.shop_visits where id = visit) is null and (select reason from public.shop_visits where id = visit) = 'Payment pending', 'a bad location never blocks a reason-only note';
  failed := false;
  begin perform public.record_shop_visit(gen_random_uuid(), shop, null, null, '', null, null); exception when others then failed := true; end;
  assert failed, 'a visit needs a note or a reason';
  failed := false;
  begin perform public.record_shop_visit(gen_random_uuid(), shop, null, null, 'x', 'Not on the list', null); exception when others then failed := true; end;
  assert failed, 'unknown reasons are refused';

  -- Old builds: the 5-argument call still works
  old_visit := public.record_shop_visit(gen_random_uuid(), shop, null, null, 'Come next time');
  assert (select note from public.shop_visits where id = old_visit) = 'Come next time', 'old 5-argument record_shop_visit still works';

  -- Beat: the shop is due, with reason and location exposed
  res := public.my_beat();
  assert exists (select 1 from jsonb_array_elements(res -> 'due') e where e ->> 'id' = shop::text), 'a Come next time shop is due';

  -- Day sheet: old and new call forms
  assert public.day_sheet(null, null) ? 'visits', 'day_sheet(null, null) still works';
  assert public.day_sheet() ? 'visits', 'day_sheet() with defaults still works';
  res := public.day_sheet(null, null);
  assert exists (
    select 1 from jsonb_array_elements(res -> 'visits') v
    where v ->> 'reason' = 'Payment pending' and v ->> 'note' = 'Payment pending' and v -> 'location' = 'null'::jsonb
  ), 'a reason-only visit shows its reason as the note';
  assert exists (
    select 1 from jsonb_array_elements(res -> 'visits') v
    where v ->> 'reason' = 'Come next time' and (v -> 'location' ->> 'lat')::numeric = 23.0225
  ), 'visit location and reason reach the day sheet';
  reset role;
end
$test$;

rollback;
