-- The team sees who has opened a story or a forum post, and how many players
-- opened the app lately (RAPP-1059).
-- Run with: bunx supabase test db
--
-- What these assertions defend: a team member who may open the story or the
-- post gets how many players it reached, how many opened it, and who has not;
-- the count leaves out the author, a player whose account did not exist yet,
-- an inactive player, and a test player for what a real player wrote; a team
-- member who may open dashboard figures gets three counts of players who
-- opened the app; a team member without the matching permission and a player
-- get an error; a player still reads only her own rows.
--
-- The test builds its own organization: an admin ...001, a staff member with
-- no matching permission ...002, a staff member who may edit stories only
-- ...003, a real player ...011 (author of the story and the post), a real
-- player ...012, a test player ...013, a player who joined today ...014, an
-- inactive player ...015, and a player of another organization ...021.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(27);

insert into public.organizations (id, name, slug) values
  ('10590000-0000-4000-8000-000000000000', 'Proves 1059', 'proves-1059'),
  ('10590000-0000-4000-8000-000000000020', 'Altra 1059', 'altra-1059');
insert into auth.users (id, email, last_sign_in_at) values
  ('10590000-0000-4000-8000-000000000001', 'admin-1059@example.com', now()),
  ('10590000-0000-4000-8000-000000000002', 'staff-a-1059@example.com', now()),
  ('10590000-0000-4000-8000-000000000003', 'staff-b-1059@example.com', now()),
  ('10590000-0000-4000-8000-000000000011', 'player-a-1059@example.com', now() - interval '2 days'),
  ('10590000-0000-4000-8000-000000000012', 'player-b-1059@example.com', now() - interval '60 days'),
  ('10590000-0000-4000-8000-000000000013', 'player-c-1059@example.com', now() - interval '60 days'),
  ('10590000-0000-4000-8000-000000000014', 'player-d-1059@example.com', null),
  ('10590000-0000-4000-8000-000000000015', 'player-e-1059@example.com', now()),
  ('10590000-0000-4000-8000-000000000021', 'player-f-1059@example.com', now());
insert into public.profiles (id, org_id, role, first_name, last_name, is_test_account, is_active, terms_accepted_at)
values
  ('10590000-0000-4000-8000-000000000001', '10590000-0000-4000-8000-000000000000', 'admin', 'Admin', 'Prova', false, true, now()),
  ('10590000-0000-4000-8000-000000000002', '10590000-0000-4000-8000-000000000000', 'staff', 'Staff', 'Prova', false, true, now()),
  ('10590000-0000-4000-8000-000000000003', '10590000-0000-4000-8000-000000000000', 'staff', 'Editora', 'Prova', false, true, now()),
  ('10590000-0000-4000-8000-000000000011', '10590000-0000-4000-8000-000000000000', 'player', 'Aina', 'Autora', false, true, now()),
  ('10590000-0000-4000-8000-000000000012', '10590000-0000-4000-8000-000000000000', 'player', 'Berta', 'Real', false, true, now()),
  ('10590000-0000-4000-8000-000000000013', '10590000-0000-4000-8000-000000000000', 'player', 'Clara', 'Prova', true, true, now()),
  ('10590000-0000-4000-8000-000000000014', '10590000-0000-4000-8000-000000000000', 'player', 'Dana', 'Nova', false, true, now()),
  ('10590000-0000-4000-8000-000000000015', '10590000-0000-4000-8000-000000000000', 'player', 'Elna', 'Baixa', false, false, now()),
  ('10590000-0000-4000-8000-000000000021', '10590000-0000-4000-8000-000000000020', 'player', 'Fina', 'Altra', false, true, now())
on conflict (id) do update
  set org_id = excluded.org_id, role = excluded.role, is_test_account = excluded.is_test_account,
      is_active = excluded.is_active, first_name = excluded.first_name, last_name = excluded.last_name;

-- Everyone joined a month ago, except Dana, who joined today.
update public.profiles set created_at = now() - interval '30 days'
 where org_id = '10590000-0000-4000-8000-000000000000'
   and id <> '10590000-0000-4000-8000-000000000014';

-- Staff A holds a permission, none of the matching ones. Staff B may edit stories only.
delete from public.team_member_permissions
 where profile_id in ('10590000-0000-4000-8000-000000000002', '10590000-0000-4000-8000-000000000003');
insert into public.team_member_permissions (org_id, profile_id, permission_code) values
  ('10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8000-000000000002', 'messages.inbox'),
  ('10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8000-000000000003', 'knowledge.edit');

