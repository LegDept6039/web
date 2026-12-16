begin;
-- Apply after 042. Add an optional second co-author to future document saves.
-- No existing content, authorship, publication, IDs, timestamps, ordering,
-- relationships or attachment references are rewritten. RLS remains unchanged.
-- The existing first co-author and historical free-text fields remain intact.
-- Reuse the current trigger identities and preserve timestamp/order-only bypasses.
alter table public.ordinances
 add column co_author_2_id text references public.officials(id) on delete restrict,
 add constraint ordinances_second_coauthor check(co_author_2_id is null or
  (approval_mode='authored' and content_scope='legislative'
   and author_id is not null and co_author_id is not null
   and co_author_2_id<>author_id and co_author_2_id<>co_author_id and author_id<>co_author_id)),
 drop constraint ordinances_mass_motion_authorship,
 add constraint ordinances_mass_motion_authorship check(approval_mode<>'mass_motion' or
  (content_scope='legislative' and author_id is null and co_author_id is null and co_author_2_id is null
   and author='' and (co_author is null or co_author='')));
alter table public.resolutions
 add column co_author_2_id text references public.officials(id) on delete restrict,
 add constraint resolutions_second_coauthor check(co_author_2_id is null or
  (approval_mode='authored' and content_scope='legislative'
   and author_id is not null and co_author_id is not null
   and co_author_2_id<>author_id and co_author_2_id<>co_author_id and author_id<>co_author_id)),
 drop constraint resolutions_mass_motion_authorship,
 add constraint resolutions_mass_motion_authorship check(approval_mode<>'mass_motion' or
  (content_scope='legislative' and author_id is null and co_author_id is null and co_author_2_id is null
   and author='' and (co_author is null or co_author='')));
create index ordinances_co_author_2_id_idx on public.ordinances(co_author_2_id);
create index resolutions_co_author_2_id_idx on public.resolutions(co_author_2_id);

create or replace function public.portal_document_session_authors() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb=to_jsonb(new); document_date date; matches text[]; ref text;
begin
 perform pg_catalog.pg_advisory_xact_lock(20261116,19);
 if new.content_scope<>'legislative' then return new; end if;
 if TG_OP='UPDATE' and
  (to_jsonb(new)-array['updated_at','sort_order'])=(to_jsonb(old)-array['updated_at','sort_order']) then return new; end if;
 if TG_TABLE_NAME in ('ordinances','resolutions') then
  if r->>'co_author_2_id' is not null and
    (r->>'author_id' is null or r->>'co_author_id' is null) then
   raise exception 'Choose an author and first co-author before a second co-author' using errcode='23514';
  end if;
  if r->>'author_id'=r->>'co_author_id' or r->>'author_id'=r->>'co_author_2_id'
    or r->>'co_author_id'=r->>'co_author_2_id' then
   raise exception 'Author and co-authors must be different members' using errcode='23514';
  end if;
  foreach ref in array array[r->>'author_id',r->>'co_author_id',r->>'co_author_2_id'] loop
   if ref is not null and not exists(select 1 from public.officials where id=ref and office_id=new.office_id and content_scope='legislative' and legislative_role='SANGGUNIANG_BAYAN') then
    raise exception 'Authors and co-authors must be Sangguniang Bayan members' using errcode='23514';
   end if;
  end loop;
  document_date=(r->>'date_approved')::date;
 elsif r->>'document_type' in ('agenda','minutes') then
  document_date=(r->>'date')::date;
 else return new;
 end if;
 if new.session_id is not null then
  if not exists(select 1 from public.sessions s join public.legislative_terms t on t.id=s.term_id
    where s.id=new.session_id and s.office_id=new.office_id and s.content_scope='legislative'
    and s.date=document_date and document_date between t.start_date and t.end_date) then
   raise exception 'Session must match the document date, Legislative office and term' using errcode='23514';
  end if;
 else
  select array_agg(id) into matches from (
   select s.id from public.sessions s join public.legislative_terms t on t.id=s.term_id
   where s.office_id=new.office_id and s.content_scope='legislative' and s.date=document_date
    and document_date between t.start_date and t.end_date order by s.id limit 2
  ) candidates;
  if coalesce(cardinality(matches),0)=0 then
   raise exception 'No matching session. Create a session for this document date first' using errcode='23514';
  elsif cardinality(matches)>1 then
   raise exception 'Multiple sessions were held on this date. Choose the correct session' using errcode='23514';
  end if;
  new.session_id=matches[1];
 end if;
 return new;
