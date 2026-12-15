-- A document in Ajuda holds one file per app language (RAPP-1076).
-- Run with: bunx supabase test db
--
-- What these assertions defend: staff store one file per language, French
-- included; each file passes the single file's checks; the old single-file
-- columns mirror the Spanish file for the phones already installed, and a
-- write from such a phone lands in `files`; a file removed, replaced or left by
-- a deleted document is queued for the media Worker, which only staff who may
-- edit help items read and clear, and a key a document still uses is never
-- handed out.

begin;
select plan(27);

-- The seed queues one file; these assertions start from an empty queue.
delete from public.knowledge_file_deletions;

select has_column('public', 'knowledge_articles', 'files', 'a document has files per language');
select is(
  (select convalidated from pg_catalog.pg_constraint
   where conrelid = 'public.knowledge_articles'::regclass
     and conname = 'knowledge_articles_files_valid'),
  true,
  'the files check holds for every existing row'
);

create temporary table rapp1076_ids (kind text primary key, id uuid not null);
grant select, insert on table pg_temp.rapp1076_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles
         (category_id, title, body, files, is_published, published_at)
       values (
         '5eed0000-0000-4000-8004-000000000001',
         '{"ca":"Guia","es":"Guía","en":"Guide","fr":"Guide de la joueuse","ar":"دليل","fa":"راهنما"}',
         '{}'::jsonb,
         '{
           "ca": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000001.pdf", "name": "Guia.pdf", "contentType": "application/pdf", "size": 1200},
           "es": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000002.pdf", "name": "Guía.pdf", "contentType": "application/pdf", "size": 1300},
           "fr": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000003.pdf", "name": "Guide.pdf", "contentType": "application/pdf", "size": 1400}
         }'::jsonb,
         true,
         now()
       )
       returning id
     )
     insert into pg_temp.rapp1076_ids select 'guide', id from saved $$,
  'staff publish a document with a Catalan, a Spanish and a French file and a French title'
);

select is(
  (select file_object_key from public.knowledge_articles
   where id = (select id from pg_temp.rapp1076_ids where kind = 'guide')),
  '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000002.pdf',
  'the old columns show the Spanish file to phones that read them'
);

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, files)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Fora"}', '{}'::jsonb,
       '{"ca": {"objectKey": "5eed0000-0000-4000-8000-000000000000/documents/5eed0000-0000-4000-8000-000000000002/2026/12/b0000000000000000000000000000001.pdf", "name": "x.pdf", "contentType": "application/pdf", "size": 10}}') $$,
  '23514', null,
  'DENIAL: a file outside the knowledge-base folder is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, files)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Tipus"}', '{}'::jsonb,
       '{"es": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/b0000000000000000000000000000002.docx", "name": "x.pdf", "contentType": "application/pdf", "size": 10}}') $$,
  '23514', null,
  'DENIAL: a key whose extension is not its type is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, files)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Gran"}', '{}'::jsonb,
       '{"en": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/b0000000000000000000000000000003.pdf", "name": "x.pdf", "contentType": "application/pdf", "size": 10485761}}') $$,
  '23514', null,
  'DENIAL: a file over 10 MB is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, files)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Idioma"}', '{}'::jsonb,
       '{"de": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/b0000000000000000000000000000004.pdf", "name": "x.pdf", "contentType": "application/pdf", "size": 10}}') $$,
  '23514', null,
  'DENIAL: a file for a language the app does not speak is refused'
);

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, files)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Escrit"}',
       '{"ca":[{"type":"paragraph","text":"Text"}]}'::jsonb,
       '{"ca": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/b0000000000000000000000000000005.pdf", "name": "x.pdf", "contentType": "application/pdf", "size": 10}}') $$,
  '23514', null,
  'DENIAL: a document is written or files, never both'
);

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, files, is_published, published_at)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Sense traduir"}', '{}'::jsonb,
       '{"ca": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/b0000000000000000000000000000006.pdf", "name": "x.pdf", "contentType": "application/pdf", "size": 10}}',
       true, now()) $$,
  '23514', null,
  'DENIAL: publishing still needs the title in every language'
);

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles
         (category_id, title, body, file_object_key, file_name, file_content_type, file_size)
       values (
         '5eed0000-0000-4000-8004-000000000001', '{"ca":"Telèfon antic"}', '{}'::jsonb,
         '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/c0000000000000000000000000000001.pdf',
         'Antic.pdf', 'application/pdf', 900
       )
       returning id
     )
     insert into pg_temp.rapp1076_ids select 'legacy', id from saved $$,
  'a phone on the older version still saves a document with one file'
);