-- A story by Aina published now, one published before the record started, and
-- a forum post by Aina written now. Title and body are the seeded story's.
insert into public.knowledge_categories (id, org_id, name, slug, icon)
values ('10590000-0000-4000-8004-000000000001', '10590000-0000-4000-8000-000000000000',
  '{"ca":"Històries","es":"Historias","en":"Stories","fr":"Histoires","ar":"قصص","fa":"داستان‌ها"}',
  'histories-1059', 'book');
insert into public.knowledge_articles (
  id, org_id, category_id, title, body, content_type, story_status, author_id, author_first_name,
  is_published, published_at
)
select copy.id, '10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8004-000000000001',
  story.title, story.body, 'participant_story', 'published',
  '10590000-0000-4000-8000-000000000011', 'Aina', true, copy.published_at
from public.knowledge_articles as story
cross join (values
  ('10590000-0000-4000-8005-000000000001'::uuid, now()),
  ('10590000-0000-4000-8005-000000000002'::uuid, private.tab_news_started_at() - interval '1 day')
) as copy (id, published_at)
where story.id = '5eed0000-0000-4000-8005-000000000003';

insert into public.forum_categories (id, org_id, name, slug, icon, color)
values ('10590000-0000-4000-8006-000000000001', '10590000-0000-4000-8000-000000000000',
  '{"ca":"General"}', 'general-1059', 'chat', 'blue');
insert into public.forum_posts (id, org_id, category_id, author_id, author_first_name, content)
values ('10590000-0000-4000-8007-000000000001', '10590000-0000-4000-8000-000000000000',
  '10590000-0000-4000-8006-000000000001', '10590000-0000-4000-8000-000000000011', 'Aina',
  'Qui ve dissabte?');

-- Berta opened the story and the post; Aina opened her own post; a staff
-- member opened the story.
insert into public.knowledge_article_reads (org_id, article_id, user_id) values
  ('10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8005-000000000001', '10590000-0000-4000-8000-000000000012'),
  ('10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8005-000000000001', '10590000-0000-4000-8000-000000000001');
insert into public.forum_post_reads (org_id, post_id, user_id) values
  ('10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8007-000000000001', '10590000-0000-4000-8000-000000000012'),
  ('10590000-0000-4000-8000-000000000000', '10590000-0000-4000-8007-000000000001', '10590000-0000-4000-8000-000000000011');

-- The app renewed Clara's session ten days ago; Aina signed in two days ago.
insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at) values
  ('10590000-0000-4000-8008-000000000001', '10590000-0000-4000-8000-000000000013',
   now() - interval '60 days', now() - interval '60 days',
   (now() - interval '10 days') at time zone 'UTC');

-- The admin asks ---------------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "10590000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select is(
  (select (public.story_seen_by('10590000-0000-4000-8005-000000000001') ->> 'audience_count')::integer),
  1,
  'a real player''s story reached the one active real player who is not its author and was there before it'
);
select is(
  (select (public.story_seen_by('10590000-0000-4000-8005-000000000001') ->> 'seen_count')::integer),
  1,
  'she opened it, and the team member who opened it is not counted'
);
select is(
  (select public.story_seen_by('10590000-0000-4000-8005-000000000001') -> 'not_seen'),
  '[]'::jsonb,
  'nobody it reached is left to open it'
);
select is(
  (select (public.story_seen_by('10590000-0000-4000-8005-000000000002') ->> 'audience_count')::integer),
  0,
  'a story published before the record started counts nobody, because no open of it is recorded'
);
select ok(
  (select (public.story_seen_by('10590000-0000-4000-8005-000000000002') ->> 'since')::timestamptz)
    <= now(),
  'the answer says when the record started'
);
select throws_ok(
  $$ select public.story_seen_by('10590000-0000-4000-8005-0000000000ff') $$,
  'P0002', 'STORIES/NOT_FOUND',
  'an unknown story is refused'
);

select is(
  (select (public.forum_post_seen_by('10590000-0000-4000-8007-000000000001') ->> 'audience_count')::integer),
  1,
  'the post reached the same player: the author, the newcomer, the inactive and the test player are left out'
);
select is(
  (select (public.forum_post_seen_by('10590000-0000-4000-8007-000000000001') ->> 'seen_count')::integer),
  1,
  'she opened it, and the author opening her own post is not counted'
);
select throws_ok(
  $$ select public.forum_post_seen_by('10590000-0000-4000-8007-0000000000ff') $$,
  'P0002', 'FORUM/NOT_FOUND',
  'an unknown post is refused'
);

