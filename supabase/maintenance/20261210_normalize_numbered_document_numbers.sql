-- One-time maintenance after migrations 001-041; compatible with 042 too.
-- Run as the SQL Editor owner.
-- PREVIEW ONLY by default: the final ROLLBACK undoes the repair and its audits.
-- Review the returned counts and every old_number -> new_number first. To apply
-- the same reviewed repair, replace ONLY the final ROLLBACK with COMMIT and rerun.
-- Export the reviewed mapping before applying; retain it for targeted recovery.
-- This is not a schema migration and must not be run by migration automation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
lock table public.ordinances,public.resolutions in access exclusive mode;

create temporary table number_cleanup_before on commit drop as
 select 'ordinances'::text collection,id,to_jsonb(r) original_row
 from public.ordinances r
 union all
 select 'resolutions',id,to_jsonb(r) from public.resolutions r;
alter table number_cleanup_before add primary key(collection,id);

-- These four padding corrections were reviewed and explicitly requested.
-- They intentionally change the automatic NAS filename; no other digit string
-- is padded. Exact IDs/year/old/new prevent this exception spreading elsewhere.
create temporary table number_cleanup_padding (
 collection text not null,id text not null,year integer not null,
 old_number text not null,new_number text not null,primary key(collection,id)
) on commit drop;
insert into number_cleanup_padding values
 ('ordinances','coastal-protection',2025,'12-2025','012'),
 ('ordinances','water-safety',2026,'01-2026','001'),
 ('ordinances','solid-waste',2026,'02-2026','002'),
 ('ordinances','local-enterprise',2026,'03-2026','003');

-- Otherwise keep the original digits, including leading zeros. A suffix is
-- removed only when it is exactly the record's own year. No text is guessed.
create temporary table number_cleanup_targets on commit drop as
 select b.collection,b.id,(b.original_row->>'year')::integer as year,
  b.original_row->>'number' old_number,
  coalesce(p.new_number,left(b.original_row->>'number',length(b.original_row->>'number')-5)) new_number,
  b.original_row->>'archive_path' archive_path
 from number_cleanup_before b left join number_cleanup_padding p
  on p.collection=b.collection and p.id=b.id
   and p.year=(b.original_row->>'year')::integer and p.old_number=b.original_row->>'number'
 where b.original_row->>'content_scope'='legislative'
  and (b.original_row->>'number') collate "C" ~ '^[0-9]+-[1-9][0-9]{3}$'
  and right(b.original_row->>'number',4)=b.original_row->>'year';
alter table number_cleanup_targets add primary key(collection,id);

-- Session-private copy of the numbered archive grammar, so 042 is optional.
-- This pure helper reads no records and is removed before the transaction ends.
create function pg_temp.number_cleanup_archive_path(p_collection text,p_year integer,p_number text)
returns text language plpgsql immutable parallel safe set search_path='' as $$
declare
 number text; suffix text;
 whitespace constant text := U&'\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 if p_collection is null or p_collection not in ('ordinances','resolutions')
  or p_year is null or p_year not between 1000 and 9999 or p_number is null
  or p_number collate "C" ~ '[[:cntrl:]]' then return null; end if;
 number=pg_catalog.btrim(p_number,whitespace);
 number=pg_catalog.regexp_replace(number collate "C",
  '^(Resolution|Ordinance)['||whitespace||']+(No[.]?['||whitespace||']*)?','','i');
 suffix=pg_catalog.substring(number,'-([1-9][0-9]{3})$');
 if suffix is not null then
  if suffix<>p_year::text then return null; end if;
  number=pg_catalog.left(number,pg_catalog.length(number)-5);
 end if;
 if pg_catalog.length(number)>80 or number collate "C" !~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$'
  then return null; end if;
 return case p_collection when 'resolutions' then 'Resolution/' else 'Ordinance/' end
  ||p_year::text||'/'||case p_collection when 'resolutions' then 'RN' else 'ON' end
  ||number||p_year::text||'.pdf';
end $$;

