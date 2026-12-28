begin;
-- Apply after 046. Optional member service years are separate from the name.
-- Canonical values are '', YYYY, or YYYY–YYYY with start <= end. Existing
-- Legislative names ending in (YYYY), (YYYY–YYYY), or (YYYY-YYYY) move that
-- suffix into the field. Other names and Executive names remain unchanged.
-- Preserve IDs, authors/co-authors, committee links, photos, descriptions,
-- publication, positions, ownership, timestamps, permissions and all documents.
-- This representation-only backfill pauses ordering and timestamp triggers
-- under an exclusive lock; normal ownership, term, reference and audit guards
-- remain active. Backfilled officials each receive one ordinary audit update.
-- No stored service dates, term boundaries or membership dates are invented.

do $$ begin
 if auth.uid() is not null or current_user in ('anon','authenticated','service_role')
  or not exists(select 1 from pg_class c where c.oid='public.officials'::regclass
   and pg_has_role(current_user,c.relowner,'USAGE')) then
  raise exception 'Run migration 047 as the database owner without a staff JWT';
 end if;
end $$;
select pg_advisory_xact_lock(20261116,19);
lock table public.officials in access exclusive mode;
lock table public.departments,public.legislative_terms,public.committees,
 public.committee_master,public.ordinances,public.resolutions,public.sessions,
 public.municipal_documents in share mode;

create temporary table official_service_years_before on commit drop as
 select id,to_jsonb(o) original from public.officials o;
create temporary table official_service_years_references_before on commit drop as
 select 'departments'::text collection,id::text,to_jsonb(d) original from public.departments d
 union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
 union all select 'committees',id,to_jsonb(c) from public.committees c
 union all select 'committee_master',id::text,to_jsonb(c) from public.committee_master c
 union all select 'ordinances',id,to_jsonb(o) from public.ordinances o
 union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
 union all select 'sessions',id,to_jsonb(s) from public.sessions s
 union all select 'municipal_documents',id,to_jsonb(m) from public.municipal_documents m;
create temporary table official_service_years_triggers_before on commit drop as
 select tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) definition from pg_trigger
 where tgrelid='public.officials'::regclass and not tgisinternal;
create temporary table official_service_years_audit_before on commit drop as
 select coalesce(max(id),0) last_id from public.audit_logs;

do $$ begin
 if (select count(*) from official_service_years_triggers_before)<>8
  or exists(select 1 from (values
   ('assign_legislative_term','portal_term_assignment'),('content_audit','portal_audit'),
   ('content_owner','portal_content_ownership'),('ordered_positions','portal_check_positions'),
   ('protect_document_session_authors','protect_document_session_authors'),
   ('protect_legislative_reference','portal_protect_legislative_reference'),
   ('update_timestamp','portal_touch_updated_at'),('z_reorder','portal_reorder_content')
  ) expected(trigger_name,function_name)
  left join official_service_years_triggers_before t on t.tgname=expected.trigger_name
  where t.tgname is null or t.tgenabled<>'O'
   or t.tgfoid is distinct from to_regprocedure('public.'||expected.function_name||'()')::oid) then
  raise exception 'Unexpected officials trigger state; review before migration 047';
 end if;
end $$;

alter table public.officials
 add column service_years text not null default '',
 add constraint officials_service_years_check check(service_years='' or
  case when service_years collate "C" ~ '^[0-9]{4}(–[0-9]{4})?$' then
   length(service_years)=4 or left(service_years,4)::integer<=right(service_years,4)::integer
  else false end);

create temporary table official_service_years_values on commit drop as
 select id,parts[1] clean_name,parts[2]||case when parts[3] is null then '' else '–'||parts[3] end service_years
 from (
  select id,regexp_match(name,'^(.*[^[:space:]])[[:space:]]+[(]([0-9]{4})(?:[-–]([0-9]{4}))?[)]$') parts
  from public.officials where content_scope='legislative'
 ) candidates where parts is not null;
alter table official_service_years_values add primary key(id);

alter table public.officials disable trigger z_reorder;
alter table public.officials disable trigger update_timestamp;
update public.officials o set name=v.clean_name,service_years=v.service_years
 from official_service_years_values v where o.id=v.id;
set constraints all immediate;
alter table public.officials enable trigger update_timestamp;
alter table public.officials enable trigger z_reorder;

do $$
declare expected_updates integer;
begin
 select count(*) into expected_updates from official_service_years_values;
 if exists(select 1 from official_service_years_before b full join public.officials o using(id)
  left join official_service_years_values v on v.id=b.id
  where b.id is null or o.id is null
   or (to_jsonb(o)-array['name','service_years']) is distinct from (b.original-'name')
   or o.name is distinct from coalesce(v.clean_name,b.original->>'name')
   or o.service_years is distinct from coalesce(v.service_years,'')) then
  raise exception 'Official identity, photo, publication, ordering or timestamp preservation failed; migration 047 rolled back';
 end if;
 if exists(select 1 from official_service_years_references_before b full join (
  select 'departments'::text collection,id::text,to_jsonb(d) original from public.departments d
  union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
  union all select 'committees',id,to_jsonb(c) from public.committees c
  union all select 'committee_master',id::text,to_jsonb(c) from public.committee_master c
  union all select 'ordinances',id,to_jsonb(o) from public.ordinances o
  union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
  union all select 'sessions',id,to_jsonb(s) from public.sessions s
  union all select 'municipal_documents',id,to_jsonb(m) from public.municipal_documents m
 ) current using(collection,id) where current.original is distinct from b.original) then
  raise exception 'Linked document, committee or reference preservation failed; migration 047 rolled back';
 end if;
 if exists(
  (select * from official_service_years_triggers_before except
   select tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
    where tgrelid='public.officials'::regclass and not tgisinternal)
  union all
  (select tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
    where tgrelid='public.officials'::regclass and not tgisinternal
   except select * from official_service_years_triggers_before)
 ) then raise exception 'Official trigger restoration failed; migration 047 rolled back'; end if;
 if (select count(*) from public.audit_logs where id>(select last_id from official_service_years_audit_before)
   and entity_type='officials')<>expected_updates
  or (select count(*) from public.audit_logs a join official_service_years_values v on v.id=a.entity_id
   where a.id>(select last_id from official_service_years_audit_before) and a.entity_type='officials'
    and a.action='update' and a.user_id is null)<>expected_updates then
  raise exception 'Official service-year audit verification failed; migration 047 rolled back';
 end if;
end $$;

select 'CHECKS_PASSED' verification,count(*) officials_with_service_years_moved
from official_service_years_values;
commit;
