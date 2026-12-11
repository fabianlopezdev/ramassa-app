-- What a player writes in the forum reads in each reader's language (RAPP-1038).
--
-- The Worker's HTTP side and the provider calls are covered by
-- workers/translation/src/forum-translations.test.ts. These assertions cover
-- the database side: the stored language, the job queue, the secret, who may
-- write a translation, and that edits, deletions and moderation reach the
-- translations.

begin;
select no_plan();

delete from vault.secrets where name in ('forum_translation_secret', 'translation_worker_url');
select vault.create_secret(
  'rapp1038-test-forum-translation-secret-000000000000',
  'forum_translation_secret',
  'RAPP-1038 pgTAP secret'
);

create temporary table rapp1038_ids (kind text primary key, id uuid not null);
grant select, insert, update, delete on table pg_temp.rapp1038_ids to authenticated, anon;
create temporary table rapp1038_claims (
  round integer,
  target_type text,
  target_id uuid,
  source_language text,
  content text,
  content_fingerprint text,
  target_languages text[]
);
grant select, insert on table pg_temp.rapp1038_claims to anon;

-- The shape ---------------------------------------------------------------------------------------------------

select has_column('public', 'forum_posts', 'content_language', 'a post knows the language it was written in');
select has_column('public', 'forum_posts', 'translations', 'a post carries its translations');
select has_column('public', 'forum_replies', 'content_language', 'an answer knows the language it was written in');
select has_column('public', 'forum_replies', 'translations', 'an answer carries its translations');
select col_not_null('public', 'forum_posts', 'content_language', 'every post has a language');
select has_table('private', 'forum_translation_jobs', 'the translation queue lives outside the API');
select ok(
  (select relrowsecurity and relforcerowsecurity from pg_class
   where oid = 'private.forum_translation_jobs'::regclass),
  'the queue has RLS enabled and forced'
);
select has_function(
  'public', 'create_forum_post', array['uuid', 'text', 'text', 'real', 'real', 'text'],
  'creating a post takes her app language'
);
select has_function(
  'public', 'create_forum_reply', array['uuid', 'text', 'uuid', 'text'],
  'answering takes her app language'
);
select has_function(
  'public', 'edit_own_forum_post', array['uuid', 'text', 'text'],
  'editing takes her app language'
);
select is(
  (select count(*)::integer from cron.job where jobname = 'ramassa-forum-translation'),
  1,
  'one cron job retries the waiting translations'
);
select is(
  (select count(*)::integer from public.forum_posts where content_language is null),
  0,
  'every post already in the forum has a language'
);
select ok(
  (select count(*) from private.forum_translation_jobs) > 0,
  'the texts already in the forum are queued for translation'
);

-- Writing: the language travels, the job is queued ------------------------------------------------------------

-- Zahra (Farsi profile) writes with her app in Farsi; Amina (Arabic profile) with her app in Spanish.
set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000016","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
insert into pg_temp.rapp1038_ids values (
  'post',
  public.create_forum_post(
    p_category_id => '5eed0000-0000-4000-8006-000000000004',
    p_content => 'سلام به همه، کسی کلاس زبان می‌شناسد؟',
    p_image_url => null,
    p_content_language => 'fa'
  )
);
insert into pg_temp.rapp1038_ids values (
  'old-build-post',
  public.create_forum_post('5eed0000-0000-4000-8006-000000000004', 'Un text d''una versió antiga', null)
);