-- A known clean number or another canonical spelling must not be collapsed
-- silently. Drafts reserve their identities too; publication is not a filter.
-- Compare the FINAL proposed number of every peer, including padded targets.
create temporary table number_cleanup_final_rows on commit drop as
 select b.collection,b.id,b.original_row,
  coalesce(t.new_number,b.original_row->>'number') final_number
 from number_cleanup_before b left join number_cleanup_targets t using(collection,id);
create temporary table number_cleanup_conflicts on commit drop as
 select t.collection,t.id,t.old_number,t.new_number,t.year,b.id conflicting_id,
  b.original_row->>'number' conflicting_number,b.final_number conflicting_final_number
 from number_cleanup_targets t join number_cleanup_final_rows b
  on b.collection=t.collection and b.id<>t.id
 where b.original_row->>'content_scope'='legislative'
  and (b.original_row->>'year')::integer=t.year
  and (b.final_number=t.new_number
   or pg_temp.number_cleanup_archive_path(t.collection,t.year,b.final_number)
    =pg_temp.number_cleanup_archive_path(t.collection,t.year,t.new_number));

create temporary table number_cleanup_triggers on commit drop as
 select t.tgrelid,t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid) definition
 from pg_trigger t where t.tgrelid in ('public.ordinances'::regclass,'public.resolutions'::regclass)
  and not t.tgisinternal;
create temporary table number_cleanup_expected_triggers on commit drop as
 select table_name,trigger_name,function_name
 from (values('ordinances'),('resolutions')) tables(table_name)
 cross join (values
  ('a_document_session_authors','portal_document_session_authors'),
  ('assign_legislative_term','portal_term_assignment'),
  ('content_audit','portal_audit'),
  ('content_owner','portal_content_ownership'),
  ('legislative_relations','portal_legislative_relations'),
  ('ordered_positions','portal_check_positions'),
  ('update_timestamp','portal_touch_updated_at'),
  ('z_reorder','portal_reorder_content')
 ) triggers(trigger_name,function_name);
create temporary table number_cleanup_audit_before on commit drop as
 select coalesce(max(id),0) last_id from public.audit_logs;

-- Fail before changing records if the installed schema/guard state differs
-- from the reviewed 001-042 schema. Do not guess how an extra trigger behaves.
do $$
begin
 if exists(
  select 1 from number_cleanup_padding p left join number_cleanup_before b using(collection,id)
  where b.id is null or b.original_row->>'content_scope'<>'legislative'
   or (b.original_row->>'year')::integer<>p.year
   or b.original_row->>'number' not in (p.old_number,p.new_number)
 ) then
  raise exception 'A reviewed padding record is missing or has changed identity; no correction was applied. Review the four exact records.';
 end if;
 if exists(
  select 1 from number_cleanup_padding p join number_cleanup_before b using(collection,id)
  where b.original_row->>'number'=p.old_number and coalesce(b.original_row->>'archive_path','')<>''
 ) then
  raise exception 'A reviewed padding record has an explicit archive binding; no correction was applied. Review its attachment before changing its number.';
 end if;
 if (select count(*) from number_cleanup_targets)>250 then
  raise exception 'More than 250 matching documents; no correction was applied. Review the scope.';
 end if;
 if exists(select 1 from number_cleanup_conflicts) then
  raise exception 'Duplicate number or canonical PDF identity; no correction was applied. Review conflicting records.';
 end if;
 if exists(select 1 from number_cleanup_targets t where
  pg_temp.number_cleanup_archive_path(t.collection,t.year,t.old_number) is distinct from
  pg_temp.number_cleanup_archive_path(t.collection,t.year,t.new_number)
  and not exists(select 1 from number_cleanup_padding p where p.collection=t.collection
   and p.id=t.id and p.year=t.year and p.old_number=t.old_number and p.new_number=t.new_number)) then
  raise exception 'A correction would change the canonical archive identity; no correction was applied.';
 end if;
 if (select count(*) from number_cleanup_triggers)<>16 or exists(
  select 1 from number_cleanup_expected_triggers e
  left join number_cleanup_triggers t
   on t.tgrelid=to_regclass('public.'||e.table_name) and t.tgname=e.trigger_name
  where t.tgname is null or t.tgenabled<>'O'
   or t.tgfoid is distinct from to_regprocedure('public.'||e.function_name||'()')::oid
 ) then
  raise exception 'Unexpected, missing or disabled document trigger; no correction was applied. Review the installed schema.';
 end if;
