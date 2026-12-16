-- 0.1.21 Phase 0: Admin foundation — password-change tracking, global audit log,
-- tracking/GPS settings RPCs (excluding order_booking_enabled per policy), and
-- admin account & password management RPCs. Strictly additive; 0.1.19/0.1.20 safe.

-- ============================================================
-- 1. Password change enforcement & safe 0.1.19/0.1.20 compat
-- ============================================================
alter table public.profiles
  add column if not exists must_change_password boolean not null default false,
  add column if not exists password_reset_at timestamptz;

create or replace function public.mark_password_changed()
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;
  update public.profiles
  set must_change_password = false,
      password_reset_at = null
  where user_id = auth.uid();
  return true;
end
$fn$;

revoke all on function public.mark_password_changed() from public, anon;
grant execute on function public.mark_password_changed() to authenticated;

create or replace function public.my_password_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  p public.profiles%rowtype;
  u_updated timestamptz;
  must_change boolean := false;
begin
  select * into p from public.profiles where user_id = auth.uid() and active;
  if p.user_id is null then
    return jsonb_build_object('must_change_password', false);
  end if;
  if p.must_change_password then
    select updated_at into u_updated from auth.users where id = auth.uid();
    -- If a user on 0.1.19/0.1.20 already updated their password after password_reset_at,
    -- do not trap them even though older APKs did not call mark_password_changed().
    if p.password_reset_at is null or u_updated is null or u_updated <= p.password_reset_at + interval '2 seconds' then
      must_change := true;
    end if;
  end if;
  return jsonb_build_object(
    'must_change_password', must_change,
    'password_reset_at', p.password_reset_at
  );
end
$fn$;

revoke all on function public.my_password_status() from public, anon;
grant execute on function public.my_password_status() to authenticated;

-- ============================================================
-- 2. Global Append-Only Admin Audit Log
-- ============================================================
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users (id),
  actor_name text not null,
  actor_role text not null,
  domain text not null check (domain in (
    'accounts', 'settings', 'distributors', 'shops', 'geography',
    'orders', 'stock_orders', 'company_stock', 'distributor_stock',
    'team', 'attendance', 'payouts', 'catalog'
  )),
  action text not null,
  entity_type text not null,
  entity_id text,
  summary text not null,
  reason text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_domain_idx on public.admin_audit_logs (domain, created_at desc);
create index if not exists admin_audit_logs_actor_idx on public.admin_audit_logs (actor_user_id, created_at desc);

alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from public, anon, authenticated;
grant select on public.admin_audit_logs to authenticated;

drop policy if exists admin_audit_logs_admin_read on public.admin_audit_logs;
create policy admin_audit_logs_admin_read on public.admin_audit_logs
for select to authenticated using (private.is_admin());

