-- Content import from Pinamungajan_SB_2025_Agenda_Dates.xlsx, first sheet.
-- User selected July-December only. No January-June dates are imported.
-- Run this ENTIRE file in Supabase SQL Editor as database owner.
-- Requires the existing published-session guards (031+); tested through 044.
-- Prepared and checked locally; NOT applied to the hosted database.
-- 25 numbered sessions: 23 Regular and 2 Special. Reviewed live state has
-- 24 new sessions and one existing 6th REGULAR SESSION on August 4, 2025.
-- Existing sessions, names, IDs, links, timestamps and positions stay unchanged.
-- New names use ordinals, e.g. 21st Regular Session and 1st Special Session.
-- User corrected July 1's title to 1st Inaugural Session. Its number remains 1
-- and its stored type remains Regular session under the existing session types.
-- Blank types, holidays, no-entry dates and work suspension are excluded.
-- Spreadsheet 'Inferred' source dates are included as supplied by the user.
-- Exact reruns reuse matching sessions. Any conflict aborts the entire import.
-- No agenda/minutes documents, files, terms, users or permissions are created.
-- Only ordering is paused under lock; ownership, term, reference and audit
-- guards remain active. No staff identity is impersonated.
begin;
set local standard_conforming_strings=on;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$ begin
 if auth.uid() is not null or current_user in ('anon','authenticated','service_role')
  or not exists(select 1 from pg_class c where c.oid='public.sessions'::regclass
   and pg_has_role(current_user,c.relowner,'USAGE')) then
  raise exception 'Run this import as the SQL Editor database owner without a staff JWT';
 end if;
end $$;

select pg_advisory_xact_lock(20261116,19);
lock table public.sessions in access exclusive mode;
lock table public.departments,public.legislative_terms,public.ordinances,
 public.resolutions,public.municipal_documents in share mode;

create temporary table session_seed(
 source_row integer primary key,number integer not null check(number>0),
 date date not null,type text not null,name text not null,
 session_id text,reused boolean not null default false,
 unique(number,type),unique(date,type)
) on commit drop;
insert into session_seed(source_row,number,date,type,name) values
 (6,1,date '2025-07-01','Regular session','1st Inaugural Session'),
 (7,2,date '2025-07-07','Regular session','2nd Regular Session'),
 (8,3,date '2025-07-14','Regular session','3rd Regular Session'),
 (9,4,date '2025-07-21','Regular session','4th Regular Session'),
 (10,5,date '2025-07-28','Regular session','5th Regular Session'),
 (11,6,date '2025-08-04','Regular session','6th Regular Session'),
 (12,7,date '2025-08-11','Regular session','7th Regular Session'),
 (13,8,date '2025-08-18','Regular session','8th Regular Session'),
 (15,9,date '2025-09-01','Regular session','9th Regular Session'),
 (16,10,date '2025-09-08','Regular session','10th Regular Session'),
 (18,11,date '2025-09-22','Regular session','11th Regular Session'),
 (19,12,date '2025-09-29','Regular session','12th Regular Session'),
 (20,13,date '2025-10-06','Regular session','13th Regular Session'),
 (21,14,date '2025-10-13','Regular session','14th Regular Session'),
 (22,15,date '2025-10-20','Regular session','15th Regular Session'),
 (23,16,date '2025-10-27','Regular session','16th Regular Session'),
 (24,17,date '2025-11-03','Regular session','17th Regular Session'),
 (25,18,date '2025-11-10','Regular session','18th Regular Session'),
 (26,19,date '2025-11-17','Regular session','19th Regular Session'),
 (27,20,date '2025-11-24','Regular session','20th Regular Session'),
 (28,21,date '2025-12-01','Regular session','21st Regular Session'),
 (30,1,date '2025-12-09','Special session','1st Special Session'),
 (31,22,date '2025-12-15','Regular session','22nd Regular Session'),
 (32,23,date '2025-12-22','Regular session','23rd Regular Session'),
 (33,2,date '2025-12-26','Special session','2nd Special Session');

create temporary table session_seed_before on commit drop as
 select id,to_jsonb(s) original from public.sessions s;
create temporary table session_seed_references_before on commit drop as
 select 'departments' collection,id::text,to_jsonb(d) original from public.departments d
 union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
 union all select 'ordinances',id,to_jsonb(o) from public.ordinances o
 union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
 union all select 'municipal_documents',id,to_jsonb(m) from public.municipal_documents m;
