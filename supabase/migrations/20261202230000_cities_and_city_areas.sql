-- 0.1.14: data-driven cities, so the Shops page can filter City -> Area.
-- Existing areas and shops are backfilled to the first city (Ahmedabad). Old app builds keep working:
-- list_shops, save_shop, register_retailer and pin_shop are untouched.

create table if not exists public.cities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists cities_name_key on public.cities (lower(btrim(name)));

insert into public.cities (name, sort_order) values ('Ahmedabad', 0)
on conflict (lower(btrim(name))) do nothing;

create table if not exists public.city_areas (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index if not exists city_areas_name_key on public.city_areas (city_id, lower(btrim(name)));

alter table public.areas add column if not exists city_id uuid references public.cities (id);
alter table public.retailers add column if not exists city_id uuid references public.cities (id);

update public.areas
set city_id = (select c.id from public.cities c order by c.sort_order, c.created_at limit 1)
where city_id is null;
update public.retailers
set city_id = (select c.id from public.cities c order by c.sort_order, c.created_at limit 1)
where city_id is null;

create index if not exists retailers_city_idx on public.retailers (city_id);
create index if not exists areas_city_idx on public.areas (city_id);

-- New shops from any app build land in the first active city until the app sets another one.
create or replace function private.default_retailer_city()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.city_id is null then
    select c.id into new.city_id from public.cities c where c.active order by c.sort_order, c.created_at limit 1;
  end if;
  return new;
end
$fn$;

revoke all on function private.default_retailer_city() from public, anon, authenticated;

drop trigger if exists retailers_default_city on public.retailers;
create trigger retailers_default_city before insert on public.retailers
for each row execute function private.default_retailer_city();

alter table public.cities enable row level security;
alter table public.city_areas enable row level security;
revoke all on public.cities, public.city_areas from public, anon, authenticated;
grant select on public.cities, public.city_areas to authenticated;

drop policy if exists city_read on public.cities;
create policy city_read on public.cities for select to authenticated using (auth.uid() is not null);
drop policy if exists city_area_read on public.city_areas;
create policy city_area_read on public.city_areas for select to authenticated using (auth.uid() is not null);

create or replace function public.list_cities()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not exists (select 1 from public.profiles where user_id = auth.uid() and active) then
    raise exception 'Sign in to see cities';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'name', btrim(c.name)) order by c.sort_order, lower(c.name))
    from public.cities c
    where c.active
  ), '[]'::jsonb);
end
$fn$;

create or replace function public.list_city_areas(p_city uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not exists (select 1 from public.profiles where user_id = auth.uid() and active) then
    raise exception 'Sign in to see areas';
  end if;
  return coalesce((
    select jsonb_agg(d.area order by lower(d.area))
    from (
      select distinct on (lower(s.area)) s.area
      from (
        select btrim(a.name) as area from public.areas a where a.city_id = p_city
        union all
        select btrim(ca.name) from public.city_areas ca where ca.city_id = p_city
        union all
        select btrim(r.area) from public.retailers r where r.city_id = p_city and btrim(coalesce(r.area, '')) <> ''
      ) s
      where s.area <> ''
      order by lower(s.area), s.area
    ) d
  ), '[]'::jsonb);
end
$fn$;

create or replace function public.list_shops_in_city(p_query text, p_city uuid, p_area text)
returns table (
  id uuid, name text, phone text, address text, area text, distributor_id uuid,
  provisional boolean, distributor_name text, city_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  needle text := nullif(trim(p_query), '');
  area_name text := nullif(trim(p_area), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see shops';
  end if;
  return query
  select r.id, r.name, r.phone, r.address, r.area, r.distributor_id, r.provisional,
         coalesce(d.business_name, d.name), r.city_id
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
  and (p_city is null or r.city_id = p_city)
  and (
    area_name is null
    or lower(btrim(coalesce(r.area, ''))) = lower(area_name)
  )
  and (
    needle is null
    or r.name ilike '%' || needle || '%'
    or coalesce(r.phone, '') ilike '%' || needle || '%'
    or coalesce(r.area, '') ilike '%' || needle || '%'
  )
  order by r.name nulls last
  limit 80;
end
$fn$;

-- A salesman or distributor can set the city of a shop they just created (within a day); an admin can always.
create or replace function public.set_shop_city(p_retailer uuid, p_city uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  made timestamptz;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or p_retailer is null or p_city is null then
    raise exception 'Not permitted';
  end if;
  if not exists (select 1 from public.cities where id = p_city and active) then
    raise exception 'Choose a city from the list';
  end if;
  if not private.shop_visible(p_retailer, actor) then
    raise exception 'Shop not found';
  end if;
  select r.created_at into made from public.retailers r where r.id = p_retailer;
  if actor.role <> 'admin' and made < now() - interval '1 day' then
    raise exception 'Only an administrator can change the city of an older shop';
  end if;
  update public.retailers set city_id = p_city where id = p_retailer;
  return p_retailer;
end
$fn$;

create or replace function public.add_city(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean text := nullif(btrim(coalesce(p_name, '')), '');
  made uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can add a city';
  end if;
  if clean is null or char_length(clean) > 80 then
    raise exception 'Enter a city name';
  end if;
  select id into made from public.cities where lower(btrim(name)) = lower(clean);
  if found then
    update public.cities set active = true where id = made;
    return made;
  end if;
  insert into public.cities (name, sort_order)
  values (clean, coalesce((select max(sort_order) + 1 from public.cities), 0))
  returning id into made;
  return made;
end
$fn$;

create or replace function public.add_city_area(p_city uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  clean text := nullif(btrim(coalesce(p_name, '')), '');
  made uuid;
begin
  if not private.is_admin() then
    raise exception 'Only an administrator can add an area';
  end if;
  if clean is null or char_length(clean) > 80 or not exists (select 1 from public.cities where id = p_city) then
    raise exception 'Choose a city and enter an area name';
  end if;
  select id into made from public.city_areas where city_id = p_city and lower(btrim(name)) = lower(clean);
  if found then
    return made;
  end if;
  insert into public.city_areas (city_id, name) values (p_city, clean) returning id into made;
  return made;
end
$fn$;

revoke all on function public.list_cities() from public, anon;
revoke all on function public.list_city_areas(uuid) from public, anon;
revoke all on function public.list_shops_in_city(text, uuid, text) from public, anon;
revoke all on function public.set_shop_city(uuid, uuid) from public, anon;
revoke all on function public.add_city(text) from public, anon;
revoke all on function public.add_city_area(uuid, text) from public, anon;
grant execute on function public.list_cities() to authenticated;
grant execute on function public.list_city_areas(uuid) to authenticated;
grant execute on function public.list_shops_in_city(text, uuid, text) to authenticated;
grant execute on function public.set_shop_city(uuid, uuid) to authenticated;
grant execute on function public.add_city(text) to authenticated;
grant execute on function public.add_city_area(uuid, text) to authenticated;

notify pgrst, 'reload schema';
