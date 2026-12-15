-- Players are notified when a document or guide is published (RAPP-1077).
-- Run with: bunx supabase test db
--
-- What these assertions defend: a help item queues a push only when staff
-- chose it, only once however often it is saved, a scheduled one when its time
-- comes; the push reaches every active player with her own push switch on, in
-- her language, never the team; a story never carries the choice.

begin;
select plan(15);

delete from vault.secrets where name = 'push_dispatch_secret';
select vault.create_secret(
  'rapp1077-test-push-dispatch-secret-00000000000000000000000',
  'push_dispatch_secret',
  'RAPP-1077 pgTAP invocation secret'
);

-- One player turned her own push switch off.
update public.profiles set push_notifications_enabled = false
where id = '5eed0000-0000-4000-8000-000000000024';

create temporary table rapp1077_ids (kind text primary key, id uuid not null);
grant select, insert on table pg_temp.rapp1077_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles
         (category_id, title, body, files, is_published, published_at)
       values (
         '5eed0000-0000-4000-8004-000000000001',
         '{"ca":"Guia de la jugadora","es":"Guía de la jugadora","en":"Player guide","fr":"Guide de la joueuse","ar":"دليل اللاعبة","fa":"راهنمای بازیکن"}',
         '{}'::jsonb,
         '{"ca": {"objectKey": "5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/e0000000000000000000000000000001.pdf", "name": "Guia.pdf", "contentType": "application/pdf", "size": 1200}}'::jsonb,
         true,
         now()
       )
       returning id
     )
     insert into pg_temp.rapp1077_ids select 'guide', id from saved $$,
  'staff publish a document without notifying'
);

reset role;
select is(
  (select count(*)::integer from public.push_publications
   where content_type = 'knowledge_article'
     and content_id = (select id from pg_temp.rapp1077_ids where kind = 'guide')),
  0,
  'a document published without the choice notifies nobody'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ update public.knowledge_articles set notify_players = true
     where id = (select id from pg_temp.rapp1077_ids where kind = 'guide') $$,
  'staff save it again with the choice ticked'
);

reset role;
select is(
  (select count(*)::integer from public.push_publications
   where content_type = 'knowledge_article'
     and content_id = (select id from pg_temp.rapp1077_ids where kind = 'guide')),
  1,
  'the choice queues one push'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ update public.knowledge_articles
     set title = title || '{"ca":"Guia de la jugadora 2026"}'::jsonb
     where id = (select id from pg_temp.rapp1077_ids where kind = 'guide') $$,
  'staff correct the title with the choice still ticked'
);

reset role;
select is(
  (select count(*)::integer from public.push_publications
   where content_type = 'knowledge_article'
     and content_id = (select id from pg_temp.rapp1077_ids where kind = 'guide')),
  1,
  'a correction does not notify again'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ with saved as (
       insert into public.knowledge_articles
         (category_id, title, body, is_published, published_at, notify_players)
       values (
         '5eed0000-0000-4000-8004-000000000001',
         '{"ca":"Demà","es":"Mañana","en":"Tomorrow","fr":"Demain","ar":"غدا","fa":"فردا"}',
         '{"ca":[{"type":"paragraph","text":"Text"}],"es":[{"type":"paragraph","text":"Texto"}],"en":[{"type":"paragraph","text":"Text"}],"fr":[{"type":"paragraph","text":"Texte"}],"ar":[{"type":"paragraph","text":"نص"}],"fa":[{"type":"paragraph","text":"متن"}]}'::jsonb,
         true,
         now() + interval '1 day',
         true
       )
       returning id
     )
     insert into pg_temp.rapp1077_ids select 'scheduled', id from saved $$,
  'staff schedule a guide for tomorrow with the choice ticked'
);

reset role;
select is(
  (select count(*)::integer from public.push_publications
   where content_type = 'knowledge_article'
     and content_id = (select id from pg_temp.rapp1077_ids where kind = 'scheduled')),
  0,
  'a scheduled guide notifies nobody before its time'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select throws_ok(
  $$ update public.knowledge_articles set notify_players = true
     where content_type = 'participant_story' $$,
  '23514', null,
  'DENIAL: a story never carries the choice'
);

reset role;

-- A team member who may edit help items but not publish them.
delete from public.team_member_permissions
where profile_id = '5eed0000-0000-4000-8000-000000000002' and permission_code = 'knowledge.publish';

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select throws_ok(
  $$ insert into public.knowledge_articles (category_id, title, body, notify_players)
     values ('5eed0000-0000-4000-8004-000000000001', '{"ca":"Esborrany"}',
       '{"ca":[{"type":"paragraph","text":"Text"}]}'::jsonb, true) $$,
  '42501', null,
  'DENIAL: without knowledge.publish she cannot notify the players'
);

reset role;

select cmp_ok(
  private.enqueue_due_push_publications(now() + interval '2 days'),
  '>=',
  1,
  'the scheduler queues the scheduled guide when its time comes'
);

select is(
  (select count(*)::integer from public.push_publications
   where content_type = 'knowledge_article'
     and content_id = (select id from pg_temp.rapp1077_ids where kind = 'scheduled')),
  1,
  'the scheduled guide has its one push'
);

create temporary table rapp1077_claims as
select *
from public.claim_push_deliveries(
  'rapp1077-test-push-dispatch-secret-00000000000000000000000',
  gen_random_uuid(),
  now(),
  1000
)
where content_type = 'knowledge_article'
  and content_id = (select id from pg_temp.rapp1077_ids where kind = 'guide');

select set_eq(
  $$ select recipient_id, push_token_id from pg_temp.rapp1077_claims $$,
  $$ select profile.id as recipient_id, token.id as push_token_id
     from public.profiles as profile
     join public.push_tokens as token on token.user_id = profile.id
     where profile.org_id = '5eed0000-0000-4000-8000-000000000000'
       and profile.role = 'player'
       and profile.is_active
       and profile.push_notifications_enabled $$,
  'every device of every active player with her push switch on gets it, and no one else'
);

select is(
  (select count(*)::integer from pg_temp.rapp1077_claims as claim
   join public.profiles as profile on profile.id = claim.recipient_id
   where claim.language is distinct from profile.preferred_language),
  0,
  'each push goes in her own language'
);

select is(
  (select distinct title ->> 'fr' from pg_temp.rapp1077_claims),
  'Guide de la joueuse',
  'the push carries the item''s title in every language'
);

select * from finish();
rollback;
