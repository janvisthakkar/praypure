create function private.record_gps_checkin(p_latitude numeric, p_longitude numeric, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_employee_id uuid;
  point_employee_id uuid;
begin
  select p.employee_id into actor_employee_id
  from public.profiles p
  where p.user_id = auth.uid() and p.active and p.role = 'salesman';
  if actor_employee_id is null or p_request is null then
    raise exception 'Check-in is available only to an active salesman with a request ID';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 1));
  select g.employee_id into point_employee_id from public.gps_points g where g.id = p_request;
  if found then
    if point_employee_id is distinct from actor_employee_id then
      raise exception 'Invalid check-in request ID';
    end if;
    return p_request;
  end if;

  if not exists (
    select 1 from public.business_settings
    where key = 'gps_checkin_enabled' and value = 'true'::jsonb
  ) then
    raise exception 'GPS check-in is disabled';
  end if;
  if p_latitude is null or p_longitude is null
    or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Invalid check-in coordinates';
  end if;

  insert into public.gps_points(id, employee_id, recorded_at, latitude, longitude)
  values (p_request, actor_employee_id, clock_timestamp(), p_latitude, p_longitude);
  return p_request;
end
$$;

revoke all on function private.record_gps_checkin(numeric, numeric, uuid) from public, anon;
grant execute on function private.record_gps_checkin(numeric, numeric, uuid) to authenticated;

create function public.record_gps_checkin(p_latitude numeric, p_longitude numeric, p_request uuid)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.record_gps_checkin(p_latitude, p_longitude, p_request)
$$;

revoke all on function public.record_gps_checkin(numeric, numeric, uuid) from public, anon;
grant execute on function public.record_gps_checkin(numeric, numeric, uuid) to authenticated;
