-- A test player receives a targeted notification a test account sends (RAPP-1013).
-- Run with: bunx supabase test db
--
-- What these assertions defend: on staging the demo phones are signed in as
-- test players, and the Notificacions page must reach them when a test team
-- account sends. A send by a real team member still never reaches a test
-- player (RAPP-619), and a real player is reached whoever sends.
--
-- The test builds its own organization, so it needs no seed: a test admin
-- ...001, a real admin ...002, a test player ...011 and a real player ...012,
-- each player with one device.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

insert into public.organizations (id, name, slug)
values ('10130000-0000-4000-8000-000000000000', 'Proves 1013', 'proves-1013');
insert into auth.users (id, email) values
  ('10130000-0000-4000-8000-000000000001', 'test-admin-1013@example.test'),
  ('10130000-0000-4000-8000-000000000002', 'real-admin-1013@example.test'),
  ('10130000-0000-4000-8000-000000000011', 'test-player-1013@example.test'),
  ('10130000-0000-4000-8000-000000000012', 'real-player-1013@example.test');
insert into public.profiles (id, org_id, role, first_name, last_name, is_test_account, terms_accepted_at)
values
  ('10130000-0000-4000-8000-000000000001', '10130000-0000-4000-8000-000000000000', 'admin', 'Admin', 'Prova', true, now()),
  ('10130000-0000-4000-8000-000000000002', '10130000-0000-4000-8000-000000000000', 'admin', 'Admin', 'Real', false, now()),
  ('10130000-0000-4000-8000-000000000011', '10130000-0000-4000-8000-000000000000', 'player', 'Jugadora', 'Prova', true, now()),
  ('10130000-0000-4000-8000-000000000012', '10130000-0000-4000-8000-000000000000', 'player', 'Jugadora', 'Real', false, now())
on conflict (id) do update
  set org_id = excluded.org_id, role = excluded.role, is_test_account = excluded.is_test_account;
insert into public.push_tokens (user_id, token, platform, device_id) values
  ('10130000-0000-4000-8000-000000000011', 'ExponentPushToken[test-player-1013]', 'android', 'dev-test-player-1013'),
  ('10130000-0000-4000-8000-000000000012', 'ExponentPushToken[real-player-1013]', 'ios', 'dev-real-player-1013');

create temp table sends (sender text primary key, send_id uuid) on commit drop;
grant all on sends to authenticated;

-- The test admin sends ------------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "10130000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select array_agg(participant_id order by participant_id) from public.preview_notification_audience('all')),
  array['10130000-0000-4000-8000-000000000011'::uuid, '10130000-0000-4000-8000-000000000012'::uuid],
  'a test account sees the test player and the real player in "everyone"'
);
select is(
  (select count(*)::integer from public.preview_notification_audience('interest',
    '{"service_category_id": "10130000-0000-4000-8013-0000000000ff"}')),
  0, 'a test player still has to fit the audience itself'
);
select lives_ok(
  $$ insert into sends
     select 'test', public.create_targeted_notification_send(
       null,
       '{"ca":"Prova","es":"Prueba","en":"Test","fr":"Essai","ar":"اختبار","fa":"آزمایش"}'::jsonb,
       '{"ca":"Avís de prova","es":"Aviso de prueba","en":"Test notice","fr":"Avis d''essai","ar":"إشعار اختبار","fa":"اعلان آزمایشی"}'::jsonb,
       'all', '{}'::jsonb, 2) $$,
  'a test account sends to both players'
);

-- The real admin sends ------------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "10130000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select array_agg(participant_id order by participant_id) from public.preview_notification_audience('all')),
  array['10130000-0000-4000-8000-000000000012'::uuid],
  'a real team member sees only the real player, as before'
);
select throws_ok(
  $$ select public.create_targeted_notification_send(
       null,
       '{"ca":"Prova","es":"Prueba","en":"Test","ar":"اختبار","fa":"آزمایش"}'::jsonb,
       '{"ca":"Avís","es":"Aviso","en":"Notice","ar":"إشعار","fa":"اعلان"}'::jsonb,
       'all', '{}'::jsonb, 2) $$,
  'P0001', 'NOTIFICATIONS/AUDIENCE_CHANGED',
  'a real team member cannot count the test player in'
);
select lives_ok(
  $$ insert into sends
     select 'real', public.create_targeted_notification_send(
       null,
       '{"ca":"Prova","es":"Prueba","en":"Test","ar":"اختبار","fa":"آزمایش"}'::jsonb,
       '{"ca":"Avís","es":"Aviso","en":"Notice","ar":"إشعار","fa":"اعلان"}'::jsonb,
       'all', '{}'::jsonb, 1) $$,
  'a real team member sends to the real player'
);

-- Who each send reaches -----------------------------------------------------------------------------------------

reset role;
select is(
  (select recipient_count from public.targeted_notification_sends
    where id = (select send_id from sends where sender = 'test')),
  2, 'the test account''s send counts both players'
);
select is(
  (select array_agg(delivery.recipient_id order by delivery.recipient_id)
     from public.push_deliveries as delivery
     join public.push_publications as publication on publication.id = delivery.publication_id
    where publication.content_type = 'targeted_notification'
      and publication.content_id = (select send_id from sends where sender = 'test')),
  array['10130000-0000-4000-8000-000000000011'::uuid, '10130000-0000-4000-8000-000000000012'::uuid],
  'the test account''s send reaches the test player''s device and the real player''s'
);
select is(
  (select recipient_count from public.push_publications
    where content_type = 'targeted_notification'
      and content_id = (select send_id from sends where sender = 'test')),
  2, 'the push publication counts both devices'
);
select is(
  (select array_agg(delivery.recipient_id order by delivery.recipient_id)
     from public.push_deliveries as delivery
     join public.push_publications as publication on publication.id = delivery.publication_id
    where publication.content_type = 'targeted_notification'
      and publication.content_id = (select send_id from sends where sender = 'real')),
  array['10130000-0000-4000-8000-000000000012'::uuid],
  'the real team member''s send reaches the real player only'
);

-- A test player who turned her notifications off is never reached ------------------------------------------------

update public.profiles set push_notifications_enabled = false
 where id = '10130000-0000-4000-8000-000000000011';
set local role authenticated;
set local request.jwt.claims = '{"sub": "10130000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select array_agg(participant_id order by participant_id) from public.preview_notification_audience('all')),
  array['10130000-0000-4000-8000-000000000012'::uuid],
  'a test player with her notifications off is out, even for a test account'
);

-- The grants stay as they were ------------------------------------------------------------------------------------

reset role;
select function_privs_are('private', 'create_targeted_notification_send',
  array['uuid', 'jsonb', 'jsonb', 'text', 'jsonb', 'integer'],
  'anon', array[]::text[], 'an anonymous caller cannot run the send');

select * from finish();
rollback;
