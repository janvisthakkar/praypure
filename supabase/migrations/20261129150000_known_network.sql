-- Confirmed PrayPure network from the supplied notes.
-- Phone logins are not created here because no email addresses were supplied.
-- Sunday is stored as weekly holiday 0.

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  distributor_id uuid not null references public.distributors (id),
  unique (distributor_id, name)
);

alter table public.areas enable row level security;
revoke all on public.areas from public, anon, authenticated;
grant select on public.areas to authenticated;

create policy area_read on public.areas
for select to authenticated
using (private.can_distributor(distributor_id));

insert into public.distributors (code, name, business_name, phone, address, territory, start_date, credit_days, active)
select * from (values
  ('DIST-OM', 'Om', null, '+91 97141 49532', 'Krishi 2 Flats, Lakha Patel ni Pol, Raipur, Ahmedabad', 'City', date '2026-11-15', 15, true),
  ('DIST-SHASHANK', 'Shashank', null, '+91 98259 81337', '1/B, Ankur Complex, 1st Floor, Behind Town Hall, Surendra Mangaldas Rd, Ellisbridge, Ahmedabad 380006', 'West', date '2026-11-21', 15, true),
  ('DIST-RAVI', 'Ravi Thakkar', 'Kailash Enterprise', '+91 90336 64020', 'Sabarmati', 'Sabarmati', date '2026-11-13', 30, true),
  ('DIST-NIKESH', 'Nikesh Shah', null, '+91 94267 59368', null, 'Old Ranip', date '2026-11-28', 30, true),
  ('DIST-MUKESH', 'Mukeshbhai', null, null, null, 'Bopal', null::date, null::integer, true),
  ('DIST-NILESH', 'Nileshbhai', null, null, null, 'Chandkheda', null::date, null::integer, true)
) as seed(code, name, business_name, phone, address, territory, start_date, credit_days, active)
where not exists (select 1 from public.distributors d where d.code = seed.code);

insert into public.employees (
  code, name, phone, joining_date, monthly_salary, daily_allowance, allowance_basis,
  monthly_target, work_start, work_end, weekly_holiday, unpaid_leave_deduct
)
select * from (values
  ('EMP-KETAN', 'Ketan Agnihotri', '+91 832 011 6281', date '2026-11-14', 16000::numeric, 150::numeric, 'attendance', 200000::numeric, time '10:00', time '17:00', 0, true),
  ('EMP-INDRAVADAN', 'Indravadan Bhavsar', '+91 99740 59326', date '2026-10-29', 13000::numeric, 100::numeric, 'market', null::numeric, time '10:00', time '17:00', 0, true)
) as seed(code, name, phone, joining_date, monthly_salary, daily_allowance, allowance_basis, monthly_target, work_start, work_end, weekly_holiday, unpaid_leave_deduct)
where not exists (select 1 from public.employees e where e.code = seed.code);

insert into public.sales_assignments (employee_id, distributor_id, status)
select e.id, d.id, seed.status
from (values
  ('EMP-INDRAVADAN', 'DIST-OM', 'active'),
  ('EMP-KETAN', 'DIST-SHASHANK', 'active'),
  ('EMP-KETAN', 'DIST-NIKESH', 'active'),
  ('EMP-KETAN', 'DIST-RAVI', 'active'),
  ('EMP-KETAN', 'DIST-MUKESH', 'planned')
) as seed(employee_code, distributor_code, status)
join public.employees e on e.code = seed.employee_code
join public.distributors d on d.code = seed.distributor_code
where not exists (
  select 1 from public.sales_assignments a
  where a.employee_id = e.id and a.distributor_id = d.id
);

insert into public.areas (name, distributor_id)
select seed.area, d.id
from (values
  ('DIST-OM', 'Kalupur'), ('DIST-OM', 'Gomtipur'), ('DIST-OM', 'Jamalpur'),
  ('DIST-OM', 'Khokhra'), ('DIST-OM', 'Ghodasar'), ('DIST-OM', 'Isanpur'), ('DIST-OM', 'Maninagar'),
  ('DIST-SHASHANK', 'Satellite'), ('DIST-SHASHANK', 'Ellisbridge'), ('DIST-SHASHANK', 'Paldi'),
  ('DIST-RAVI', 'Sabarmati'),
  ('DIST-NIKESH', 'Old Ranip'), ('DIST-NIKESH', 'Akbar Nagar'),
  ('DIST-MUKESH', 'Bopal'),
  ('DIST-NILESH', 'Chandkheda')
) as seed(distributor_code, area)
join public.distributors d on d.code = seed.distributor_code
where not exists (
  select 1 from public.areas a where a.distributor_id = d.id and a.name = seed.area
);
