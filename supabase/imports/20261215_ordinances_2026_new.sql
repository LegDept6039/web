-- One-time content import from ordinance 2026.xlsx, Sheet2, reviewed 2026-12-16.
-- Run the ENTIRE file in Supabase SQL Editor as the database owner after 042.
-- NOT a schema migration. Prepared locally; not applied to the hosted database.
-- User selected row 89: 099 cashless program; row 90 alcohol/minors is excluded.
-- User selected row 107: 117 ENACTING; row 106 ENACr1NG is excluded.
-- User corrected Ordinance 089 (row 80) approval date from source 2026-07-29
-- to 2026-07-27. This is the only approved source-date exception. The workbook
-- remains unchanged; the companion manifest retains the original source date.
-- Exactly 45 new ordinances. Sessions are resolved automatically by date.
-- The latest reviewed snapshot has 45 unique session matches: 45 published,
-- zero missing-session drafts. Existing January-May sessions are now available;
-- the user corrected the existing 26th session date to 2026-01-19 separately.
-- Runtime matching still checks current stored dates. Any unmatched NEW record
-- becomes an unpublished draft with session_id=NULL; no session is invented.
-- A unique valid session added before the FIRST run is matched automatically.
-- A later session does NOT rewrite or republish an already imported draft:
-- the preservation guard aborts and leaves it for review in the CMS.
-- All existing records and the disregarded duplicate source rows are omitted.
-- Original titles, including LF line breaks via explicit E-string escapes, are
-- preserved even if the SQL file is pasted through Windows or a browser.
-- Under the prior approved
-- import convention, title is also the temporary summary; no full body supplied.
-- Source Juluis Erwin T. Alpas explicitly maps to the existing Julius Erwin Alpas
-- identity in the 17th term. No official name or reference record is changed.
-- Numbers are three digits only; year 2026 is separate. No PDF/NAS writes.
-- Exact reruns reuse matching records. Duplicate checks include draft identities.
-- Any changed identity/reference/content or unexpected guard aborts ALL work.
-- No existing document, reference, publication, ordering or timestamp is updated.
begin;
set local standard_conforming_strings=on;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$ begin
 if auth.uid() is not null or current_user in ('anon','authenticated','service_role')
  or not exists(select 1 from pg_class c where c.oid='public.ordinances'::regclass
   and pg_has_role(current_user,c.relowner,'USAGE')) then
  raise exception 'Run this reviewed import only as the SQL Editor database owner, without a staff JWT';
 end if;
end $$;

-- Serialize ordinary saves and hold all dependencies stable throughout review,
-- insertion and preservation checks. The resolutions table is read-only here.
select pg_advisory_xact_lock(20261116,19);
lock table public.ordinances in access exclusive mode;
lock table public.resolutions,public.departments,public.legislative_terms,
 public.officials,public.committees,public.sessions in share mode;

create temporary table ordinance_seed_context(office_id uuid,office_name text,term_id uuid,term_name text,start_date date,end_date date) on commit drop;
insert into ordinance_seed_context values('dcc6ea43-a332-45dc-90c1-bbfc5e180646'::uuid,'Legislative Access','4a551127-9393-41b8-8b55-e42c88279751'::uuid,'17th',date '2025-07-01',date '2028-06-30');
create temporary table ordinance_seed_reference(kind text,id text,name text,date date,primary key(kind,id)) on commit drop;
insert into ordinance_seed_reference values
 ('official','committees','Hon. Richard M. Canillo',null),
 ('official','dd825b49-debc-480d-b39d-c446d43fb700','Hon. Maria Elena C. Limocon',null),
 ('committee','645f51a4-fd0a-44af-a6a4-226b48737ff9','Committee on Finance, Budget and Appropriation',null),
 ('official','secretariat','Hon. Annette J. Navarro',null),
 ('official','members','Hon. Marvin M. Miralles',null),
 ('official','1','Hon. Julius Erwin Alpas',null),
 ('committee','e7c2bbac-86d3-484b-be4b-29602e7c9d3d','Committee on Ways and Means, Public Facilities',null),
 ('official','9aa9da00-088b-4889-9979-c3f13616e1d7','Hon. Jose A. Alqueza',null),
 ('committee','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02','Committee on Trade, Commerce and Industry, Transportation and Communication',null),
 ('committee','7fa6d6b1-cbc9-4c3b-bae9-c2a6080a9abe','Committee on Good Governance, Public Ethics and Accountability',null),
 ('official','de235c12-edc3-4150-b01e-f58c1cb5f757','Hon. Lorenzo P. Niñal',null),
 ('committee','e18c20d8-38a2-431e-8d92-ba3225e7d26c','Committee on Environmental Protection',null),
 ('official','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','Hon. Joey D. Indino',null),
 ('official','59eb27cb-9ceb-483f-8d6b-743edc4afb58','Hon. Jesus M. Managaytay',null),
 ('official','be37cee2-944d-415f-8a50-ed057b5c388a','Hon. Marmie Jeanne B. Albillar',null),
 ('committee','32d35bb8-942d-4dd1-a0dd-c28397eae0ab','Committee on Health and Sanitation',null),
 ('committee','742193e0-54e2-4261-8286-cf89d9d1d929','Committee on Science, Technology and Innovation (STI)',null),
 ('committee','4d28440d-c219-471e-b9dd-09769532ff9b','Committee on Personnel and Civil Service',null),
 ('committee','2dd9ca96-7ad1-465a-8f70-64b0f1c5b9bc','Committee on Youth and Sports Development',null),
 ('committee','finance','COMMITTEE ON TOURISM AND HERITAGE/ CULTURE AND THE ARTS',null),
 ('committee','368103f8-6799-4782-ad88-2a9271acefc5','Committee on Women and Family Concerns, Social Services, Marginalized Sectors',null),
 ('committee','723216de-9e5b-4ad3-9ca2-dd6300c6a7b0','Committee on Peace and Order and Public Safety',null),
 ('session','8a999766-3669-40f1-8999-8ff5bd0699dd','56th Regular Session',date '2026-08-17'),
 ('session','4443fabd-1374-4d24-a6fb-2ff751c84970','61st Regular Session',date '2026-09-28');
