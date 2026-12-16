-- 0.1.15: a display name for the Home greeting (separate from login data) and a read-only "My pay" view.
-- Payments already live in public.employee_payments (written by public.record_payout, admin only,
-- via the app's "Record a payout" screen), so no new table is needed.

alter table public.employees add column if not exists display_name text;
alter table public.employees drop constraint if exists employees_display_name_len;
alter table public.employees add constraint employees_display_name_len
  check (display_name is null or char_length(btrim(display_name)) between 1 and 60);

update public.employees
set display_name = 'Ketan Bhai'
where display_name is null and lower(btrim(name)) like 'ketan %';

-- Name for the greeting of whoever is signed in. Null means the app falls back to the role name.
create or replace function public.my_display_name()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  found_name text;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in first';
  end if;
  if actor.employee_id is not null then
    select coalesce(nullif(btrim(e.display_name), ''), split_part(btrim(e.name), ' ', 1)) into found_name
    from public.employees e where e.id = actor.employee_id;
  elsif actor.distributor_id is not null then
    select coalesce(nullif(btrim(d.business_name), ''), nullif(btrim(d.name), '')) into found_name
    from public.distributors d where d.id = actor.distributor_id;
  elsif actor.retailer_id is not null then
    select nullif(btrim(r.name), '') into found_name
    from public.retailers r where r.id = actor.retailer_id;
  end if;
  return nullif(found_name, '');
end
$fn$;

-- The signed-in employee's own pay: basic terms, this month's total and the payment log. Nobody else's.
create or replace function public.my_pay()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor public.profiles%rowtype;
  emp public.employees%rowtype;
  month_start date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
begin
  select * into actor from public.profiles where user_id = auth.uid() and active;
  if actor.user_id is null then
    raise exception 'Sign in to see your pay';
  end if;
  if actor.employee_id is null then
    return jsonb_build_object('employee', null, 'paid_this_month', 0, 'payments', '[]'::jsonb);
  end if;
  select * into emp from public.employees where id = actor.employee_id;
  return jsonb_build_object(
    'employee', jsonb_build_object(
      'name', emp.name,
      'monthly_salary', emp.monthly_salary,
      'daily_allowance', emp.daily_allowance,
      'allowance_basis', emp.allowance_basis
    ),
    'paid_this_month', coalesce((
      select sum(p.amount) from public.employee_payments p
      where p.employee_id = actor.employee_id and p.paid_on >= month_start
    ), 0),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'paid_on', x.paid_on, 'amount', x.amount, 'category', x.category, 'notes', x.notes
      ) order by x.paid_on desc nulls last, x.id)
      from (
        select p.* from public.employee_payments p
        where p.employee_id = actor.employee_id
        order by p.paid_on desc nulls last, p.id
        limit 60
      ) x
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.my_display_name() from public, anon;
revoke all on function public.my_pay() from public, anon;
grant execute on function public.my_display_name() to authenticated;
grant execute on function public.my_pay() to authenticated;

notify pgrst, 'reload schema';