-- A post by the team reaches the test player too, and she has not opened it.
reset role;
insert into public.forum_posts (id, org_id, category_id, author_id, author_first_name, content)
values ('10590000-0000-4000-8007-000000000002', '10590000-0000-4000-8000-000000000000',
  '10590000-0000-4000-8006-000000000001', '10590000-0000-4000-8000-000000000001', 'Admin',
  'Entreno a les sis.');
set local role authenticated;

select is(
  (select (public.forum_post_seen_by('10590000-0000-4000-8007-000000000002') ->> 'audience_count')::integer),
  3,
  'a post by the team reached Aina, Berta and the test player'
);
select is(
  (select jsonb_path_query_array(
     public.forum_post_seen_by('10590000-0000-4000-8007-000000000002'), '$.not_seen[*].participant_id')),
  '["10590000-0000-4000-8000-000000000011", "10590000-0000-4000-8000-000000000012", "10590000-0000-4000-8000-000000000013"]'::jsonb,
  'the three are listed as not having opened it, by name'
);
select ok(
  (select public.forum_post_seen_by('10590000-0000-4000-8007-000000000002')
     -> 'not_seen' -> 0 ->> 'full_name') like 'Aina%',
  'a player is listed by her shown name'
);

select is(
  (select (public.players_app_use() ->> 'active_players')::integer),
  4,
  'the app count covers the four active players of the organization, the test player included'
);
select is(
  (select (public.players_app_use() ->> 'opened_last_7_days')::integer),
  1,
  'one signed in during the last seven days'
);
select is(
  (select (public.players_app_use() ->> 'opened_last_30_days')::integer),
  2,
  'two opened it in the last thirty days, one of them through a renewed session'
);
select is(
  (select array_agg(key order by key) from jsonb_object_keys(public.players_app_use()) as key),
  array['active_players', 'opened_last_30_days', 'opened_last_7_days'],
  'the app count holds counts only: no name and no time per player'
);

-- A staff member who may edit stories only -------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "10590000-0000-4000-8000-000000000003", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select (public.story_seen_by('10590000-0000-4000-8005-000000000001') ->> 'seen_count')::integer),
  1,
  'she may see who opened a story'
);
select throws_ok(
  $$ select public.forum_post_seen_by('10590000-0000-4000-8007-000000000001') $$,
  '42501', 'FORUM/SEEN_BY_STAFF_ONLY',
  'she may not see who opened a forum post'
);
select throws_ok(
  $$ select public.players_app_use() $$,
  '42501', 'IMPACT/APP_USE_STAFF_ONLY',
  'she may not see the app count'
);

-- A staff member without any matching permission ------------------------------------------------------------

set local request.jwt.claims = '{"sub": "10590000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select public.story_seen_by('10590000-0000-4000-8005-000000000001') $$,
  '42501', 'STORIES/SEEN_BY_STAFF_ONLY',
  'a staff member who may not open stories gets nothing'
);
select is(
  (select count(*) from public.knowledge_article_reads) + (select count(*) from public.forum_post_reads),
  0::bigint,
  'and still reads no player''s rows from the tables'
);

-- A player ---------------------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "10590000-0000-4000-8000-000000000012", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select public.story_seen_by('10590000-0000-4000-8005-000000000001') $$,
  '42501', 'STORIES/SEEN_BY_STAFF_ONLY',
  'a player gets nothing about a story'
);
select throws_ok(
  $$ select public.forum_post_seen_by('10590000-0000-4000-8007-000000000001') $$,
  '42501', 'FORUM/SEEN_BY_STAFF_ONLY',
  'a player gets nothing about a post'
);
select throws_ok(
  $$ select public.players_app_use() $$,
  '42501', 'IMPACT/APP_USE_STAFF_ONLY',
  'a player gets no app count'
);
select is(
  (select count(*) from public.forum_post_reads),
  1::bigint,
  'a player still reads her own rows only'
);

-- The grants --------------------------------------------------------------------------------------------------

reset role;
select function_privs_are('public', 'story_seen_by', array['uuid'],
  'anon', array[]::text[], 'an anonymous caller cannot ask about a story');
select function_privs_are('public', 'players_app_use', array[]::text[],
  'anon', array[]::text[], 'an anonymous caller cannot ask for the app count');

select * from finish();
rollback;