create temporary table ordinance_seed(
 source_row integer primary key,number text not null,date_approved date not null,title text not null,
 author_id text not null,co_author_id text not null,committee_id text not null,session_id text,
 document_id text,published boolean not null default false,existing boolean not null default false
) on commit drop;
insert into ordinance_seed(source_row,number,date_approved,title,author_id,co_author_id,committee_id,session_id) values
 (5,'004',date '2026-01-19',E'AN ORDINANCE APPROVING AND AUTHORIZING THE BREAKDOWN\nOF THE LUMPED BUDGETS CONTAINED IN THE CY 2026 ANNUAL\nBUDGET UNDER THE 20% DEVELOPMENT FUND FOR ROAD\nCONCRETING IN IDENTIFIED BARANGAYS IN THE MUNICIPALITY IN\nTHE AMOUNT OF SEVEN MILLION SIX HUNDRED THOUSAND\nPESOS (P 7,600,000.00) AND AUTHORIZING THE MUNICIPAL MAYOR\nTO ENTER INTO CONTRACTS NECESSARY FOR ITS\nIMPLEMENTATION','committees','dd825b49-debc-480d-b39d-c446d43fb700','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (6,'005',date '2026-01-19',E'AN ORDINANCE APPROVING AND AUTHORIZING THE PARTIAL\nBREAKDOWN OF THE LUMPED BUDGET CONTAINED IN THE CY\n2026 ANNUAL BUDGET UNDER THE 20% DEVELOPMENT FUND FOR\nROAD REHABILITATION IN IDENTIFIED BARANGAYS IN THE\nMUNICIPALITY IN THE AMOUNT OF SIX MILLION PESOS (P\n6,000,000.00) AND AUTHORIZING THE MUNICIPAL MAYOR TO\nENTER INTO CONTRACTS NECESSARY FOR ITS IMPLEMENTATION','committees','secretariat','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (7,'006',date '2026-01-19',E'AN ORDINANCE PRESCRIBING THE RENTAL FEES FOR THE USE\nOF MUNICIPAL-OWNED ADVERTISEMENT SPACES WITHIN THE\nMUNICIPALITY OF PINAMUNGAJAN, PROVINCE OF CEBU,\nPROVIDING GUIDELINES FOR THE ISSUANCE OF PERMITS,\nDEFINING PROHIBITED ACTS, IMPOSING PENALTIES FOR\nVIOLATIONS, AND FOR OTHER PURPOSES','members','1','e7c2bbac-86d3-484b-be4b-29602e7c9d3d',null),
 (8,'007',date '2026-01-19',E'AN ORDINANCE IMPOSING A TIME-BASED BAN ON THE PASSAGE\nOF TRUCKS ALONG DESIGNATED NARROW ROADS WITHIN THE\nMUNICIPALITY OF PINAMUNGAJAN, PROVINCE OF CEBU, AND\nPROVIDING PENALTIES THEREFOR','members','9aa9da00-088b-4889-9979-c3f13616e1d7','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (9,'008',date '2026-02-02',E'AN ORDINANCE EXPRESSLY REPEALING ORDINANCE NO. 004-2023, SERIES OF\n2023, AND ORDINANCE NO. 059-2025, SERIES OF 2025, BOTH PRESCRIBING THE\nRULES OF PROCEDURE IN THE CONDUCT OF ADMINISTRATIVE\nINVESTIGATIONS OF ELECTED BARANGAY OFFICIALS IN THE MUNICIPALITY\nOF PINAMUNGAJAN, PROVINCE OF CEBU','members','committees','7fa6d6b1-cbc9-4c3b-bae9-c2a6080a9abe',null),
 (10,'009',date '2026-02-02',E'AN ORDINANCE INSTITUTIONALIZING COMMUNITY-BASED TREE PLANTING\nACTIVITIES IN ALL BARANGAYS OF THE MUNICIPALITY OF PINAMUNGAJAN,\nCEBU AND PROMOTING ECOLOGICAL STEWARDSHIP THROUGHOUT TH&#1045;\nCOMMUNITY','de235c12-edc3-4150-b01e-f58c1cb5f757','9aa9da00-088b-4889-9979-c3f13616e1d7','e18c20d8-38a2-431e-8d92-ba3225e7d26c',null),
 (11,'010',date '2026-02-09',E'AN ORDINANCE GRANTING PATERNO A. MANCAO OF BARANGAY PANDACAN,\nPINAMUNGAJAN, CEBU A FRANCHISE TO OPERATE A MOTORIZED TRICYCLE\nWITHIN THE JURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU\nAND FOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','9aa9da00-088b-4889-9979-c3f13616e1d7','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (12,'011',date '2026-02-09',E'AN ORDINANCE GRANTING DENVAY P. DECINA OF BARANGAY TUTAY,\nPINAMUNGAJAN, CEBU A FRANCHISE TO OPERAT&#1045; &#1040; MOTORIZED TRICYCLE\nWITHIN THE JURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU\nAND FOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','59eb27cb-9ceb-483f-8d6b-743edc4afb58','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (13,'012',date '2026-02-09',E'AN ORDINANCE GRANTING MARIA GENA C. PANLAAN OF BARANGAY\nPANDACAN, PINAMUNGAJAN, CEBU A FRANCHISE TO OPERA&#1058;&#1045; &#1040; &#1052;&#1054;TORIZED\nTRICYCLE WITHIN THE JURISDICTION OF THE MUNICIPALITY OF\nPINAMUNGAJAN, CEBU AND FOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','committees','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (14,'013',date '2026-02-09',E'AN ORDINANCE GRANTING JUAN P. UNABIA OF BARANGAY RIZAL,\nPINAMUNGAJAN, CEBU A FRANCHISE TO OPERATE A MOTORIZED TRICYCLE\nWITHIN THE JURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU\nAND FOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','secretariat','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (15,'014',date '2026-02-09',E'AN ORDINANCE DECLARING THE MONTH OF OCTOBER OF EVERY YEAR AS\n“PINAMUNGAJAN YOUTH HEALTH MONTH" IN THE MUNICIPALITY OF\nPINAMUNGAJAN, PROVINCE OF CEBU','be37cee2-944d-415f-8a50-ed057b5c388a','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','32d35bb8-942d-4dd1-a0dd-c28397eae0ab',null),
 (16,'015',date '2026-02-09',E'AN ORDINANCE APPROVING AND AUTHORIZING THE IMPLEMENTATION OF\nSPECIFIC PROJECTS, PROGRAMS, AND ACTIVITIES (PPAs) FUNDED UNDER\nLUMP-SUM APPROPRIATIONS IN THE CY 2026 ANNUAL BUDGET OF THE\nMUNICIPALITY OF PINAMUNGAJAN, PROVINCE OF CEBU','members','1','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (17,'017',date '2026-02-09',E'AN ORDINANCE ADOPTING THE STANDARD PROCESS AND PROCEDURES IN\nTHE IMPLEMENTATION OF THE COMMUNITY - BASED REHABILITATION\nPROGRAM (&#1057;BRP) IN THE MUNICIPALITY OF PINAMUNGAJAN, PROVINCE OF\nCEBU','secretariat','dd825b49-debc-480d-b39d-c446d43fb700','32d35bb8-942d-4dd1-a0dd-c28397eae0ab',null),
 (18,'018',date '2026-02-23',E'AN ORDINANCE APPROVING AND AUTHORIZING THE PARTIAL\nBREAKDOWN OF THE LUMPED AMOUNT FOR FY 2022\nCONTINUING APPROPRIATION UNDER THE GENERAL FUNDIMPROVEMENT OF ARTESIAN WELLS IN IDENTIFIED AREAS\nWITHIN THE TWENTY-SIX (26) BARANGAYS OF THE\nMUNICIPALITY IN THE AMOUNT OF FIVE HUNDRED THOUSAND\nPESOS (P500,000.00), AND AUTHORIZING THE MUNICIPAL\nMAYOR TO ENTER INTO CONTRACTS NECESSARY FOR ITS\nIMPLEMENTATION','members','9aa9da00-088b-4889-9979-c3f13616e1d7','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (19,'019',date '2026-02-23',E'AN ORDINANCE APPROVING AND AUTHORIZING THE\nBREAKDOWN OF THE LUMPED AMOUNT IN THE FY 2026\nANNUAL BUDGET UNDER THE TWENTY PERCENT (20%)\nDEVELOPMENT FUND FOR ROAD REHABILITATION IN\nIDENTIFIED BARANGAYS OF THE MUNICIPALITY, IN THE TOTAL\nAMOUNT OF TWO MILLION NINE HUNDRED SEVENTY-ONE\nTHOUSAND NINE HUNDRED SEVENTEEN PESOS & 40/100 (P\n2,971,917.40), AND AUTHORIZING THE MUNICIPAL MAYOR TO\nENTERINTO CONTRACTS NECESSARY FOR ITS\nIMPLEMENTATION','members','committees','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (20,'020',date '2026-02-23',E'AN ORDINANCE APPROVING AND AUTHORIZING THE\nBREAKDOWN OF THE LUMPED AMOUNT FOR 2026 ANNUAL\nBUDGET UNDER THE 20% DEVELOPMENT FUNDCONSTRUCTION OF SLOPE PROTECTION IN IDENTIFIED\nBARANGAYS IN THE MUNICIPALITY IN THE AMOUNT OF THREE\nMILLION SIX HUNDRED EIGHTY SEVEN THOUSAND THREE\nHUNDRED FORTY-NINE PESOS & 80/100 (P 3,687,349.80) AND\nAUTHORIZING THE MUNICIPAL MAYOR TO ENTER INTO\nCONTRACTS NECESSARY FOR ITS IMPLEMENTATION','1','secretariat','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (21,'021',date '2026-02-23',E'AN ORDINANCE APPROVING AND AUTHORIZING THE\nBREAKDOWN OF THE LUMPED AMOUNT FOR IMPROVEMENT\nOF LGU-OWNED STRUCTURES AND FACILITIES UNDER\nGENERAL FUND-CONTINUING APPROPRIATIONS FOR FY 2025\nIN THE AMOUNT OF SIX HUNDRED THOUSAND PESOS (P\n600,000.00) AND AUTHORIZING THE MUNICIPAL MAYOR TO\nENTER INTO CONTRACTS NECESSARY FOR ITS\nIMPLEMENTATION','1','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (22,'022',date '2026-02-23',E'AN ORDINANCE GRANTING FULGENCIO S. LARAÑO OF\nBARANGAY POBLACION, PINAMUNGAJAN, CEBU A FRANCHISE\nTO OPERATE &#1040; MOTORIZED TRICYCLE WITHIN THE\nJURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN,\nCEBU AND FOR SUCH OTHER PURPOSES','59eb27cb-9ceb-483f-8d6b-743edc4afb58','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (23,'023',date '2026-03-02',E'AN ORDINANCE APPROVING AND AUTHORIZING THE\nREVERSION TO SAVINGS OF AN ITEM UNDER THE GENERAL\nFUND - CONTINUING APPROPRIATIONS FY 2025 FOR THE\nDEVELOPMENT OF WATER SYSTEM UNDER THE OFFICE OF\nTHE MUNICIPAL ENGINEER IN THE AMOUNT OF TWO MILLION\nPESOS (P2,000,000.00) TO FUND OTHER PRIORITY PROJECTS\nOF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU','members','de235c12-edc3-4150-b01e-f58c1cb5f757','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (24,'024',date '2026-03-02',E'AN ORDINANCE ADOPTING THE FY 2026 SUPPLEMENTAL\nINVESTMENT PROGRAM (SIP) NO. 1 OF THE MUNICIPALITY OF\nPINAMUNGAJAN, CEBU, FOR THE CALENDAR YEAR 2026, IN\nTHE AGGREGATE AMOUNT OF ONE HUNDRED SEVENTY FOUR\nMILLION ONE HUNDRED SIXTEEN THOUSAND TWO HUNDRED\nTWENTY NINE AND 34/100 (P174,116,229.34), AND CONFIRMING\nTHE APPROVAL THEREOF BY THE MUNICIPAL DEVELOPMENT\nCOUNCIL (MDC) AS EVIDENCED BY THE MINUTES OF ITS\nMEETING HELD ON FEBRUARY 13, 2026','members','1','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (25,'026',date '2026-03-02',E'AN ORDINANCE APPROVING AND AUTHORIZING THE\nREVERSION TO SAVINGS THE AMOUNT OF TWO HUNDRED\nFORTY-SIX THOUSAND THREE HUNDRED THIRTY-ONE PESOS\nAND 35/100 (P 246,331.35) UNDER THE LOCAL RISK\nREDUCTION MANAGEMENT FUND (LDRRMF) CY 2021, 2022,\n2024 AND 2025 FROM THE LOCAL RISK REDUCTION\nMANAGEMENT OFFICE (LDRRMO) FOR PURPOSES OF\nREPROGRAMMING AND SUBSEQUENT APPROPRIATION','1','secretariat','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (26,'027',date '2026-03-09',E'AN ORDINANCE GRANTING CHARISSE C. VILLEGO OF\nBARANGAY MANGOTO, PINAMUNGAJAN, CEBU A FRANCHISE\nTO OPERATE A MOTORIZED TRICYCLE WITHIN THE\nJURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN,\nCEBU AND FOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','dd825b49-debc-480d-b39d-c446d43fb700','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (27,'028',date '2026-03-09',E'AN ORDINANCE GRANTING GENEREV I. PONO OF BARANGAY\nPANDACAN, PINAMUNGAJAN, CEBU A FRANCHISE TO\nOPERATE A MOTORIZED TRICYCLE WITHIN THE\nJURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN,\nCEBU AND FOR SUCH OTHER PURPOSES','59eb27cb-9ceb-483f-8d6b-743edc4afb58','secretariat','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (28,'029',date '2026-03-16',E'AN ORDINANCE ENABLING THE IMPLEMENTATION OF REPUBLIC ACT NO. 7719\nOTHERWISE KNOWN AS “AN ACT PROMOTING VOLUNTARY BLOOD\nDONATION, PROVIDING AN ADEQUATE SUPPLY OF SAFE BLOOD, REGULATING\nBLOOD BANKS, AND APPROPRIATING FUNDS THEREOF"','dd825b49-debc-480d-b39d-c446d43fb700','members','32d35bb8-942d-4dd1-a0dd-c28397eae0ab',null),
 (29,'030',date '2026-03-16',E'AN ORDINANCE INSTITUTIONALIZING THE KALINISAN SA BAGONG PILIPINAS\nPROGRAM IN THE MUNICIPALITY OF PINAMUNGAJAN, PROVINCE OF CEBU,\nPROVIDING FOR ITS IMPLEMENTATION MECHANISMS, AND FOR OTHER\nPURPOSES','dd825b49-debc-480d-b39d-c446d43fb700','members','e18c20d8-38a2-431e-8d92-ba3225e7d26c',null),
 (30,'031',date '2026-03-16',E'ORDINANCE INSTITUTIONALIZING FREE PUBLIC WI-FI AND DIGITAL\nCONNECTIVITY IN DESIGNATED PUBLIC AREAS OF THE\nMUNICIPALITY OF PINAMUNGAJAN, CEBU, AUTHORIZING\nCOORDINATION AND PARTNERSHIP WITH THE DEPARTMENT OF\nINFORMATION AND COMMUNICATIONS TECHNOLOGY (DIC&#1058;)\nUNDER THE FREE PUBLIC INTERNET ACCESS PROGRAM,\nPRESCRIBING COVERAGE, ADMINISTRATION, ACCEPTABLE USE,\nDATA PRIVACY, ENFORCEMENT, APPROPRIATION, AND OTHER\nIMPLEMENTING MEASURES, AND FOR OTHER PURPOSES','be37cee2-944d-415f-8a50-ed057b5c388a','members','742193e0-54e2-4261-8286-cf89d9d1d929',null),
 (31,'032',date '2026-03-23',E'AN ORDINANCE GRANTING PABLITO B. GINO OF BARANGAY\nPANDACAN, PINAMUNGAJAN, CEBU A FRANCHISE TO\nOPERATE A MOTORIZED TRICYCLE WITHIN THE\nJURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN,\nCEBU AND FOR SUCH OTHER PURPOSES','59eb27cb-9ceb-483f-8d6b-743edc4afb58','9aa9da00-088b-4889-9979-c3f13616e1d7','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (32,'033',date '2026-03-23',E'AN ORDINANCE GRANTING CHARISSE C. VILLEJO OF\nBARANGAY MANGOTO, PINAMUNGAJAN, CEBU A FRANCHISE\nTO OPERATE &#1040; MOTORIZED TRICYCLE WITHIN THE\nJURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN,\nCEBU AND FOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','be37cee2-944d-415f-8a50-ed057b5c388a','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (33,'034',date '2026-03-23',E'AN ORDINANCE INSTITUTIONALIZING THE ROADSIDE GREENING PROGRAM\nOF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU, PROVIDING GUIDELINES\nFOR ITS IMPLEMENTATION, AND APPROPRIATING FUNDS THEREFOR','de235c12-edc3-4150-b01e-f58c1cb5f757','9aa9da00-088b-4889-9979-c3f13616e1d7','e18c20d8-38a2-431e-8d92-ba3225e7d26c',null),
 (34,'035',date '2026-03-30',E'AN ORDINANCE AMENDING MUNICIPAL ORDINANCE NO. 023-\n2026, ENTITLED: “AN ORDINANCE APPROVING AND\nAUTHORIZING THE REVERSION TO SAVINGS OF AN ITEM\nUNDER THE GENERAL FUND-CONTINUING APPROPRIATIONS\nFY 2025 FOR THE DEVELOPMENT OF WATER SYSTEM UNDER\nTHE OFFICE OF THE MUNICIPAL ENGINEER IN THE AMOUNT\nOF TWO MILLION PESOS (P2,000,000.00) TO FUND OTHER\nPRIORITY PROJECTS OF THE MUNICIPALITY OF\nPINAMUNGAJAN, CEBU," TO CORRECT THE ERRONEOUS\nDESIGNATION OF THE IMPLEMENTING OFFICE AND TO\nCONFIRM THE OFFICE OF THE MUNICIPAL MAYOR AS THE\nPROPER OFFI&#1057;&#1045;','members','1','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (35,'036',date '2026-04-06',E'AN ORDINANCE APPROVING AND AUTHORIZING THE PARTIAL\nBREAKDOWN OF THE LUMPED AMOUNT IN THE FY 2026 ANNUAL\nBUDGET - OFFICE OF THE MUNICIPAL MAYOR UNDER CAPITAL\nOUTLAY - OTHER STRUCTURES - SPORTS FACILITIES IN THE\nAMOUNT OF NINE MILLION SIX HUNDRED THIRTY-NINE\nTHOUSAND PESOS (P 9,639,000.00), AND AUTHORIZING THE\nMUNICIPAL MAYOR TO ENTER INTO CONTRACTS NECESSARY\nFOR ITS IMPLEMENTATION','1','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (36,'037',date '2026-05-11',E'AN ORDINANCE TEMPORARILY INCREASING THE TRICYCLE FARE\nRATES IN THE MUNICIPALITY OF PINAMUNGAJAN, CEBU BY FIVE\nPESOS (P 5.00) DUE TO THE HIGH COST OF FUEL BROUGHT ABOUT\nBY THE CONTINUING TENSION IN THE MIDDLE EAST, AND FOR\nOTHER PURPOSES','members','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (37,'038',date '2026-04-06',E'AN ORDINANCE CREATING ONE (1) PLANTILLA POSITION OF ADMINISTRATIVE\nOFFICER IV (BUDGET OFFICER II) IN THE OFFICE OF THE MUNICIPAL BUDGET,\nABOLISHING TWO (2) VACANT PLANTILLA POSITIONS OF ADMINISTRATIVE AIDE I\n(UTILITY WORKER) IN THE SAME OFFICE, DEFINING THE ORGANIZATIONAL\nSTRUCTURE AND QUALIFICATION STANDARDS, APPROPRIATING FUNDS THEREFOR,\nAND FOR OTHER PURPOSES','dd825b49-debc-480d-b39d-c446d43fb700','members','4d28440d-c219-471e-b9dd-09769532ff9b',null),
 (38,'039',date '2026-04-20',E'AN ORDINANCE ESTABLISHING TEEN INFORMATION CENTER IN THE MUNICIPALITY\nOF PINAMUNGAJAN, CEBU, PROVIDING GUIDELINES, SUPPORT AND APPROPRIATING\nFUNDS THEREOF','dd825b49-debc-480d-b39d-c446d43fb700','members','2dd9ca96-7ad1-465a-8f70-64b0f1c5b9bc',null),
 (39,'040',date '2026-04-20',E'AN ORDINANCE APPROVING AND AUTHORIZING THE REVERSION TO SAVINGS OF AN\nITEM UNDER THE GENERAL FUND - CONTINUING APPROPRIATIONS FY 2025 - OFFIC&#1045;\nOF THE MUNICIPAL MAYOR FOR THE IMPROVEMENT OF PUBLIC PLAZA IN BARANGAY\nLAMAC IN THE AMOUNT OF FIVE HUNDRED THOUSAND PESOS (P 500,000.00) TO FUND\nOTHER PRIORITY PROJECTS OF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU','members','1','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (40,'041',date '2026-04-20',E'AN ORDINANCE RECOGNIZING SEPTEMBER 4, 1850 AS THE OFFICIAL FOUNDING DAY\nAND DECLARING SEPTEMBER 4 OF EVERY YEAR AS THE OFFICIAL FOUNDING\nANNIVERSARY OF THE MUNICIPALITY OF PINAMUNGAJAN, PROVINCE OF CEBU','secretariat','members','finance',null),
 (41,'042',date '2026-04-20',E'AN ORDINANCE GRANTING ELIMAR A. PACALDO OF BARANGAY POBLACION,\nPINAMUNGAJAN, CEBU A FRANCHISE TO OPERATE TWO (2) MOTORIZED TRICYCLES\nWITHIN THE JURISDICTION OF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU AND\nFOR SUCH OTHER PURPOSES','68b345a0-5fdb-4cd8-b37d-4e26ec29dc0d','9aa9da00-088b-4889-9979-c3f13616e1d7','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (42,'043',date '2026-04-20',E'AN ORDINANCE INSTITUTIONALIZING MUNICIPAL SOCIAL\nPROTECTION PROGRAMS FOR UNDERPRIVILEGED, ELDERLY,\nSOLO PARENTS AND PERSONS WITH DISABILITY (PWD) IN THE\nMUNICIPALITY OF PINAMUNGAJAN, CEBU','1','dd825b49-debc-480d-b39d-c446d43fb700','368103f8-6799-4782-ad88-2a9271acefc5',null),
 (43,'044',date '2026-05-11',E'AN ORDINANCE GRANTING WILLIAM P. ADOLFO OF\nBARANGAY PANDACAN, PINAMUNGAJAN, CEBU A\nFRANCHISE TO OPERAT&#1045; &#1040; MOTORIZED TRICYCLE WITHIN\nTHE JURISDICTION OF THE MUNICIPALITY OF\nPINAMUNGAJAN, CEBU AND FOR SUCH OTHER PURPOSES','59eb27cb-9ceb-483f-8d6b-743edc4afb58','committees','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02',null),
 (44,'045',date '2026-05-11',E'AN ORDINANCE REVISING ORDINANCE NO. 109-2024, OTHERWISE\nKNOWN AS "THE ANTI-NOISE ORDINANCE OF THE MUNICIPALITY\nOF PINAMUNGAJAN, CEBU", BY STRENGTHENING THE\nREGULATION OF EXCESSIVE AND UNREASONABLE NOISE,\nINCLUDING HOUSEHOLD-GENERATED NOISE, SOUND SYSTEMS IN\nVEHICLES, SOUND TESTING ACTIVITIES, AND DRUM AND BUGLE\nCORPS PRACTICES, ESTABLISHING QUIET HOURS, PRESCRIBING\nPENALTIES FOR VIOLATIONS, AND FOR OTHER PURPOSES','members','committees','723216de-9e5b-4ad3-9ca2-dd6300c6a7b0',null),
 (45,'046',date '2026-05-11',E'AN ORDINANCE PROHIBITING TH&#1045; &#1040;&#1057;&#1058; OF BEING TOPLESS OR\nHALF-NAKED IN PUBLIC PLACES WITHIN THE MUNICIPALITY OF\nPINAMUNGAJAN, CEBU, PROVIDING EXEMPTIONS, PRESCRIBING\nPENALTIES FOR VIOLATIONS, AND FOR OTHER PURPOSES','members','1','723216de-9e5b-4ad3-9ca2-dd6300c6a7b0',null),
 (46,'047',date '2026-05-18',E'AN ORDINANCE ESTABLISHING A GRASSROOTS SPORTS\nDEVELOPMENT PROGRAM IN THE MUNICIPALITY OF\nPINAMUNGAJAN, CEBU, PROVIDING FUNDS THEREFOR, AND\nFOR OTHER PURPOSES','be37cee2-944d-415f-8a50-ed057b5c388a','members','2dd9ca96-7ad1-465a-8f70-64b0f1c5b9bc',null),
 (80,'089',date '2026-07-27',E'AN ORDINANCE APPROVING AND AUTHORIZING THE REVERSION TO SAVINGS OF ITEMS\nUNDER THE GENERAL FUND - CONTINUING APPROPRIATIONS FY2025 - OFFICE OF THE\nMUNICIPAL REGISTRAR FOR THE PURCHASE OF ICT EQUIPMENT AND TYPEWRITER IN\nTHE AMOUNT OF EIGHTY THOUSAND PESOS (P 80,000.00).','1','committees','645f51a4-fd0a-44af-a6a4-226b48737ff9',null),
 (89,'099',date '2026-08-17',E'AN ORDINANCE ESTABLISHING A CASHLESS PAYMENT INCENTIVES AND REWARDS\nPROGRAM FOR BUSINESS ESTABLISHMENT IN THE PUBLIC MARKET OF THE\nMUNICIPALITY OF PINAMUNGAJAN, PROVIDING INCENTIVES THEREFOR, AND OTHER\nPURPOSES','1','members','0b8ceceb-2fad-455c-9a55-b2b52d0d0c02','8a999766-3669-40f1-8999-8ff5bd0699dd'),
 (107,'117',date '2026-09-28',E'AN ORDINANCE AMENDING ITEM NO. 9, PARAGRAPH (H), SIGN FEES, OF ARTICLE M,\nSECTION 3M.02.01 UNDER THE "SCHEDULE OF FEES AND OTHER CHARGES" OF\nORDINANCE NO. 033-2023, OTHERWISE KNOWN AS "AN ORDINANCE ENACTING THE 2023\nREVISED REVENUE CODE OF THE MUNICIPALITY OF PINAMUNGAJAN, CEBU,"\nPRESCRIBING UPDATED FEES, PERMIT PERIODS, ENFORCEMENT PROCEDURES, AND\nPENALTIES FOR SIGN DISPLAYS','members','1','e7c2bbac-86d3-484b-be4b-29602e7c9d3d','4443fabd-1374-4d24-a6fb-2ff751c84970');

create temporary table ordinance_seed_documents_before on commit drop as
 select 'ordinances'::text collection,id,to_jsonb(o) original from public.ordinances o
 union all select 'resolutions',id,to_jsonb(r) from public.resolutions r;
alter table ordinance_seed_documents_before add primary key(collection,id);
create temporary table ordinance_seed_references_before on commit drop as
 select 'departments'::text collection,id::text,to_jsonb(d) original from public.departments d
 union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
 union all select 'officials',id,to_jsonb(o) from public.officials o
 union all select 'committees',id,to_jsonb(c) from public.committees c
 union all select 'sessions',id,to_jsonb(s) from public.sessions s;
create temporary table ordinance_seed_triggers_before on commit drop as
 select tgrelid,tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) definition
 from pg_trigger where tgrelid in ('public.ordinances'::regclass,'public.resolutions'::regclass) and not tgisinternal;
create temporary table ordinance_seed_audit_before on commit drop as
 select coalesce(max(id),0) last_id from public.audit_logs;

-- Session-private comparison helpers; never alter an existing stored value.
-- Compare numeric identities without leading zeros or a matching own-year suffix.
create function pg_temp.ordinance_seed_number(p_number text,p_year integer) returns text
language plpgsql immutable set search_path='' as $$
declare n text;
begin
 if p_number is null or p_year is null then return null; end if;
 n=pg_catalog.regexp_replace(pg_catalog.btrim(p_number),
  '^ordinance[[:space:]]+(no[.]?[[:space:]]*)?','','i');
 if pg_catalog.right(n,5)='-'||p_year::text then n=pg_catalog.left(n,pg_catalog.length(n)-5); end if;
 if n collate "C" !~ '^[0-9]+$' then return null; end if;
 return coalesce(nullif(pg_catalog.ltrim(n,'0'),''),'0');
end $$;
create function pg_temp.ordinance_seed_official(p_name text) returns text
language sql immutable set search_path='' as $$
 select case when n='juliuserwintalpas' then 'juliuserwinalpas' else n end from (
  select pg_catalog.regexp_replace(pg_catalog.translate(pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.btrim(p_name)),
   '^(hon|atty)[.]?[[:space:]]*','',''),'ñ','n'),'[[:space:].]+','','g') n
 ) names;
$$;
create function pg_temp.ordinance_seed_committee(p_name text) returns text
language sql immutable set search_path='' as $$
 select pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.replace(p_name,'&','and')),'[^[:alnum:]]','','g');
$$;

do $$
declare x record; ref record; seed record; matches integer; found_id text; saved jsonb; matched_session text;
begin
 select * into strict x from ordinance_seed_context;
 if (select count(*) from public.departments where department='legislative' and active and archived_at is null)<>1
  or not exists(select 1 from public.departments where id=x.office_id and name=x.office_name
   and department='legislative' and active and archived_at is null) then
  raise exception 'Reviewed Legislative office is missing or changed';
 end if;
 if not exists(select 1 from public.legislative_terms where id=x.term_id and name=x.term_name
  and start_date=x.start_date and end_date=x.end_date) then
  raise exception 'Reviewed 17th Legislative term is missing or changed';
 end if;
 -- Exactly the current eight ordinary/constraint triggers, enabled and bound
 -- to the reviewed public functions. Extra or disabled triggers require review.
 if (select count(*) from ordinance_seed_triggers_before where tgrelid='public.ordinances'::regclass)<>8
  or exists(select 1 from (values
   ('a_document_session_authors','portal_document_session_authors'),
   ('assign_legislative_term','portal_term_assignment'),('content_audit','portal_audit'),
   ('content_owner','portal_content_ownership'),('legislative_relations','portal_legislative_relations'),
   ('ordered_positions','portal_check_positions'),('update_timestamp','portal_touch_updated_at'),
   ('z_reorder','portal_reorder_content')
  ) expected(trigger_name,function_name)
  left join ordinance_seed_triggers_before t on t.tgrelid='public.ordinances'::regclass and t.tgname=expected.trigger_name
  where t.tgname is null or t.tgenabled<>'O'
   or t.tgfoid is distinct from to_regprocedure('public.'||expected.function_name||'()')::oid) then
  raise exception 'Unexpected ordinance trigger state; no import was applied';
 end if;
 if (select count(*) from ordinance_seed)<>45
  or exists(select 1 from ordinance_seed where (source_row,number,date_approved) not in
   ((5,'004',date '2026-01-19'),
    (6,'005',date '2026-01-19'),
    (7,'006',date '2026-01-19'),
    (8,'007',date '2026-01-19'),
    (9,'008',date '2026-02-02'),
    (10,'009',date '2026-02-02'),
    (11,'010',date '2026-02-09'),
    (12,'011',date '2026-02-09'),
    (13,'012',date '2026-02-09'),
    (14,'013',date '2026-02-09'),
    (15,'014',date '2026-02-09'),
    (16,'015',date '2026-02-09'),
    (17,'017',date '2026-02-09'),
    (18,'018',date '2026-02-23'),
    (19,'019',date '2026-02-23'),
    (20,'020',date '2026-02-23'),
    (21,'021',date '2026-02-23'),
    (22,'022',date '2026-02-23'),
    (23,'023',date '2026-03-02'),
    (24,'024',date '2026-03-02'),
    (25,'026',date '2026-03-02'),
    (26,'027',date '2026-03-09'),
    (27,'028',date '2026-03-09'),
    (28,'029',date '2026-03-16'),
    (29,'030',date '2026-03-16'),
    (30,'031',date '2026-03-16'),
    (31,'032',date '2026-03-23'),
    (32,'033',date '2026-03-23'),
    (33,'034',date '2026-03-23'),
    (34,'035',date '2026-03-30'),
    (35,'036',date '2026-04-06'),
    (36,'037',date '2026-05-11'),
    (37,'038',date '2026-04-06'),
    (38,'039',date '2026-04-20'),
    (39,'040',date '2026-04-20'),
    (40,'041',date '2026-04-20'),
    (41,'042',date '2026-04-20'),
    (42,'043',date '2026-04-20'),
    (43,'044',date '2026-05-11'),
    (44,'045',date '2026-05-11'),
    (45,'046',date '2026-05-11'),
    (46,'047',date '2026-05-18'),
    (80,'089',date '2026-07-27'),
    (89,'099',date '2026-08-17'),
    (107,'117',date '2026-09-28')) or btrim(title)=''
   or date_approved not between x.start_date and x.end_date or author_id=co_author_id) then
  raise exception 'Unexpected approved 45-row ordinance roster';
 end if;
 for ref in select * from ordinance_seed_reference loop
  if ref.kind='official' then
   select count(*) into matches from public.officials where office_id=x.office_id and content_scope='legislative'
    and term_id=x.term_id and legislative_role='SANGGUNIANG_BAYAN'
    and pg_temp.ordinance_seed_official(name)=pg_temp.ordinance_seed_official(ref.name);
   if matches<>1 or not exists(select 1 from public.officials where id=ref.id and name=ref.name
    and office_id=x.office_id and content_scope='legislative' and term_id=x.term_id and legislative_role='SANGGUNIANG_BAYAN') then
    raise exception 'Reviewed SB official is missing, changed or ambiguous: %',ref.name;
   end if;
  elsif ref.kind='committee' then
   select count(*) into matches from public.committees where office_id=x.office_id and content_scope='legislative'
    and term_id=x.term_id and pg_temp.ordinance_seed_committee(name)=pg_temp.ordinance_seed_committee(ref.name);
   if matches<>1 or not exists(select 1 from public.committees where id=ref.id and name=ref.name
    and office_id=x.office_id and content_scope='legislative' and term_id=x.term_id) then
    raise exception 'Reviewed committee is missing, changed or ambiguous: %',ref.name;
   end if;
  elsif ref.kind='session' then
   select count(*) into matches from public.sessions where office_id=x.office_id and content_scope='legislative'
    and term_id=x.term_id and date=ref.date;
   if matches<>1 or not exists(select 1 from public.sessions where id=ref.id and name=ref.name and date=ref.date
    and office_id=x.office_id and content_scope='legislative' and term_id=x.term_id) then
    raise exception 'Reviewed session is missing, changed or ambiguous: %',ref.name;
   end if;
  else raise exception 'Unexpected reference kind'; end if;
 end loop;
 for seed in select * from ordinance_seed order by source_row loop
  if not exists(select 1 from ordinance_seed_reference where kind='official' and id=seed.author_id)
   or not exists(select 1 from ordinance_seed_reference where kind='official' and id=seed.co_author_id)
   or not exists(select 1 from ordinance_seed_reference where kind='committee' and id=seed.committee_id) then
   raise exception 'Excel row % has an unreviewed reference',seed.source_row;
  end if;
  select count(*),min(id) into matches,matched_session from public.sessions
   where office_id=x.office_id and content_scope='legislative' and term_id=x.term_id and date=seed.date_approved;
  if matches>1 then
   raise exception 'Excel row %: ambiguous sessions on %; choose the correct session before importing',seed.source_row,seed.date_approved;
  end if;
  if seed.session_id is not null and matched_session is distinct from seed.session_id then
   raise exception 'Excel row %: the reviewed session identity changed; review before importing',seed.source_row;
  end if;
  update ordinance_seed set session_id=matched_session,published=(matches=1) where source_row=seed.source_row;
  seed.session_id=matched_session;
  seed.published=(matches=1);
  -- Include drafts and other Legislative offices. A conflicting identity is
  -- held for review, never overwritten or silently duplicated.
  select count(*),min(id) into matches,found_id from public.ordinances where content_scope='legislative'
   and year=extract(year from seed.date_approved)::integer
   and pg_temp.ordinance_seed_number(number,year)=pg_temp.ordinance_seed_number(seed.number,2026);
  if matches>1 then raise exception 'Excel row %: ambiguous existing ordinance number %',seed.source_row,seed.number; end if;
  if matches=1 then
   select to_jsonb(o) into saved from public.ordinances o where id=found_id;
   if saved->>'number' is distinct from seed.number or saved->>'title' is distinct from seed.title
    or (saved->>'date_approved')::date is distinct from seed.date_approved
    or (saved->>'office_id')::uuid is distinct from x.office_id or (saved->>'term_id')::uuid is distinct from x.term_id
    or saved->>'author_id' is distinct from seed.author_id or saved->>'co_author_id' is distinct from seed.co_author_id
    or saved->>'committee_id' is distinct from seed.committee_id or saved->>'session_id' is distinct from seed.session_id
    or saved->>'summary' is distinct from seed.title or saved->>'pdf_url' is not null or saved->>'archive_path' is not null
    or saved->>'author' is distinct from '' or saved->>'co_author' is not null
    or saved->>'approval_mode' is distinct from 'authored' or saved->>'status' is distinct from 'Approved'
    or (saved->>'published')::boolean is distinct from seed.published or (saved->>'is_sample')::boolean is distinct from false then
    raise exception 'Excel row %: existing ordinance number % differs; preserve and review instead of overwriting',seed.source_row,seed.number;
   end if;
  end if;
  update ordinance_seed set document_id=coalesce(found_id,gen_random_uuid()::text),existing=(matches=1) where source_row=seed.source_row;
 end loop;
 if (select count(*) from ordinance_seed where published)<2
  or exists(select 1 from ordinance_seed where published<>(session_id is not null)) then
  raise exception 'Invalid session/publication decision; no import applied';
 end if;
end $$;

-- Under the exclusive lock, pause ordering authorization so no existing peers
-- are reordered. For user-approved missing-session drafts ONLY, also pause the
-- mandatory-session guard while inserting session_id=NULL, publication=false,
-- position=0. Restore that guard BEFORE inserting any dated session matches.
-- Every other guard remains enabled. Any error rolls back all rows/guard states.
alter table public.ordinances disable trigger z_reorder;
alter table public.ordinances disable trigger a_document_session_authors;
insert into public.ordinances(id,number,title,date_approved,year,author,co_author,status,summary,pdf_url,
 archive_path,is_sample,published,sort_order,office_id,content_scope,term_id,author_id,co_author_id,committee_id,session_id,approval_mode)
select s.document_id,s.number,s.title,s.date_approved,2026,'',null,'Approved',s.title,null,
 null,false,false,0,x.office_id,'legislative',x.term_id,s.author_id,s.co_author_id,s.committee_id,null,'authored'
from ordinance_seed s cross join ordinance_seed_context x where not s.existing and not s.published and s.session_id is null;
-- Drain deferred position checks before ALTER TABLE restores the session guard.
set constraints all immediate;
alter table public.ordinances enable trigger a_document_session_authors;
insert into public.ordinances(id,number,title,date_approved,year,author,co_author,status,summary,pdf_url,
 archive_path,is_sample,published,sort_order,office_id,content_scope,term_id,author_id,co_author_id,committee_id,session_id,approval_mode)
select s.document_id,s.number,s.title,s.date_approved,2026,'',null,'Approved',s.title,null,
 null,false,true,(select coalesce(max(o.sort_order),0) from public.ordinances o
  where o.published and o.office_id=x.office_id and o.content_scope='legislative')+row_number() over(order by s.source_row),
 x.office_id,'legislative',x.term_id,s.author_id,s.co_author_id,s.committee_id,s.session_id,'authored'
from ordinance_seed s cross join ordinance_seed_context x where not s.existing and s.published;
set constraints all immediate;
alter table public.ordinances enable trigger z_reorder;

do $$
declare x record; seed record; saved jsonb; expected_new integer;
begin
 select * into strict x from ordinance_seed_context;
 select count(*) into expected_new from ordinance_seed where not existing;
 if exists(select 1 from ordinance_seed_documents_before b left join (
  select 'ordinances'::text collection,id,to_jsonb(o) original from public.ordinances o
  union all select 'resolutions',id,to_jsonb(r) from public.resolutions r
 ) current using(collection,id) where current.original is distinct from b.original) then
  raise exception 'Existing document preservation check failed; no changes committed';
 end if;
 if exists(select 1 from ordinance_seed_references_before b full join (
  select 'departments'::text collection,id::text,to_jsonb(d) original from public.departments d
  union all select 'legislative_terms',id::text,to_jsonb(t) from public.legislative_terms t
  union all select 'officials',id,to_jsonb(o) from public.officials o
  union all select 'committees',id,to_jsonb(c) from public.committees c
  union all select 'sessions',id,to_jsonb(s) from public.sessions s
 ) current using(collection,id) where current.original is distinct from b.original) then
  raise exception 'Reference preservation check failed; no changes committed';
 end if;
 if (select count(*) from public.ordinances)<>(select count(*) from ordinance_seed_documents_before where collection='ordinances')+expected_new
  or (select count(*) from public.resolutions)<>(select count(*) from ordinance_seed_documents_before where collection='resolutions') then
  raise exception 'Unexpected document count; no changes committed';
 end if;
 if exists(
  (select * from ordinance_seed_triggers_before except
   select tgrelid,tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
    where tgrelid in ('public.ordinances'::regclass,'public.resolutions'::regclass) and not tgisinternal)
  union all
  (select tgrelid,tgname,tgenabled,tgfoid,pg_get_triggerdef(oid) from pg_trigger
    where tgrelid in ('public.ordinances'::regclass,'public.resolutions'::regclass) and not tgisinternal
   except select * from ordinance_seed_triggers_before)
 ) then raise exception 'Trigger restoration check failed; no changes committed'; end if;
 for seed in select * from ordinance_seed loop
  select to_jsonb(o) into saved from public.ordinances o where id=seed.document_id;
  if saved is null or saved->>'number' is distinct from seed.number or saved->>'title' is distinct from seed.title
   or (saved->>'date_approved')::date is distinct from seed.date_approved or (saved->>'year')::integer is distinct from 2026
   or (saved->>'office_id')::uuid is distinct from x.office_id or saved->>'content_scope' is distinct from 'legislative'
   or (saved->>'term_id')::uuid is distinct from x.term_id
   or saved->>'author_id' is distinct from seed.author_id or saved->>'co_author_id' is distinct from seed.co_author_id
   or saved->>'committee_id' is distinct from seed.committee_id or saved->>'session_id' is distinct from seed.session_id
   or saved->>'summary' is distinct from seed.title or saved->>'pdf_url' is not null or saved->>'archive_path' is not null
   or saved->>'author' is distinct from '' or saved->>'co_author' is not null
   or saved->>'approval_mode' is distinct from 'authored' or saved->>'status' is distinct from 'Approved'
   or (saved->>'published')::boolean is distinct from seed.published or (saved->>'is_sample')::boolean is distinct from false
   or (not seed.published and (saved->>'sort_order')::integer<>0) then
   raise exception 'Excel row %: saved ordinance verification failed; no changes committed',seed.source_row;
  end if;
 end loop;
 if (select count(*) from public.audit_logs where id>(select last_id from ordinance_seed_audit_before)
   and entity_type in ('ordinances','resolutions'))<>expected_new
  or (select count(*) from public.audit_logs a join ordinance_seed s on a.entity_id=s.document_id and not s.existing
   where a.id>(select last_id from ordinance_seed_audit_before) and a.entity_type='ordinances' and a.action='insert'
    and a.office_id=x.office_id and a.user_id is null)<>expected_new then
  raise exception 'New ordinance audit verification failed; no changes committed';
 end if;
end $$;

select 'CHECKS_PASSED' verification,'ordinances' collection,2026 as year,
 count(*) approved_documents,count(*) filter(where not existing) inserted_documents,
 count(*) filter(where existing) reused_documents,
 count(*) filter(where published) published_documents,count(*) filter(where not published) pending_session_drafts
from ordinance_seed;
select source_row,number,2026 as year,document_id,published,session_id,
 case when existing then 'REUSED_UNCHANGED' when published then 'INSERTED_PUBLISHED' else 'INSERTED_DRAFT_PENDING_SESSION' end result
from ordinance_seed order by source_row;
drop function pg_temp.ordinance_seed_number(text,integer);
drop function pg_temp.ordinance_seed_official(text);
drop function pg_temp.ordinance_seed_committee(text);
commit;
