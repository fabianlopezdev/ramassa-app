-- A document in Ajuda can also be a Word file or an Excel file (RAPP-1039,
-- second build): staff store a .docx or a .xlsx beside the PDF, a player
-- reads its key, and the old Office formats, other files, a key whose
-- extension does not match the stored type, a file over 10 MB and a file
-- outside this organisation's knowledge-base folder are refused. The check
-- that replaced the first one is validated, so every existing row passes it.

begin;
select plan(17);

select is(
  (select convalidated from pg_catalog.pg_constraint
   where conrelid = 'public.knowledge_articles'::regclass
     and conname = 'knowledge_articles_file_valid'),
  true,
  'the file check holds for every existing row'
);

create temporary table rapp1039_r2_ids (kind text primary key, id uuid not null);
grant select, insert on table pg_temp.rapp1039_r2_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles
         (category_id, title, body, file_object_key, file_name, file_content_type, file_size,
          is_published, published_at)
       values (
         '5eed0000-0000-4000-8004-000000000001',
         '{"ca":"Calendari","es":"Calendario","en":"Calendar","fr":"Calendrier","ar":"التقويم","fa":"تقویم"}',
         '{}'::jsonb,
         '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/11111111111111111111111111111111.xlsx',
         'Calendari.xlsx',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         240000,
         true,
         now()
       )
       returning id
     )
     insert into pg_temp.rapp1039_r2_ids select 'excel', id from saved $$,
  'staff publish an Excel file as a document with its title in every language'
);

select lives_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Codi de conducta"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/22222222222222222222222222222222.docx',
       'Codi de conducta.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 240000
     ) $$,
  'staff save a Word file as a document'
);

select lives_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Protocol"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/33333333333333333333333333333333.pdf',
       'Protocol.pdf', 'application/pdf', 240000
     ) $$,
  'a PDF is still accepted'
);

select lives_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Pressupost"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/44444444444444444444444444444444.xlsx',
       'Pressupost.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 10485760
     ) $$,
  'an Excel file of exactly 10 MB is accepted'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Word antic"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/55555555555555555555555555555555.doc',
       'Word antic.doc', 'application/msword', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: an old Word file (.doc) is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Excel antic"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/66666666666666666666666666666666.xls',
       'Excel antic.xls', 'application/vnd.ms-excel', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: an old Excel file (.xls) is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Foto"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/77777777777777777777777777777777.jpg',
       'Foto.jpg', 'image/jpeg', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a photo is refused as a document file'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Presentacio"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/88888888888888888888888888888888.pptx',
       'Presentacio.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a PowerPoint file is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Disfressat"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/99999999999999999999999999999999.docx',
       'Disfressat.docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a Word key stored as an Excel file is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Disfressat"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
       'Disfressat.pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a PDF key stored as a Word file is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Disfressat"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.xlsx',
       'Disfressat.xlsx', 'application/pdf', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: an Excel key stored as a PDF is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Massa gran"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/cccccccccccccccccccccccccccccccc.xlsx',
       'Massa gran.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 10485761
     ) $$,
  '23514', null::text,
  'DENIAL: an Excel file over 10 MB is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Intern"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/documents/5eed0000-0000-4000-8000-000000000002/2026/12/dddddddddddddddddddddddddddddddd.docx',
       'Intern.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a Word file in the staff''s internal documents is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Un altre club"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-0000000000ff/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.xlsx',
       'Un altre club.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: an Excel file of another organisation is refused'
);

select lives_ok(
  $$ update public.knowledge_articles
     set file_object_key = '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/ffffffffffffffffffffffffffffffff.docx',
         file_name = 'Calendari.docx',
         file_content_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         file_size = 90000
     where id = (select id from pg_temp.rapp1039_r2_ids where kind = 'excel') $$,
  'staff replace an Excel file with a Word file'
);

set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000011","role":"authenticated"}';
select is(
  (select file_content_type from public.knowledge_articles
   where id = (select id from pg_temp.rapp1039_r2_ids where kind = 'excel')),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'a player reads the published document''s file type'
);

reset role;
select * from finish();
rollback;
