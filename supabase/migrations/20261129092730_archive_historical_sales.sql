create table private.historical_sales_archives (
  source_sha256 text primary key check (source_sha256 ~ '^[0-9a-f]{64}$'),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  source_metadata jsonb not null check (jsonb_typeof(source_metadata) = 'object'),
  exception_manifest jsonb not null check (jsonb_typeof(exception_manifest) = 'array'),
  sales_row_count integer not null check (sales_row_count >= 0),
  item_row_count integer not null check (item_row_count >= 0),
  archived_at timestamptz not null default clock_timestamp()
);

create table private.historical_sales_rows (
  source_sha256 text not null references private.historical_sales_archives(source_sha256),
  source_sheet text not null check (source_sheet in ('sales', 'items')),
  source_row integer not null check (source_row between 1 and 1048576),
  raw_values jsonb not null check (jsonb_typeof(raw_values) = 'array'),
  primary key (source_sha256, source_sheet, source_row)
);

alter table private.historical_sales_archives enable row level security;
alter table private.historical_sales_rows enable row level security;
revoke all on private.historical_sales_archives, private.historical_sales_rows from public, anon, authenticated;

create function private.archive_historical_sales(p_manifest jsonb)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  source_digest text := p_manifest ->> 'source_sha256';
  manifest_digest text;
  existing_digest text;
  source_section text;
  column_count integer;
begin
  if jsonb_typeof(p_manifest) is distinct from 'object'
    or p_manifest -> 'format_version' is distinct from '1'::jsonb
    or jsonb_typeof(p_manifest -> 'source_sha256') is distinct from 'string'
    or source_digest !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_manifest -> 'workbook_name') is distinct from 'string'
    or trim(p_manifest ->> 'workbook_name') = ''
    or jsonb_typeof(p_manifest -> 'sheet_names') is distinct from 'object'
    or jsonb_typeof(p_manifest -> 'columns') is distinct from 'object'
    or jsonb_typeof(p_manifest -> 'exceptions') is distinct from 'array' then
    raise exception 'Invalid historical sales archive manifest';
  end if;

  foreach source_section in array array['sales', 'items'] loop
    if jsonb_typeof(p_manifest -> source_section) is distinct from 'array'
      or jsonb_typeof(p_manifest -> 'columns' -> source_section) is distinct from 'array'
      or jsonb_typeof(p_manifest -> 'sheet_names' -> source_section) is distinct from 'string'
      or trim(p_manifest -> 'sheet_names' ->> source_section) = '' then
      raise exception 'Invalid historical sales archive sheet metadata';
    end if;
    column_count := jsonb_array_length(p_manifest -> 'columns' -> source_section);
    if column_count = 0 or exists (
      select 1 from jsonb_array_elements(p_manifest -> 'columns' -> source_section) as headers(header)
      where jsonb_typeof(header) is distinct from 'string'
    ) then
      raise exception 'Invalid historical sales source columns';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_manifest -> source_section) as row_entries(entry)
      where case
        when jsonb_typeof(entry) is distinct from 'object' then true
        when entry - array['source_row', 'raw_values'] <> '{}'::jsonb then true
        when jsonb_typeof(entry -> 'source_row') is distinct from 'number' then true
        when entry ->> 'source_row' !~ '^[1-9][0-9]{0,6}$' then true
        when (entry ->> 'source_row')::integer > 1048576 then true
        when jsonb_typeof(entry -> 'raw_values') is distinct from 'array' then true
        else jsonb_array_length(entry -> 'raw_values') <> column_count
      end
    ) then
      raise exception 'Invalid historical sales source row';
    end if;
  end loop;

  if exists (
    select 1 from jsonb_array_elements(p_manifest -> 'exceptions') as exceptions(entry)
    where case
      when jsonb_typeof(entry) is distinct from 'object' then true
      when coalesce(entry ->> 'sheet', '') not in ('sales', 'items') then true
      when jsonb_typeof(entry -> 'source_row') is distinct from 'number' then true
      when entry ->> 'source_row' !~ '^[1-9][0-9]{0,6}$' then true
      when (entry ->> 'source_row')::integer > 1048576 then true
      when jsonb_typeof(entry -> 'code') is distinct from 'string' then true
      else trim(entry ->> 'code') = ''
    end
  ) then
    raise exception 'Invalid historical sales exception';
  end if;

  manifest_digest := encode(sha256(convert_to(p_manifest::text, 'UTF8')), 'hex');
  insert into private.historical_sales_archives (
    source_sha256, manifest_sha256, source_metadata, exception_manifest, sales_row_count, item_row_count
  ) values (
    source_digest, manifest_digest, p_manifest - array['sales', 'items', 'exceptions'],
    p_manifest -> 'exceptions', jsonb_array_length(p_manifest -> 'sales'), jsonb_array_length(p_manifest -> 'items')
  )
  on conflict (source_sha256) do nothing;

  if not found then
    select a.manifest_sha256 into strict existing_digest
    from private.historical_sales_archives a where a.source_sha256 = source_digest;
    if existing_digest <> manifest_digest then
      raise exception 'Historical sales archive already exists with a different manifest';
    end if;
    return source_digest;
  end if;

  insert into private.historical_sales_rows (source_sha256, source_sheet, source_row, raw_values)
  select source_digest, sheet.name, (entry ->> 'source_row')::integer, entry -> 'raw_values'
  from (values ('sales'), ('items')) as sheet(name)
  cross join lateral jsonb_array_elements(p_manifest -> sheet.name) as row_entries(entry);

  if exists (
    select 1 from jsonb_array_elements(p_manifest -> 'exceptions') as exceptions(entry)
    where not exists (
      select 1 from private.historical_sales_rows r
      where r.source_sha256 = source_digest
        and r.source_sheet = entry ->> 'sheet'
        and r.source_row = (entry ->> 'source_row')::integer
    )
  ) then
    raise exception 'Historical sales exception refers to a missing source row';
  end if;
  return source_digest;
end
$$;

revoke all on function private.archive_historical_sales(jsonb) from public, anon, authenticated;