end $$;

-- These six triggers enforce authoring workflows or rewrite unrelated values.
-- Pause them only under the table locks; keep audit and deferred order checks.
-- DISABLE/ENABLE is transactional: any error or final ROLLBACK restores states.
do $$ declare r record; begin
 for r in select e.* from number_cleanup_expected_triggers e
  where e.trigger_name not in ('content_audit','ordered_positions')
  order by e.table_name,e.trigger_name loop
  execute format('alter table public.%I disable trigger %I',r.table_name,r.trigger_name);
 end loop;
end $$;

update public.ordinances r set number=t.new_number
 from number_cleanup_targets t where t.collection='ordinances' and r.id=t.id;
update public.resolutions r set number=t.new_number
 from number_cleanup_targets t where t.collection='resolutions' and r.id=t.id;
-- Drain the still-enabled deferred checks before ALTER TABLE restores triggers.
set constraints all immediate;

do $$ declare r record; begin
 for r in select e.* from number_cleanup_expected_triggers e
  where e.trigger_name not in ('content_audit','ordered_positions')
  order by e.table_name,e.trigger_name loop
  execute format('alter table public.%I enable trigger %I',r.table_name,r.trigger_name);
 end loop;
end $$;

-- Assert the complete tables: no row additions/removals, and number is the only
-- changed value in reviewed target rows. Timestamp, links and files stay intact.
do $$
begin
 if exists(
  with current_rows as (
   select 'ordinances'::text collection,id,to_jsonb(r) current_row from public.ordinances r
   union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
  ), expected_rows as (
   select b.collection,b.id,case when t.id is null then b.original_row
    else jsonb_set(b.original_row,'{number}',to_jsonb(t.new_number)) end expected_row
   from number_cleanup_before b left join number_cleanup_targets t using(collection,id)
  )
  select 1 from expected_rows e full join current_rows c using(collection,id)
  where e.expected_row is distinct from c.current_row
 ) then raise exception 'Preservation check failed; roll back the correction.'; end if;
 if exists(
  (select tgrelid,tgname,tgenabled,tgfoid,definition from number_cleanup_triggers
   except
   select t.tgrelid,t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid)
   from pg_trigger t where t.tgrelid in ('public.ordinances'::regclass,'public.resolutions'::regclass)
    and not t.tgisinternal)
  union all
  (select t.tgrelid,t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid)
   from pg_trigger t where t.tgrelid in ('public.ordinances'::regclass,'public.resolutions'::regclass)
    and not t.tgisinternal
   except select tgrelid,tgname,tgenabled,tgfoid,definition from number_cleanup_triggers)
 ) then raise exception 'Trigger restoration check failed; roll back the correction.'; end if;
 if (select count(*) from public.audit_logs a join number_cleanup_targets t
  on a.entity_type=t.collection and a.entity_id=t.id and a.action='update'
  where a.id>(select last_id from number_cleanup_audit_before))
  <>(select count(*) from number_cleanup_targets) then
  raise exception 'Audit check failed; roll back the correction.';
 end if;
end $$;

-- The result is a reviewable backup mapping. With the default final ROLLBACK,
-- these are proposed changes only; the permanent tables and audits stay intact.
select 'CHECKS_PASSED' verification,coalesce(collection,'ALL') collection,year,count(*) affected
from number_cleanup_targets group by grouping sets((collection,year),())
order by collection,year;
select collection,year,count(*) over(partition by collection,year) affected_in_group,
 count(*) over() affected_total,id,old_number,new_number,archive_path,
 'PASS: number only; timestamps, IDs, relationships, publication and files preserved' verification
from number_cleanup_targets order by collection,year,old_number,id;

drop function pg_temp.number_cleanup_archive_path(text,integer,text);
ROLLBACK;
