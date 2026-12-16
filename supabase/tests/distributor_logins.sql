-- Rolled-back check of the distributor phone logins. Needs the distributor_logins migration. Nothing is kept.
begin;

do $test$
declare
  ok_id uuid := gen_random_uuid();
  fmt_id uuid := gen_random_uuid();
  none_id uuid := gen_random_uuid();
  dup1 uuid := gen_random_uuid();
  dup2 uuid := gen_random_uuid();
  bad_id uuid := gen_random_uuid();
  have_id uuid := gen_random_uuid();
  have_user uuid := gen_random_uuid();
  clash_id uuid := gen_random_uuid();
  res jsonb;
  uid uuid;
begin
  assert private.ten_digit_phone('98765 43210') = '9876543210', 'spaces are ignored';
  assert private.ten_digit_phone('+91 98765-43210') = '9876543210', '+91 prefix is dropped';
  assert private.ten_digit_phone('09876543210') = '9876543210', 'leading zero is dropped';
  assert private.ten_digit_phone('12345') is null, 'a short number is unusable';
  assert private.ten_digit_phone(null) is null, 'null is unusable';
  assert private.default_login_password('Ketan Bhai') = 'Ketanbhai@1234', 'same pattern as Ketan';
  assert private.default_login_password('nikesh  SHAH') = 'Nikeshshah@1234', 'pattern normalises case and spaces';

  insert into public.distributors (id, code, name, business_name, phone, active) values
    (ok_id, 'T-L1', 'Test Alpha', 'Test Alpha Traders', '9000000001', true),
    (fmt_id, 'T-L2', 'Test Beta Shah', 'Beta', '+91 90000-00002', true),
    (none_id, 'T-L3', 'Test Gamma', 'Gamma', null, true),
    (dup1, 'T-L4', 'Test Delta One', 'Delta 1', '9000000004', true),
    (dup2, 'T-L5', 'Test Delta Two', 'Delta 2', '90000 00004', true),
    (bad_id, 'T-L6', 'Test Epsilon', 'Epsilon', '12345', true),
    (have_id, 'T-L7', 'Test Zeta', 'Zeta', '9000000007', true),
    (clash_id, 'T-L8', 'Test Eta', 'Eta', '9000000008', true);
  insert into auth.users (id, email) values (have_user, 'zeta-existing@example.invalid');
  insert into public.profiles (user_id, role, distributor_id, active) values (have_user, 'distributor', have_id, true);
  insert into auth.users (id, email) values (gen_random_uuid(), '9000000008@phone.praypure.local');

  res := private.provision_distributor_logins();
  assert res -> 'created' @> '["Test Alpha"]'::jsonb, 'distributor with a phone gets a login';
  assert res -> 'created' @> '["Test Beta Shah"]'::jsonb, 'a formatted phone number is accepted';
  assert jsonb_array_length(res -> 'created') = 2, 'only the two usable distributors were created';
  assert exists (select 1 from jsonb_array_elements(res -> 'skipped') s where s ->> 'name' = 'Test Gamma' and s ->> 'reason' like 'no phone%'), 'missing phone is reported';
  assert exists (select 1 from jsonb_array_elements(res -> 'skipped') s where s ->> 'name' = 'Test Delta One' and s ->> 'reason' like '%shared%'), 'duplicate phone is reported (first)';
  assert exists (select 1 from jsonb_array_elements(res -> 'skipped') s where s ->> 'name' = 'Test Delta Two' and s ->> 'reason' like '%shared%'), 'duplicate phone is reported (second)';
  assert exists (select 1 from jsonb_array_elements(res -> 'skipped') s where s ->> 'name' = 'Test Epsilon' and s ->> 'reason' like '%10-digit%'), 'unusable phone is reported';
  assert exists (select 1 from jsonb_array_elements(res -> 'skipped') s where s ->> 'name' = 'Test Zeta' and s ->> 'reason' like '%already%'), 'existing login is left alone';
  assert exists (select 1 from jsonb_array_elements(res -> 'skipped') s where s ->> 'name' = 'Test Eta' and s ->> 'reason' like '%another login%'), 'email clash is reported';
  assert not (res::text like '%@1234%'), 'the result never contains a password';

  select id into uid from auth.users where email = '9000000001@phone.praypure.local';
  assert uid is not null, 'login email is the ten digit phone';
  assert (select phone from auth.users where id = uid) = '+919000000001', 'auth phone is stored with +91';
  assert (select encrypted_password = extensions.crypt('Testalpha@1234', encrypted_password) from auth.users where id = uid), 'password is the name pattern';
  assert not (select encrypted_password = extensions.crypt('wrong', encrypted_password) from auth.users where id = uid), 'other passwords fail';
  assert (select role = 'distributor' and distributor_id = ok_id and active and language = 'en' from public.profiles where user_id = uid), 'profile points at the distributor';
  assert exists (select 1 from auth.identities where user_id = uid and provider = 'email'), 'identity row exists';
  select id into uid from auth.users where email = '9000000002@phone.praypure.local';
  assert (select encrypted_password = extensions.crypt('Testbetashah@1234', encrypted_password) from auth.users where id = uid), 'spaces are removed from the password';

  res := private.provision_distributor_logins();
  assert jsonb_array_length(res -> 'created') = 0, 'running it again creates nothing';
  assert (select count(*) from public.profiles where role = 'distributor' and distributor_id in (ok_id, fmt_id)) = 2, 'no duplicate profiles';

  -- Nobody but the owner can run it.
  perform set_config('request.jwt.claims', json_build_object('sub', have_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform private.provision_distributor_logins();
    assert false, 'authenticated users must not run the provisioning';
  exception when insufficient_privilege then null;
  end;
end
$test$;

rollback;
