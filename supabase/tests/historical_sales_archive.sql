-- Apply migrations on an isolated database first. These fixtures roll back.
begin;

set local role authenticated;
do $$
begin
  begin
    perform private.archive_historical_sales('{}'::jsonb);
    raise exception 'An authenticated client could invoke the archive import';
  exception when insufficient_privilege then null;
  end;
  begin
    perform raw_values from private.historical_sales_rows;
    raise exception 'An authenticated client could read historical source data';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;
do $$
declare
  manifest constant jsonb := '{
    "format_version":1,
    "source_sha256":"1111111111111111111111111111111111111111111111111111111111111111",
    "workbook_name":"Synthetic.xlsx",
    "sheet_names":{"sales":"Sale Report","items":"Sale Items"},
    "columns":{"sales":["When","Blank"],"items":["Formula","Quantity"]},
    "sales":[{"source_row":3,"raw_values":[{"type":"datetime","value":"2026-01-02T00:00:00"},null]}],
    "items":[{"source_row":9,"raw_values":[{"type":"formula","value":"=7+1","cached":8},8]}],
    "exceptions":[{"sheet":"items","source_row":9,"code":"synthetic-audit","extra":{"tag":"preserved"}}]
  }';
  source_digest constant text := manifest ->> 'source_sha256';
  duplicate_digest constant text := repeat('2', 64);
  missing_digest constant text := repeat('3', 64);
  duplicate_manifest jsonb;
  missing_manifest jsonb;
begin
  if private.archive_historical_sales(manifest) is distinct from source_digest
     or private.archive_historical_sales(manifest) is distinct from source_digest then
    raise exception 'Initial import and exact replay must return the original source digest';
  end if;
  if (select count(*) from private.historical_sales_archives) <> 1
    or (select count(*) from private.historical_sales_rows) <> 2
    or not exists (
      select 1 from private.historical_sales_archives
      where source_sha256 = source_digest and sales_row_count = 1 and item_row_count = 1
        and source_metadata -> 'sheet_names' ->> 'items' = 'Sale Items'
        and source_metadata ->> 'workbook_name' = 'Synthetic.xlsx'
        and exception_manifest = manifest -> 'exceptions'
    )
    or not exists (
      select 1 from private.historical_sales_rows where source_sha256 = source_digest
        and source_sheet = 'sales' and source_row = 3
        and raw_values = manifest #> '{sales,0,raw_values}'
    )
    or not exists (
      select 1 from private.historical_sales_rows where source_sha256 = source_digest
        and source_sheet = 'items' and source_row = 9
        and raw_values = manifest #> '{items,0,raw_values}'
    ) then
    raise exception 'Archive did not preserve exact fixture provenance, cells, and exceptions';
  end if;

  begin
    perform private.archive_historical_sales(jsonb_set(manifest, '{items,0,raw_values,1}', '9'));
    raise exception 'A divergent replay replaced an archived workbook';
  exception when raise_exception then
    if sqlerrm <> 'Historical sales archive already exists with a different manifest' then raise; end if;
  end;

  duplicate_manifest := jsonb_set(
    jsonb_set(manifest, '{source_sha256}', to_jsonb(duplicate_digest)),
    '{sales}', (manifest -> 'sales') || (manifest -> 'sales')
  );
  begin
    perform private.archive_historical_sales(duplicate_manifest);
    raise exception 'A duplicate sheet and line number was accepted';
  exception when unique_violation then null;
  end;

  missing_manifest := jsonb_set(
    jsonb_set(manifest, '{source_sha256}', to_jsonb(missing_digest)),
    '{exceptions,0,source_row}', '99'
  );
  begin
    perform private.archive_historical_sales(missing_manifest);
    raise exception 'An exception without a matching source row was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Historical sales exception refers to a missing source row' then raise; end if;
  end;

  if (select count(*) from private.historical_sales_archives) <> 1
    or (select count(*) from private.historical_sales_rows) <> 2
    or exists (select 1 from public.orders)
    or exists (select 1 from public.order_lines)
    or exists (select 1 from public.stock_movements)
    or exists (select 1 from public.payments)
    or exists (select 1 from public.credit_openings) then
    raise exception 'A rejected archive leaked partial records or ingestion altered live operational tables';
  end if;
end
$$;

rollback;
