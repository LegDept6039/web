-- One-time final council roster correction, reviewed 2026-12-28.
-- Source: Pinamungajan_SB_Roster_1986-2028_Final.xlsx, Roster by term.
-- Source SHA256: b979a168a8619b25c0754652b5bb5faa56ad12cb2635cbe15bcbf438f6806317
-- Run the ENTIRE contents in Supabase SQL Editor as database owner after 046.
-- Superseded after 047 moves service years into their own field; do not rerun
-- this historical name-format import after applying 047.
-- NOT a schema migration. Prepared locally; not applied by creating this file.
-- User authorized updating saved roster records now. The final workbook replaces
-- the earlier 1986-2028 roster proposals. The user explicitly retained these
-- earlier spellings: F38 Marino P. De Garcia; F41 Apolonio C. Ygay Jr.
-- 159 final roster records: retain 149 existing IDs and add 10 missing same-term
-- identities. Keep 1982-1986 and every other out-of-scope official unchanged.
-- Ex Officio service years appear only where expressly supplied in the workbook.
-- Existing descriptions/photos are preserved; append a missing ABC/SKF role line.
-- Preserve Jose L. Taping's ID/name/history as unpublished. New Jose L. Intong
-- takes his published position in 1998-2001; nine other new records append.
-- Never rename one person into another, merge Jeffrey/Jeffrey Anthony, delete,
-- seed documents/sessions, change terms, or rewrite linked references or files.
-- Do not rerun the superseded historical council seed after this correction.
-- Only z_reorder is paused under an exclusive lock. All other guards remain on.
-- Conflicts abort the entire transaction. Exact reruns do no content/audit writes.
begin;
set local standard_conforming_strings=on;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$ begin
 if exists(select 1 from pg_attribute where attrelid='public.officials'::regclass
  and attname='service_years' and not attisdropped) then
  raise exception 'This roster import is superseded after migration 047; service years must remain separate from names';
 end if;
 if auth.uid() is not null or current_user in ('anon','authenticated','service_role')
  or not exists(select 1 from pg_class c where c.oid='public.officials'::regclass
   and pg_has_role(current_user,c.relowner,'USAGE')) then
  raise exception 'Run this reviewed roster only as the SQL Editor database owner without a staff JWT';
 end if;
end $$;
select pg_advisory_xact_lock(20261116,19);
lock table public.officials in access exclusive mode;
lock table public.departments,public.legislative_terms,public.committees,
 public.committee_master,public.ordinances,public.resolutions,public.sessions,
 public.municipal_documents in share mode;

create temporary table final_council_context(office_id uuid,office_name text,
 retired_id text,retired_name text,retired_term uuid,replacement_id text,
 original_max_position integer,retired_position integer,retire_changed boolean default false) on commit drop;
insert into final_council_context(office_id,office_name,retired_id,retired_name,retired_term,replacement_id) values
 (E'dcc6ea43-a332-45dc-90c1-bbfc5e180646'::uuid,E'Legislative Access',E'35732787-18e3-41ae-9488-89432860fb05',E'Hon. Jose L. Taping',E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'fe15a5d6-3450-4148-8005-3f081dabd23d');
create temporary table final_council_terms(id uuid primary key,start_date date,end_date date) on commit drop;
insert into final_council_terms values
 (E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,date '1986-07-01',date '1989-06-30'),
 (E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,date '1989-07-01',date '1992-06-30'),
 (E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,date '1992-07-01',date '1995-06-30'),
 (E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,date '1995-07-01',date '1998-06-30'),
 (E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,date '1998-07-01',date '2001-06-30'),
 (E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,date '2001-07-01',date '2004-06-30'),
 (E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,date '2004-07-01',date '2007-06-30'),
 (E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,date '2007-07-01',date '2010-06-30'),
 (E'ec1048ef-211c-4886-b56a-765057006667'::uuid,date '2010-07-01',date '2013-06-30'),
 (E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,date '2013-07-01',date '2016-06-30'),
 (E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,date '2016-07-01',date '2019-06-30'),
 (E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,date '2019-07-01',date '2022-06-30'),
 (E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,date '2022-07-01',date '2025-06-30'),
 (E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,date '2025-07-01',date '2028-06-30');
