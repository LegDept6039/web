begin;
-- Apply after 041. Derive optional numbered NAS attachments at read time.
-- No content, archive binding, URL, publication flag or timestamp is rewritten.
create function public.portal_numbered_archive_path(p_collection text, p_year integer, p_number text)
returns text language plpgsql immutable parallel safe set search_path='' as $$
declare
 number text;
 suffix text;
 folder text;
 prefix text;
 -- ECMAScript trim/\s whitespace after the ASCII controls rejected below.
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
 if pg_catalog.length(number)>80
  or number collate "C" !~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$' then return null; end if;
 folder=case p_collection when 'resolutions' then 'Resolution' else 'Ordinance' end;
 prefix=case p_collection when 'resolutions' then 'RN' else 'ON' end;
 return folder||'/'||p_year::text||'/'||prefix||number||p_year::text||'.pdf';
end;
$$;
revoke all on function public.portal_numbered_archive_path(text,integer,text) from public,anon,authenticated;
grant execute on function public.portal_numbered_archive_path(text,integer,text) to anon,authenticated;

-- Reservation checks must see unpublished bindings too. Existing migration 040
-- indexes cover only published bindings and cannot answer this question.
create index ordinances_reserved_archive_path on public.ordinances(archive_path)
 where archive_path is not null;
create index resolutions_reserved_archive_path on public.resolutions(archive_path)
 where archive_path is not null;
create index ordinances_automatic_archive_path on public.ordinances
 (public.portal_numbered_archive_path('ordinances',year,number))
 where archive_path is null and published and content_scope='legislative';
create index resolutions_automatic_archive_path on public.resolutions
 (public.portal_numbered_archive_path('resolutions',year,number))
 where archive_path is null and published and content_scope='legislative';

-- A boolean-only publication decision uses one live statement snapshot. RLS
-- intentionally hides drafts from anon; the definer may inspect their bindings
-- solely to prevent another row's automatic match from exposing a reserved PDF.
create function public.is_published_numbered_archive_pdf(p_path text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare archive_year integer;
begin
 if p_path is null
  or p_path collate "C" !~ '^(Resolution|Ordinance)/[1-9][0-9]{3}/[A-Za-z0-9][A-Za-z0-9 _().-]{0,175}[.][pP][dD][fF]$'
  or pg_catalog.strpos(p_path,'..')>0
  or p_path collate "C" ~ '[[:cntrl:]]' then return false; end if;
 archive_year=pg_catalog.split_part(p_path,'/',2)::integer;
 if pg_catalog.split_part(p_path,'/',1)='Resolution' then
  if exists(select 1 from public.resolutions where archive_path=p_path) then
   return exists(select 1 from public.resolutions where archive_path=p_path
    and published and content_scope='legislative' and year=archive_year);
  end if;
  return (select count(*)=1 from (
   select 1 from public.resolutions where archive_path is null
    and published and content_scope='legislative'
    and public.portal_numbered_archive_path('resolutions',year,number)=p_path
   limit 2
  ) candidates);
 end if;
 if exists(select 1 from public.ordinances where archive_path=p_path) then
  return exists(select 1 from public.ordinances where archive_path=p_path
   and published and content_scope='legislative' and year=archive_year);
 end if;
 return (select count(*)=1 from (
  select 1 from public.ordinances where archive_path is null
   and published and content_scope='legislative'
   and public.portal_numbered_archive_path('ordinances',year,number)=p_path
  limit 2
 ) candidates);
end;
$$;
revoke all on function public.is_published_numbered_archive_pdf(text) from public,anon,authenticated;
grant execute on function public.is_published_numbered_archive_pdf(text) to anon,authenticated;
commit;
