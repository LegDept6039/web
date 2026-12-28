begin;
-- Apply after 044. Session links are optional for Legislative ordinances and
-- resolutions approved January 1, 1988 through June 30, 2025 (the 16th term).
-- Approval dates and date-based term assignment remain required. From the
-- 17th term onward (July 1, 2025), matching sessions remain mandatory.
-- An explicitly supplied session must still match the date, office and term.
-- Agenda/minutes, authorship checks, RLS and reference protections are unchanged.
-- No existing rows, IDs, dates, links, files, ordering or timestamps are rewritten.
-- Reuse the existing trigger function and timestamp/order-only bypass.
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
  -- Historical numbered documents may be seeded without a session link.
  -- Supplied links still take the same validation path below.
  if new.session_id is null and document_date>=date '1988-01-01'
    and document_date<date '2025-07-01' then return new; end if;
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
commit;