create temporary table final_council_seed(
 sequence integer primary key,source_cell text not null,official_id text unique not null,
 existing_hint boolean not null,term_id uuid not null,name text not null,base_name text not null,
 legislative_role text not null,position_description text not null,accepted_names text[] not null,
 was_existing boolean not null default false,expected_description text,expected_position integer,
 planned_action text
) on commit drop;
insert into final_council_seed(sequence,source_cell,official_id,existing_hint,term_id,name,base_name,legislative_role,position_description,accepted_names) values
 (1,E'C6',E'0ecfd4a9-5328-4ef1-a14a-79dfcdb62a18',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Apolonio M. Ygay Sr.',E'Hon. Apolonio M. Ygay Sr.',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Apolonio M. Ygay Sr.']::text[]),
 (2,E'C7',E'5eecf9cc-8e6a-4375-bd0e-2f89ce8057c7',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Mario Mercado',E'Hon. Mario Mercado',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Mario Mercado']::text[]),
 (3,E'C8',E'1f9a8bbe-5dae-4f7e-81f3-d18724a5086d',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Mario Gaviola (1986–1987)',E'Hon. Mario Gaviola',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Mario Gaviola',E'Hon. Mario Gaviola (1986–1987)']::text[]),
 (4,E'C9',E'4ea06970-8d8b-48b4-98c2-043cff962072',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (5,E'C10',E'886d6306-e2b9-4f46-bf2e-0a584b4707a2',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Vicente Taping',E'Hon. Vicente Taping',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Vicente Taping']::text[]),
 (6,E'C11',E'fbc5c8cb-b65c-4ad5-aa0d-d91d3c7aa1b7',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Antonio Talaid',E'Hon. Antonio Talaid',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Antonio Talaid']::text[]),
 (7,E'C12',E'14a16c57-e905-4611-ab98-dc11e2d67946',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Onofre G. Generalao',E'Hon. Onofre G. Generalao',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Onofre G. Generalao']::text[]),
 (8,E'C13',E'8b55344b-070b-41f1-aa79-225b32aca083',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Pedro I. Moreno',E'Hon. Pedro I. Moreno',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Pedro I. Moreno']::text[]),
 (9,E'C14',E'3e4a4a8a-e540-4e06-8880-882f1a83cc47',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Ricardo M. Bayutas',E'Hon. Ricardo M. Bayutas',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ricardo M. Bayutas']::text[]),
 (10,E'C15',E'adcf5e94-ed45-4b6f-aace-fecd3eeec8ce',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Marino P. De Garcia',E'Hon. Marino P. De Garcia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marino P. De Garcia']::text[]),
 (11,E'C16',E'01da1e1d-46b9-403e-b43d-46a4d6560cd8',true,E'1b975a74-a1a5-44f7-bfa4-77702ee1b8c2'::uuid,E'Hon. Dulce Yap (1986–1987)',E'Hon. Dulce Yap',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Dulce Yap',E'Hon. Dulce Yap (1986–1987)']::text[]),
 (12,E'F6',E'932dde47-29e8-46f8-bbcb-b97bc38d1e43',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Apolonio M. Ygay Sr.',E'Hon. Apolonio M. Ygay Sr.',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Apolonio M. Ygay Sr.']::text[]),
 (13,E'F7',E'd28ff804-ca2a-4b66-9517-cd13d7e00219',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (14,E'F8',E'4aa8e4e0-4f99-42bf-9146-0800da0c63c0',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Crisostomo P. Binghay',E'Hon. Crisostomo P. Binghay',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Crisostomo P. Binghay']::text[]),
 (15,E'F9',E'ff1504ad-9a4a-4eb8-bfc1-5989d8994833',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Pedro I. Moreno',E'Hon. Pedro I. Moreno',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Pedro I. Moreno']::text[]),
 (16,E'F10',E'92b90178-dac7-455d-af4b-a5aba07c8d83',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Blenvenido Jabido',E'Hon. Blenvenido Jabido',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Blenvenido Jabido']::text[]),
 (17,E'F11',E'da403417-ee18-4403-9be1-a29952f83403',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Marino P. De Garcia',E'Hon. Marino P. De Garcia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marino P. De Garcia']::text[]),
 (18,E'F12',E'220843d7-90ea-46db-9b96-19516574824d',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Ricardo M. Bayutas',E'Hon. Ricardo M. Bayutas',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ricardo M. Bayutas']::text[]),
 (19,E'F13',E'27ad8804-edfd-48ca-b669-d31e37053a4e',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Onofre G. Generalao',E'Hon. Onofre G. Generalao',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Onofre G. Generalao']::text[]),
 (20,E'F14',E'9de28511-7323-48a1-8723-55c15953aadd',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Mario Mercado',E'Hon. Mario Mercado',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Mario Mercado']::text[]),
 (21,E'F15',E'f78b99bd-ceb9-4da5-bf44-5f77c87c1b85',true,E'4166e0bd-e839-4df3-be8b-e35abb3a1fa6'::uuid,E'Hon. Cleto P. Niñal',E'Hon. Cleto P. Niñal',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Cleto Ninal',E'Hon. Cleto P. Niñal']::text[]),
 (22,E'C19',E'f442eb16-df3d-4c93-b97f-fa6366072673',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Caesar P. Dolino',E'Hon. Caesar P. Dolino',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Caesar P. Dolino']::text[]),
 (23,E'C20',E'998bd107-ea6b-4259-9ced-69a060169184',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Jeffrey P. Yapha',E'Hon. Jeffrey P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jeffrey P. Yapha']::text[]),
 (24,E'C21',E'c67dd678-6f29-4b76-9f59-a5497a3bf435',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (25,E'C22',E'9386e903-35c9-4c52-abf2-aecf35d9eaf5',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Romulo B. Enario',E'Hon. Romulo B. Enario',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Romulo B. Enario']::text[]),
 (26,E'C23',E'6a9bd36c-d671-4a84-8aec-f6188736abaa',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Crisostomo J. Plarisan',E'Hon. Crisostomo J. Plarisan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Crisostomo J. Plarisan']::text[]),
 (27,E'C24',E'c445f00e-3f97-4631-be2c-191c7e513e42',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Edgar C. Reyes',E'Hon. Edgar C. Reyes',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Edgar C. Reyes']::text[]),
 (28,E'C25',E'6135dc33-562a-4c51-9e55-a866ab67617b',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Valentin O. Adolfo',E'Hon. Valentin O. Adolfo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Valentin O. Adolfo']::text[]),
 (29,E'C26',E'921db06f-747a-46f9-a639-8f7263d991c6',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Ismael P. Soberano',E'Hon. Ismael P. Soberano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ismael P. Soberano']::text[]),
 (30,E'C27',E'3352ca3a-99cb-427b-a8f1-107b905b4177',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Jose P. Tejano',E'Hon. Jose P. Tejano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose P. Tejano']::text[]),
 (31,E'C28',E'3d38d102-a29d-4946-9e5f-b55e6f150b42',false,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Jose L. Intong (1994–1995)',E'Hon. Jose L. Intong',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose L. Intong (1994–1995)',E'Hon. Jose L. Intong']::text[]),
 (32,E'C29',E'1dcabec3-97f2-400f-aac8-28cec1749833',true,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Cleto P. Niñal',E'Hon. Cleto P. Niñal',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Cleto P. Ninal',E'Hon. Cleto P. Niñal']::text[]),
 (33,E'C30',E'f0f8013a-9f22-4dab-82de-4dc2ebcea9d2',false,E'459629e0-4d81-433b-b577-d124b6ce0f7c'::uuid,E'Hon. Sharon Y. Benitez (1994–1995)',E'Hon. Sharon Y. Benitez',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Sharon Y. Benitez (1994–1995)',E'Hon. Sharon Y. Benitez']::text[]),
 (34,E'F19',E'c6a53b19-81b5-4a0b-b7b5-140ec80f92d5',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Jeffrey P. Yapha',E'Hon. Jeffrey P. Yapha',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Jeffrey P. Yapha']::text[]),
 (35,E'F20',E'533e14fe-28ba-4341-90a3-52ecaf6860c3',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Edgar C. Reyes',E'Hon. Edgar C. Reyes',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Edgar C. Reyes']::text[]),
 (36,E'F21',E'2f4af360-9a36-422a-8da9-5b9a61244a85',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Ismael P. Soberano',E'Hon. Ismael P. Soberano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ismael P. Soberano']::text[]),
 (37,E'F22',E'ca297e91-0452-453e-bee9-828d5f09b8d0',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Valentin O. Adolfo',E'Hon. Valentin O. Adolfo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Valentin O. Adolfo']::text[]),
 (38,E'F23',E'df720eba-5f9f-4007-8e21-fd8e9128f06a',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Romulo B. Enario',E'Hon. Romulo B. Enario',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Romulo B. Enario']::text[]),
 (39,E'F24',E'd5b1f8fb-c640-4f84-9dbb-515d25f532f7',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Marino P. De Garcia',E'Hon. Marino P. De Garcia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marino P. De Garcia']::text[]),
 (40,E'F25',E'68f5a392-4837-4d61-8993-913fc55ce460',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Precioso P. San Juan',E'Hon. Precioso P. San Juan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Precioso P. San Juan']::text[]),
 (41,E'F26',E'51063d68-baba-4bb8-bdd2-8d5786201464',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Crisostomo J. Plarisan',E'Hon. Crisostomo J. Plarisan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Crisostomo J. Plarisan']::text[]),
 (42,E'F27',E'c6e5a8d2-1d23-4e66-9fa5-e93468f49477',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (43,E'F28',E'0ec44588-0f98-47c2-8fe8-a6c0ed4fa1ad',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Jose L. Intong',E'Hon. Jose L. Intong',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jose L. Intong']::text[]),
 (44,E'F29',E'91ad5b53-1a0c-4b56-8520-2f2dbad647ea',true,E'63de80d6-a9c3-494e-b7bc-b42ef4d471d0'::uuid,E'Hon. Sharon Y. Benitez (1995–1996)',E'Hon. Sharon Y. Benitez',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Sharon Y. Benitez',E'Hon. Sharon Y. Benitez (1995–1996)']::text[]),
 (45,E'C33',E'0963b16d-e8b6-45b7-9852-3951fe222700',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (46,E'C34',E'9c0571d4-8786-4167-86e1-ddb465d6983d',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Valentin O. Adolfo',E'Hon. Valentin O. Adolfo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Valentin O. Adolfo']::text[]),
 (47,E'C35',E'2738a086-760e-4a59-ba61-f53553591340',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Ismael P. Soberano',E'Hon. Ismael P. Soberano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ismael P. Soberano']::text[]),
 (48,E'C36',E'682a628e-f6c6-4b8d-b7dd-0cc04e99e441',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Armando P. Ordaniza',E'Hon. Armando P. Ordaniza',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Armando P. Ordaniza']::text[]),
 (49,E'C37',E'2bc3c42d-ddc6-49ca-952a-be3d1cc4fa9e',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Crisostomo J. Plarisan',E'Hon. Crisostomo J. Plarisan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Crisostomo J. Plarisan']::text[]),
 (50,E'C38',E'46881405-ce90-4ec7-b892-54acfe7d87a0',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Romulo B. Enario',E'Hon. Romulo B. Enario',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Romulo B. Enario']::text[]),
 (51,E'C39',E'84d0b705-2ea7-4623-a259-e169f642f291',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Erlindo E. Dayon',E'Hon. Erlindo E. Dayon',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Erlindo E. Dayon']::text[]),
 (52,E'C40',E'ff1d2a77-9af1-47ce-b20b-69588bd6ec7d',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Marino P. De Garcia',E'Hon. Marino P. De Garcia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marino P. De Garcia']::text[]),
 (53,E'C41',E'b33726f7-35f7-4009-ab0e-2f92b15a17c6',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Precioso P. San Juan',E'Hon. Precioso P. San Juan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Precioso P. San Juan']::text[]),
 (54,E'C42',E'fe15a5d6-3450-4148-8005-3f081dabd23d',false,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Jose L. Intong',E'Hon. Jose L. Intong',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jose L. Intong']::text[]),
 (55,E'C43',E'09bddc1a-c5db-45fe-8ab2-75bb464fd95a',true,E'84659764-e548-40ab-939f-8cca21e905ad'::uuid,E'Hon. Toni Rose Y. Co',E'Hon. Toni Rose Y. Co',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Toni Rose Y. Co']::text[]),
 (56,E'F33',E'37b98a60-91b7-4b73-b633-60ee0e3d325d',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (57,E'F34',E'1e81556d-3a8b-40de-aa85-06c47edd0443',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Dexter Rosesdo P. Cerna',E'Hon. Dexter Rosesdo P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Dexter Rosesdo P. Cerna']::text[]),
 (58,E'F35',E'6318a60a-a01d-4fc3-ad23-d7ea2a1ff7bb',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Armando P. Ordaniza',E'Hon. Armando P. Ordaniza',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Armando P. Oradaniza',E'Hon. Armando P. Ordaniza']::text[]),
 (59,E'F36',E'6c5dd439-863c-4083-8fd7-6d872b685b48',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Erlindo E. Dayon',E'Hon. Erlindo E. Dayon',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Erlindo E. Dayon']::text[]),
 (60,E'F37',E'ef8ad3be-dfa9-468b-86a6-4b579cf542f1',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Josefa N. Laparan',E'Hon. Josefa N. Laparan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Josefa N. Lapasan',E'Hon. Josefa N. Laparan']::text[]),
 (61,E'F38',E'90794bba-b8d5-45d3-be72-97f20f246438',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Marino P. De Garcia',E'Hon. Marino P. De Garcia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marino P. De Garcia',E'Hon. Marino P. de Gracia']::text[]),
 (62,E'F39',E'63c4086b-5e79-47b2-98f8-38f02042765e',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Jose P. Tejano',E'Hon. Jose P. Tejano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose P. Tejano']::text[]),
 (63,E'F40',E'21a3cd49-211a-4b9a-9330-3ac6c1f04a1c',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Jose L. Intong',E'Hon. Jose L. Intong',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose L. Intong']::text[]),
 (64,E'F41',E'f136f628-669c-4a71-99bf-a5f33ef298e8',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Apolonio C. Ygay Jr.',E'Hon. Apolonio C. Ygay Jr.',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Apolonio C. Ygay',E'Hon. Apolonio C. Ygay Jr.',E'Hon. Polonio C. Ygay Jr.']::text[]),
 (65,E'F42',E'87bcb69f-f132-4cf3-b8c2-97f1dd102004',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Teodulo L. Taping (2001–2002)',E'Hon. Teodulo L. Taping',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Teodulo L. Taping',E'Hon. Teodulo L. Taping (2001–2002)']::text[]),
 (66,E'F43',E'f134e6d1-75c4-4347-a761-b0fcf11d5b1f',false,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Raul P. San Juan (2002–2004)',E'Hon. Raul P. San Juan',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Raul P. San Juan (2002–2004)',E'Hon. Raul P. San Juan']::text[]),
 (67,E'F44',E'4498971c-629d-44b6-8b12-72e198698c5a',true,E'd722f40e-ccb2-4be2-9dd9-ce44f7642ede'::uuid,E'Hon. Toni Rose Y. Co (2001–2002)',E'Hon. Toni Rose Y. Co',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Toni Rose Y. Co',E'Hon. Toni Rose Y. Co (2001–2002)']::text[]),
 (68,E'C47',E'6d3fdc84-b488-488a-b4bb-99be3bf00504',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (69,E'C48',E'5a0e4d77-00b5-4f01-8890-8a77d92ee716',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Maria Honeylette P. Yapha',E'Hon. Maria Honeylette P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Maria Honeylette P. Yapha']::text[]),
 (70,E'C49',E'0b285fd8-64c6-48f8-add9-e219ca1526f6',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Josefa N. Laparan',E'Hon. Josefa N. Laparan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Josefa N. Laparan']::text[]),
 (71,E'C50',E'4ef97f79-4ffd-4f04-9058-f1b6ffcb95b4',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Erlindo E. Dayon',E'Hon. Erlindo E. Dayon',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Erlindo E. Dayon']::text[]),
 (72,E'C51',E'5c7fd9a3-55db-4e7e-af12-6f045bf4289d',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Armando P. Ordaniza',E'Hon. Armando P. Ordaniza',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Armando P. Ordaniza']::text[]),
 (73,E'C52',E'aaa7054d-d163-4339-9d96-16fbfea19336',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Dexter Rosesdo P. Cerna',E'Hon. Dexter Rosesdo P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Dexter Rosesdo P. Cerna']::text[]),
 (74,E'C53',E'122a3551-9698-44da-95d3-47f4ce30e6a0',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Apolonio C. Ygay Jr.',E'Hon. Apolonio C. Ygay Jr.',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Apolonio C. ygay Jr.',E'Hon. Apolonio C. Ygay Jr.']::text[]),
 (75,E'C54',E'ebf12c69-1495-4138-a371-9cc6b28a8e39',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Orchid Marie A. de Gracia',E'Hon. Orchid Marie A. de Gracia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Orcid Marie A. De Garcia',E'Hon. Orchid Marie A. de Gracia']::text[]),
 (76,E'C55',E'185bb68e-0d4e-4dbc-9e16-ebb2e4e4a978',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Jose P. Tejano',E'Hon. Jose P. Tejano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose P. Tejano']::text[]),
 (77,E'C56',E'1b3fb697-3ad8-4f6d-a08c-6d402667c079',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Raul P. San Juan',E'Hon. Raul P. San Juan',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Raul P. San Juan']::text[]),
 (78,E'C57',E'c6d5a972-07f6-44e4-bd6c-6b60229b2b87',true,E'e5bdc3ac-64cf-443f-9252-bc08ad0eca25'::uuid,E'Hon. Neefrey R. Cocjin',E'Hon. Neefrey R. Cocjin',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Neefrey R. Cocjin']::text[]),
 (79,E'F47',E'783c62ca-7d7b-42c3-8449-2c220cc9d8fb',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Jeffrey P. Yapha',E'Hon. Jeffrey P. Yapha',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Jeffrey P. Yapha']::text[]),
 (80,E'F48',E'7e58d76d-0449-4519-b134-4e04fbab5f05',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Maria Honeylette P. Yapha',E'Hon. Maria Honeylette P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Maria Honeylette P. Yapha']::text[]),
 (81,E'F49',E'd63b24d3-6479-4aa6-9e0a-06425387cfd4',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Josefa N. Laparan',E'Hon. Josefa N. Laparan',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Josefa N. Laparan']::text[]),
 (82,E'F50',E'8874c0d0-4e99-42a5-aa67-9199c218fbd6',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Orchid Marie A. de Gracia',E'Hon. Orchid Marie A. de Gracia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Orcid Marie A. De Garcia',E'Hon. Orchid Marie A. de Gracia']::text[]),
 (83,E'F51',E'b909caab-b8f7-4aa5-8b7a-26826af20495',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (84,E'F52',E'808eb45b-141f-43b2-b153-9addfd1ed0f7',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Dexter Rosesdo P. Cerna',E'Hon. Dexter Rosesdo P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Dexter Rosesdo P. Cerna']::text[]),
 (85,E'F53',E'6ff88509-d298-4440-88c6-781d8fa123db',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Apolonio C. Ygay Jr.',E'Hon. Apolonio C. Ygay Jr.',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Apolonio C. ygay Jr.',E'Hon. Apolonio C. Ygay Jr.']::text[]),
 (86,E'F54',E'26235c6c-462b-427f-9a0c-677676650a5b',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Jose P. Tejano',E'Hon. Jose P. Tejano',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose P. Tejano']::text[]),
 (87,E'F55',E'7b887ca1-4957-4cc8-a8cb-fd83a96f798d',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Romulo B. Enario',E'Hon. Romulo B. Enario',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Romulo B. Enario']::text[]),
 (88,E'F56',E'4c4a6401-e1f3-4749-b172-714fcbf75e95',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Dennis B. Bareja',E'Hon. Dennis B. Bareja',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Dennis B. Bareja']::text[]),
 (89,E'F57',E'69d5bd6f-c31f-43a8-98eb-9852e45da7af',true,E'1ffb88b9-140e-46f2-8b53-2597f8a19119'::uuid,E'Hon. Jephthah P. Yapha',E'Hon. Jephthah P. Yapha',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Jephthah P. Yapha']::text[]),
 (90,E'C60',E'c2043d1c-e90d-47b1-ab4d-7f2f2eece204',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Maria Honeylette P. Yapha',E'Hon. Maria Honeylette P. Yapha',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Maria Honeylette P. Yapha']::text[]),
 (91,E'C61',E'14f19cd3-4446-4eeb-bc00-6baed0a74736',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Jeffrey Anthony P. Yapha',E'Hon. Jeffrey Anthony P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jeffrey Anthony P. Yapha']::text[]),
 (92,E'C62',E'33dca077-0b3a-4f19-8a8c-c0fef1a32f18',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Oscar C. Cerna Jr.',E'Hon. Oscar C. Cerna Jr.',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Oscar C. Cerna Jr.']::text[]),
 (93,E'C63',E'3bed78fe-180f-4f90-9ded-46a52ab6cd81',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Orchid Marie A. de Gracia',E'Hon. Orchid Marie A. de Gracia',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Orcid Marie A. De Garcia',E'Hon. Orchid Marie A. de Gracia']::text[]),
 (94,E'C64',E'093f9125-5b46-4f6c-a6dc-72b466835836',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Manuelito P. Cerna',E'Hon. Manuelito P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Manuelito P. Cerna']::text[]),
 (95,E'C65',E'217ce5df-ae93-47ad-aae5-d738850460ad',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Bonifacio T. Alqueza',E'Hon. Bonifacio T. Alqueza',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Bonifacio T. Alqueza']::text[]),
 (96,E'C66',E'2c4a9bea-c260-4a36-9ee5-f700386740bf',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Francisco L. Bellones',E'Hon. Francisco L. Bellones',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Francisco L. Bellones']::text[]),
 (97,E'C67',E'0cd3c88d-120c-4ab1-8548-752e234bbb21',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Marcelo T. Gerongco',E'Hon. Marcelo T. Gerongco',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marcelo T. Gerongco']::text[]),
 (98,E'C68',E'64fe2fba-4a76-419b-b9e8-01d4b5b48ab9',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Romulo B. Enario',E'Hon. Romulo B. Enario',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Romulo B. Enario']::text[]),
 (99,E'C69',E'e4af2618-10ea-4f1e-a3f6-57a47e61d60a',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Dennis B. Bareja (2010)',E'Hon. Dennis B. Bareja',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Dennis B. Bareja',E'Hon. Dennis B. Bareja (2010)']::text[]),
 (100,E'C70',E'9a0c853c-8d27-4d30-b3cb-ea6f479f7b9e',false,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Jeffrey P. Yapha (2010–2013)',E'Hon. Jeffrey P. Yapha',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jeffrey P. Yapha (2010–2013)',E'Hon. Jeffrey P. Yapha']::text[]),
 (101,E'C71',E'9998e85a-2d12-471a-893b-e5f172b83b78',true,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Jephthah P. Yapha (2010)',E'Hon. Jephthah P. Yapha',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Jephthah P. Yapha',E'Hon. Jephthah P. Yapha (2010)']::text[]),
 (102,E'C72',E'7593d356-5cb1-40f9-afdd-3fadd04c99d4',false,E'ec1048ef-211c-4886-b56a-765057006667'::uuid,E'Hon. Mark Joseph P. Gerongco (2012)',E'Hon. Mark Joseph P. Gerongco',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Mark Joseph P. Gerongco (2012)',E'Hon. Mark Joseph P. Gerongco']::text[]),
 (103,E'F60',E'264268b8-9583-4f0a-b9a6-3440da022201',false,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Maria Honeylette P. Yapha',E'Hon. Maria Honeylette P. Yapha',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Maria Honeylette P. Yapha']::text[]),
 (104,E'F61',E'ef9da3bd-3b6b-4f3d-bd8e-4f163f07751d',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Jeffrey Anthony P. Yapha',E'Hon. Jeffrey Anthony P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jeffrey Anthony P. Yapha']::text[]),
 (105,E'F62',E'2600b055-65b1-4b98-b3de-2accfc1cade4',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Oscar C. Cerna Jr.',E'Hon. Oscar C. Cerna Jr.',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Oscar C. Cerna Jr.']::text[]),
 (106,E'F63',E'f2c63f13-40e3-4983-96d0-1f18472c0432',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Richard M. Canillo',E'Hon. Richard M. Canillo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Richard M. Canillo']::text[]),
 (107,E'F64',E'2d83bac8-d1c4-4cbc-8a5c-5f5da4e0e434',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Manuelito P. Cerna',E'Hon. Manuelito P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Manuelito P. Cerna']::text[]),
 (108,E'F65',E'29cf1392-d332-44a9-a807-26fe5a805b54',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Julius T. Alpas',E'Hon. Julius T. Alpas',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Julius Erwin T. Alpas',E'Hon. Julius T. Alpas']::text[]),
 (109,E'F66',E'e45743a5-65af-4474-aae7-99181a74f658',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Maria Flores D. Cantero',E'Hon. Maria Flores D. Cantero',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Maria Flores D. Cantero']::text[]),
 (110,E'F67',E'c21fb4c7-5b69-4d58-8515-a14ddf18070a',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Benito A. Fernandez',E'Hon. Benito A. Fernandez',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Benito A. Fernandez']::text[]),
 (111,E'F68',E'82e034ca-8403-42d8-8322-150cb588ff88',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Ernesto P. Faciol',E'Hon. Ernesto P. Faciol',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ernesto P. Faciol']::text[]),
 (112,E'F69',E'f37a1f7b-3679-4516-89c6-730e16616101',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Jeffrey P. Yapha (2013)',E'Hon. Jeffrey P. Yapha',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jeffrey P. Yapha',E'Hon. Jeffrey P. Yapha (2013)']::text[]),
 (113,E'F70',E'1fb184bb-af06-4b80-b35e-31a38b93ac4a',false,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Michael G. Sabagala (2013–2016)',E'Hon. Michael G. Sabagala',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Michael G. Sabagala (2013–2016)',E'Hon. Michael G. Sabagala']::text[]),
 (114,E'F71',E'a52f509e-a91f-4d20-bd7b-37f68539716c',true,E'a0b3cef0-0740-44ba-9e3e-bc68bba19f0a'::uuid,E'Hon. Mark Joseph P. Gerongco (2013)',E'Hon. Mark Joseph P. Gerongco',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Mark Joseph P. Gerongco',E'Hon. Mark Joseph P. Gerongco (2013)']::text[]),
 (115,E'C75',E'504a2210-62de-451e-87ab-bc9a3f8fcc38',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Maria Honeylette P. Yapha-Lingad',E'Hon. Maria Honeylette P. Yapha-Lingad',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Maria Honeylette Y. Lingad',E'Hon. Maria Honeylette P. Yapha-Lingad']::text[]),
 (116,E'C76',E'161583e6-66bd-47cf-aefa-a7649e978368',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Richard M. Canillo',E'Hon. Richard M. Canillo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Richard M. Canillo']::text[]),
 (117,E'C77',E'a7c72256-bad7-4f77-a283-eb086b355974',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Oscar C. Cerna Jr.',E'Hon. Oscar C. Cerna Jr.',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Oscar C. Cerna Jr.']::text[]),
 (118,E'C78',E'f3c584c8-2608-4c15-ae36-a9fbfb4127f8',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Jephthah P. Yapha',E'Hon. Jephthah P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jephthah P. Yapha']::text[]),
 (119,E'C79',E'80c3f74d-36eb-4dee-b8b7-4f9547552927',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Julius T. Alpas',E'Hon. Julius T. Alpas',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Julius Erwin T. Alpas',E'Hon. Julius T. Alpas']::text[]),
 (120,E'C80',E'4218aba6-4015-4fcf-80ee-defdc0c00c47',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Manuelito P. Cerna',E'Hon. Manuelito P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Manuelito P. Cerna']::text[]),
 (121,E'C81',E'12753310-1a20-47dc-9bd2-78182abc9a6d',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Erwin M. Managaytay',E'Hon. Erwin M. Managaytay',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Errwin Managaytay',E'Hon. Erwin M. Managaytay']::text[]),
 (122,E'C82',E'2291cfff-c170-42d8-b7c7-b008829eba0b',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Marcelo T. Gerongco',E'Hon. Marcelo T. Gerongco',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marcelo T. Gerongco']::text[]),
 (123,E'C83',E'6abd2e40-70be-4c6e-a99b-a79e1260241a',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Michael G. Sabagala',E'Hon. Michael G. Sabagala',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Michael G. Sabagala']::text[]),
 (124,E'C84',E'9fbbe8e3-c591-4532-a559-4288697adf74',true,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Jesus M. Managaytay',E'Hon. Jesus M. Managaytay',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jesus M. Managaytay']::text[]),
 (125,E'C85',E'504da40a-7ac1-40d0-95b3-4dd5f3040af7',false,E'8633924d-610f-4f4d-ab6c-7e2fce30b329'::uuid,E'Hon. Charise M. Managaytay (2018–2019)',E'Hon. Charise M. Managaytay',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Charise M. Managaytay (2018–2019)',E'Hon. Charise M. Managaytay']::text[]),
 (126,E'F75',E'7face8a6-e50f-4b90-a484-c6ea4faed235',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Richard M. Canillo',E'Hon. Richard M. Canillo',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Richard M. Canillo']::text[]),
 (127,E'F76',E'de4f7b05-fee8-4d99-b19e-da55502047f0',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Ana Jessica A. Baricuatro',E'Hon. Ana Jessica A. Baricuatro',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Ana Jessica A. Baricuatro']::text[]),
 (128,E'F77',E'de9eb5d3-69a3-42c5-98b9-82135dcf3d26',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Salipada C. Cerna',E'Hon. Salipada C. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Salipada C. Cerna']::text[]),
 (129,E'F78',E'c906e79c-4517-40a6-937d-4122aa2df940',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Julius Erwin T. Alpas',E'Hon. Julius Erwin T. Alpas',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Julius Erwin T. Alpas']::text[]),
 (130,E'F79',E'fe128b45-2494-4f14-9c0c-14769c1837cd',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Annette J. Navarro',E'Hon. Annette J. Navarro',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Annette J. Navarro']::text[]),
 (131,E'F80',E'000d3d6a-4054-48a7-969e-4f28fee5e26a',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Marcelo T. Gerongco',E'Hon. Marcelo T. Gerongco',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marcelo t. Gerongco',E'Hon. Marcelo T. Gerongco']::text[]),
 (132,E'F81',E'f2853a65-908a-4852-863e-d40935c6c3d3',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Jephthah P. Yapha',E'Hon. Jephthah P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jephthah P. Yapha']::text[]),
 (133,E'F82',E'9071ef18-e448-4474-b765-ef6b2cd753d4',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Jeffrey Anthony P. Yapha',E'Hon. Jeffrey Anthony P. Yapha',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jeffrey Anthony P. Yapha']::text[]),
 (134,E'F83',E'060037e5-c21e-49eb-ac4e-daa64acd68fc',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Marvin M. Miralles',E'Hon. Marvin M. Miralles',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Atty. Marvin M. Miralles',E'Hon. Marvin M. Miralles']::text[]),
 (135,E'F84',E'413db2fb-9a28-41b6-a019-22e6973c66b5',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Jesus M. Managaytay',E'Hon. Jesus M. Managaytay',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jesus M. Managaytay']::text[]),
 (136,E'F85',E'abcb6cc3-f385-46aa-b184-c73c681fe244',true,E'0a9be845-cb16-4bee-a4e2-f34f93fc2c05'::uuid,E'Hon. Charise M. Managaytay',E'Hon. Charise M. Managaytay',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Charise M. Managaytay']::text[]),
 (137,E'C88',E'2fc0afb6-2d3b-41b0-ac60-ec07c9553cda',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Glenn F. Baricuatro',E'Hon. Glenn F. Baricuatro',E'MUNICIPAL_VICE_MAYOR',E'',array[E'GLENN F. BARICUATRO',E'Hon. Glenn F. Baricuatro']::text[]),
 (138,E'C89',E'53e583d9-3a2e-42a9-a5a4-79f3d5d19518',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Richard M. Canillo',E'Hon. Richard M. Canillo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Richard M. Canillo']::text[]),
 (139,E'C90',E'b3a4eb6a-3daa-4f70-9b2d-0c5588459783',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Annette J. Navarro',E'Hon. Annette J. Navarro',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Annette J. Navarro']::text[]),
 (140,E'C91',E'a3acea5d-14a9-437d-baf9-6fae1243a4ac',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Maria Honeylette Y. Lingad',E'Hon. Maria Honeylette Y. Lingad',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Maria Honeylette Y. Lingad']::text[]),
 (141,E'C92',E'063f65bd-95c4-4372-b184-c5b9081ddc20',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Marvin M. Miralles',E'Hon. Marvin M. Miralles',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Atty. Marvin M. Miralles',E'Hon. Marvin M. Miralles']::text[]),
 (142,E'C93',E'a9fbf2b3-a217-48a8-a69b-5f5523431d87',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Marcelo T. Gerongco',E'Hon. Marcelo T. Gerongco',E'SANGGUNIANG_BAYAN',E'',array[E'MARCELO T. GERONGCO',E'Hon. Marcelo T. Gerongco']::text[]),
 (143,E'C94',E'f9f61e3a-377a-47c6-a22b-c1b325ec2093',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Jose A. Alqueza',E'Hon. Jose A. Alqueza',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose A. Alqueza']::text[]),
 (144,E'C95',E'ba093353-638d-4a22-bcd9-3c9162dc6811',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Maria Elena C. Limocon',E'Hon. Maria Elena C. Limocon',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Maria Elena C. Limocon']::text[]),
 (145,E'C96',E'8b4d1db6-b79c-4a7e-802e-4ebb351d65ae',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Manuelito P. Cerna',E'Hon. Manuelito P. Cerna',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Manuelito P. Cerna']::text[]),
 (146,E'C97',E'484b824b-e50c-40dd-bd02-b48497b3a2de',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Jesus M. Managaytay',E'Hon. Jesus M. Managaytay',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Jesus M. Managaytay']::text[]),
 (147,E'C98',E'c530e00f-5f02-4191-8e6d-210ec7c7f337',true,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Charise M. Managaytay (2022–2023)',E'Hon. Charise M. Managaytay',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Charise M. Managaytay',E'Hon. Charise M. Managaytay (2022–2023)']::text[]),
 (148,E'C99',E'a283690a-bca9-439c-950a-1084ec679b7e',false,E'a6382efa-a440-41a1-b848-e9780f768bbf'::uuid,E'Hon. Marmie Jeanne B. Albillar (2023–2025)',E'Hon. Marmie Jeanne B. Albillar',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Marmie Jeanne B. Albillar (2023–2025)',E'Hon. Marmie Jeanne B. Albillar']::text[]),
 (149,E'F88',E'vice-mayor',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Ana Jessica A. Baricuatro',E'Hon. Ana Jessica A. Baricuatro',E'MUNICIPAL_VICE_MAYOR',E'',array[E'Hon. Ana Jessica A. Baricuatro']::text[]),
 (150,E'F89',E'committees',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Richard M. Canillo',E'Hon. Richard M. Canillo',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Richard M. Canillo']::text[]),
 (151,E'F90',E'secretariat',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Annette J. Navarro',E'Hon. Annette J. Navarro',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Annette J. Navarro']::text[]),
 (152,E'F91',E'1',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Julius Erwin T. Alpas',E'Hon. Julius Erwin T. Alpas',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Julius Erwin Alpas',E'Hon. Julius Erwin T. Alpas']::text[]),
 (153,E'F92',E'de235c12-edc3-4150-b01e-f58c1cb5f757',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Lorenzo P. Niñal',E'Hon. Lorenzo P. Niñal',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Lorenzo P. Niñal']::text[]),
 (154,E'F93',E'9aa9da00-088b-4889-9979-c3f13616e1d7',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Jose A. Alqueza',E'Hon. Jose A. Alqueza',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jose A. Alqueza']::text[]),
 (155,E'F94',E'members',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Marvin M. Miralles',E'Hon. Marvin M. Miralles',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Marvin M. Miralles']::text[]),
 (156,E'F95',E'59eb27cb-9ceb-483f-8d6b-743edc4afb58',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Jesus M. Managaytay',E'Hon. Jesus M. Managaytay',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Jesus M. Managaytay']::text[]),
 (157,E'F96',E'dd825b49-debc-480d-b39d-c446d43fb700',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Maria Elena C. Limocon',E'Hon. Maria Elena C. Limocon',E'SANGGUNIANG_BAYAN',E'',array[E'Hon. Maria Elena C. Limocon']::text[]),
 (158,E'F97',E'68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Joey D. Indino',E'Hon. Joey D. Indino',E'SANGGUNIANG_BAYAN',E'Liga ng mga Barangay / ABC President',array[E'Hon. Joey D. Indino']::text[]),
 (159,E'F98',E'be37cee2-944d-415f-8a50-ed057b5c388a',true,E'4a551127-9393-41b8-8b55-e42c88279751'::uuid,E'Hon. Marmie Jeanne B. Albillar',E'Hon. Marmie Jeanne B. Albillar',E'SANGGUNIANG_BAYAN',E'SKF President / Ex-Officio Member',array[E'Hon. Marmie Jeanne B. Albillar']::text[]);

create temporary table final_council_officials_before on commit drop as
 select id,to_jsonb(o) original from public.officials o;
alter table final_council_officials_before add primary key(id);
create temporary table final_council_references_before on commit drop as
 select 'departments'::text collection,id::text,to_jsonb(d) original from public.departments d
 union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
 union all select 'committees',id,to_jsonb(c) from public.committees c
 union all select 'committee_master',id::text,to_jsonb(c) from public.committee_master c
 union all select 'ordinances',id,to_jsonb(o) from public.ordinances o
 union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
 union all select 'sessions',id,to_jsonb(s) from public.sessions s
 union all select 'municipal_documents',id,to_jsonb(m) from public.municipal_documents m;
create temporary table final_council_triggers_before on commit drop as
 select tgrelid,tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) definition from pg_trigger
 where tgrelid in ('public.officials'::regclass,'public.departments'::regclass,
 'public.legislative_terms'::regclass,'public.committees'::regclass,'public.committee_master'::regclass,
 'public.ordinances'::regclass,'public.resolutions'::regclass,'public.sessions'::regclass,
 'public.municipal_documents'::regclass) and not tgisinternal;
