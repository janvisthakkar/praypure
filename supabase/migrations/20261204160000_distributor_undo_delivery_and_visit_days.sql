-- 0.1.20 distributor & admin stock order fixes:
-- 1. Undo delivery ('reverse') for distributors (and admins): idempotent, optional reason, restores stock via 'delivery_reversed'.
-- 2. Reopen declined/cancelled retail orders ('reopen') back to Placed ('pending'): idempotent, optional reason.
-- 3. Multi-distributor same-day tracking (daily_distributor_log) & shop creator tracking (retailers.created_by).
-- 4. Fix distributor_salesman_visit_days: strictly per-distributor work (orders, shop visits, new shops, daily distributor selection);
--    removes salesman-wide attendance union that leaked other distributors' days.
-- 5. Full stock order lifecycle: order_number (SO-0001...), statuses (submitted -> received -> fulfilled | cancelled),
--    stock_order_history, distributor atomic edit/cancel before fulfilled with Edited flag, and admin inbox + receive/fulfil/undo_fulfil RPCs.

-- ============================================================
-- 1 & 2. Order lifecycle: Undo delivery & Reopen
-- ============================================================
alter table public.order_status_history
  drop constraint if exists order_status_history_event_check;

alter table public.order_status_history
  add constraint order_status_history_event_check
  check (event in (
    'placed', 'accepted', 'declined', 'cancelled',
    'delivered', 'edited', 'delivery_reversed', 'adjusted', 'reopened'
  ));

create or replace function private.change_order_status(
  p_order uuid,
  p_action text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  u public.profiles%rowtype;
  o public.orders%rowtype;
  is_admin boolean;
  is_dist boolean;
  is_creator boolean;
  reason text;
  target text;
  evt text;
  n integer;
  line record;
begin
  select * into u from public.profiles where user_id = auth.uid() and active;
  if not found then
    raise exception 'Sign in required';
  end if;
  if p_action is null or p_action not in ('accept', 'decline', 'cancel', 'deliver', 'reverse', 'reopen') then
    raise exception 'Unknown action';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found';
  end if;
  is_admin := u.role = 'admin';
  is_dist := u.role = 'distributor' and o.distributor_id is not null and u.distributor_id = o.distributor_id;
  is_creator := o.created_by = auth.uid()
    or (u.role = 'salesman' and o.employee_id is not null and o.employee_id = u.employee_id);
  if not (is_admin or is_dist or is_creator) then
    raise exception 'Order not found';
  end if;
  reason := nullif(trim(coalesce(p_reason, '')), '');
  if reason is not null and char_length(reason) > 280 then
    raise exception 'The reason is too long';
  end if;

  if p_action = 'accept' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can accept an order'; end if;
    if o.status = 'approved' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status <> 'pending' then raise exception 'Only a placed order can be accepted'; end if;
    target := 'approved'; evt := 'accepted';
  elsif p_action = 'decline' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can decline an order'; end if;
    if o.status = 'declined' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status <> 'pending' then raise exception 'Only a placed order can be declined. Cancel an accepted order instead'; end if;
    if reason is null then raise exception 'Give a reason for declining this order'; end if;
    target := 'declined'; evt := 'declined';
  elsif p_action = 'cancel' then
    if o.status = 'cancelled' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status = 'delivered' then raise exception 'A delivered order cannot be cancelled'; end if;
    if o.status not in ('pending', 'approved', 'declined') then raise exception 'This order cannot be cancelled'; end if;
    target := 'cancelled'; evt := 'cancelled';
  elsif p_action = 'deliver' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor can mark an order delivered'; end if;
    if o.status = 'delivered' then return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false); end if;
    if o.status not in ('pending', 'approved') then raise exception 'Only a placed or accepted order can be delivered'; end if;
    if o.distributor_id is null then raise exception 'This order has no distributor'; end if;
    target := 'delivered'; evt := 'delivered';
  elsif p_action = 'reverse' then
    if not (is_admin or is_dist) then raise exception 'Only the distributor or an administrator can undo a delivery'; end if;
    if o.status = 'approved' and o.delivery_count > 0 then
      return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false);
    end if;
    if o.status <> 'delivered' then raise exception 'Only a delivered order can be undone'; end if;
    target := 'approved'; evt := 'delivery_reversed';
  else
    if not (is_admin or is_dist) then raise exception 'Only the distributor or an administrator can reopen an order'; end if;
    if o.status = 'pending' then
      return jsonb_build_object('id', o.id, 'status', o.status, 'changed', false);
    end if;
    if o.status not in ('declined', 'cancelled') then raise exception 'Only a declined or cancelled order can be reopened'; end if;
    target := 'pending'; evt := 'reopened';
  end if;

  if p_action = 'deliver' then
    n := o.delivery_count + 1;
    for line in select id, product_id, quantity from public.order_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, order_id, created_by)
      values (o.distributor_id, line.product_id, -line.quantity, 'delivered',
              format('order:%s:line:%s:out:%s', o.id, line.id, n), o.id, auth.uid())
      on conflict (source_key) do nothing;
    end loop;
    for line in select id, collection_name, quantity from public.order_mix_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, collection_name, delta, reason, source_key, order_id, created_by)
      values (o.distributor_id, line.collection_name, -line.quantity, 'delivered',
              format('order:%s:mix:%s:out:%s', o.id, line.id, n), o.id, auth.uid())
      on conflict (source_key) do nothing;
    end loop;
    update public.order_lines set delivered_quantity = quantity where order_id = o.id;
    update public.orders set status = target, delivery_count = n, delivered_at = now() where id = o.id;
  elsif p_action = 'reverse' then
    n := o.delivery_count;
    for line in select id, product_id, quantity from public.order_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, order_id, created_by, note)
      values (o.distributor_id, line.product_id, line.quantity, 'delivery_reversed',
              format('order:%s:line:%s:back:%s', o.id, line.id, n), o.id, auth.uid(), reason)
      on conflict (source_key) do nothing;
    end loop;
    for line in select id, collection_name, quantity from public.order_mix_lines where order_id = o.id loop
      insert into public.stock_movements (distributor_id, collection_name, delta, reason, source_key, order_id, created_by, note)
      values (o.distributor_id, line.collection_name, line.quantity, 'delivery_reversed',
              format('order:%s:mix:%s:back:%s', o.id, line.id, n), o.id, auth.uid(), reason)
      on conflict (source_key) do nothing;
    end loop;
    update public.order_lines set delivered_quantity = 0 where order_id = o.id;
    update public.orders set status = target, delivered_at = null where id = o.id;
  else
    update public.orders set status = target where id = o.id;
  end if;

  perform private.stamp_order(o.id, evt, o.status, target, reason);
  return jsonb_build_object('id', o.id, 'status', target, 'changed', true);
