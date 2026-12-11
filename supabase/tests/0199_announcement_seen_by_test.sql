-- The team sees who has opened an avís (RAPP-1048).
-- Run with: bunx supabase test db
--
-- What these assertions defend: a team member who may open the avís gets how
-- many players it was sent to, how many opened it, and who has not; the count
-- covers the active players of her organization who could have had it; a team
-- member without the avís permissions and a player get an error; a player
-- still reads only her own rows.
--
-- The test builds its own organization, so it needs no seed: an admin ...001,
-- a staff member with no avís permission ...002, a real player ...011, a test
-- player ...012, a player who joined after the avís expired ...013, an
-- inactive player ...014, and a player of another organization ...021.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

insert into public.organizations (id, name, slug) values
  ('10480000-0000-4000-8000-000000000000', 'Proves 1048', 'proves-1048'),
  ('10480000-0000-4000-8000-000000000020', 'Altra 1048', 'altra-1048');
insert into auth.users (id, email) values
  ('10480000-0000-4000-8000-000000000001', 'admin-1048@example.com'),
  ('10480000-0000-4000-8000-000000000002', 'staff-1048@example.com'),
  ('10480000-0000-4000-8000-000000000011', 'player-a-1048@example.com'),
  ('10480000-0000-4000-8000-000000000012', 'player-b-1048@example.com'),
  ('10480000-0000-4000-8000-000000000013', 'player-c-1048@example.com'),
  ('10480000-0000-4000-8000-000000000014', 'player-d-1048@example.com'),
  ('10480000-0000-4000-8000-000000000021', 'player-e-1048@example.com');
insert into public.profiles (id, org_id, role, first_name, last_name, is_test_account, is_active, terms_accepted_at)
values
  ('10480000-0000-4000-8000-000000000001', '10480000-0000-4000-8000-000000000000', 'admin', 'Admin', 'Prova', false, true, now()),
  ('10480000-0000-4000-8000-000000000002', '10480000-0000-4000-8000-000000000000', 'staff', 'Staff', 'Prova', false, true, now()),
  ('10480000-0000-4000-8000-000000000011', '10480000-0000-4000-8000-000000000000', 'player', 'Aina', 'Real', false, true, now()),
  ('10480000-0000-4000-8000-000000000012', '10480000-0000-4000-8000-000000000000', 'player', 'Berta', 'Prova', true, true, now()),
  ('10480000-0000-4000-8000-000000000013', '10480000-0000-4000-8000-000000000000', 'player', 'Carla', 'Nova', false, true, now()),
  ('10480000-0000-4000-8000-000000000014', '10480000-0000-4000-8000-000000000000', 'player', 'Dana', 'Baixa', false, false, now()),
  ('10480000-0000-4000-8000-000000000021', '10480000-0000-4000-8000-000000000020', 'player', 'Elna', 'Altra', false, true, now())
on conflict (id) do update
  set org_id = excluded.org_id, role = excluded.role, is_test_account = excluded.is_test_account,
      is_active = excluded.is_active, first_name = excluded.first_name, last_name = excluded.last_name;

-- The staff member holds a permission, none of the avís ones.
delete from public.team_member_permissions where profile_id = '10480000-0000-4000-8000-000000000002';
insert into public.team_member_permissions (org_id, profile_id, permission_code)
values ('10480000-0000-4000-8000-000000000000', '10480000-0000-4000-8000-000000000002', 'messages.inbox');

-- One avís published a week ago that expired yesterday, one still open.
insert into public.announcements (id, org_id, category, title, body, is_pinned, status, published_at, expires_at, created_by)
values
  ('10480000-0000-4000-8048-000000000001', '10480000-0000-4000-8000-000000000000', 'urgent',
   '{"ca":"Entreno cancel·lat","es":"Entreno cancelado","en":"Training cancelled","fr":"Entraînement annulé","ar":"تم إلغاء التدريب","fa":"تمرین لغو شد"}',
   '{"ca":"Demà no hi ha entreno.","es":"Mañana no hay entreno.","en":"No training tomorrow.","fr":"Pas d''entraînement demain.","ar":"لا يوجد تدريب غدا.","fa":"فردا تمرین نیست."}',
   false, 'published', now() - interval '7 days', now() - interval '1 day', '10480000-0000-4000-8000-000000000001'),
  ('10480000-0000-4000-8048-000000000002', '10480000-0000-4000-8000-000000000000', 'info',
   '{"ca":"Festa","es":"Fiesta","en":"Party","fr":"Fête","ar":"حفلة","fa":"جشن"}',
   '{"ca":"Dissabte fem festa.","es":"El sábado hacemos fiesta.","en":"Party on Saturday.","fr":"Fête samedi.","ar":"حفلة يوم السبت.","fa":"شنبه جشن داریم."}',
   false, 'published', now() - interval '1 hour', null, '10480000-0000-4000-8000-000000000001');