create temporary table final_council_audit_before on commit drop as
 select coalesce(max(id),0) last_id from public.audit_logs;

-- Private comparison helper only: no stored name is normalized or guessed.
create function pg_temp.final_council_name(value text) returns text
language sql immutable set search_path='' as $$
 select pg_catalog.regexp_replace(pg_catalog.translate(pg_catalog.regexp_replace(
  pg_catalog.regexp_replace(pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.btrim(value)),
   '^(hon)[.]?[[:space:]]*','',''),'^(atty)[.]?[[:space:]]*','',''),
   '[[:space:]]*[(][^()]*[)][[:space:]]*$','',''),'ñ','n'),'[[:space:].]+','','g');
$$;

do $$
declare x record; seed record; saved public.officials%rowtype; matches integer; append_position integer; description_value text;
begin
 select * into strict x from final_council_context;
 if (select count(*) from public.departments where department='legislative' and active and archived_at is null)<>1
  or not exists(select 1 from public.departments where id=x.office_id and name=x.office_name
   and department='legislative' and active and archived_at is null) then
  raise exception 'Reviewed Legislative Access office is missing or changed';
 end if;
 if (select count(*) from final_council_seed)<>159 or (select count(*) from final_council_terms)<>14
  or (select count(*) from final_council_seed where existing_hint)<>149
  or exists(select 1 from final_council_terms t left join public.legislative_terms p using(id)
   where p.id is null or p.start_date is distinct from t.start_date or p.end_date is distinct from t.end_date)
  or exists(select 1 from final_council_seed s left join final_council_terms t on t.id=s.term_id
   where t.id is null or btrim(s.name)='' or not s.name=any(s.accepted_names)) then
  raise exception 'Reviewed term dates or 159-row roster changed; no changes applied';
 end if;
 if (select count(*) from final_council_triggers_before where tgrelid='public.officials'::regclass)<>8
  or exists(select 1 from (values
   ('assign_legislative_term','portal_term_assignment'),('content_audit','portal_audit'),
   ('content_owner','portal_content_ownership'),('ordered_positions','portal_check_positions'),
   ('protect_document_session_authors','protect_document_session_authors'),
   ('protect_legislative_reference','portal_protect_legislative_reference'),
   ('update_timestamp','portal_touch_updated_at'),('z_reorder','portal_reorder_content')
  ) expected(trigger_name,function_name)
  left join final_council_triggers_before t on t.tgrelid='public.officials'::regclass and t.tgname=expected.trigger_name
  where t.tgname is null or t.tgenabled<>'O'
   or t.tgfoid is distinct from to_regprocedure('public.'||expected.function_name||'()')::oid) then
  raise exception 'Unexpected officials trigger state; no changes applied';
 end if;
 select * into saved from public.officials where id=x.retired_id;
 if not found or saved.name is distinct from x.retired_name or saved.term_id is distinct from x.retired_term
  or saved.office_id is distinct from x.office_id or saved.content_scope is distinct from 'legislative'
  or saved.branch is distinct from 'legislative' or saved.legislative_role is distinct from 'SANGGUNIANG_BAYAN'::public.legislative_official_role
  or saved.is_sample is distinct from false or (not saved.published and saved.sort_order<>0) then
  raise exception 'Reviewed Jose L. Taping identity changed; preserve and review';
 end if;
 if exists(select 1 from public.committees where x.retired_id in
  (chair_id,vice_chair_id,member_1_id,member_2_id,member_3_id,member_4_id))
  or exists(select 1 from public.ordinances where x.retired_id in (author_id,co_author_id,co_author_2_id))
  or exists(select 1 from public.resolutions where x.retired_id in (author_id,co_author_id,co_author_2_id)) then
  raise exception 'Jose L. Taping acquired a linked reference; preserve publication and review';
 end if;
 update final_council_context set original_max_position=(select coalesce(max(sort_order),0) from public.officials
  where published and office_id=x.office_id and content_scope='legislative'),
  retired_position=case when saved.published then saved.sort_order end,retire_changed=saved.published;
 select * into strict x from final_council_context;
 if x.retired_position is null and not exists(select 1 from public.officials where id=x.replacement_id) then
  raise exception 'Retired roster slot has no saved Intong replacement; review before applying';
 end if;
 if exists(select 1 from public.officials o join final_council_terms t on t.id=o.term_id
  where o.content_scope='legislative' and o.published and o.id<>x.retired_id
   and not exists(select 1 from final_council_seed s where s.official_id=o.id)) then
  raise exception 'Unexpected additional published official in a reviewed term; no changes applied';
 end if;
 append_position=x.original_max_position;
 for seed in select * from final_council_seed order by sequence loop
  select count(*) into matches from public.officials o where o.content_scope='legislative' and o.term_id=seed.term_id
   and exists(select 1 from unnest(seed.accepted_names) alias_name
    where pg_temp.final_council_name(o.name)=pg_temp.final_council_name(alias_name));
  if matches>1 or exists(select 1 from public.officials o where o.content_scope='legislative' and o.term_id=seed.term_id
   and o.id<>seed.official_id and exists(select 1 from unnest(seed.accepted_names) alias_name
    where pg_temp.final_council_name(o.name)=pg_temp.final_council_name(alias_name))) then
   raise exception 'Source cell % has a duplicate or conflicting same-term official; preserve and review',seed.source_cell;
  end if;
  select * into saved from public.officials where id=seed.official_id;
  if found then
   if not saved.name=any(seed.accepted_names) or saved.term_id is distinct from seed.term_id
    or saved.office_id is distinct from x.office_id or saved.branch is distinct from 'legislative'
    or saved.content_scope is distinct from 'legislative' or saved.legislative_role::text is distinct from seed.legislative_role
    or saved.published is distinct from true or saved.is_sample is distinct from false then
    raise exception 'Source cell %: reviewed saved identity, name, role or publication changed; no changes applied',seed.source_cell;
   end if;
   description_value=saved.description;
   if seed.position_description<>'' and strpos(lower(description_value),lower(seed.position_description))=0 then
    description_value=description_value||case when description_value='' then '' else E'\n' end||seed.position_description;
   end if;
   update final_council_seed set was_existing=true,expected_description=description_value,expected_position=saved.sort_order,
    planned_action=case when saved.name is distinct from seed.name or saved.description is distinct from description_value then 'UPDATE' else 'REUSED_UNCHANGED' end
    where sequence=seed.sequence;
  else
   if seed.existing_hint then raise exception 'Source cell %: reviewed existing official is missing; no changes applied',seed.source_cell; end if;
   if seed.official_id=x.replacement_id then
    if x.retired_position is null then raise exception 'Missing reviewed replacement position'; end if;
    update final_council_seed set expected_position=x.retired_position where sequence=seed.sequence;
   else
    append_position=append_position+1;
    update final_council_seed set expected_position=append_position where sequence=seed.sequence;
   end if;
   update final_council_seed set expected_description=position_description,planned_action='INSERT' where sequence=seed.sequence;
  end if;
 end loop;
 -- Do not leave an empty retired slot or move an already saved replacement.
 if x.retired_position is not null and exists(select 1 from final_council_seed where official_id=x.replacement_id
  and was_existing and expected_position<>x.retired_position) then
  raise exception 'Saved Intong replacement does not use the reviewed Taping slot; review ordering';
 end if;