end $$;
revoke all on function public.portal_document_session_authors() from public,anon,authenticated;

create or replace function public.portal_term_assignment() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb=to_jsonb(new); expected uuid; source_date date; c text; target text; linked uuid; parent_term uuid; ref text; found_ref boolean; cols text[]; t text;
begin
 perform pg_catalog.pg_advisory_xact_lock(20261116,19);
 if new.content_scope<>'legislative' then
  if new.term_id is not null then raise exception 'Only Legislative records may have a term' using errcode='23514'; end if;
  return new;
 end if;
 -- Publication reordering may touch preserved, unassigned peers. Do not
 -- force historical adoption during timestamp/order-only updates.
 if TG_OP='UPDATE' and old.term_id is null and new.term_id is null and
   (to_jsonb(new)-array['updated_at','sort_order'])=(to_jsonb(old)-array['updated_at','sort_order']) then return new; end if;
 if TG_TABLE_NAME in ('officials','committees') then
  if new.term_id is null then raise exception 'Choose a Legislative Term' using errcode='23514'; end if;
 elsif TG_TABLE_NAME='municipal_documents' and r->>'document_type' in ('agenda','minutes') then
  select term_id into expected from public.sessions where id=r->>'session_id' and office_id=new.office_id and content_scope='legislative';
  if expected is null then raise exception 'Assign the selected session to a Legislative Term first' using errcode='23514'; end if;
  new.term_id=expected;
 else
  source_date=case when TG_TABLE_NAME in ('ordinances','resolutions') then (r->>'date_approved')::date else (r->>'date')::date end;
  select id into expected from public.legislative_terms where source_date between start_date and end_date;
  if expected is null then raise exception 'No Legislative Term covers this date. Ask Superadmin to create the term first.' using errcode='23514'; end if;
  new.term_id=expected;
 end if;
 foreach c in array array['author_id','co_author_id','co_author_2_id','chair_id','vice_chair_id','member_1_id','member_2_id','member_3_id','member_4_id','committee_id','session_id'] loop
  ref=r->>c;
  if ref is not null then
   target=case c when 'committee_id' then 'committees' when 'session_id' then 'sessions' else 'officials' end;
   execute format('select term_id,true from public.%I where id=$1',target) into linked,found_ref using ref;
   if found_ref is not true or linked is distinct from new.term_id then raise exception 'Related records must belong to the same Legislative Term' using errcode='23514'; end if;
  end if;
 end loop;
 -- A parent cannot leave already assigned dependents in a different term.
 if TG_OP='UPDATE' and new.term_id is distinct from old.term_id and TG_TABLE_NAME in ('officials','committees','sessions') then
  foreach t in array array['committees','ordinances','resolutions','municipal_documents'] loop
   cols=case when TG_TABLE_NAME='officials' and t='committees' then array['chair_id','vice_chair_id','member_1_id','member_2_id','member_3_id','member_4_id']
     when TG_TABLE_NAME='officials' and t in ('ordinances','resolutions') then array['author_id','co_author_id','co_author_2_id']
     when TG_TABLE_NAME='committees' and t in ('ordinances','resolutions') then array['committee_id']
     when TG_TABLE_NAME='sessions' and t in ('ordinances','resolutions','municipal_documents') then array['session_id'] else array[]::text[] end;
   foreach c in array cols loop
    execute format('select term_id from public.%I where %I=$1 and term_id is not null and term_id<>$2 limit 1',t,c) into parent_term using old.id,new.term_id;
    if parent_term is not null then raise exception 'This record is referenced by records in another term. Preserve it and create a term-specific record.' using errcode='23514'; end if;
   end loop;
  end loop;
 end if;
 return new;
end $$;
revoke all on function public.portal_term_assignment() from public,anon,authenticated;

