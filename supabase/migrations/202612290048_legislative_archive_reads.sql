-- Additive archive read optimizations. No content, policies or relationships change.
-- Query-plan evidence: scripts/performance/archive-plans.mjs (isolated PostgreSQL).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Return the available filter values without transferring every document ID.
-- Invoker security is essential: the caller's underlying table RLS still applies.
create view public.legislative_archive_years
with (security_invoker = true) as
select 'ordinances'::text as collection, term_id, year
from public.ordinances
where published and content_scope = 'legislative'
group by term_id, year
union all
select 'resolutions'::text as collection, term_id, year
from public.resolutions
where published and content_scope = 'legislative'
group by term_id, year;
grant select on public.legislative_archive_years to anon, authenticated;

-- Each shape removes a measured sort for a supported public archive filter.
create index ordinances_public_date on public.ordinances (date_approved desc, id)
where published and content_scope = 'legislative';
create index ordinances_public_term_date on public.ordinances (term_id, date_approved desc, id)
where published and content_scope = 'legislative';
create index ordinances_public_year_date on public.ordinances (year, date_approved desc, id)
where published and content_scope = 'legislative';
create index resolutions_public_date on public.resolutions (date_approved desc, id)
where published and content_scope = 'legislative';
create index resolutions_public_term_date on public.resolutions (term_id, date_approved desc, id)
where published and content_scope = 'legislative';
create index resolutions_public_year_date on public.resolutions (year, date_approved desc, id)
where published and content_scope = 'legislative';

commit;