create temporary table session_seed_triggers_before on commit drop as
 select tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) definition from pg_trigger
 where tgrelid='public.sessions'::regclass and not tgisinternal;
create temporary table session_seed_audit_before on commit drop as
 select coalesce(max(id),0) last_id from public.audit_logs;

create function pg_temp.session_seed_number(value text) returns text
language sql immutable set search_path='' as $$
 select case when pg_catalog.btrim(value) ~ '^[0-9]+$'
  then coalesce(nullif(pg_catalog.ltrim(pg_catalog.btrim(value),'0'),''),'0') end;
$$;

do $$
declare seed record; matches integer; found_id text; saved public.sessions%rowtype;
begin
 if (select count(*) from public.departments where department='legislative' and active and archived_at is null)<>1
  or not exists(select 1 from public.departments
   where id='dcc6ea43-a332-45dc-90c1-bbfc5e180646' and name='Legislative Access'
    and department='legislative' and active and archived_at is null) then
  raise exception 'Reviewed Legislative Access office is missing or changed';
 end if;
 if not exists(select 1 from public.legislative_terms
  where id='4a551127-9393-41b8-8b55-e42c88279751'
   and start_date=date '2025-07-01' and end_date=date '2028-06-30') then
  raise exception 'Reviewed 17th term dates are missing or changed';
 end if;
 if (select count(*) from session_seed_triggers_before)<>8
  or exists(select 1 from (values
   ('assign_legislative_term','portal_term_assignment'),('content_audit','portal_audit'),
   ('content_owner','portal_content_ownership'),('ordered_positions','portal_check_positions'),
   ('protect_document_session_authors','protect_document_session_authors'),
   ('protect_legislative_reference','portal_protect_legislative_reference'),
   ('update_timestamp','portal_touch_updated_at'),('z_reorder','portal_reorder_content')
  ) expected(trigger_name,function_name)
  left join session_seed_triggers_before t on t.tgname=expected.trigger_name
  where t.tgname is null or t.tgenabled<>'O'
   or t.tgfoid is distinct from to_regprocedure('public.'||expected.function_name||'()')::oid) then
  raise exception 'Unexpected session trigger state; review before importing';
 end if;
 if (select count(*) from session_seed)<>25
  or (select count(*) from session_seed where type='Regular session')<>23
  or (select count(*) from session_seed where type='Special session')<>2
  or exists(select 1 from session_seed where date not between date '2025-07-01' and date '2025-12-31'
   or (source_row=6 and (date<>date '2025-07-01' or number<>1 or type<>'Regular session'))
   or name<>case when source_row=6 then '1st Inaugural Session' else
    number::text||case when number%100 between 11 and 13 then 'th'
    when number%10=1 then 'st' when number%10=2 then 'nd' when number%10=3 then 'rd' else 'th' end
    ||' '||case type when 'Regular session' then 'Regular' when 'Special session' then 'Special' else 'INVALID' end||' Session' end) then
  raise exception 'Source session count, dates, types or ordinal titles are invalid';
 end if;
 for seed in select * from session_seed order by source_row loop
  select count(*),min(s.id) into matches,found_id from public.sessions s
   where s.content_scope='legislative' and s.type=seed.type and
    (s.date=seed.date or (s.term_id='4a551127-9393-41b8-8b55-e42c88279751'
     and pg_temp.session_seed_number(s.number)=seed.number::text));
  if matches>1 then
   raise exception 'Spreadsheet row % matches multiple saved sessions; no changes committed',seed.source_row;
  end if;
  if matches=1 then
   select * into strict saved from public.sessions where id=found_id;
   if saved.office_id is distinct from 'dcc6ea43-a332-45dc-90c1-bbfc5e180646'::uuid
    or saved.term_id is distinct from '4a551127-9393-41b8-8b55-e42c88279751'::uuid
    or saved.date<>seed.date or pg_temp.session_seed_number(saved.number) is distinct from seed.number::text
    or lower(regexp_replace(trim(saved.name),'[[:space:]]+',' ','g')) is distinct from lower(seed.name)
    or not saved.published or saved.is_sample then
    raise exception 'Spreadsheet row % conflicts with an existing session; preserve and review',seed.source_row;
   end if;
  end if;
  update session_seed set session_id=coalesce(found_id,gen_random_uuid()::text),reused=(matches=1)
   where source_row=seed.source_row;
 end loop;
