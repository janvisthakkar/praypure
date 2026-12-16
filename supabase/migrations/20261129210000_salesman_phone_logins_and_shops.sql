-- Phone logins for the two salesmen. The app asks for mobile number + password;
-- GoTrue still stores a stable synthetic email derived from the digits.

create or replace function private.phone_login_email(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') || '@phone.praypure.local';
$$;

revoke all on function private.phone_login_email(text) from public, anon, authenticated;

do $seed$
declare
  ketan_id uuid := gen_random_uuid();
  indra_id uuid := gen_random_uuid();
  ketan_emp uuid;
  indra_emp uuid;
  ketan_phone text := '8320116281';
  indra_phone text := '9974059326';
  ketan_email text := private.phone_login_email(ketan_phone);
  indra_email text := private.phone_login_email(indra_phone);
begin
  select id into ketan_emp from public.employees where code = 'KET';
  select id into indra_emp from public.employees where code = 'IND';
  if ketan_emp is null or indra_emp is null then
    raise exception 'Salesmen KET and IND must exist before phone logins are created';
  end if;

  if not exists (select 1 from auth.users where lower(email) = ketan_email)
     and not exists (select 1 from public.profiles where employee_id = ketan_emp) then
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      phone, phone_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', ketan_id, 'authenticated', 'authenticated',
      ketan_email, extensions.crypt('Ketanbhai@1234', extensions.gen_salt('bf')), now(),
      '+91' || ketan_phone, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('name', 'Ketan Agnihotri', 'phone', ketan_phone),
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), ketan_id, ketan_id::text,
      jsonb_build_object('sub', ketan_id::text, 'email', ketan_email, 'email_verified', true, 'phone', ketan_phone),
      'email', now(), now(), now()
    );
    insert into public.profiles (user_id, role, employee_id, language, active)
    values (ketan_id, 'salesman', ketan_emp, 'en', true);
  end if;

  if not exists (select 1 from auth.users where lower(email) = indra_email)
     and not exists (select 1 from public.profiles where employee_id = indra_emp) then
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      phone, phone_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', indra_id, 'authenticated', 'authenticated',
      indra_email, extensions.crypt('Indravadan@1234', extensions.gen_salt('bf')), now(),
      '+91' || indra_phone, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('name', 'Indravadan Bhavsar', 'phone', indra_phone),
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), indra_id, indra_id::text,
      jsonb_build_object('sub', indra_id::text, 'email', indra_email, 'email_verified', true, 'phone', indra_phone),
      'email', now(), now(), now()
    );
    insert into public.profiles (user_id, role, employee_id, language, active)
    values (indra_id, 'salesman', indra_emp, 'en', true);
  end if;
end
$seed$;

-- Distinct shops from the archived October sales report (Sale Report sheet).
insert into public.retailers (name, phone, distributor_id, provisional)
select distinct on (lower(trim(raw_values ->> 1)))
  trim(raw_values ->> 1),
  nullif(regexp_replace(coalesce(raw_values ->> 2, ''), '\D', '', 'g'), ''),
  null,
  true
from private.historical_sales_rows
where source_sheet = 'sales'
  and nullif(trim(raw_values ->> 1), '') is not null
  and not exists (
    select 1 from public.retailers r
    where lower(r.name) = lower(trim(raw_values ->> 1))
  )
order by lower(trim(raw_values ->> 1)), source_row;

drop policy if exists retailer_read on public.retailers;
create policy retailer_read on public.retailers
for select to authenticated
using (
  private.is_admin()
  or private.can_distributor(distributor_id)
  or (
    distributor_id is null
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.active and p.role in ('admin', 'salesman')
    )
  )
  or exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.active and p.retailer_id = retailers.id
  )
);

create or replace function public.list_shops(p_query text default null)
returns table (
  id uuid,
  name text,
  phone text,
  address text,
  area text,
  distributor_id uuid,
  provisional boolean,
  distributor_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  needle text := nullif(trim(p_query), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see shops';
  end if;
  return query
  select r.id, r.name, r.phone, r.address, r.area, r.distributor_id, r.provisional,
         coalesce(d.business_name, d.name)
  from public.retailers r
  left join public.distributors d on d.id = r.distributor_id
  where (
    actor.role = 'admin'
    or (actor.role = 'retailer' and r.id = actor.retailer_id)
    or (actor.role = 'distributor' and r.distributor_id = actor.distributor_id)
    or (
      actor.role = 'salesman'
      and (
        r.distributor_id is null
        or exists (
          select 1 from public.sales_assignments a
          where a.employee_id = actor.employee_id
            and a.distributor_id = r.distributor_id
            and a.status = 'active'
        )
      )
    )
  )
  and (
    needle is null
    or r.name ilike '%' || needle || '%'
    or coalesce(r.phone, '') ilike '%' || needle || '%'
    or coalesce(r.area, '') ilike '%' || needle || '%'
  )
  order by r.name nulls last
  limit 80;
end;
$$;

revoke all on function public.list_shops(text) from public, anon;
grant execute on function public.list_shops(text) to authenticated;
