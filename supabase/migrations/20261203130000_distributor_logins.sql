-- 0.1.16: a phone login for every distributor that has exactly one usable phone number on file.
-- Mirrors the salesman phone logins: username is the mobile number (stored as <10 digits>@phone.praypure.local),
-- password is the name with spaces removed, first letter capital, then @1234 (for example "Ketan Bhai" -> Ketanbhai@1234).
-- A distributor with a missing, unusable or shared phone number, or that already has a login, is skipped and reported
-- instead of guessed.

create or replace function private.ten_digit_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when length(d) = 10 then d
    when length(d) = 11 and left(d, 1) = '0' then right(d, 10)
    when length(d) = 12 and left(d, 2) = '91' then right(d, 10)
    else null
  end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) x
$$;

create or replace function private.default_login_password(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(left(s, 1)) || lower(substr(s, 2)) || '@1234'
  from (select regexp_replace(coalesce(p_name, ''), '\s', '', 'g') as s) x
$$;

revoke all on function private.ten_digit_phone(text), private.default_login_password(text) from public, anon, authenticated;

create or replace function private.provision_distributor_logins()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  d record;
  digits text;
  login_email text;
  login_id uuid;
  created text[] := '{}';
  skipped jsonb := '[]'::jsonb;
  reason text;
begin
  for d in
    select id, name, business_name, phone from public.distributors where active order by name
  loop
    reason := null;
    digits := private.ten_digit_phone(d.phone);
    login_email := case when digits is null then null else digits || '@phone.praypure.local' end;
    if exists (select 1 from public.profiles where distributor_id = d.id) then
      reason := 'already has a login';
    elsif nullif(trim(coalesce(d.phone, '')), '') is null then
      reason := 'no phone number on file';
    elsif digits is null then
      reason := 'phone number is not a 10-digit mobile number';
    elsif (select count(*) from public.distributors x where x.active and private.ten_digit_phone(x.phone) = digits) > 1 then
      reason := 'phone number is shared with another distributor';
    elsif exists (select 1 from auth.users where lower(email) = login_email) then
      reason := 'this phone number already belongs to another login';
    elsif char_length(trim(d.name)) = 0 then
      reason := 'no name on file';
    end if;

    if reason is not null then
      skipped := skipped || jsonb_build_array(jsonb_build_object('name', d.name, 'reason', reason));
      continue;
    end if;

    login_id := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      phone, phone_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', login_id, 'authenticated', 'authenticated',
      login_email, extensions.crypt(private.default_login_password(d.name), extensions.gen_salt('bf')), now(),
      '+91' || digits, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('name', d.name, 'phone', digits),
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), login_id, login_id::text,
      jsonb_build_object('sub', login_id::text, 'email', login_email, 'email_verified', true, 'phone', digits),
      'email', now(), now(), now()
    );
    insert into public.profiles (user_id, role, distributor_id, language, active)
    values (login_id, 'distributor', d.id, 'en', true);
    created := created || d.name;
  end loop;
  return jsonb_build_object('created', to_jsonb(created), 'skipped', skipped);
end
$fn$;

revoke all on function private.provision_distributor_logins() from public, anon, authenticated;

do $provision$
declare result jsonb;
begin
  result := private.provision_distributor_logins();
  raise notice 'Distributor logins: %', result;
end
$provision$;