-- Everyone joined a month ago, but Carla joined after the first avís expired.
update public.profiles set created_at = now() - interval '30 days'
 where org_id = '10480000-0000-4000-8000-000000000000'
   and id <> '10480000-0000-4000-8000-000000000013';

-- Aina opened both, Berta (a test player) opened the open one.
insert into public.announcement_reads (org_id, announcement_id, user_id) values
  ('10480000-0000-4000-8000-000000000000', '10480000-0000-4000-8048-000000000001', '10480000-0000-4000-8000-000000000011'),
  ('10480000-0000-4000-8000-000000000000', '10480000-0000-4000-8048-000000000002', '10480000-0000-4000-8000-000000000011'),
  ('10480000-0000-4000-8000-000000000000', '10480000-0000-4000-8048-000000000002', '10480000-0000-4000-8000-000000000012');

-- The admin asks ---------------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "10480000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select is(
  (select (public.announcement_seen_by('10480000-0000-4000-8048-000000000002') ->> 'audience_count')::integer),
  3,
  'the open avís was sent to the three active players of the organization, the test player included'
);
select is(
  (select (public.announcement_seen_by('10480000-0000-4000-8048-000000000002') ->> 'seen_count')::integer),
  2,
  'two of them opened it'
);
select is(
  (select jsonb_path_query_array(
     public.announcement_seen_by('10480000-0000-4000-8048-000000000002'), '$.not_seen[*].participant_id')),
  '["10480000-0000-4000-8000-000000000013"]'::jsonb,
  'the player who has not opened it is listed'
);
select ok(
  (select public.announcement_seen_by('10480000-0000-4000-8048-000000000002')
     -> 'not_seen' -> 0 ->> 'full_name') like 'Carla%',
  'she is listed by her shown name'
);
select is(
  (select (public.announcement_seen_by('10480000-0000-4000-8048-000000000001') ->> 'audience_count')::integer),
  2,
  'a player who joined after the avís expired is not counted'
);
select is(
  (select jsonb_path_query_array(
     public.announcement_seen_by('10480000-0000-4000-8048-000000000001'), '$.not_seen[*].participant_id')),
  '["10480000-0000-4000-8000-000000000012"]'::jsonb,
  'the expired avís lists the test player who did not open it'
);
select ok(
  (select (public.announcement_seen_by('10480000-0000-4000-8048-000000000002') ->> 'since')::timestamptz) <= now(),
  'the answer says when the record started'
);
select ok(
  not (public.announcement_seen_by('10480000-0000-4000-8048-000000000002') ? 'seen'),
  'the names of the players who opened it are not returned'
);
select throws_ok(
  $$ select public.announcement_seen_by('10480000-0000-4000-8048-0000000000ff') $$,
  'P0002', 'ANNOUNCEMENTS/NOT_FOUND',
  'an unknown avís is refused'
);

-- A staff member without the avís permissions ---------------------------------------------------------------

set local request.jwt.claims = '{"sub": "10480000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select public.announcement_seen_by('10480000-0000-4000-8048-000000000002') $$,
  '42501', 'ANNOUNCEMENTS/SEEN_BY_STAFF_ONLY',
  'a staff member who may not open avisos gets nothing'
);
select is(
  (select count(*) from public.announcement_reads),
  0::bigint,
  'and still reads no player''s rows from the table'
);

-- A player ---------------------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "10480000-0000-4000-8000-000000000011", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select public.announcement_seen_by('10480000-0000-4000-8048-000000000002') $$,
  '42501', 'ANNOUNCEMENTS/SEEN_BY_STAFF_ONLY',
  'a player gets nothing'
);
select is(
  (select count(*) from public.announcement_reads),
  2::bigint,
  'a player still reads her own rows only'
);

-- The grants --------------------------------------------------------------------------------------------------

reset role;
select function_privs_are('public', 'announcement_seen_by', array['uuid'],
  'anon', array[]::text[], 'an anonymous caller cannot ask');

select * from finish();
rollback;
