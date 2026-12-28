begin;
-- Apply after 045. Session links are optional for Legislative ordinances,
-- resolutions, agendas and minutes on every date. Omitted links stay NULL,
-- even when one or more sessions share the date; the editor offers matches.
-- Supplied links must still match the document date, Legislative office and
-- term. Dates and date-based term assignment remain required, including for
-- agendas/minutes without a session. Authorship, reference guards and RLS stay
-- unchanged. No existing rows, IDs, names, links, files, publication, ordering
-- or timestamps are rewritten. Reuse all existing trigger identities and the
-- timestamp/order-only bypasses.
create or replace function public.portal_document_session_authors() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb=to_jsonb(new); document_date date; ref text;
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
-- Unlinked agendas/minutes must remain inside their date-assigned term.
create or replace function public.protect_term_dates() returns trigger language plpgsql security definer set search_path='' as $$
declare t text; col text; invalid boolean;
begin
 perform pg_catalog.pg_advisory_xact_lock(20261116,19);
 if TG_OP='UPDATE' then
  if new.id<>old.id then raise exception 'Term IDs cannot change' using errcode='23514'; end if;
  foreach t in array array['sessions','ordinances','resolutions','municipal_documents'] loop
   col=case when t in ('ordinances','resolutions') then 'date_approved' else 'date' end;
   execute format('select exists(select 1 from public.%I where term_id=$1 and %I not between $2 and $3)',t,col)
    into invalid using old.id,new.start_date,new.end_date;
   if invalid then raise exception 'These dates exclude linked records. Keep dates covering the assigned records.' using errcode='23514'; end if;
  end loop;
 end if;
 return new;
end $$;
revoke all on function public.protect_term_dates() from public,anon,authenticated;
commit;
