-- Rolled back: greeting display name and the read-only My pay view.
begin;

do $test$
declare
  sal uuid := gen_random_uuid();
  sal2 uuid := gen_random_uuid();
  adm uuid := gen_random_uuid();
  emp uuid := gen_random_uuid();
  emp2 uuid := gen_random_uuid();
  res jsonb;
  name_out text;
  failed boolean;
begin
  insert into public.employees (id, code, name, joining_date, monthly_salary, daily_allowance, allowance_basis, display_name)
  values (emp, 'T-PAY', 'Ketan Agnihotri', current_date, 16000, 150, 'attendance', 'Ketan Bhai'),
         (emp2, 'T-PAY2', 'Indravadan Bhavsar', current_date, 13000, 100, 'market', null);
  insert into auth.users (id, email) values (sal, 'pay-sal@example.invalid'), (sal2, 'pay-sal2@example.invalid'), (adm, 'pay-adm@example.invalid');
  insert into public.profiles (user_id, role, employee_id, active) values (sal, 'salesman', emp, true), (sal2, 'salesman', emp2, true);
  insert into public.profiles (user_id, role, active) values (adm, 'admin', true);
  insert into public.employee_payments (employee_id, amount, category, paid_on, notes) values
    (emp, 16000, 'salary', (timezone('Asia/Kolkata', now()))::date, 'This month'),
    (emp, 500, 'advance', (timezone('Asia/Kolkata', now()))::date - 90, 'Old advance'),
    (emp2, 99999, 'bonus', (timezone('Asia/Kolkata', now()))::date, 'Not for Ketan');

  perform set_config('request.jwt.claims', json_build_object('sub', sal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert public.my_display_name() = 'Ketan Bhai', 'the display name is used';
  res := public.my_pay();
  assert (res -> 'employee' ->> 'monthly_salary')::numeric = 16000, 'own salary is shown';
  assert (res -> 'employee' ->> 'allowance_basis') = 'attendance', 'own basis is shown';
  assert jsonb_array_length(res -> 'payments') = 2, 'only own payments: ' || res::text;
  assert (res ->> 'paid_this_month')::numeric = 16000, 'this month total: ' || res::text;
  assert (res -> 'payments' -> 0 ->> 'notes') = 'This month', 'newest payment first';
  assert not (res::text like '%99999%'), 'another person''s payment is never shown';

  perform set_config('request.jwt.claims', json_build_object('sub', sal2, 'role', 'authenticated')::text, true);
  assert public.my_display_name() = 'Indravadan', 'without a display name the first name is used';
  res := public.my_pay();
  assert jsonb_array_length(res -> 'payments') = 1 and (res -> 'payments' -> 0 ->> 'amount')::numeric = 99999, 'the other salesman sees only their own';

  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  res := public.my_pay();
  assert res -> 'employee' = 'null'::jsonb and jsonb_array_length(res -> 'payments') = 0, 'an admin without an employee record sees nothing';
  assert public.my_display_name() is null, 'no name for an admin without a record';

  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role authenticated;
  failed := false;
  begin perform public.my_pay(); exception when others then failed := true; end;
  assert failed, 'a signed-out caller is refused';
  reset role;
end
$test$;

rollback;
