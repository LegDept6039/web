begin;
-- Apply after 043. A term may use its mandatory dates without a custom name.
-- Empty names default to ''. Existing names, IDs, dates, linked records,
-- committee compositions, ordering, timestamps and access remain unchanged.
-- Keep NOT NULL and the existing trimmed 150-character maximum. Date bounds,
-- nonoverlap, linked-record protection and committee creation are untouched.
alter table public.legislative_terms
 alter column name set default '',
 drop constraint legislative_terms_name_check,
 add constraint legislative_terms_name_check check(length(trim(name))<=150);
commit;
