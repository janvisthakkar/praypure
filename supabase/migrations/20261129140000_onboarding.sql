-- Onboarding creates the business record and, when an email and temporary password
-- are supplied, a confirmed email login linked to the correct role.

alter table public.distributors add column request_key uuid unique;
alter table public.employees add column request_key uuid unique;
alter table public.retailers add column request_key uuid unique;

create function private.create_login(p_email text, p_password text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  login_id uuid := gen_random_uuid();
  clean_email text := lower(trim(p_email));
begin
  if clean_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or char_length(p_password) < 8 or char_length(p_password) > 72 then
    raise exception 'Enter a valid email and a password of 8 to 72 characters';
  end if;
  if exists (select 1 from auth.users where lower(email) = clean_email) then
    raise exception 'This email already has a login';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000',
    login_id,
    'authenticated',
    'authenticated',
    clean_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('name', p_name),
    now(),
    now(),
    '',
    '',
    '',
    ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(),
    login_id,
    login_id::text,
    jsonb_build_object('sub', login_id::text, 'email', clean_email, 'email_verified', true),
    'email',
    now(),
    now(),
    now()
  );
  return login_id;
end
$$;

revoke all on function private.create_login(text, text, text) from public, anon, authenticated;

create function private.party_code(p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  stem text := upper(substr(regexp_replace(coalesce(p_name, ''), '[^[:alnum:]]', '', 'g'), 1, 8));
begin
  if stem = '' then stem := 'PARTY'; end if;
  return stem || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
end
$$;

revoke all on function private.party_code(text) from public, anon, authenticated;

create function private.register_distributor(
  p_request uuid,
  p_name text,
  p_business text,
  p_phone text,
  p_address text,
  p_territory text,
  p_email text,
  p_password text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing uuid;
  created uuid;
  login_id uuid;
  clean_name text := nullif(trim(p_name), '');
begin
  if not private.is_admin() or p_request is null then
    raise exception 'Only an active administrator can add a distributor';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 3));
  select id into existing from public.distributors where request_key = p_request;
  if found then return existing; end if;
  if clean_name is null or char_length(clean_name) > 160
    or char_length(coalesce(p_business, '')) > 160
    or char_length(coalesce(p_phone, '')) > 40
    or char_length(coalesce(p_address, '')) > 500
    or char_length(coalesce(p_territory, '')) > 80 then
    raise exception 'Check the distributor name and contact details';
  end if;

  login_id := private.create_login(p_email, p_password, clean_name);
  insert into public.distributors (
    code, name, business_name, phone, address, territory, start_date, active, request_key
  ) values (
    private.party_code(clean_name), clean_name, nullif(trim(p_business), ''), nullif(trim(p_phone), ''),
    nullif(trim(p_address), ''), nullif(trim(p_territory), ''),
    (timezone('Asia/Kolkata', now()))::date, true, p_request
  ) returning id into created;
  insert into public.profiles (user_id, role, distributor_id, language, active)
  values (login_id, 'distributor', created, 'en', true);
  return created;
end
$$;

