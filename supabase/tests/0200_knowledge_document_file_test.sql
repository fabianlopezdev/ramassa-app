-- A document in Ajuda can be an uploaded file (RAPP-1039): staff store a PDF
-- from this organisation's knowledge-base folder as a document with its title
-- in every language, a player reads its key, and a key anywhere else (the
-- staff's internal documents, another organisation), another file type (the
-- Word and Excel files that are accepted are tested in 0203), a
-- larger file or a file beside a written body is refused. A written document
-- still saves as before.

begin;
select plan(14);

select has_column('public', 'knowledge_articles', 'file_object_key', 'a document can hold a file');

create temporary table rapp1039_ids (kind text primary key, id uuid not null);
grant select, insert on table pg_temp.rapp1039_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles
         (category_id, title, body, file_object_key, file_name, file_content_type, file_size,
          is_published, published_at)
       values (
         '5eed0000-0000-4000-8004-000000000001',
         '{"ca":"Codi de conducta","es":"Código de conducta","en":"Code of conduct","fr":"Code de conduite","ar":"مدونة السلوك","fa":"آیین‌نامه رفتاری"}',
         '{}'::jsonb,
         '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
         'Codi de conducta.pdf',
         'application/pdf',
         240000,
         true,
         now()
       )
       returning id
     )
     insert into pg_temp.rapp1039_ids select 'published', id from saved $$,
  'staff publish a PDF as a document with its title in every language'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Assegurança"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/documents/5eed0000-0000-4000-8000-000000000002/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.pdf',
       'Assegurança.pdf', 'application/pdf', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a document cannot point at the staff''s internal documents'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Un altre club"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-0000000000ff/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/cccccccccccccccccccccccccccccccc.pdf',
       'Un altre club.pdf', 'application/pdf', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a document cannot point at another organisation''s file'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Word antic"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/dddddddddddddddddddddddddddddddd.doc',
       'Word antic.doc', 'application/msword', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: another file type is refused (Word and Excel: 0203)'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Massa gran"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.pdf',
       'Massa gran.pdf', 'application/pdf', 10485761
     ) $$,
  '23514', null::text,
  'DENIAL: the file stays within the internal documents'' 10 MB'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Les dues coses"}',
       '{"ca":[{"type":"paragraph","text":"Text"}]}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/ffffffffffffffffffffffffffffffff.pdf',
       'Les dues coses.pdf', 'application/pdf', 240000
     ) $$,
  '23514', null::text,
  'DENIAL: a document is written or a file, never both'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"Mig fitxer"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/abababababababababababababababab.pdf'
     ) $$,
  '23514', null::text,
  'DENIAL: the file is stored whole, with its name, type and size'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, is_published, published_at)
     values (
       '5eed0000-0000-4000-8004-000000000001',
       '{"ca":"Buit","es":"Vacío","en":"Empty","fr":"Vide","ar":"فارغ","fa":"خالی"}',
       '{}'::jsonb, true, now()
     ) $$,
  '23514', null::text,
  'DENIAL: a written document without a file still needs its text'
);

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles (category_id, title, body)
       values (
         '5eed0000-0000-4000-8004-000000000001',
         '{"ca":"Guia de temporada"}',
         '{"ca":[{"type":"paragraph","text":"Benvinguda a la temporada."}]}'::jsonb
       )
       returning id
     )
     insert into pg_temp.rapp1039_ids select 'written', id from saved $$,
  'a written document saves as before'
);

select lives_ok(
  $$ update public.knowledge_articles
     set body = '{}'::jsonb,
         file_object_key = '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd.pdf',
         file_name = 'Guia de temporada.pdf',
         file_content_type = 'application/pdf',
         file_size = 90000
     where id = (select id from pg_temp.rapp1039_ids where kind = 'written') $$,
  'staff turn a written document into a file'
);

select lives_ok(
  $$ update public.knowledge_articles
     set body = '{"ca":[{"type":"paragraph","text":"Benvinguda a la temporada."}]}'::jsonb,
         file_object_key = null, file_name = null, file_content_type = null, file_size = null
     where id = (select id from pg_temp.rapp1039_ids where kind = 'written') $$,
  'staff remove the file and write the document again'
);

set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000011","role":"authenticated"}';
select is(
  (select file_object_key from public.knowledge_articles
   where id = (select id from pg_temp.rapp1039_ids where kind = 'published')),
  '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
  'a player reads the published document''s file'
);

select throws_ok(
  $$ insert into public.knowledge_articles
       (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
     values (
       '5eed0000-0000-4000-8004-000000000001', '{"ca":"De la jugadora"}', '{}'::jsonb,
       '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000011/2026/12/efefefefefefefefefefefefefefefef.pdf',
       'De la jugadora.pdf', 'application/pdf', 240000
     ) $$,
  '42501', null::text,
  'DENIAL: a player cannot add a document'
);

reset role;
select * from finish();
rollback;