end
$fn$;

-- ============================================================
-- 3 & 4. Salesman visit days (strictly per-distributor, no attendance leak)
-- ============================================================
create table if not exists public.daily_distributor_log (
  employee_id uuid not null references public.employees (id) on delete cascade,
  day date not null,
  distributor_id uuid not null references public.distributors (id) on delete cascade,
  selected_at timestamptz not null default now(),
  primary key (employee_id, day, distributor_id)
);

create index if not exists daily_distributor_log_dist_day_idx
  on public.daily_distributor_log (distributor_id, day desc);

alter table public.daily_distributor_log enable row level security;

drop policy if exists daily_distributor_log_select on public.daily_distributor_log;
create policy daily_distributor_log_select on public.daily_distributor_log
for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.active
      and (
        p.role = 'admin'
        or (p.role = 'salesman' and p.employee_id = daily_distributor_log.employee_id)
        or (p.role = 'distributor' and p.distributor_id = daily_distributor_log.distributor_id)
      )
  )
);

insert into public.daily_distributor_log (employee_id, day, distributor_id)
select employee_id, day, distributor_id
from public.daily_distributor
on conflict (employee_id, day, distributor_id) do nothing;

create or replace function public.set_today_distributor(p_distributor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  today date := (timezone('Asia/Kolkata', now()))::date;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'salesman' or actor.employee_id is null or p_distributor is null then
    raise exception 'Not permitted';
  end if;
  if not exists (
    select 1 from public.sales_assignments
    where employee_id = actor.employee_id and distributor_id = p_distributor and status = 'active'
  ) then
    raise exception 'Distributor not assigned';
  end if;
  if not exists (select 1 from public.distributors where id = p_distributor and active) then
    raise exception 'Distributor unavailable';
  end if;
  insert into public.daily_distributor (employee_id, day, distributor_id)
  values (actor.employee_id, today, p_distributor)
  on conflict (employee_id, day) do update set distributor_id = excluded.distributor_id;
  insert into public.daily_distributor_log (employee_id, day, distributor_id, selected_at)
  values (actor.employee_id, today, p_distributor, now())
  on conflict (employee_id, day, distributor_id) do update set selected_at = now();
  return p_distributor;
end
$fn$;

revoke all on function public.set_today_distributor(uuid) from public, anon;
grant execute on function public.set_today_distributor(uuid) to authenticated;

alter table public.retailers
  add column if not exists created_by uuid references auth.users (id);

create index if not exists retailers_dist_created_idx
  on public.retailers (distributor_id, created_at desc);

create or replace function public.save_shop(
  p_request uuid,
  p_name text,
  p_phone text,
  p_area text,
  p_address text,
  p_distributor uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  existing uuid;
  created uuid;
  clean_name text := nullif(trim(coalesce(p_name, '')), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[[:space:]]', '', 'g'), '');
  supply uuid := p_distributor;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or p_request is null then
    raise exception 'Sign in to save a shop';
  end if;
  if actor.role = 'distributor' then
    supply := actor.distributor_id;
  elsif actor.role not in ('admin', 'salesman') then
    raise exception 'Not permitted';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 5));
  select id into existing from public.retailers where request_key = p_request;
  if found then
    return existing;
  end if;
  if clean_name is null or char_length(clean_name) > 160
    or char_length(coalesce(clean_phone, '')) > 40
    or char_length(coalesce(p_area, '')) > 80
    or char_length(coalesce(p_address, '')) > 500 then
    raise exception 'Enter the shop name and check the contact details';
  end if;
  if supply is not null then
    if not private.can_distributor(supply) then
      raise exception 'You cannot add a shop for this distributor';
    end if;
    if not exists (select 1 from public.distributors where id = supply and active) then
      raise exception 'Choose an active distributor';
    end if;
    if clean_phone is not null and exists (
      select 1 from public.retailers
      where distributor_id = supply
        and regexp_replace(coalesce(phone, ''), '[[:space:]]', '', 'g') = clean_phone
    ) then
      raise exception 'A shop with this phone is already registered for this distributor';
    end if;
  end if;
  insert into public.retailers (name, phone, address, area, distributor_id, provisional, request_key, created_by)
  values (
    clean_name, clean_phone, nullif(trim(p_address), ''), nullif(trim(p_area), ''), supply,
    actor.role <> 'admin', p_request, auth.uid()
  ) returning id into created;
  return created;
end
$fn$;

revoke all on function public.save_shop(uuid, text, text, text, text, uuid) from public, anon;
grant execute on function public.save_shop(uuid, text, text, text, text, uuid) to authenticated;

create or replace function public.distributor_salesman_visit_days(
  p_month text default null,
  p_distributor uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  ist_today date := (timezone('Asia/Kolkata', now()))::date;
  target_month text;
  month_start date;
  month_end date;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Only distributors or administrators can read salesman visit days.';
  end if;
  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then
    raise exception 'Distributor account is required.';
  end if;

  if p_month is not null and p_month ~ '^\d{4}-\d{2}$' then
    target_month := p_month;
  elsif p_month is not null and p_month ~ '^\d{4}-\d{2}-\d{2}$' then
    target_month := substr(p_month, 1, 7);
  else
    target_month := to_char(ist_today, 'YYYY-MM');
  end if;
  month_start := to_date(target_month || '-01', 'YYYY-MM-DD');
  month_end := (month_start + interval '1 month - 1 day')::date;

  return jsonb_build_object(
    'month', target_month,
    'days', coalesce((
      with own_orders as (
        select
          (timezone('Asia/Kolkata', o.created_at))::date as d,
          o.employee_id,
          count(*)::int as orders_count
        from public.orders o
        where o.distributor_id = dist_id
          and o.employee_id is not null
          and o.status not in ('cancelled', 'declined')
          and (timezone('Asia/Kolkata', o.created_at))::date between month_start and month_end
        group by 1, 2
      ),
      own_visits as (
        select
          (timezone('Asia/Kolkata', v.created_at))::date as d,
          v.employee_id,
          count(*)::int as visits_count
        from public.shop_visits v
        join public.retailers r on r.id = v.retailer_id
        where r.distributor_id = dist_id
          and v.employee_id is not null
          and (timezone('Asia/Kolkata', v.created_at))::date between month_start and month_end
        group by 1, 2
      ),
      own_new_shops as (
        select
          (timezone('Asia/Kolkata', r.created_at))::date as d,
          p.employee_id,
          count(*)::int as new_shops_count
        from public.retailers r
        join public.profiles p on p.user_id = r.created_by and p.employee_id is not null
        where r.distributor_id = dist_id
          and (timezone('Asia/Kolkata', r.created_at))::date between month_start and month_end
        group by 1, 2
      ),
      own_selected as (
        select day as d, employee_id
        from public.daily_distributor_log
        where distributor_id = dist_id
          and day between month_start and month_end
        union
        select day as d, employee_id
        from public.daily_distributor
        where distributor_id = dist_id
          and day between month_start and month_end
      ),
      keys as (
        select d, employee_id from own_orders
        union
        select d, employee_id from own_visits
        union
        select d, employee_id from own_new_shops
        union
        select d, employee_id from own_selected
      )
      select jsonb_agg(
        jsonb_build_object(
          'day', k.d,
          'employee_id', k.employee_id,
          'salesman_name', e.name,
          'orders_count', coalesce(oo.orders_count, 0),
          'visits_count', coalesce(ov.visits_count, 0),
          'new_shops_count', coalesce(ns.new_shops_count, 0),
          'selected_day', (os.d is not null)
        )
        order by k.d desc, e.name asc
      )
      from keys k
      join public.employees e on e.id = k.employee_id
      left join own_orders oo on oo.d = k.d and oo.employee_id = k.employee_id
      left join own_visits ov on ov.d = k.d and ov.employee_id = k.employee_id
      left join own_new_shops ns on ns.d = k.d and ns.employee_id = k.employee_id
      left join own_selected os on os.d = k.d and os.employee_id = k.employee_id
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.distributor_salesman_visit_days(text, uuid) from public, anon;
grant execute on function public.distributor_salesman_visit_days(text, uuid) to authenticated;

-- ============================================================
-- 5. Stock Orders Full Lifecycle (Distributor + Admin Inbox)
-- ============================================================
create sequence if not exists public.stock_order_seq start 1;

alter table public.stock_orders
  add column if not exists order_number text,
  add column if not exists edited_at timestamptz,
  add column if not exists edit_count integer not null default 0,
  add column if not exists received_at timestamptz,
  add column if not exists fulfilled_at timestamptz,
  add column if not exists fulfil_count integer not null default 0,
  add column if not exists status_changed_at timestamptz not null default now(),
  add column if not exists status_changed_by uuid references auth.users (id),
  add column if not exists status_changed_by_name text,
  add column if not exists status_note text;

-- Migrate any legacy statuses into the clean 4-status model (submitted -> received -> fulfilled | cancelled).
update public.stock_orders
set status = 'received'
where status in ('approved', 'dispatched');

alter table public.stock_orders
  drop constraint if exists stock_orders_status_check;

alter table public.stock_orders
  add constraint stock_orders_status_check
  check (status in ('submitted', 'received', 'fulfilled', 'cancelled'));

-- Backfill order_number for existing rows in chronological order.
do $backfill$
declare
  rec record;
begin
  for rec in
    select id from public.stock_orders where order_number is null order by created_at asc, id asc
  loop
    update public.stock_orders
    set order_number = 'SO-' || lpad(nextval('public.stock_order_seq')::text, 4, '0')
    where id = rec.id;
  end loop;
end
$backfill$;

create unique index if not exists stock_orders_order_number_uidx on public.stock_orders (order_number);

create table if not exists public.stock_order_history (
  id uuid primary key default gen_random_uuid(),
  stock_order_id uuid not null references public.stock_orders (id) on delete cascade,
  event text not null check (event in ('submitted', 'edited', 'received', 'fulfilled', 'fulfilment_reversed', 'cancelled')),
  from_status text,
  to_status text not null,
  changed_by uuid references auth.users (id),
  changed_by_name text,
  changed_by_role text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists stock_order_history_order_idx on public.stock_order_history (stock_order_id, created_at asc);

alter table public.stock_order_history enable row level security;

drop policy if exists stock_order_history_owner on public.stock_order_history;
create policy stock_order_history_owner on public.stock_order_history
for select to authenticated
using (
  exists (
    select 1 from public.stock_orders so
    where so.id = stock_order_history.stock_order_id
      and private.stock_owner(so.distributor_id)
  )
);

revoke all on public.stock_order_history from public, anon, authenticated;
grant select on public.stock_order_history to authenticated;

-- Backfill initial 'submitted' history row for any existing stock orders lacking history.
insert into public.stock_order_history (stock_order_id, event, from_status, to_status, changed_by, changed_by_name, changed_by_role, note, created_at)
select
  so.id, 'submitted', null, 'submitted', so.created_by,
  coalesce(d.business_name, d.name, 'Distributor'), 'distributor', so.note, so.created_at
from public.stock_orders so
left join public.distributors d on d.id = so.distributor_id
where not exists (select 1 from public.stock_order_history h where h.stock_order_id = so.id);

create or replace function private.stock_order_actor_name(p_actor public.profiles)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  nm text;
begin
  if p_actor.role = 'distributor' and p_actor.distributor_id is not null then
    select coalesce(nullif(btrim(business_name), ''), nullif(btrim(name), ''), 'Distributor')
    into nm from public.distributors where id = p_actor.distributor_id;
  elsif p_actor.role = 'salesman' and p_actor.employee_id is not null then
    select coalesce(nullif(btrim(name), ''), 'Salesman')
    into nm from public.employees where id = p_actor.employee_id;
  elsif p_actor.role = 'admin' then
    nm := 'Admin';
  else
    nm := 'User';
  end if;
  return coalesce(nm, 'User');
end
$fn$;

create or replace function private.stamp_stock_order(
  p_order uuid,
  p_event text,
  p_from text,
  p_to text,
  p_note text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  actor_name text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  actor_name := case when found then private.stock_order_actor_name(actor) else 'System' end;

  update public.stock_orders
  set status_changed_at = now(),
      status_changed_by = auth.uid(),
      status_changed_by_name = actor_name,
      status_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), status_note)
  where id = p_order;

  insert into public.stock_order_history (
    stock_order_id, event, from_status, to_status, changed_by, changed_by_name, changed_by_role, note
  ) values (
    p_order, p_event, p_from, p_to, auth.uid(), actor_name, coalesce(actor.role, 'system'),
    nullif(btrim(coalesce(p_note, '')), '')
  );
end
$fn$;

create or replace function public.place_stock_order(
  p_request text,
  p_lines jsonb,
  p_note text default null,
  p_distributor uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  existing_id uuid;
  order_id uuid;
  ord_no text;
  item jsonb;
  prod_id uuid;
  req_unit text;
  req_qty numeric;
  base_units integer;
  trade_price numeric;
  total_units integer := 0;
  total_amount numeric := 0;
  line_count integer := 0;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Only distributors or administrators can place stock orders.';
  end if;

  if actor.role = 'distributor' then
    dist_id := actor.distributor_id;
  else
    dist_id := coalesce(p_distributor, actor.distributor_id);
  end if;
  if dist_id is null then
    raise exception 'Distributor account is required.';
  end if;

  if nullif(btrim(coalesce(p_request, '')), '') is null then
    raise exception 'Request key is required.';
  end if;

  -- Idempotency check
  select id into existing_id from public.stock_orders where request_key = btrim(p_request);
  if existing_id is not null then
    if not exists (select 1 from public.stock_orders where id = existing_id and distributor_id = dist_id) then
      raise exception 'Request key belongs to another account.';
    end if;
    return (
      select jsonb_build_object(
        'id', so.id,
        'order_number', so.order_number,
        'status', so.status,
        'units', coalesce(sum(l.units), 0),
        'total', coalesce(sum(l.units * l.unit_price), 0)
      )
      from public.stock_orders so
      left join public.stock_order_lines l on l.stock_order_id = so.id
      where so.id = existing_id
      group by so.id, so.order_number, so.status
    );
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product to order stock.';
  end if;

  ord_no := 'SO-' || lpad(nextval('public.stock_order_seq')::text, 4, '0');

  insert into public.stock_orders (request_key, order_number, distributor_id, created_by, status, note)
  values (btrim(p_request), ord_no, dist_id, actor.user_id, 'submitted', clean_note)
  returning id into order_id;

  for item in select * from jsonb_array_elements(p_lines) loop
    prod_id := (item ->> 'product_id')::uuid;
    req_unit := lower(coalesce(item ->> 'unit', 'box'));
    req_qty := (item ->> 'quantity')::numeric;

    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or req_qty <= 0 or req_qty > 100000 then
      raise exception 'Invalid quantity for stock order.';
    end if;

    select c.distributor_price
    into trade_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    where p.id = prod_id and p.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    base_units := round(
      case req_unit
        when 'dozen' then req_qty * 12
        else req_qty
      end
    )::integer;

    if base_units < 1 then
      raise exception 'Quantity must be at least 1 unit.';
    end if;

    insert into public.stock_order_lines (stock_order_id, product_id, requested_unit, requested_qty, units, unit_price)
    values (order_id, prod_id, req_unit, req_qty, base_units, trade_price);

    total_units := total_units + base_units;
    total_amount := total_amount + (base_units * trade_price);
    line_count := line_count + 1;
  end loop;

  if line_count = 0 then
    raise exception 'Add at least one product to order stock.';
  end if;

  perform private.stamp_stock_order(order_id, 'submitted', null, 'submitted', clean_note);

  return jsonb_build_object(
    'id', order_id,
    'order_number', ord_no,
    'status', 'submitted',
    'units', total_units,
    'total', total_amount
  );
end
$fn$;

revoke all on function public.place_stock_order(text, jsonb, text, uuid) from public, anon;
grant execute on function public.place_stock_order(text, jsonb, text, uuid) to authenticated;

-- Atomic edit of a stock order before Fulfilled (own distributor or admin).
create or replace function public.edit_stock_order(
  p_order uuid,
  p_lines jsonb,
  p_note text default null,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  so public.stock_orders%rowtype;
  item jsonb;
  prod_id uuid;
  req_unit text;
  req_qty numeric;
  base_units integer;
  trade_price numeric;
  old_lines integer := 0;
  old_units integer := 0;
  total_units integer := 0;
  total_amount numeric := 0;
  line_count integer := 0;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  hist_note text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Not permitted';
  end if;

  select * into so from public.stock_orders where id = p_order for update;
  if not found then
    raise exception 'Stock order not found.';
  end if;
  if actor.role = 'distributor' and so.distributor_id <> actor.distributor_id then
    raise exception 'Stock order not found.';
  end if;
  if so.status in ('fulfilled', 'cancelled') then
    raise exception 'A fulfilled or cancelled stock order cannot be edited.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Keep at least one product on the stock order, or cancel it.';
  end if;
  if clean_reason is not null and char_length(clean_reason) > 280 then
    raise exception 'The edit note is too long.';
  end if;

  select count(*)::int, coalesce(sum(units), 0)::int
  into old_lines, old_units
  from public.stock_order_lines
  where stock_order_id = so.id;

  delete from public.stock_order_lines where stock_order_id = so.id;

  for item in select * from jsonb_array_elements(p_lines) loop
    prod_id := (item ->> 'product_id')::uuid;
    req_unit := lower(coalesce(item ->> 'unit', 'box'));
    req_qty := (item ->> 'quantity')::numeric;

    if req_unit not in ('box', 'dozen') then
      raise exception 'Unsupported unit: %', req_unit;
    end if;
    if req_qty is null or req_qty <= 0 or req_qty > 100000 then
      raise exception 'Invalid quantity for stock order.';
    end if;

    select c.distributor_price
    into trade_price
    from public.products p
    join public.product_collections c on c.id = p.collection_id
    where p.id = prod_id and p.active;

    if not found then
      raise exception 'Product is not available in the active catalogue.';
    end if;

    base_units := round(
      case req_unit
        when 'dozen' then req_qty * 12
        else req_qty
      end
    )::integer;

    if base_units < 1 then
      raise exception 'Quantity must be at least 1 unit.';
    end if;

    insert into public.stock_order_lines (stock_order_id, product_id, requested_unit, requested_qty, units, unit_price)
    values (so.id, prod_id, req_unit, req_qty, base_units, trade_price);

    total_units := total_units + base_units;
    total_amount := total_amount + (base_units * trade_price);
    line_count := line_count + 1;
  end loop;

  if line_count = 0 then
    raise exception 'Keep at least one product on the stock order, or cancel it.';
  end if;

  update public.stock_orders
  set note = clean_note,
      edited_at = now(),
      edit_count = edit_count + 1
  where id = so.id;

  hist_note := format('Updated from %s lines (%s bx) to %s lines (%s bx)', old_lines, old_units, line_count, total_units);
  if clean_reason is not null then
    hist_note := hist_note || ' — ' || clean_reason;
  end if;
  perform private.stamp_stock_order(so.id, 'edited', so.status, so.status, hist_note);

  return jsonb_build_object(
    'id', so.id,
    'order_number', so.order_number,
    'status', so.status,
    'edited_at', now(),
    'edit_count', so.edit_count + 1,
    'units', total_units,
    'total', total_amount
  );
end
$fn$;

revoke all on function public.edit_stock_order(uuid, jsonb, text, text) from public, anon;
grant execute on function public.edit_stock_order(uuid, jsonb, text, text) to authenticated;

-- Distributor (own) or admin cancel before Fulfilled (idempotent).
create or replace function public.cancel_stock_order(
  p_order uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  so public.stock_orders%rowtype;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Not permitted';
  end if;
  select * into so from public.stock_orders where id = p_order for update;
  if not found then
    raise exception 'Stock order not found.';
  end if;
  if actor.role = 'distributor' and so.distributor_id <> actor.distributor_id then
    raise exception 'Stock order not found.';
  end if;
  if so.status = 'cancelled' then
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'cancelled', 'changed', false);
  end if;
  if so.status = 'fulfilled' then
    raise exception 'A fulfilled stock order cannot be cancelled.';
  end if;
  if clean_reason is not null and char_length(clean_reason) > 280 then
    raise exception 'The reason is too long.';
  end if;

  update public.stock_orders set status = 'cancelled' where id = so.id;
  perform private.stamp_stock_order(so.id, 'cancelled', so.status, 'cancelled', clean_reason);

  return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'cancelled', 'changed', true);
end
$fn$;

revoke all on function public.cancel_stock_order(uuid, text) from public, anon;
grant execute on function public.cancel_stock_order(uuid, text) to authenticated;

-- Admin-only stock order status transitions (receive / fulfil / undo_fulfil / cancel).
create or replace function public.admin_stock_order_status(
  p_order uuid,
  p_action text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  so public.stock_orders%rowtype;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  line record;
  n integer;
  on_hand integer;
  sku_label text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can manage distributor stock orders.';
  end if;
  if p_action is null or p_action not in ('receive', 'fulfil', 'undo_fulfil', 'cancel') then
    raise exception 'Unknown stock order action.';
  end if;
  if clean_reason is not null and char_length(clean_reason) > 280 then
    raise exception 'The note is too long.';
  end if;

  select * into so from public.stock_orders where id = p_order for update;
  if not found then
    raise exception 'Stock order not found.';
  end if;

  if p_action = 'receive' then
    if so.status = 'received' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', so.status, 'changed', false);
    end if;
    if so.status <> 'submitted' then
      raise exception 'Only a submitted stock order can be marked received.';
    end if;
    update public.stock_orders
    set status = 'received', received_at = coalesce(received_at, now())
    where id = so.id;
    perform private.stamp_stock_order(so.id, 'received', so.status, 'received', clean_reason);
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'received', 'changed', true);

  elsif p_action = 'fulfil' then
    if so.status = 'fulfilled' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', so.status, 'changed', false);
    end if;
    if so.status not in ('submitted', 'received') then
      raise exception 'Only a submitted or received stock order can be fulfilled.';
    end if;
    n := so.fulfil_count + 1;
    for line in
      select l.id, l.product_id, l.units
      from public.stock_order_lines l
      where l.stock_order_id = so.id
    loop
      insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, created_by, note)
      values (
        so.distributor_id, line.product_id, line.units, 'received',
        format('stock_order:%s:line:%s:in:%s', so.id, line.id, n),
        auth.uid(),
        coalesce(clean_reason, format('Stock order %s fulfilled', so.order_number))
      )
      on conflict (source_key) do nothing;
    end loop;

    update public.stock_orders
    set status = 'fulfilled',
        received_at = coalesce(received_at, now()),
        fulfilled_at = now(),
        fulfil_count = n
    where id = so.id;
    perform private.stamp_stock_order(so.id, 'fulfilled', so.status, 'fulfilled', clean_reason);
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'fulfilled', 'changed', true);

  elsif p_action = 'undo_fulfil' then
    if so.status = 'received' and so.fulfil_count > 0 then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', so.status, 'changed', false);
    end if;
    if so.status <> 'fulfilled' then
      raise exception 'Only a fulfilled stock order can be undone.';
    end if;
    n := so.fulfil_count;

    -- Prevent negative stock surprises if fulfilled stock was already delivered out.
    for line in
      select l.id, l.product_id, l.units, pc.name || ' ' || pr.fragrance as label
      from public.stock_order_lines l
      join public.products pr on pr.id = l.product_id
      join public.product_collections pc on pc.id = pr.collection_id
      where l.stock_order_id = so.id
    loop
      select coalesce(sum(sm.delta), 0)::integer
      into on_hand
      from public.stock_movements sm
      where sm.distributor_id = so.distributor_id and sm.product_id = line.product_id;
      if on_hand < line.units then
        sku_label := coalesce(line.label, 'Product');
        raise exception 'Cannot undo fulfilment: % only has % boxes on hand (needs %). Adjust distributor stock first.', sku_label, on_hand, line.units;
      end if;
    end loop;

    for line in
      select l.id, l.product_id, l.units
      from public.stock_order_lines l
      where l.stock_order_id = so.id
    loop
      insert into public.stock_movements (distributor_id, product_id, delta, reason, source_key, created_by, note)
      values (
        so.distributor_id, line.product_id, -line.units, 'fulfilment_reversed',
        format('stock_order:%s:line:%s:undo:%s', so.id, line.id, n),
        auth.uid(),
        coalesce(clean_reason, format('Stock order %s fulfilment undone', so.order_number))
      )
      on conflict (source_key) do nothing;
    end loop;

    update public.stock_orders
    set status = 'received',
        fulfilled_at = null
    where id = so.id;
    perform private.stamp_stock_order(so.id, 'fulfilment_reversed', so.status, 'received', clean_reason);
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'received', 'changed', true);

  else
    -- cancel
    if so.status = 'cancelled' then
      return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'cancelled', 'changed', false);
    end if;
    if so.status = 'fulfilled' then
      raise exception 'Undo fulfilment before cancelling a fulfilled stock order.';
    end if;
    update public.stock_orders set status = 'cancelled' where id = so.id;
    perform private.stamp_stock_order(so.id, 'cancelled', so.status, 'cancelled', clean_reason);
    return jsonb_build_object('id', so.id, 'order_number', so.order_number, 'status', 'cancelled', 'changed', true);
  end if;
end
$fn$;

revoke all on function public.admin_stock_order_status(uuid, text, text) from public, anon;
grant execute on function public.admin_stock_order_status(uuid, text, text) to authenticated;

-- Enriched my_stock_orders (own distributor or admin viewing one distributor).
create or replace function public.my_stock_orders(p_limit integer default 50, p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist_id uuid;
  lim integer := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    return '[]'::jsonb;
  end if;
  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(item order by item ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', so.id,
        'order_number', so.order_number,
        'distributor_id', so.distributor_id,
        'distributor_name', coalesce(d.business_name, d.name),
        'status', so.status,
        'note', so.note,
        'created_at', so.created_at,
        'edited_at', so.edited_at,
        'edit_count', so.edit_count,
        'received_at', so.received_at,
        'fulfilled_at', so.fulfilled_at,
        'status_changed_at', so.status_changed_at,
        'status_changed_by', so.status_changed_by_name,
        'status_note', so.status_note,
        'line_count', (select count(*)::int from public.stock_order_lines l where l.stock_order_id = so.id),
        'units', coalesce((select sum(l.units)::int from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'total', coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0),
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id,
            'product_id', l.product_id,
            'collection', pc.name,
            'fragrance', pr.fragrance,
            'sku', pr.sku,
            'requested_unit', l.requested_unit,
            'requested_qty', l.requested_qty,
            'units', l.units,
            'unit_price', l.unit_price
          ) order by pc.name, pr.fragrance)
          from public.stock_order_lines l
          join public.products pr on pr.id = l.product_id
          join public.product_collections pc on pc.id = pr.collection_id
          where l.stock_order_id = so.id
        ), '[]'::jsonb),
        'history', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', h.id,
            'event', h.event,
            'from_status', h.from_status,
            'to_status', h.to_status,
            'changed_by_name', h.changed_by_name,
            'changed_by_role', h.changed_by_role,
            'note', h.note,
            'created_at', h.created_at
          ) order by h.created_at desc, h.id desc)
          from public.stock_order_history h
          where h.stock_order_id = so.id
        ), '[]'::jsonb)
      ) as item
      from public.stock_orders so
      join public.distributors d on d.id = so.distributor_id
      where so.distributor_id = dist_id
      order by so.created_at desc
      limit lim
    ) q
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.my_stock_orders(integer, uuid) from public, anon;
grant execute on function public.my_stock_orders(integer, uuid) to authenticated;

