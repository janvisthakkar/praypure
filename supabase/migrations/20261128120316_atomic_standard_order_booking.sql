create function private.book_order(p_request uuid,p_distributor uuid,p_retailer uuid,p_shop text,p_phone text,p_address text,p_lines jsonb,p_kind text) returns uuid language plpgsql security definer set search_path='' as $$
declare u public.profiles%rowtype; d uuid; r uuid; o uuid; item record; price numeric; n integer; old_creator uuid;
begin
select * into u from public.profiles where user_id=auth.uid() and active;
if not found or p_request is null or p_kind is null or p_kind not in ('retail','replenishment') then raise exception 'Unauthorized or invalid request'; end if;
perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
select id,created_by into o,old_creator from public.orders where request_key=p_request;
if found then if old_creator is distinct from auth.uid() then raise exception 'Invalid request key'; end if; return o; end if;
if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Invalid lines'; end if;
n:=jsonb_array_length(p_lines); if n<1 or n>41 then raise exception 'Invalid line count'; end if;
d:=p_distributor; r:=p_retailer;
if p_kind='replenishment' then
 if u.role='distributor' then d:=u.distributor_id; elsif u.role<>'admin' then raise exception 'Not permitted'; end if;
 if r is not null then raise exception 'Invalid replenishment customer'; end if;
else
 if u.role='retailer' then r:=u.retailer_id; select distributor_id into d from public.retailers where id=r;
 elsif u.role='distributor' then d:=u.distributor_id;
 elsif u.role='salesman' then if not exists(select 1 from public.sales_assignments where employee_id=u.employee_id and distributor_id=d and status='active') then raise exception 'Distributor not assigned'; end if;
 elsif u.role<>'admin' then raise exception 'Not permitted'; end if;
 if r is not null and not exists(select 1 from public.retailers where id=r and distributor_id=d) then raise exception 'Retailer not assigned to distributor'; end if;
 if r is null then insert into public.retailers(name,phone,address,distributor_id,provisional) values(nullif(trim(p_shop),''),nullif(trim(p_phone),''),nullif(trim(p_address),''),d,true) returning id into r; end if;
end if;
if not exists(select 1 from public.distributors where id=d and active) then raise exception 'Distributor unavailable'; end if;
insert into public.orders(request_key,distributor_id,retailer_id,employee_id,created_by,kind,delivery_address) values(p_request,d,r,u.employee_id,auth.uid(),p_kind,nullif(trim(p_address),'')) returning id into o;
for item in select * from jsonb_to_recordset(p_lines) as x(product_id uuid,quantity integer) loop
 if item.quantity is null or item.quantity<1 or item.quantity>100000 then raise exception 'Invalid quantity'; end if;
 select case when p_kind='replenishment' then c.distributor_price else c.retailer_price end into price from public.products s join public.product_collections c on c.id=s.collection_id where s.id=item.product_id and s.active;
 if not found then raise exception 'Product unavailable'; end if;
 insert into public.order_lines(order_id,product_id,quantity,unit_price) values(o,item.product_id,item.quantity,price);
end loop;
return o;
end $$;
revoke all on function private.book_order(uuid,uuid,uuid,text,text,text,jsonb,text) from public,anon;
grant execute on function private.book_order(uuid,uuid,uuid,text,text,text,jsonb,text) to authenticated;
create function public.book_order(p_request uuid,p_distributor uuid,p_retailer uuid,p_shop text,p_phone text,p_address text,p_lines jsonb,p_kind text) returns uuid language sql security invoker set search_path='' as $$ select private.book_order(p_request,p_distributor,p_retailer,p_shop,p_phone,p_address,p_lines,p_kind) $$;
revoke all on function public.book_order(uuid,uuid,uuid,text,text,text,jsonb,text) from public,anon;
grant execute on function public.book_order(uuid,uuid,uuid,text,text,text,jsonb,text) to authenticated;