revoke all on function private.register_distributor(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function private.register_distributor(uuid, text, text, text, text, text, text, text) to authenticated;

create function public.register_distributor(
  p_request uuid, p_name text, p_business text, p_phone text, p_address text, p_territory text, p_email text, p_password text
) returns uuid language sql security invoker set search_path = '' as $$
  select private.register_distributor(p_request, p_name, p_business, p_phone, p_address, p_territory, p_email, p_password)
$$;
revoke all on function public.register_distributor(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.register_distributor(uuid, text, text, text, text, text, text, text) to authenticated;

create function private.register_salesman(
  p_request uuid, p_name text, p_phone text, p_distributor uuid, p_email text, p_password text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing uuid;
  created uuid;
  login_id uuid;
  clean_name text := nullif(trim(p_name), '');
begin
  if not private.is_admin() or p_request is null then
    raise exception 'Only an active administrator can add a salesman';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 4));
  select id into existing from public.employees where request_key = p_request;
  if found then return existing; end if;
  if clean_name is null or char_length(clean_name) > 160 or char_length(coalesce(p_phone, '')) > 40 then
    raise exception 'Check the salesman name and phone';
  end if;
  if not exists (select 1 from public.distributors where id = p_distributor and active) then
    raise exception 'Choose an active distributor';
  end if;

  login_id := private.create_login(p_email, p_password, clean_name);
  insert into public.employees (
    code, name, phone, joining_date, monthly_salary, daily_allowance, allowance_basis, request_key
  ) values (
    private.party_code(clean_name), clean_name, nullif(trim(p_phone), ''),
    (timezone('Asia/Kolkata', now()))::date, 0, 0, 'market', p_request
  ) returning id into created;
  insert into public.sales_assignments (employee_id, distributor_id, status)
  values (created, p_distributor, 'active');
  insert into public.profiles (user_id, role, employee_id, language, active)
  values (login_id, 'salesman', created, 'en', true);
  return created;
end
$$;

revoke all on function private.register_salesman(uuid, text, text, uuid, text, text) from public, anon;
grant execute on function private.register_salesman(uuid, text, text, uuid, text, text) to authenticated;

create function public.register_salesman(
  p_request uuid, p_name text, p_phone text, p_distributor uuid, p_email text, p_password text
) returns uuid language sql security invoker set search_path = '' as $$
  select private.register_salesman(p_request, p_name, p_phone, p_distributor, p_email, p_password)
$$;
revoke all on function public.register_salesman(uuid, text, text, uuid, text, text) from public, anon;
grant execute on function public.register_salesman(uuid, text, text, uuid, text, text) to authenticated;

create function private.register_retailer(
  p_request uuid, p_distributor uuid, p_name text, p_phone text, p_area text, p_address text, p_email text, p_password text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  existing uuid;
  created uuid;
  login_id uuid;
  clean_name text := nullif(trim(p_name), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  clean_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if not found or p_request is null or not private.can_distributor(p_distributor) then
    raise exception 'You cannot add a shop for this distributor';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 5));
  select id into existing from public.retailers where request_key = p_request;
  if found then return existing; end if;
  if clean_name is null or char_length(clean_name) > 160
    or char_length(coalesce(clean_phone, '')) > 40
    or char_length(coalesce(p_area, '')) > 80
    or char_length(coalesce(p_address, '')) > 500 then
    raise exception 'Enter the shop name and check the contact details';
  end if;
  if not exists (select 1 from public.distributors where id = p_distributor and active) then
    raise exception 'Choose an active distributor';
  end if;
  if clean_phone is not null and exists (
    select 1 from public.retailers
    where distributor_id = p_distributor
      and regexp_replace(coalesce(phone, ''), '[[:space:]]', '', 'g') = clean_phone
  ) then
    raise exception 'A shop with this phone is already registered for this distributor';
  end if;

  if clean_email is not null then
    login_id := private.create_login(clean_email, p_password, clean_name);
  elsif nullif(trim(coalesce(p_password, '')), '') is not null then
    raise exception 'Enter an email to create a shop login';
  end if;

  insert into public.retailers (name, phone, address, area, distributor_id, provisional, request_key)
  values (
    clean_name, clean_phone, nullif(trim(p_address), ''), nullif(trim(p_area), ''), p_distributor,
    actor.role <> 'admin', p_request
  ) returning id into created;
  if login_id is not null then
    insert into public.profiles (user_id, role, retailer_id, language, active)
    values (login_id, 'retailer', created, 'en', true);
  end if;
  return created;
end
$$;

revoke all on function private.register_retailer(uuid, uuid, text, text, text, text, text, text) from public, anon;
grant execute on function private.register_retailer(uuid, uuid, text, text, text, text, text, text) to authenticated;

create function public.register_retailer(
  p_request uuid, p_distributor uuid, p_name text, p_phone text, p_area text, p_address text, p_email text, p_password text
) returns uuid language sql security invoker set search_path = '' as $$
  select private.register_retailer(p_request, p_distributor, p_name, p_phone, p_area, p_address, p_email, p_password)
$$;
revoke all on function public.register_retailer(uuid, uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.register_retailer(uuid, uuid, text, text, text, text, text, text) to authenticated;