end $$;

-- Append new records without moving or retimestamping any existing session.
alter table public.sessions disable trigger z_reorder;
insert into public.sessions(id,name,number,date,type,description,agenda,image,
 is_sample,published,sort_order,office_id,content_scope,term_id)
select s.session_id,s.name,s.number::text,s.date,s.type,'',array[]::text[],
 '/images/department-placeholder.svg',false,true,
 (select coalesce(max(p.sort_order),0) from public.sessions p
  where p.published and p.content_scope='legislative'
   and p.office_id='dcc6ea43-a332-45dc-90c1-bbfc5e180646')
 +row_number() over(order by s.source_row),
 'dcc6ea43-a332-45dc-90c1-bbfc5e180646','legislative','4a551127-9393-41b8-8b55-e42c88279751'
from session_seed s where not s.reused order by s.source_row;
set constraints all immediate;
alter table public.sessions enable trigger z_reorder;

do $$
declare expected_new integer;
begin
 select count(*) into expected_new from session_seed where not reused;
 if exists(select 1 from session_seed_before b left join public.sessions s using(id)
  where to_jsonb(s) is distinct from b.original)
  or (select count(*) from public.sessions)<>(select count(*) from session_seed_before)+expected_new then
  raise exception 'Existing session preservation or new session count check failed';
 end if;
 if exists(select 1 from session_seed_references_before b full join (
  select 'departments' collection,id::text,to_jsonb(d) original from public.departments d
  union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
  union all select 'ordinances',id,to_jsonb(o) from public.ordinances o
  union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
  union all select 'municipal_documents',id,to_jsonb(m) from public.municipal_documents m
 ) current using(collection,id) where current.original is distinct from b.original) then
  raise exception 'Existing documents or reference records changed; no changes committed';
 end if;
 if exists(
  (select * from session_seed_triggers_before except
   select tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
    where tgrelid='public.sessions'::regclass and not tgisinternal)
  union all
  (select tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
    where tgrelid='public.sessions'::regclass and not tgisinternal
   except select * from session_seed_triggers_before)
 ) then raise exception 'Session trigger restoration check failed'; end if;
 if exists(select 1 from session_seed seed left join public.sessions s on s.id=seed.session_id
  where s.id is null or s.date<>seed.date or s.type<>seed.type
   or pg_temp.session_seed_number(s.number) is distinct from seed.number::text
   or lower(regexp_replace(trim(s.name),'[[:space:]]+',' ','g')) is distinct from lower(seed.name)
   or s.office_id is distinct from 'dcc6ea43-a332-45dc-90c1-bbfc5e180646'::uuid
   or s.term_id is distinct from '4a551127-9393-41b8-8b55-e42c88279751'::uuid
   or s.content_scope<>'legislative' or not s.published or s.is_sample
   or (not seed.reused and (s.description<>'' or s.agenda<>array[]::text[]
    or s.image<>'/images/department-placeholder.svg' or s.name<>seed.name))) then
  raise exception 'Saved session verification failed; no changes committed';
 end if;
 if (select count(*) from public.audit_logs where id>(select last_id from session_seed_audit_before)
   and entity_type='sessions')<>expected_new
  or (select count(*) from public.audit_logs a join session_seed s on a.entity_id=s.session_id and not s.reused
   where a.id>(select last_id from session_seed_audit_before) and a.entity_type='sessions'
    and a.action='insert' and a.user_id is null and a.office_id='dcc6ea43-a332-45dc-90c1-bbfc5e180646')<>expected_new then
  raise exception 'New session audit verification failed; no changes committed';
 end if;
end $$;

select 'CHECKS_PASSED' verification,count(*) source_sessions,
 count(*) filter(where not reused) inserted_sessions,count(*) filter(where reused) reused_unchanged
from session_seed;
select seed.source_row,s.id,s.name,s.number,s.type,to_char(s.date,'FMMonth FMDD, YYYY') date,
 case when seed.reused then 'REUSED_UNCHANGED' else 'INSERTED_PUBLISHED' end result
from session_seed seed join public.sessions s on s.id=seed.session_id order by s.date desc,s.id;
drop function pg_temp.session_seed_number(text);
commit;