-- Admin-only stock orders inbox across all distributors.
create or replace function public.admin_stock_orders(
  p_status text default null,
  p_distributor uuid default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 100
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  lim integer := greatest(1, least(coalesce(p_limit, 100), 200));
  clean_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can view all distributor stock orders.';
  end if;

  return jsonb_build_object(
    'distributors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'name', coalesce(nullif(btrim(d.business_name), ''), d.name),
        'territory', d.territory
      ) order by coalesce(nullif(btrim(d.business_name), ''), d.name))
      from public.distributors d
      where d.active
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(item order by item ->> 'created_at' desc) from (
        select jsonb_build_object(
          'id', so.id,
          'order_number', so.order_number,
          'distributor_id', so.distributor_id,
          'distributor_name', coalesce(nullif(btrim(d.business_name), ''), d.name),
          'distributor_phone', d.phone,
          'distributor_territory', d.territory,
          'status', so.status,
          'note', so.note,
          'created_at', so.created_at,
          'edited_at', so.edited_at,
          'edit_count', so.edit_count,
          'received_at', so.received_at,
          'fulfilled_at', so.fulfilled_at,
          'status_changed_at', so.status_changed_at,
          'status_changed_by', so.status_changed_by_name,
          'status_note', so.status_note,
          'line_count', (select count(*)::int from public.stock_order_lines l where l.stock_order_id = so.id),
          'units', coalesce((select sum(l.units)::int from public.stock_order_lines l where l.stock_order_id = so.id), 0),
          'total', coalesce((select sum(l.units * l.unit_price) from public.stock_order_lines l where l.stock_order_id = so.id), 0),
          'lines', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', l.id,
              'product_id', l.product_id,
              'collection', pc.name,
              'fragrance', pr.fragrance,
              'sku', pr.sku,
              'requested_unit', l.requested_unit,
              'requested_qty', l.requested_qty,
              'units', l.units,
              'unit_price', l.unit_price
            ) order by pc.name, pr.fragrance)
            from public.stock_order_lines l
            join public.products pr on pr.id = l.product_id
            join public.product_collections pc on pc.id = pr.collection_id
            where l.stock_order_id = so.id
          ), '[]'::jsonb),
          'history', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', h.id,
              'event', h.event,
              'from_status', h.from_status,
              'to_status', h.to_status,
              'changed_by_name', h.changed_by_name,
              'changed_by_role', h.changed_by_role,
              'note', h.note,
              'created_at', h.created_at
            ) order by h.created_at desc, h.id desc)
            from public.stock_order_history h
            where h.stock_order_id = so.id
          ), '[]'::jsonb)
        ) as item
        from public.stock_orders so
        join public.distributors d on d.id = so.distributor_id
        where (p_distributor is null or so.distributor_id = p_distributor)
          and (
            clean_status is null or clean_status = 'all'
            or (clean_status = 'pending' and so.status in ('submitted', 'received'))
            or so.status = clean_status
          )
          and (p_from is null or (timezone('Asia/Kolkata', so.created_at))::date >= p_from)
          and (p_to is null or (timezone('Asia/Kolkata', so.created_at))::date <= p_to)
        order by so.created_at desc
        limit lim
      ) q
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_stock_orders(text, uuid, date, date, integer) from public, anon;
grant execute on function public.admin_stock_orders(text, uuid, date, date, integer) to authenticated;

