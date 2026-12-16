-- First order for an unassigned historical shop attaches it to the chosen distributor.
-- Applied live by patching private.book_order and private.book_field_order to call attach_retailer.

create or replace function private.attach_retailer(p_retailer uuid, p_distributor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.retailers
  set distributor_id = p_distributor
  where id = p_retailer and distributor_id is null;
  if not exists (
    select 1 from public.retailers where id = p_retailer and distributor_id = p_distributor
  ) then
    raise exception 'Retailer not assigned to distributor';
  end if;
end;
$$;

revoke all on function private.attach_retailer(uuid, uuid) from public, anon, authenticated;