create or replace function public.portal_legislative_relations() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb=to_jsonb(new); c text; target text; ref text; valid boolean;
begin
 if new.content_scope<>'legislative' then
  if TG_TABLE_NAME='committees' and coalesce(r->>'chair_id',r->>'vice_chair_id',r->>'member_1_id',r->>'member_2_id',r->>'member_3_id',r->>'member_4_id') is not null
    or TG_TABLE_NAME in ('ordinances','resolutions') and coalesce(r->>'author_id',r->>'co_author_id',r->>'co_author_2_id',r->>'committee_id',r->>'session_id') is not null
    or TG_TABLE_NAME='municipal_documents' and coalesce(r->>'document_type',r->>'session_id') is not null then
   raise exception 'Legislative relationships require Legislative ownership' using errcode='42501';
  end if;
  return new;
 end if;
 if TG_TABLE_NAME in ('ordinances','resolutions') and r->>'approval_mode'<>'mass_motion'
  and r->>'author_id' is null and (TG_OP='INSERT' or to_jsonb(old)->>'author_id' is not null
   or to_jsonb(old)->>'approval_mode'='mass_motion') then
  raise exception 'Choose one author or select Mass motion' using errcode='23514';
 end if;
 if TG_TABLE_NAME='municipal_documents' and r->>'document_type' in ('agenda','minutes') and r->>'session_id' is null then
  raise exception 'Choose a session' using errcode='23514';
 end if;
 foreach c in array array['author_id','co_author_id','co_author_2_id','chair_id','vice_chair_id','member_1_id','member_2_id','member_3_id','member_4_id','committee_id','session_id'] loop
  ref=r->>c;
  if ref is not null then
   target=case c when 'committee_id' then 'committees' when 'session_id' then 'sessions' else 'officials' end;
   execute format('select exists(select 1 from public.%I where id=$1 and content_scope=''legislative'' and office_id=$2)',target) into valid using ref,new.office_id;
   if not valid then raise exception 'Related record must belong to this Legislative office' using errcode='42501'; end if;
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.portal_legislative_relations() from public,anon,authenticated;

create or replace function public.portal_protect_legislative_reference() returns trigger language plpgsql security definer set search_path='' as $$
declare t text; c text; cols text[]; referenced boolean;
begin
 if new.office_id is not distinct from old.office_id and new.content_scope is not distinct from old.content_scope then return new; end if;
 foreach t in array array['ordinances','resolutions','committees','municipal_documents'] loop
  cols=case when TG_TABLE_NAME='officials' and t in ('ordinances','resolutions') then array['author_id','co_author_id','co_author_2_id']
    when TG_TABLE_NAME='officials' and t='committees' then array['chair_id','vice_chair_id','member_1_id','member_2_id','member_3_id','member_4_id']
    when TG_TABLE_NAME='sessions' and t in ('ordinances','resolutions','municipal_documents') then array['session_id']
    when TG_TABLE_NAME='committees' and t in ('ordinances','resolutions') then array['committee_id'] else array[]::text[] end;
  foreach c in array cols loop
   execute format('select exists(select 1 from public.%I where %I=$1)',t,c) into referenced using old.id;
   if referenced then raise exception 'Referenced Legislative records cannot change office or branch' using errcode='42501'; end if;
  end loop;
 end loop;
 return new;
end $$;
revoke all on function public.portal_protect_legislative_reference() from public,anon,authenticated;

create or replace function public.protect_document_session_authors() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(20261116,19);
 if TG_TABLE_NAME='officials' then
  if new.legislative_role is distinct from old.legislative_role and new.legislative_role is distinct from 'SANGGUNIANG_BAYAN'
   and (exists(select 1 from public.ordinances where content_scope='legislative' and (author_id=old.id or co_author_id=old.id or co_author_2_id=old.id))
    or exists(select 1 from public.resolutions where content_scope='legislative' and (author_id=old.id or co_author_id=old.id or co_author_2_id=old.id))) then
   raise exception 'An author or co-author must remain a Sangguniang Bayan member. Preserve the historical official record' using errcode='23514';
  end if;
 elsif new.date is distinct from old.date then
  if exists(select 1 from public.ordinances where content_scope='legislative' and session_id=old.id and date_approved<>new.date)
   or exists(select 1 from public.resolutions where content_scope='legislative' and session_id=old.id and date_approved<>new.date)
   or exists(select 1 from public.municipal_documents where content_scope='legislative' and document_type in ('agenda','minutes') and session_id=old.id and date<>new.date) then
   raise exception 'This session date is used by linked documents. Preserve it and create a separate session' using errcode='23514';
  end if;
 end if;
 return new;
end $$;
revoke all on function public.protect_document_session_authors() from public,anon,authenticated;
commit;