select is(
  (select files -> 'ca' ->> 'objectKey' from public.knowledge_articles
   where id = (select id from pg_temp.rapp1076_ids where kind = 'legacy')),
  '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/c0000000000000000000000000000001.pdf',
  'its file lands in the Catalan slot'
);

select lives_ok(
  $$ update public.knowledge_articles
     set file_object_key = '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000009.pdf',
       file_name = 'Nova.pdf', file_size = 1500
     where id = (select id from pg_temp.rapp1076_ids where kind = 'guide') $$,
  'a phone on the older version replaces the file it shows'
);

select is(
  (select jsonb_build_array(files -> 'es' ->> 'name', files -> 'ca' ->> 'name', files -> 'fr' ->> 'name')
   from public.knowledge_articles
   where id = (select id from pg_temp.rapp1076_ids where kind = 'guide')),
  '["Nova.pdf", "Guia.pdf", "Guide.pdf"]'::jsonb,
  'only the Spanish slot it showed changes; the other languages keep their files'
);

select lives_ok(
  $$ update public.knowledge_articles
     set files = files - 'fr'
     where id = (select id from pg_temp.rapp1076_ids where kind = 'guide') $$,
  'staff remove the French file'
);

select set_eq(
  $$ select object_key from public.pending_knowledge_file_deletions() $$,
  array[
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000002.pdf',
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000003.pdf'
  ],
  'the replaced Spanish file and the removed French file wait to be deleted from storage'
);

select is(
  public.complete_knowledge_file_deletions(array[
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000002.pdf',
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000003.pdf'
  ]),
  2,
  'the media Worker clears what it deleted'
);

select is(
  (select count(*)::integer from public.pending_knowledge_file_deletions()),
  0,
  'nothing is left waiting'
);

select lives_ok(
  $$ delete from public.knowledge_articles
     where id = (select id from pg_temp.rapp1076_ids where kind = 'guide') $$,
  'staff delete the document'
);

select set_eq(
  $$ select object_key from public.pending_knowledge_file_deletions() $$,
  array[
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000001.pdf',
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/a0000000000000000000000000000009.pdf'
  ],
  'every file of the deleted document waits to be deleted from storage'
);

select lives_ok(
  $$ update public.knowledge_articles
     set file_object_key = null, file_name = null, file_content_type = null, file_size = null,
       body = '{"ca":[{"type":"paragraph","text":"Ara escrit"}]}'::jsonb
     where id = (select id from pg_temp.rapp1076_ids where kind = 'legacy') $$,
  'a phone on the older version turns a document with a file into a written one'
);

select is(
  (select files from public.knowledge_articles
   where id = (select id from pg_temp.rapp1076_ids where kind = 'legacy')),
  '{}'::jsonb,
  'it has no files left'
);

reset role;

-- A queued key that a document uses again is never handed out.
insert into public.knowledge_file_deletions (object_key, org_id)
values (
  '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/d0000000000000000000000000000001.pdf',
  '5eed0000-0000-4000-8000-000000000000'
);
insert into public.knowledge_articles (org_id, category_id, title, body, files)
values (
  '5eed0000-0000-4000-8000-000000000000',
  '5eed0000-0000-4000-8004-000000000001', '{"ca":"En ús"}', '{}'::jsonb,
  '{"es": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/d0000000000000000000000000000001.pdf", "name": "x.pdf", "contentType": "application/pdf", "size": 10}}'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select is(
  (select count(*)::integer from public.pending_knowledge_file_deletions()
   where object_key like '%d0000000000000000000000000000001.pdf'),
  0,
  'a key a document still uses is not handed out for deletion'
);

set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000020","role":"authenticated"}';

select throws_ok(
  $$ select * from public.pending_knowledge_file_deletions() $$,
  '42501', null,
  'DENIAL: a player cannot read the storage queue'
);

select throws_ok(
  $$ select public.complete_knowledge_file_deletions(array['x']) $$,
  '42501', null,
  'DENIAL: a player cannot clear the storage queue'
);

select throws_ok(
  $$ select * from public.knowledge_file_deletions $$,
  '42501', null,
  'DENIAL: the queue table is not readable directly'
);

reset role;

select ok(
  (select count(*) from public.knowledge_file_deletions
   where object_key like '%c0000000000000000000000000000001.pdf') = 1,
  'the file of the document turned written waits to be deleted too'
);

select * from finish();
rollback;
