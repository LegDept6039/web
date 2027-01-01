begin;
-- Apply after 048. A live, read-only projection bounds public global search
-- before rows leave PostgreSQL. Existing records, policies, grants on base
-- tables, relationships, publication, ordering and timestamps are unchanged.
-- The invoker retains base-table RLS. News keeps the existing published_news
-- visibility rules, including hidden barangays; services retain their RLS.
create view public.portal_search_records with (security_invoker=true) as
-- Match JavaScript trim() in documentNumberForDisplay, including legacy NBSP.
with whitespace as (
 select U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF' characters
)
select id,title,category,href,description,
 title||' '||category||' '||description as search_text,
 collection,source_group,source_date,sort_order,source_key
from (
 select n.slug::text id,n.title::text title,'News'::text category,
  '/news/'||n.slug href,n.excerpt::text description,'news'::text collection,
  1 source_group,null::date source_date,n.sort_order,n.id::text source_key
 from public.published_news n where n.published
 union all
 select 'ord-'||d.id,
  'Ordinance No. '||case when right(btrim(d.number,w.characters),length(d.year::text)+1)='-'||d.year::text
    then btrim(d.number,w.characters) else btrim(d.number,w.characters)||'-'||d.year::text end||': '||d.title,
  'Ordinance','/legislative/ordinances/'||d.id,d.summary,'ordinances',
  2,d.date_approved,0,d.id
 from public.ordinances d cross join whitespace w where d.published
 union all
 select 'res-'||d.id,
  'Resolution No. '||case when right(btrim(d.number,w.characters),length(d.year::text)+1)='-'||d.year::text
    then btrim(d.number,w.characters) else btrim(d.number,w.characters)||'-'||d.year::text end||': '||d.title,
  'Resolution','/legislative/resolutions/'||d.id,d.summary,'resolutions',
  3,d.date_approved,0,d.id
 from public.resolutions d cross join whitespace w where d.published
 union all
 select s.id,s.name,'Municipal service','/services/'||s.id,s.description,'services',
  4,null::date,s.sort_order,s.id
 from public.services s where s.published
) records;
revoke all on public.portal_search_records from public,anon,authenticated;
grant select on public.portal_search_records to anon,authenticated;
comment on view public.portal_search_records is
 'Live public search text only; security invoker preserves underlying RLS. Query with a text predicate, exact count, stable order and bounded range.';

-- Preserve the Ordinances directory's exact number/title/authorship search,
-- while returning only list columns. Every author join uses invoker RLS.
create view public.ordinance_directory with (security_invoker=true) as
with whitespace as (
 select U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF' characters
), records as (
 select o.id,o.number,o.title,o.date_approved,o.year,o.status,o.approval_mode,
  o.term_id,o.content_scope,o.published,o.author,o.co_author,
  o.author_id,o.co_author_id,o.co_author_2_id,
  case when a.id is null then null else jsonb_build_object('name',a.name) end author_record,
  case when c.id is null then null else jsonb_build_object('name',c.name) end co_author_record,
  case when c2.id is null then null else jsonb_build_object('name',c2.name) end co_author_2_record,
  btrim(o.number,w.characters) display_number,
  case when o.author_id is not null then coalesce(a.name,'') else o.author end resolved_author,
  btrim(case when o.co_author_id is not null then coalesce(c.name,'')
   when o.author_id is not null then '' else coalesce(o.co_author,'') end,w.characters) first_coauthor,
  btrim(coalesce(c2.name,''),w.characters) second_coauthor
 from public.ordinances o
 left join public.officials a on a.id=o.author_id
 left join public.officials c on c.id=o.co_author_id
 left join public.officials c2 on c2.id=o.co_author_2_id
 cross join whitespace w
 where o.published and o.content_scope='legislative'
)
select id,number,title,date_approved,year,status,approval_mode,term_id,content_scope,
 published,author,co_author,author_id,co_author_id,co_author_2_id,
 author_record,co_author_record,co_author_2_record,
 case when right(display_number,length(year::text)+1)='-'||year::text
   then display_number else display_number||'-'||year::text end||' '||title||' '||
 case when approval_mode='mass_motion' then 'Mass motion'
  else resolved_author||' '||first_coauthor||
   case when second_coauthor<>'' and second_coauthor<>first_coauthor
    then case when first_coauthor<>'' then ' ' else '' end||second_coauthor else '' end
 end search_text
from records;
revoke all on public.ordinance_directory from public,anon,authenticated;
grant select on public.ordinance_directory to anon,authenticated;
comment on view public.ordinance_directory is
 'Public Legislative ordinance list fields and exact displayed authorship search. Security invoker preserves ordinance and official RLS.';
commit;