end $$;

-- Mutate only reviewed rows. Normal timestamp/audit/reference/term guards stay on.
alter table public.officials disable trigger z_reorder;
update public.officials o set name=s.name,description=s.expected_description
 from final_council_seed s where o.id=s.official_id and s.planned_action='UPDATE';
update public.officials o set published=false,sort_order=0 from final_council_context x
 where o.id=x.retired_id and x.retire_changed;
insert into public.officials(id,name,role,branch,description,photo_url,is_sample,published,sort_order,
 office_id,content_scope,legislative_role,term_id)
select s.official_id,s.name,case when s.legislative_role='MUNICIPAL_VICE_MAYOR' then 'Municipal Vice-Mayor' else 'Sangguniang Bayan' end,
 'legislative',s.expected_description,null,false,true,s.expected_position,x.office_id,'legislative',
 s.legislative_role::public.legislative_official_role,s.term_id
from final_council_seed s cross join final_council_context x where s.planned_action='INSERT' order by s.sequence;
set constraints all immediate;
alter table public.officials enable trigger z_reorder;

do $$
declare x record; seed record; saved jsonb; old_value jsonb; expected_new integer; expected_updates integer;
begin
 select * into strict x from final_council_context;
 select count(*) into expected_new from final_council_seed where planned_action='INSERT';
 select count(*)+case when x.retire_changed then 1 else 0 end into expected_updates from final_council_seed where planned_action='UPDATE';
 if (select count(*) from public.officials)<>(select count(*) from final_council_officials_before)+expected_new then
  raise exception 'Unexpected official count; no changes committed';
 end if;
 if exists(select 1 from final_council_officials_before b left join public.officials o using(id)
  left join final_council_seed s on s.official_id=b.id
  where o.id is null or case
   when b.id=x.retired_id and x.retire_changed then
    (to_jsonb(o)-array['published','sort_order','updated_at']) is distinct from (b.original-array['published','sort_order','updated_at'])
   when s.planned_action='UPDATE' then
    (to_jsonb(o)-array['name','description','updated_at']) is distinct from (b.original-array['name','description','updated_at'])
   else to_jsonb(o) is distinct from b.original end) then
  raise exception 'Existing official, photo, order or historical metadata preservation failed; no changes committed';
 end if;
 if exists(select 1 from final_council_references_before b full join (
  select 'departments'::text collection,id::text,to_jsonb(d) original from public.departments d
  union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
  union all select 'committees',id,to_jsonb(c) from public.committees c
  union all select 'committee_master',id::text,to_jsonb(c) from public.committee_master c
  union all select 'ordinances',id,to_jsonb(o) from public.ordinances o
  union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
  union all select 'sessions',id,to_jsonb(s) from public.sessions s
  union all select 'municipal_documents',id,to_jsonb(m) from public.municipal_documents m
 ) current using(collection,id) where current.original is distinct from b.original) then
  raise exception 'Linked document, committee or reference preservation failed; no changes committed';
 end if;
 if exists(
  (select * from final_council_triggers_before except
   select tgrelid,tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
   where tgrelid in (select distinct tgrelid from final_council_triggers_before) and not tgisinternal)
  union all
  (select tgrelid,tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
   where tgrelid in (select distinct tgrelid from final_council_triggers_before) and not tgisinternal
   except select * from final_council_triggers_before)
 ) then raise exception 'Trigger restoration check failed; no changes committed'; end if;
 for seed in select * from final_council_seed loop
  select to_jsonb(o) into saved from public.officials o where id=seed.official_id;
  if saved is null or saved->>'name' is distinct from seed.name or saved->>'description' is distinct from seed.expected_description
   or (saved->>'term_id')::uuid is distinct from seed.term_id or saved->>'legislative_role' is distinct from seed.legislative_role
   or (saved->>'office_id')::uuid is distinct from x.office_id or saved->>'branch' is distinct from 'legislative'
   or saved->>'content_scope' is distinct from 'legislative' or (saved->>'published')::boolean is distinct from true
   or (saved->>'is_sample')::boolean is distinct from false or (saved->>'sort_order')::integer is distinct from seed.expected_position
   or (seed.planned_action='INSERT' and (saved->>'photo_url' is not null or saved->>'created_by' is not null
    or saved->>'role' is distinct from case when seed.legislative_role='MUNICIPAL_VICE_MAYOR' then 'Municipal Vice-Mayor' else 'Sangguniang Bayan' end)) then
   raise exception 'Source cell %: saved final roster verification failed; no changes committed',seed.source_cell;
  end if;
 end loop;
 if not exists(select 1 from public.officials where id=x.retired_id and name=x.retired_name
  and not published and sort_order=0 and term_id=x.retired_term) then
  raise exception 'Retired Taping identity preservation failed';
 end if;
 if exists(select 1 from public.officials where published group by public.portal_sort_scope('officials',to_jsonb(officials)),sort_order having count(*)>1)
  or exists(select 1 from public.officials where (published and sort_order<1) or (not published and sort_order<>0)) then
  raise exception 'Official publication positions failed; no changes committed';
 end if;
 if (select count(*) from public.audit_logs where id>(select last_id from final_council_audit_before)
  and entity_type='officials')<>expected_new+expected_updates
  or (select count(*) from public.audit_logs a join final_council_seed s on a.entity_id=s.official_id
   where a.id>(select last_id from final_council_audit_before) and a.entity_type='officials'
    and a.action=case s.planned_action when 'INSERT' then 'insert' when 'UPDATE' then 'update' else 'NO_WRITE_EXPECTED' end
    and a.office_id=x.office_id and a.user_id is null)<>(select count(*) from final_council_seed where planned_action in ('INSERT','UPDATE'))
  or (x.retire_changed and (select count(*) from public.audit_logs where id>(select last_id from final_council_audit_before)
   and entity_type='officials' and entity_id=x.retired_id and action='update' and office_id=x.office_id and user_id is null)<>1) then
  raise exception 'Final roster audit verification failed; no changes committed';
 end if;
end $$;

select 'CHECKS_PASSED' verification,count(*) final_roster_records,
 count(*) filter(where planned_action='INSERT') inserted_officials,
 count(*) filter(where planned_action='UPDATE') updated_officials,
 count(*) filter(where planned_action='REUSED_UNCHANGED') reused_unchanged,
 (select count(*) from final_council_context where retire_changed) retired_without_deletion
from final_council_seed;
select source_cell,official_id,name,term_id,planned_action result from final_council_seed order by sequence;
drop function pg_temp.final_council_name(text);
commit;
