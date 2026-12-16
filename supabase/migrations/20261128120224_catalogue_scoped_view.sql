create function private.catalogue() returns table(id uuid,sku text,collection_name text,fragrance text,mrp numeric,unit_price numeric) language sql stable security definer set search_path='' as $$ select s.id,s.sku,c.name,s.fragrance,c.mrp,case when u.role='distributor' then c.distributor_price else c.retailer_price end from public.products s join public.product_collections c on c.id=s.collection_id join public.profiles u on u.user_id=auth.uid() and u.active where s.active $$;
revoke all on function private.catalogue() from public,anon;
grant execute on function private.catalogue() to authenticated;
create function public.catalogue() returns table(id uuid,sku text,collection_name text,fragrance text,mrp numeric,unit_price numeric) language sql stable security invoker set search_path='' as $$ select * from private.catalogue() $$;
revoke all on function public.catalogue() from public,anon;
grant execute on function public.catalogue() to authenticated;