create or replace function private.actor_display_name(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  p public.profiles%rowtype;
  label text;
begin
  select * into p from public.profiles where user_id = p_user;
  if p.employee_id is not null then
    select coalesce(nullif(btrim(display_name), ''), name) into label from public.employees where id = p.employee_id;
  elsif p.distributor_id is not null then
    select coalesce(nullif(btrim(business_name), ''), name) into label from public.distributors where id = p.distributor_id;
  elsif p.retailer_id is not null then
    select name into label from public.retailers where id = p.retailer_id;
  end if;
  if nullif(btrim(coalesce(label, '')), '') is null then
    select coalesce(nullif(btrim(raw_user_meta_data ->> 'name'), ''), email, 'Administrator')
    into label
    from auth.users where id = p_user;
  end if;
  return coalesce(nullif(btrim(label), ''), 'User');
end
$fn$;

revoke all on function private.actor_display_name(uuid) from public, anon, authenticated;

create or replace function private.write_audit_log(
  p_domain text,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_summary text,
  p_reason text default null,
  p_before jsonb default null,
  p_after jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor_role text;
  log_id uuid;
begin
  if auth.uid() is null then
    return null;
  end if;
  select role into actor_role from public.profiles where user_id = auth.uid();
  insert into public.admin_audit_logs (
    actor_user_id, actor_name, actor_role, domain, action, entity_type, entity_id,
    summary, reason, before_data, after_data
  ) values (
    auth.uid(),
    private.actor_display_name(auth.uid()),
    coalesce(actor_role, 'unknown'),
    p_domain,
    p_action,
    p_entity_type,
    p_entity_id,
    left(btrim(coalesce(p_summary, p_action)), 300),
    nullif(left(btrim(coalesce(p_reason, '')), 300), ''),
    p_before,
    p_after
  ) returning id into log_id;
  return log_id;
end
$fn$;

revoke all on function private.write_audit_log(text, text, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.admin_list_audit_logs(
  p_from date default null,
  p_to date default null,
  p_actor uuid default null,
  p_domain text default null,
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 50), 100));
  off integer := greatest(0, coalesce(p_offset, 0));
  needle text := nullif(btrim(coalesce(p_query, '')), '');
  clean_domain text := nullif(lower(btrim(coalesce(p_domain, ''))), '');
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view audit logs';
  end if;

  return jsonb_build_object(
    'actors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', a.actor_user_id,
        'name', a.actor_name
      ) order by a.actor_name)
      from (
        select distinct on (actor_user_id) actor_user_id, actor_name
        from public.admin_audit_logs
        order by actor_user_id, created_at desc
      ) a
    ), '[]'::jsonb),
    'logs', coalesce((
      select jsonb_agg(item order by item ->> 'created_at' desc) from (
        select jsonb_build_object(
          'id', l.id,
          'actor_user_id', l.actor_user_id,
          'actor_name', l.actor_name,
          'actor_role', l.actor_role,
          'domain', l.domain,
          'action', l.action,
          'entity_type', l.entity_type,
          'entity_id', l.entity_id,
          'summary', l.summary,
          'reason', l.reason,
          'before_data', l.before_data,
          'after_data', l.after_data,
          'created_at', l.created_at
        ) as item
        from public.admin_audit_logs l
        where (p_from is null or (timezone('Asia/Kolkata', l.created_at))::date >= p_from)
          and (p_to is null or (timezone('Asia/Kolkata', l.created_at))::date <= p_to)
          and (p_actor is null or l.actor_user_id = p_actor)
          and (clean_domain is null or clean_domain = 'all' or l.domain = clean_domain)
          and (
            needle is null
            or l.summary ilike '%' || needle || '%'
            or coalesce(l.reason, '') ilike '%' || needle || '%'
            or l.actor_name ilike '%' || needle || '%'
            or l.action ilike '%' || needle || '%'
          )
        order by l.created_at desc, l.id desc
        limit lim offset off
      ) q
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_list_audit_logs(date, date, uuid, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_audit_logs(date, date, uuid, text, text, integer, integer) to authenticated;

-- ============================================================
-- 3. Tracking & GPS Settings (STRICTLY excluding order_booking_enabled)
-- ============================================================
create or replace function public.admin_get_tracking_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view tracking settings';
  end if;
  return coalesce((
    select jsonb_object_agg(key, value)
    from public.business_settings
    where key in (
      'gps_checkin_enabled',
      'tracking_enabled',
      'tracking_interval_minutes',
      'tracking_min_distance_m',
      'tracking_heartbeat_minutes',
      'tracking_default_work_start',
      'tracking_default_work_end',
      'tracking_retention_days',
      'tracking_last_purge'
    )
  ), '{}'::jsonb);
end
$fn$;

revoke all on function public.admin_get_tracking_settings() from public, anon;
grant execute on function public.admin_get_tracking_settings() to authenticated;

create or replace function public.admin_update_tracking_setting(
  p_key text,
  p_value jsonb,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  old_val jsonb;
  num_val integer;
  txt_val text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can update tracking settings';
  end if;

  -- Strictly allow-list tracking/GPS keys only. Never mutate order_booking_enabled.
  if p_key not in (
    'gps_checkin_enabled',
    'tracking_enabled',
    'tracking_interval_minutes',
    'tracking_min_distance_m',
    'tracking_heartbeat_minutes',
    'tracking_default_work_start',
    'tracking_default_work_end',
    'tracking_retention_days'
  ) then
    raise exception 'This setting cannot be changed from the app';
  end if;

  if p_key in ('gps_checkin_enabled', 'tracking_enabled') then
    if jsonb_typeof(p_value) <> 'boolean' then
      raise exception 'Expected true or false for %', p_key;
    end if;
  elsif p_key in ('tracking_interval_minutes', 'tracking_min_distance_m', 'tracking_heartbeat_minutes', 'tracking_retention_days') then
    if jsonb_typeof(p_value) <> 'number' then
      raise exception 'Expected a number for %', p_key;
    end if;
    num_val := (p_value #>> '{}')::integer;
    if p_key = 'tracking_interval_minutes' and (num_val < 5 or num_val > 240) then
      raise exception 'Tracking interval must be between 5 and 240 minutes';
    elsif p_key = 'tracking_min_distance_m' and (num_val < 0 or num_val > 5000) then
      raise exception 'Minimum distance must be between 0 and 5000 meters';
    elsif p_key = 'tracking_heartbeat_minutes' and (num_val < 15 or num_val > 720) then
      raise exception 'Heartbeat must be between 15 and 720 minutes';
    elsif p_key = 'tracking_retention_days' and (num_val < 7 or num_val > 3650) then
      raise exception 'Retention must be between 7 and 3650 days';
    end if;
  else
    if jsonb_typeof(p_value) <> 'string' then
      raise exception 'Expected HH:MM time string for %', p_key;
    end if;
    txt_val := p_value #>> '{}';
    if txt_val !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'Enter time as HH:MM (24-hour), e.g. 09:00';
    end if;
  end if;

  select value into old_val from public.business_settings where key = p_key;
  insert into public.business_settings (key, value)
  values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;

  perform private.write_audit_log(
    'settings', 'update_setting', 'business_settings', p_key,
    format('Updated %s from %s to %s', p_key, coalesce(old_val::text, 'unset'), p_value::text),
    p_reason,
    jsonb_build_object('value', old_val),
    jsonb_build_object('value', p_value)
  );

  return public.admin_get_tracking_settings();
end
$fn$;

revoke all on function public.admin_update_tracking_setting(text, jsonb, text) from public, anon;
grant execute on function public.admin_update_tracking_setting(text, jsonb, text) to authenticated;

create or replace function public.admin_run_ping_purge()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  removed integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can run location purge';
  end if;
  removed := coalesce(private.purge_location_pings(), 0);
  perform private.write_audit_log(
    'settings', 'purge_location_pings', 'location_pings', null,
    format('Purged %s expired location pings', removed),
    null, null, jsonb_build_object('deleted', removed)
  );
  return jsonb_build_object('deleted', removed, 'ran_at', now());
end
$fn$;

revoke all on function public.admin_run_ping_purge() from public, anon;
grant execute on function public.admin_run_ping_purge() to authenticated;

-- ============================================================
-- 4. Admin Account & Password Management RPCs
-- ============================================================
create or replace function private.revoke_sessions_for_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if to_regclass('auth.refresh_tokens') is not null then
    execute 'delete from auth.refresh_tokens where user_id = $1::text' using p_user_id;
  end if;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using p_user_id;
  end if;
end
$fn$;

revoke all on function private.revoke_sessions_for_user(uuid) from public, anon, authenticated;

create or replace function public.admin_list_accounts(
  p_role text default null,
  p_query text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  clean_role text := nullif(lower(btrim(coalesce(p_role, ''))), '');
  needle text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can view accounts';
  end if;

  return coalesce((
    select jsonb_agg(item order by item ->> 'role', lower(item ->> 'name')) from (
      select jsonb_build_object(
        'user_id', p.user_id,
        'role', p.role,
        'active', p.active,
        'is_self', (p.user_id = auth.uid()),
        'name', coalesce(
          nullif(btrim(e.display_name), ''),
          e.name,
          nullif(btrim(d.business_name), ''),
          d.name,
          r.name,
          nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
          u.email,
          'User'
        ),
        'phone', coalesce(e.phone, d.phone, r.phone),
        'login_email', u.email,
        'last_sign_in_at', u.last_sign_in_at,
        'must_change_password', (
          p.must_change_password
          and (p.password_reset_at is null or u.updated_at is null or u.updated_at <= p.password_reset_at + interval '2 seconds')
        ),
        'starter_password', (
          p.role = 'distributor'
          and d.id is not null
          and u.encrypted_password is not null
          and extensions.crypt(
            initcap(split_part(regexp_replace(btrim(d.name), '[^a-zA-Z ]', '', 'g'), ' ', 1)) || '@1234',
            u.encrypted_password
          ) = u.encrypted_password
        ),
        'employee_id', p.employee_id,
        'distributor_id', p.distributor_id,
        'retailer_id', p.retailer_id
      ) as item
      from public.profiles p
      join auth.users u on u.id = p.user_id
      left join public.employees e on e.id = p.employee_id
      left join public.distributors d on d.id = p.distributor_id
      left join public.retailers r on r.id = p.retailer_id
      where (clean_role is null or clean_role = 'all' or p.role = clean_role)
        and (
          needle is null
          or coalesce(e.name, d.name, d.business_name, r.name, u.email, '') ilike '%' || needle || '%'
          or coalesce(e.phone, d.phone, r.phone, '') ilike '%' || needle || '%'
          or coalesce(u.email, '') ilike '%' || needle || '%'
        )
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_list_accounts(text, text) from public, anon;
grant execute on function public.admin_list_accounts(text, text) to authenticated;

create or replace function public.admin_create_admin(
  p_request uuid,
  p_name text,
  p_email text,
  p_password text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_email text := lower(btrim(coalesce(p_email, '')));
  login_id uuid;
begin
  if not private.is_admin() or p_request is null then
    raise exception 'Only an active administrator can add another administrator';
  end if;
  if clean_name is null or char_length(clean_name) > 120 then
    raise exception 'Enter a valid name';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 41));
  select id into login_id from auth.users where lower(email) = clean_email;
  if found then
    if exists (select 1 from public.profiles where user_id = login_id and role = 'admin') then
      return login_id;
    end if;
    raise exception 'This email or phone login already belongs to another account';
  end if;

  login_id := private.create_login(clean_email, p_password, clean_name);
  insert into public.profiles (user_id, role, active, must_change_password, password_reset_at)
  values (login_id, 'admin', true, true, now());

  perform private.write_audit_log(
    'accounts', 'create_admin', 'profiles', login_id::text,
    format('Created admin account for %s (%s)', clean_name, clean_email),
    null, null, jsonb_build_object('name', clean_name, 'email', clean_email, 'role', 'admin')
  );
  return login_id;
end
$fn$;

revoke all on function public.admin_create_admin(uuid, text, text, text) from public, anon;
grant execute on function public.admin_create_admin(uuid, text, text, text) to authenticated;

create or replace function public.admin_reset_user_password(
  p_user_id uuid,
  p_password text,
  p_require_change boolean default true,
  p_revoke_sessions boolean default true,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  target public.profiles%rowtype;
  target_name text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can reset passwords';
  end if;
  if p_user_id is null or char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then
    raise exception 'Password must be 8 to 72 characters';
  end if;
  select * into target from public.profiles where user_id = p_user_id;
  if not found then
    raise exception 'Account not found';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Use Change my password to update your own password';
  end if;

  target_name := private.actor_display_name(p_user_id);

  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
      updated_at = now()
  where id = p_user_id;

  update public.profiles
  set must_change_password = coalesce(p_require_change, true),
      password_reset_at = case when coalesce(p_require_change, true) then now() else null end
  where user_id = p_user_id;

  if coalesce(p_revoke_sessions, true) then
    perform private.revoke_sessions_for_user(p_user_id);
  end if;

  -- Never write the password value to audit logs.
  perform private.write_audit_log(
    'accounts', 'reset_password', 'profiles', p_user_id::text,
    format('Reset password for %s (%s)', target_name, target.role),
    p_reason,
    null,
    jsonb_build_object('require_change', coalesce(p_require_change, true), 'sessions_revoked', coalesce(p_revoke_sessions, true))
  );

  return jsonb_build_object('user_id', p_user_id, 'name', target_name, 'role', target.role, 'reset', true);
end
$fn$;

revoke all on function public.admin_reset_user_password(uuid, text, boolean, boolean, text) from public, anon;
grant execute on function public.admin_reset_user_password(uuid, text, boolean, boolean, text) to authenticated;

create or replace function public.admin_revoke_user_sessions(
  p_user_id uuid,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  target public.profiles%rowtype;
  target_name text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can sign out another user';
  end if;
  select * into target from public.profiles where user_id = p_user_id;
  if not found then
    raise exception 'Account not found';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Use Sign out to sign out of this phone';
  end if;

  target_name := private.actor_display_name(p_user_id);
  perform private.revoke_sessions_for_user(p_user_id);

  perform private.write_audit_log(
    'accounts', 'revoke_sessions', 'profiles', p_user_id::text,
    format('Signed out all active devices for %s (%s)', target_name, target.role),
    p_reason
  );
  return true;
end
$fn$;

revoke all on function public.admin_revoke_user_sessions(uuid, text) from public, anon;
grant execute on function public.admin_revoke_user_sessions(uuid, text) to authenticated;

create or replace function public.admin_set_account_active(
  p_user_id uuid,
  p_active boolean,
  p_reason text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  target public.profiles%rowtype;
  active_admins integer;
  target_name text;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can change account status';
  end if;
  select * into target from public.profiles where user_id = p_user_id;
  if not found then
    raise exception 'Account not found';
  end if;
  if p_user_id = auth.uid() and not p_active then
    raise exception 'You cannot deactivate your own admin account';
  end if;
  if target.role = 'admin' and not p_active then
    select count(*) into active_admins from public.profiles where role = 'admin' and active and user_id <> p_user_id;
    if active_admins < 1 then
      raise exception 'Cannot deactivate the last active administrator';
    end if;
  end if;

  target_name := private.actor_display_name(p_user_id);
  update public.profiles set active = p_active where user_id = p_user_id;
  if not p_active then
    perform private.revoke_sessions_for_user(p_user_id);
  end if;

  perform private.write_audit_log(
    'accounts', case when p_active then 'activate_account' else 'deactivate_account' end,
    'profiles', p_user_id::text,
    format('%s %s (%s)', case when p_active then 'Activated' else 'Deactivated' end, target_name, target.role),
    p_reason,
    jsonb_build_object('active', target.active),
    jsonb_build_object('active', p_active)
  );
  return p_active;
end
$fn$;

revoke all on function public.admin_set_account_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_account_active(uuid, boolean, text) to authenticated;

create or replace function private.update_login_phone_email(p_user_id uuid, p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  new_email text;
begin
  if char_length(digits) = 12 and left(digits, 2) = '91' then
    digits := right(digits, 10);
  elsif char_length(digits) = 11 and left(digits, 1) = '0' then
    digits := right(digits, 10);
  end if;
  if digits !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number';
  end if;
  new_email := digits || '@phone.praypure.local';
  if exists (select 1 from auth.users where lower(email) = new_email and id <> p_user_id) then
    raise exception 'This mobile number is already used by another login';
  end if;
  update auth.users
  set email = new_email,
      updated_at = now()
  where id = p_user_id;
  update auth.identities
  set identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', new_email),
      updated_at = now()
  where user_id = p_user_id and provider = 'email';
  return new_email;
end
$fn$;

revoke all on function private.update_login_phone_email(uuid, text) from public, anon, authenticated;