reset role;
select is(
  (select content_language from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'fa',
  'the post keeps the language her app sent'
);
select is(
  (select content_language from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'old-build-post')),
  'fa',
  'an app that sends no language falls back to her preferred language'
);
select is(
  (select translations from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  '{}'::jsonb,
  'a new post has no translation yet, so everyone reads it as written at once'
);
select is(
  (select state from private.forum_translation_jobs where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'pending',
  'writing a post queues one translation job'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000011","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
insert into pg_temp.rapp1038_ids values (
  'reply',
  public.create_forum_reply(
    p_post_id => (select id from pg_temp.rapp1038_ids where kind = 'post'),
    p_content => 'Hay clases en la biblioteca de Vic.',
    p_content_language => 'es'
  )
);
select throws_ok(
  $$ select public.create_forum_reply(
    p_post_id => (select id from pg_temp.rapp1038_ids where kind = 'post'),
    p_content => 'Hallo',
    p_content_language => 'de'
  ) $$,
  '23514', null::text,
  'DENIAL: a language the app does not have is refused'
);

-- Nobody but the Worker writes a translation ------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000016","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ update public.forum_posts set translations = '{"ca":"Un altre text"}'::jsonb
     where id = (select id from pg_temp.rapp1038_ids where kind = 'post') $$,
  '42501', null::text,
  'DENIAL: the author cannot write a translation that differs from what she wrote'
);
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ update public.forum_replies set translations = '{"ca":"Un altre text"}'::jsonb
     where id = (select id from pg_temp.rapp1038_ids where kind = 'reply') $$,
  '42501', null::text,
  'DENIAL: staff cannot write a translation either'
);
-- Checked through the grants: on the local Postgres image any call refused by
-- a grant ends the server process (signal 11), whatever the function, so the
-- refusal itself cannot be called here.
select ok(
  not has_function_privilege('authenticated', 'public.claim_forum_translation_jobs(text, uuid, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_forum_translation_results(text, uuid, jsonb)', 'execute'),
  'DENIAL: a signed-in person cannot call the Worker functions'
);

-- The Worker: claim with the secret ---------------------------------------------------------------------------

reset role;
-- Only the two new texts wait, so the claims below read them alone.
update private.forum_translation_jobs set next_attempt_at = now() + interval '1 day'
where post_id is distinct from (select id from pg_temp.rapp1038_ids where kind = 'post')
  and reply_id is distinct from (select id from pg_temp.rapp1038_ids where kind = 'reply');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok(
  $$ select * from public.claim_forum_translation_jobs(
       'a-wrong-secret-that-is-long-enough-000000000000',
       '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a'
     ) $$,
  '28000', null::text,
  'DENIAL: the Worker functions refuse a wrong secret'
);
select ok(
  not has_table_privilege('anon', 'private.forum_translation_jobs', 'select')
  and not has_table_privilege('authenticated', 'private.forum_translation_jobs', 'select'),
  'DENIAL: the queue itself is not readable through the API'
);

insert into pg_temp.rapp1038_claims
select 1, * from public.claim_forum_translation_jobs(
  'rapp1038-test-forum-translation-secret-000000000000',
  '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a'
);

select is(
  (select count(*)::integer from pg_temp.rapp1038_claims where round = 1),
  2,
  'the Worker claims the new post and the new answer'
);
select is(
  (select target_languages from pg_temp.rapp1038_claims
   where round = 1 and target_type = 'post'),
  array['ca', 'es', 'en', 'fr', 'ar'],
  'a Farsi post is asked in the five other languages'
);
select is(
  (select target_languages from pg_temp.rapp1038_claims
   where round = 1 and target_type = 'reply'),
  array['ca', 'en', 'fr', 'ar', 'fa'],
  'a Spanish answer is asked in the five other languages'
);
select is(
  (select count(*)::integer from public.claim_forum_translation_jobs(
     'rapp1038-test-forum-translation-secret-000000000000',
     '9a7b6c5d-4e3f-4a2b-8c1d-0e9f8a7b6c5d'
   )),
  0,
  'a second Worker does not claim what the first one holds'
);

-- Recording: partial, then complete ---------------------------------------------------------------------------

reset role;
create temporary table rapp1038_before as
select updated_at from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post');
grant select on table pg_temp.rapp1038_before to anon;
set local role anon;

select is(
  public.record_forum_translation_results(
    'rapp1038-test-forum-translation-secret-000000000000',
    '9a7b6c5d-4e3f-4a2b-8c1d-0e9f8a7b6c5d',
    jsonb_build_array(jsonb_build_object(
      'target_type', 'post',
      'target_id', (select id from pg_temp.rapp1038_ids where kind = 'post'),
      'content_fingerprint', (select content_fingerprint from pg_temp.rapp1038_claims where round = 1 and target_type = 'post'),
      'translations', jsonb_build_object('ca', 'Un text que no és el seu'),
      'error_code', null
    ))
  ),
  0,
  'DENIAL: a Worker that did not claim the job cannot answer for it'
);

select is(
  public.record_forum_translation_results(
    'rapp1038-test-forum-translation-secret-000000000000',
    '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a',
    jsonb_build_array(
      jsonb_build_object(
        'target_type', 'post',
        'target_id', (select id from pg_temp.rapp1038_ids where kind = 'post'),
        'content_fingerprint', (select content_fingerprint from pg_temp.rapp1038_claims where round = 1 and target_type = 'post'),
        'translations', jsonb_build_object(
          'ca', 'Hola a totes, algú coneix classes d''idiomes?',
          'es', 'Hola a todas, ¿alguien conoce clases de idiomas?',
          'en', 'Hello everyone, does anyone know language classes?',
          'fr', 'Bonjour à toutes, quelqu''une connaît des cours de langue ?',
          'fa', 'not the source language',
          'xx', 'not a language of the app'
        ),
        'error_code', 'TRANSLATION-1'
      ),
      jsonb_build_object(
        'target_type', 'reply',
        'target_id', (select id from pg_temp.rapp1038_ids where kind = 'reply'),
        'content_fingerprint', (select content_fingerprint from pg_temp.rapp1038_claims where round = 1 and target_type = 'reply'),
        'translations', jsonb_build_object(
          'ca', 'Hi ha classes a la biblioteca de Vic.',
          'en', 'There are classes at the Vic library.',
          'fr', 'Il y a des cours à la bibliothèque de Vic.',
          'ar', 'هناك دروس في مكتبة فيك.',
          'fa', 'در کتابخانه ویک کلاس هست.'
        ),
        'error_code', null
      )
    )
  ),
  2,
  'the Worker records both results'
);

reset role;
select is(
  (select array(select jsonb_object_keys(translations) order by 1) from public.forum_posts
   where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  array['ca', 'en', 'es', 'fr'],
  'the four translations are stored, never the source language or an unknown key'
);
select is(
  (select updated_at from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  (select updated_at from pg_temp.rapp1038_before),
  'storing a translation is not an edit: updated_at stays'
);
select is(
  (select state || ':' || attempt_count from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'retry:1',
  'the missing Arabic waits for a retry'
);
select ok(
  (select next_attempt_at > now() from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'the retry waits before it runs again'
);
select is(
  (select count(*)::integer from private.forum_translation_jobs
   where reply_id = (select id from pg_temp.rapp1038_ids where kind = 'reply')),
  0,
  'a fully translated answer leaves the queue'
);

update private.forum_translation_jobs set next_attempt_at = now() - interval '1 second'
where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post');

set local role anon;
insert into pg_temp.rapp1038_claims
select 2, * from public.claim_forum_translation_jobs(
  'rapp1038-test-forum-translation-secret-000000000000',
  '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a'
);
select is(
  (select target_languages from pg_temp.rapp1038_claims where round = 2 and target_type = 'post'),
  array['ar'],
  'the retry asks only for the language still missing'
);
select is(
  public.record_forum_translation_results(
    'rapp1038-test-forum-translation-secret-000000000000',
    '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a',
    jsonb_build_array(jsonb_build_object(
      'target_type', 'post',
      'target_id', (select id from pg_temp.rapp1038_ids where kind = 'post'),
      'content_fingerprint', (select content_fingerprint from pg_temp.rapp1038_claims where round = 2 and target_type = 'post'),
      'translations', jsonb_build_object('ar', 'مرحبا بالجميع، هل تعرف إحداكن دروس لغة؟'),
      'error_code', null
    ))
  ),
  1,
  'the Worker records the last language'
);

reset role;
select is(
  (select count(*)::integer from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  0,
  'a fully translated post leaves the queue'
);

-- Reading: the reader reads her language; the original stays for staff ---------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000012","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select translations->>'ar' from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'مرحبا بالجميع، هل تعرف إحداكن دروس لغة؟',
  'another player reads the Arabic translation'
);
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select content from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'سلام به همه، کسی کلاس زبان می‌شناسد؟',
  'staff still read exactly what she wrote'
);

-- Moderation reaches the translations -------------------------------------------------------------------------

select lives_ok(
  $$ select public.moderate_forum_target('post', (select id from pg_temp.rapp1038_ids where kind = 'post'), 'hide') $$,
  'staff hide the post'
);
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000012","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select count(*)::integer from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  0,
  'a hidden post hides its translations with it'
);
-- Back in the forum for the rest of this file.
reset role;
set local request.jwt.claims = '{}';
update public.forum_posts set visibility = 'visible'
where id = (select id from pg_temp.rapp1038_ids where kind = 'post');
set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select translations->>'ar' from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'مرحبا بالجميع، هل تعرف إحداكن دروس لغة؟',
  'a post shown again still has its translations, with no new call'
);
select lives_ok(
  $$ select public.moderate_forum_target('reply', (select id from pg_temp.rapp1038_ids where kind = 'reply'), 'delete') $$,
  'staff delete the answer'
);
reset role;
select is(
  (select translations from public.forum_replies where id = (select id from pg_temp.rapp1038_ids where kind = 'reply')),
  '{}'::jsonb,
  'a deleted answer keeps no translation'
);

-- A hidden text is not sent out -------------------------------------------------------------------------------

set local request.jwt.claims = '{}';
update public.forum_posts set visibility = 'hidden'
where id = (select id from pg_temp.rapp1038_ids where kind = 'old-build-post');
update private.forum_translation_jobs set next_attempt_at = now() - interval '1 second'
where post_id = (select id from pg_temp.rapp1038_ids where kind = 'old-build-post');
set local role anon;
select is(
  (select count(*)::integer from public.claim_forum_translation_jobs(
     'rapp1038-test-forum-translation-secret-000000000000',
     '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a'
   ) as claimed where claimed.target_id = (select id from pg_temp.rapp1038_ids where kind = 'old-build-post')),
  0,
  'a hidden text waits and is not sent to the translation service'
);
reset role;

-- An edit replaces the translations; a deletion removes them --------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000016","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select lives_ok(
  $$ select public.edit_own_forum_post(
       (select id from pg_temp.rapp1038_ids where kind = 'post'),
       'Hello everyone, I found a class.',
       'en'
     ) $$,
  'she edits her post with her app now in English'
);
reset role;
select is(
  (select content_language || ':' || translations::text from public.forum_posts
   where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'en:{}',
  'the edit takes the new language and clears the old translations at once'
);
select is(
  (select state from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'pending',
  'the edited text is queued again'
);

-- A result for the text before the edit is not stored.
update private.forum_translation_jobs
set state = 'processing', worker_id = '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a',
    lease_expires_at = now() + interval '5 minutes'
where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post');
set local role anon;
select is(
  public.record_forum_translation_results(
    'rapp1038-test-forum-translation-secret-000000000000',
    '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a',
    jsonb_build_array(jsonb_build_object(
      'target_type', 'post',
      'target_id', (select id from pg_temp.rapp1038_ids where kind = 'post'),
      'content_fingerprint', (select content_fingerprint from pg_temp.rapp1038_claims where round = 1 and target_type = 'post'),
      'translations', jsonb_build_object('ca', 'Hola a totes, algú coneix classes d''idiomes?'),
      'error_code', null
    ))
  ),
  0,
  'a translation of the older text is dropped'
);
reset role;
select is(
  (select translations from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  '{}'::jsonb,
  'so the edited post never shows a translation of what it used to say'
);
select is(
  (select state from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  'pending',
  'and the edited text is sent again as it is now'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000016","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select lives_ok(
  $$ select public.delete_own_forum_post((select id from pg_temp.rapp1038_ids where kind = 'post')) $$,
  'she deletes her post'
);
reset role;
select is(
  (select count(*)::integer from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'post')),
  0,
  'a deleted post leaves the queue'
);

-- Erasure removes the job with the row ------------------------------------------------------------------------

delete from public.forum_posts where id = (select id from pg_temp.rapp1038_ids where kind = 'old-build-post');
select is(
  (select count(*)::integer from private.forum_translation_jobs
   where post_id = (select id from pg_temp.rapp1038_ids where kind = 'old-build-post')),
  0,
  'a post removed for real takes its job with it'
);

-- Without the Worker address nothing is sent ------------------------------------------------------------------

select is(
  private.invoke_forum_translation_dispatch('test'),
  null,
  'with no Worker address configured, no call goes out and readers keep the text as written'
);

select * from finish();
rollback;
