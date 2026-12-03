begin;
-- Optional external archive references. Existing content, uploaded URLs,
-- publication state, permissions, IDs and timestamps remain unchanged.
alter table public.ordinances add column archive_path text;
alter table public.resolutions add column archive_path text;

alter table public.ordinances add constraint ordinances_archive_path_shape check (
 archive_path is null or (
  content_scope='legislative' and year between 1000 and 9999
  and archive_path collate "C" ~ '^Ordinance/[1-9][0-9]{3}/[A-Za-z0-9][A-Za-z0-9 _().-]{0,175}[.][pP][dD][fF]$'
  and split_part(archive_path,'/',2)=year::text
  and position('..' in archive_path)=0
  and archive_path !~ '[[:cntrl:]]'
 )
);
alter table public.resolutions add constraint resolutions_archive_path_shape check (
 archive_path is null or (
  content_scope='legislative' and year between 1000 and 9999
  and archive_path collate "C" ~ '^Resolution/[1-9][0-9]{3}/[A-Za-z0-9][A-Za-z0-9 _().-]{0,175}[.][pP][dD][fF]$'
  and split_part(archive_path,'/',2)=year::text
  and position('..' in archive_path)=0
  and archive_path !~ '[[:cntrl:]]'
 )
);

create index ordinances_published_archive_path on public.ordinances(archive_path)
 where archive_path is not null and published and content_scope='legislative';
create index resolutions_published_archive_path on public.resolutions(archive_path)
 where archive_path is not null and published and content_scope='legislative';
commit;
