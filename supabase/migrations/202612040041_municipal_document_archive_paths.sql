begin;
-- Optional archive attachments for the existing Legislative Agenda/Minutes
-- records. Preserve legacy URLs, content, publication, ownership and timestamps.
alter table public.municipal_documents add column archive_path text;

alter table public.municipal_documents
 add constraint municipal_documents_archive_path_shape check (
  archive_path is null or (
   content_scope='legislative'
   and document_type is not null and document_type in ('agenda','minutes')
   and extract(year from date) between 1000 and 9999
   and archive_path collate "C" ~ '^(Agenda|Minutes)/[1-9][0-9]{3}/[A-Za-z0-9][A-Za-z0-9 _().-]{0,175}[.][pP][dD][fF]$'
   and split_part(archive_path,'/',1)=case document_type
    when 'agenda' then 'Agenda' when 'minutes' then 'Minutes' else '' end
   and split_part(archive_path,'/',2)=extract(year from date)::text
   and position('..' in archive_path)=0
   and archive_path !~ '[[:cntrl:]]'
  )
 );

-- Date-based filenames belong to one retained record, including drafts. A
-- soft-deleted binding can be reused without exposing the deleted record.
create unique index municipal_documents_active_archive_path
 on public.municipal_documents(archive_path)
 where archive_path is not null and deleted_at is null;

create index municipal_documents_published_archive_path
 on public.municipal_documents(archive_path)
 where archive_path is not null and published and deleted_at is null
  and content_scope='legislative' and document_type in ('agenda','minutes');
commit;