-- Update my_distributor_profile() to include pending_stock_orders count and count Placed+Accepted as Pending.
create or replace function public.my_distributor_profile(p_distributor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  dist public.distributors%rowtype;
  dist_id uuid;
  today_ist date := (timezone('Asia/Kolkata', now()))::date;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  year_start date := date_trunc('year', timezone('Asia/Kolkata', now()))::date;
  weak_pw boolean := false;
  enc_pw text;
  default_pw text;
  areas_j jsonb;
  totals_j jsonb;
  stock_j jsonb;
  pending_stock_orders_cnt integer := 0;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null or actor.role not in ('distributor', 'admin') then
    raise exception 'Only distributors or administrators can read distributor profile.';
  end if;

  dist_id := case when actor.role = 'distributor' then actor.distributor_id else coalesce(p_distributor, actor.distributor_id) end;
  if dist_id is null then
    raise exception 'Distributor account is required.';
  end if;

  select * into dist from public.distributors where id = dist_id;
  if dist.id is null then
    raise exception 'Distributor record not found.';
  end if;

  begin
    default_pw := initcap(regexp_replace(coalesce(dist.name, ''), '\s+', '', 'g')) || '@1234';
    execute 'select encrypted_password from auth.users where id = $1' into enc_pw using actor.user_id;
    if enc_pw is not null and default_pw <> '@1234' then
      weak_pw := (extensions.crypt(default_pw, enc_pw) = enc_pw);
    end if;
  exception when others then
    weak_pw := false;
  end;

  select coalesce(jsonb_agg(distinct a.name order by a.name), '[]'::jsonb)
  into areas_j
  from public.areas a
  where a.distributor_id = dist.id;

  with ord as (
    select
      o.id,
      o.status,
      (timezone('Asia/Kolkata', o.created_at))::date as ord_day,
      greatest(0,
        coalesce((select sum(l.quantity * l.unit_price) from public.order_lines l where l.order_id = o.id), 0)
        + coalesce((select sum(m.quantity * m.unit_price) from public.order_mix_lines m where m.order_id = o.id), 0)
        - coalesce(o.discount, 0)
      ) as net_amount
    from public.orders o
    where o.distributor_id = dist.id
      and o.kind = 'retail'
      and o.status not in ('cancelled', 'declined')
  )
  select jsonb_build_object(
    'today', jsonb_build_object(
      'orders', count(*) filter (where ord_day = today_ist),
      'delivered', count(*) filter (where ord_day = today_ist and status = 'delivered'),
      'pending', count(*) filter (where ord_day = today_ist and status in ('pending', 'approved')),
      'amount', coalesce(sum(net_amount) filter (where ord_day = today_ist), 0),
      'delivered_amount', coalesce(sum(net_amount) filter (where ord_day = today_ist and status = 'delivered'), 0)
    ),
    'month', jsonb_build_object(
      'orders', count(*) filter (where ord_day >= month_start),
      'delivered', count(*) filter (where ord_day >= month_start and status = 'delivered'),
      'pending', count(*) filter (where ord_day >= month_start and status in ('pending', 'approved')),
      'amount', coalesce(sum(net_amount) filter (where ord_day >= month_start), 0),
      'delivered_amount', coalesce(sum(net_amount) filter (where ord_day >= month_start and status = 'delivered'), 0)
    ),
    'year', jsonb_build_object(
      'orders', count(*) filter (where ord_day >= year_start),
      'delivered', count(*) filter (where ord_day >= year_start and status = 'delivered'),
      'pending', count(*) filter (where ord_day >= year_start and status in ('pending', 'approved')),
      'amount', coalesce(sum(net_amount) filter (where ord_day >= year_start), 0),
      'delivered_amount', coalesce(sum(net_amount) filter (where ord_day >= year_start and status = 'delivered'), 0)
    )
  ) into totals_j
  from ord;

  with stk as (
    select
      p.id as product_id,
      coalesce((select sum(sm.delta) from public.stock_movements sm where sm.distributor_id = dist.id and sm.product_id = p.id), 0)::integer as current_stock,
      coalesce((select sl.reorder_level from public.stock_levels sl where sl.distributor_id = dist.id and sl.product_id = p.id), 0)::integer as reorder_level
    from public.products p
    where p.active
  )
  select jsonb_build_object(
    'total_skus', count(*),
    'in_stock_skus', count(*) filter (where current_stock > 0),
    'total_units', coalesce(sum(greatest(current_stock, 0)), 0),
    'low_stock_skus', count(*) filter (where reorder_level > 0 and current_stock > 0 and current_stock <= reorder_level),
    'out_of_stock_skus', count(*) filter (where current_stock <= 0)
  ) into stock_j
  from stk;

  select count(*)::integer
  into pending_stock_orders_cnt
  from public.stock_orders
  where distributor_id = dist.id
    and status in ('submitted', 'received');

  return jsonb_build_object(
    'today', to_char(today_ist, 'YYYY-MM-DD'),
    'password_needs_change', weak_pw,
    'pending_stock_orders', pending_stock_orders_cnt,
    'distributor', jsonb_build_object(
      'id', dist.id,
      'code', dist.code,
      'name', dist.name,
      'business_name', dist.business_name,
      'phone', dist.phone,
      'address', dist.address,
      'territory', dist.territory,
      'started_on', dist.start_date,
      'credit_days', dist.credit_days,
      'areas', areas_j
    ),
    'totals', totals_j,
    'stock', stock_j
  );
end
$fn$;

revoke all on function public.my_distributor_profile(uuid) from public, anon;
grant execute on function public.my_distributor_profile(uuid) to authenticated;
