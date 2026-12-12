-- Outside mentors reach the mentoring requests assigned to them, and nothing else (RAPP-1045).
-- Run with: bunx supabase test db
--
-- What these assertions defend:
--   1. The Mentora profile holds exactly mentoring.manage_assigned; Staff does
--      not hold it; Admin and the seeded admin do.
--   2. A mentor (only mentoring.manage_assigned) reads, through the table and
--      through every mentoring function, the requests assigned to her and no
--      other: an unassigned request, another mentor's and a coordinator's stay
--      invisible, and their private detail is never decrypted for her.
--   3. She schedules and completes only her own requests, for herself: every
--      other request reads as not found, handing hers to someone else and
--      assigning are refused, and nothing changes. No table write is open.
--   4. She reads no real player anywhere else: profile rows, the participant
--      functions, chats, the other private queues, community rows, the player
--      preview session and the media files.
--   5. A coordinator (mentoring.manage) still reads every request, lists who
--      takes mentoring, assigns an open request to a mentor (who then sees it)
--      and hands a scheduled one to her by scheduling it. Nobody without a
--      mentoring permission can be given a request.
--
-- Seed: admin ...001, staff ...002 (Staff preset: mentoring.manage), coach-like
-- staff ...003, the real player ...011 (Amina, name at the Normal level), her
-- seeded request 8015-...001 (scheduled, assigned to ...002), the design
-- account ...097. Fixtures below: two mentors and four requests.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(71);

-- Fixtures --------------------------------------------------------------------------------------------

-- Two outside mentors on the Mentora profile.
insert into auth.users (id, email) values
  ('10450000-0000-4000-8000-0000000000a1', 'mentora.a@example.com'),
  ('10450000-0000-4000-8000-0000000000b1', 'mentora.b@example.com');
insert into public.profiles (id, org_id, role, first_name, last_name) values
  ('10450000-0000-4000-8000-0000000000a1', '5eed0000-0000-4000-8000-000000000000', 'staff', 'Mentora', 'A'),
  ('10450000-0000-4000-8000-0000000000b1', '5eed0000-0000-4000-8000-000000000000', 'staff', 'Mentora', 'B');
select private.write_member_permissions(
  null, '5eed0000-0000-4000-8000-000000000000', mentor.id,
  array(select grant_row.permission_code
          from public.permission_preset_permissions as grant_row
          join public.permission_presets as preset on preset.id = grant_row.preset_id
         where preset.org_id = '5eed0000-0000-4000-8000-000000000000' and preset.builtin_key = 'mentor'),
  (select preset.id from public.permission_presets as preset
    where preset.org_id = '5eed0000-0000-4000-8000-000000000000' and preset.builtin_key = 'mentor'))
from (values ('10450000-0000-4000-8000-0000000000a1'::uuid), ('10450000-0000-4000-8000-0000000000b1'::uuid))
  as mentor(id);

-- Her open request (A), an unassigned one, mentor B's, and her scheduled one.
insert into public.mentoring_requests (
  id, org_id, player_id, topic, topic_detail_encrypted, status, scheduled_at, assigned_staff_id,
  answers_encrypted)
values
  ('10450000-0000-4000-8015-000000000001', '5eed0000-0000-4000-8000-000000000000',
   '5eed0000-0000-4000-8000-000000000011', 'labor_orientation', public.encrypt_field('detall de la A'),
   'requested', null, '10450000-0000-4000-8000-0000000000a1',
   public.encrypt_field('[{"field_id":"x","question":"Q","value":"resposta de la A"}]')),
  ('10450000-0000-4000-8015-000000000002', '5eed0000-0000-4000-8000-000000000000',
   '5eed0000-0000-4000-8000-000000000012', 'asylum_rights', public.encrypt_field('detall sense assignar'),
   'requested', null, null, null),
  ('10450000-0000-4000-8015-000000000003', '5eed0000-0000-4000-8000-000000000000',
   '5eed0000-0000-4000-8000-000000000013', 'gender_violence', public.encrypt_field('detall de la B'),
   'requested', null, '10450000-0000-4000-8000-0000000000b1', null),
  ('10450000-0000-4000-8015-000000000004', '5eed0000-0000-4000-8000-000000000000',
   '5eed0000-0000-4000-8000-000000000014', 'empowerment', null,
   'scheduled', now() + interval '3 days', '10450000-0000-4000-8000-0000000000a1', null);

-- Real players, and Amina's name as the profile field holds it, read before any role switch.
create temp table real_player as
  select id from public.profiles where role in ('player', 'invited') and not is_test_account;
grant select on real_player to authenticated;
create temp table amina_name as
  select private.name_answer_text('5eed0000-0000-4000-8000-000000000011', 'first_name') as first_name;
grant select on amina_name to authenticated;

-- Counts a function's rows, or 0 when the function refuses the caller (as in 0092).
create function pg_temp.rows_or_refused(p_query text)
returns integer
language plpgsql
as $$
declare
  counted integer;
begin
  execute format('select count(*)::integer from (%s) as result where result::text is not null', p_query)
    into counted;
  return counted;
exception
  when insufficient_privilege or no_data_found then
    return 0;
  when raise_exception then
    if sqlerrm ~ '(STAFF_ONLY|_REQUIRED|^PERMISSIONS/|require staff access|only)' then
      return 0;
    end if;
    raise;
end;
$$;
grant execute on function pg_temp.rows_or_refused(text) to authenticated;

-- 1. The profile ----------------------------------------------------------------------------------------

select is(
  (select array_agg(permission_code order by permission_code) from public.permission_preset_defaults
    where builtin_key = 'mentor'),
  array['mentoring.manage_assigned'], 'the Mentora default holds only the narrow mentoring permission');
select is(
  (select array_agg(grant_row.permission_code order by grant_row.permission_code)
     from public.permission_preset_permissions as grant_row
     join public.permission_presets as preset on preset.id = grant_row.preset_id
    where preset.org_id = '5eed0000-0000-4000-8000-000000000000' and preset.builtin_key = 'mentor'),
  array['mentoring.manage_assigned'], 'the organization has the Mentora profile');
select is(
  (select count(*)::int from public.permission_preset_defaults
    where builtin_key = 'staff' and permission_code = 'mentoring.manage_assigned'),
  0, 'Staff keeps the full mentoring permission only');
select ok(
  exists (select 1 from public.permission_preset_defaults
           where builtin_key = 'admin' and permission_code = 'mentoring.manage_assigned'),
  'Admin holds every permission, the narrow one included');
select ok(
  exists (select 1 from public.team_member_permissions
           where profile_id = '5eed0000-0000-4000-8000-000000000001'
             and permission_code = 'mentoring.manage_assigned'),
  'the seeded admin holds it');
select is(
  (select count(*)::int from public.team_member_permissions
    where profile_id = '10450000-0000-4000-8000-0000000000a1'),
  1, 'the mentor holds one permission');

-- 2. The mentor reads her own requests only ---------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "10450000-0000-4000-8000-0000000000a1", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select is(
  (select array_agg(code order by code) from public.my_permissions() as held(code)),
  array['mentoring.manage_assigned'], 'my_permissions: the narrow one');

-- Through the table.
select is(
  (select array_agg(id::text order by id) from public.mentoring_requests),
  array['10450000-0000-4000-8015-000000000001', '10450000-0000-4000-8015-000000000004'],
  'table: exactly the two requests assigned to her');
select is((select count(*)::int from public.mentoring_requests where assigned_staff_id is null), 0,
  'table: an unassigned request is invisible');
select is((select count(*)::int from public.mentoring_requests
            where id = '10450000-0000-4000-8015-000000000003'), 0,
  'table: another mentor''s request is invisible');
select is((select count(*)::int from public.mentoring_requests
            where id = '5eed0000-0000-4000-8015-000000000001'), 0,
  'table: a coordinator''s request is invisible');
select throws_ok(
  $$ select count(*) from public.mentoring_notification_events $$,
  '42501', null, 'table: the mentoring notification events are closed to clients');
-- Asked through the privilege: catching the refused call crashes the local
-- Postgres image (as in 0127 and 0154), and the privilege is what refuses it.
select ok(
  not has_function_privilege('authenticated', 'public.decrypt_field(bytea)', 'execute'),
  'she cannot decrypt a detail herself, not even of her own request');
select throws_ok(
  $$ update public.mentoring_requests set status = 'cancelled' where id = '10450000-0000-4000-8015-000000000002' $$,
  '42501', null, 'table: no update');
select throws_ok(
  $$ delete from public.mentoring_requests where id = '10450000-0000-4000-8015-000000000003' $$,
  '42501', null, 'table: no delete');
select throws_ok(
  $$ insert into public.mentoring_requests (org_id, player_id, topic)
     values ('5eed0000-0000-4000-8000-000000000000', '5eed0000-0000-4000-8000-000000000011', 'other') $$,
  '42501', null, 'table: no insert');

-- Through the staff list.
select is(
  (select array_agg(id::text order by id) from public.list_staff_mentoring_requests()),
  array['10450000-0000-4000-8015-000000000001', '10450000-0000-4000-8015-000000000004'],
  'list_staff_mentoring_requests: exactly her two');
select is(
  (select topic_detail from public.list_staff_mentoring_requests()
    where id = '10450000-0000-4000-8015-000000000001'),
  'detall de la A', 'she reads the private detail of her own request');
select is(
  (select answers -> 0 ->> 'value' from public.list_staff_mentoring_requests()
    where id = '10450000-0000-4000-8015-000000000001'),
  'resposta de la A', 'and the player''s answers on it');
select is(
  (select count(*)::int from public.list_staff_mentoring_requests()
    where topic_detail in ('detall sense assignar', 'detall de la B', 'M’agradaria revisar el meu currículum.')
       or staff_notes is not null),
  0, 'no other request''s detail or notes ever reach her');
select is(
  (select player_first_name from public.list_staff_mentoring_requests()
    where id = '10450000-0000-4000-8015-000000000001'),
  (select first_name from amina_name), 'she reads the name of the player she mentors (Normal level)');
select is(
  (select array_agg(id::text) from public.list_mentoring_staff()),
  array['10450000-0000-4000-8000-0000000000a1'], 'list_mentoring_staff: herself only');

-- 3. Her actions -----------------------------------------------------------------------------------------

select throws_ok(
  $$ select public.schedule_mentoring_request('10450000-0000-4000-8015-000000000002', now() + interval '2 days',
       '10450000-0000-4000-8000-0000000000a1', null) $$,
  'P0002', null, 'she cannot schedule an unassigned request: it is not found');
select throws_ok(
  $$ select public.schedule_mentoring_request('10450000-0000-4000-8015-000000000003', now() + interval '2 days',
       '10450000-0000-4000-8000-0000000000a1', null) $$,
  'P0002', null, 'she cannot take another mentor''s request');
select throws_ok(
  $$ select public.schedule_mentoring_request('5eed0000-0000-4000-8015-000000000001', now() + interval '2 days',
       '10450000-0000-4000-8000-0000000000a1', null) $$,
  'P0002', null, 'she cannot take a coordinator''s request');
select throws_ok(
  $$ select public.schedule_mentoring_request('10450000-0000-4000-8015-000000000001', now() + interval '2 days',
       '10450000-0000-4000-8000-0000000000b1', null) $$,
  '42501', null, 'she cannot hand her own request to another mentor');
select throws_ok(
  $$ select public.assign_mentoring_request('10450000-0000-4000-8015-000000000002',
       '10450000-0000-4000-8000-0000000000a1') $$,
  '42501', null, 'she cannot assign a request to herself');
select throws_ok(
  $$ select public.assign_mentoring_request('10450000-0000-4000-8015-000000000001', null) $$,
  '42501', null, 'she cannot give her request back either');
select throws_ok(
  $$ select public.complete_mentoring_request('5eed0000-0000-4000-8015-000000000001') $$,
  'P0002', null, 'she cannot complete a coordinator''s session');
select lives_ok(
  $$ select public.schedule_mentoring_request('10450000-0000-4000-8015-000000000001', now() + interval '2 days',
       '10450000-0000-4000-8000-0000000000a1', 'Primera trobada') $$,
  'she schedules her own request for herself');
select is(
  (select status || '|' || staff_notes from public.list_staff_mentoring_requests()
    where id = '10450000-0000-4000-8015-000000000001'),
  'scheduled|Primera trobada', 'and it is scheduled, with her note');
select lives_ok(
  $$ select public.complete_mentoring_request('10450000-0000-4000-8015-000000000004') $$,
  'she completes her own session');

-- 4. Nothing else of a real player ------------------------------------------------------------------------

select is((select count(*)::int from public.profiles where id in (select id from real_player)), 0,
  'profiles: no real player');
select is((select count(*)::int from public.profiles
            where id = '10450000-0000-4000-8000-0000000000b1'), 1,
  'profiles: she still reads a team account');
select is((select count(*)::int from public.forum_posts where author_id in (select id from real_player)), 0,
  'forum_posts: no real player''s post');
select is((select count(*)::int from public.forum_replies where author_id in (select id from real_player)), 0,
  'forum_replies: none');
select is((select count(*)::int from public.media_items where uploaded_by in (select id from real_player)), 0,
  'media_items: no real player''s photo');
select is((select count(*)::int from public.knowledge_articles where author_id in (select id from real_player)), 0,
  'knowledge_articles: no real player''s story');
select is((select count(*)::int from public.conversations where user_id in (select id from real_player)), 0,
  'conversations: none');
select is((select count(*)::int from public.messages where sender_id in (select id from real_player)), 0,
  'messages: none');
select is((select count(*)::int from public.feedback_submissions where author_id in (select id from real_player)), 0,
  'feedback: none');
select throws_ok($$ select count(*) from public.incident_reports $$, '42501', null,
  'incident reports: the table is closed to clients');
select is((select count(*)::int from public.survey_responses where player_id in (select id from real_player)), 0,
  'survey responses: none');
select is((select count(*)::int from public.participant_notes where profile_id in (select id from real_player)), 0,
  'participant notes: none');
select is((select count(*)::int from public.custom_answers where profile_id in (select id from real_player)), 0,
  'custom answers: none');
select is((select count(*)::int from public.attendance where player_id in (select id from real_player)), 0,
  'attendance: none');
select is((select count(*)::int from public.event_signups where player_id in (select id from real_player)), 0,
  'event signups: none');
select is((select count(*)::int from public.equipment_deliveries where profile_id in (select id from real_player)), 0,
  'material handovers: none');
select is((select count(*)::int from public.authorization_signatures where profile_id in (select id from real_player)), 0,
  'authorization signatures: none');
select is((select count(*)::int from public.invites), 0, 'invitations: none');
select is((select count(*)::int from public.audit_log), 0, 'audit log: none');

select is(pg_temp.rows_or_refused($$ select * from public.list_participants() where id in (select id from real_player) $$),
  0, 'list_participants: no real player');
select is(pg_temp.rows_or_refused($$ select * from public.get_participant_profile('5eed0000-0000-4000-8000-000000000011') $$),
  0, 'get_participant_profile: refused for the player she mentors');
-- participant_activity reads as the caller: of the player she mentors it returns
-- only the request she already handles (topic and status codes), nothing else.
select is(
  (select array_agg(kind || ':' || id::text)
     from public.participant_activity('5eed0000-0000-4000-8000-000000000011')),
  array['mentoring:10450000-0000-4000-8015-000000000001'],
  'participant_activity: only her own request, nothing else of the player');
select is(
  (select count(*)::int from public.participant_activity('5eed0000-0000-4000-8000-000000000012')),
  0, 'participant_activity: nothing of a player whose request is not hers');
select is(pg_temp.rows_or_refused($$ select * from public.list_staff_conversations(false, false, null, null) $$),
  0, 'list_staff_conversations: refused');
select is(pg_temp.rows_or_refused($$ select * from public.list_staff_feedback_submissions(null, null) $$),
  0, 'list_staff_feedback_submissions: refused');
select is(pg_temp.rows_or_refused($$ select * from public.list_staff_incident_reports() $$),
  0, 'list_staff_incident_reports: refused');
select is(pg_temp.rows_or_refused($$ select public.get_impact_report(current_date - 90, current_date, null, null) $$),
  0, 'get_impact_report: refused');
select is(
  public.can_read_media_object('5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000011/2026/08/11111111111111111111111111111111.jpg'),
  false, 'can_read_media_object: a real player''s photo file is refused');
select throws_ok(
  $$ select public.start_player_preview() $$,
  '42501', null, 'start_player_preview: no player session for a mentor');

-- Mentor B reads her one request. A's stay out of her list.
set local request.jwt.claims = '{"sub": "10450000-0000-4000-8000-0000000000b1", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select array_agg(id::text) from public.list_staff_mentoring_requests()),
  array['10450000-0000-4000-8015-000000000003'], 'another mentor reads only her own request');

-- 5. The coordinator ---------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is((select count(*)::int from public.list_staff_mentoring_requests()), 5,
  'a coordinator reads every request, the unassigned one included');
select ok(
  (select array_agg(id) from public.list_mentoring_staff()) @> array[
    '10450000-0000-4000-8000-0000000000a1', '10450000-0000-4000-8000-0000000000b1',
    '5eed0000-0000-4000-8000-000000000002']::uuid[],
  'list_mentoring_staff: both mentors and the coordinators');
select is(
  (select count(*)::int from public.list_mentoring_staff() where id = '5eed0000-0000-4000-8000-000000000097'),
  0, 'and nobody without a mentoring permission');
select throws_ok(
  $$ select public.assign_mentoring_request('10450000-0000-4000-8015-000000000002',
       '5eed0000-0000-4000-8000-000000000097') $$,
  '23514', null, 'a request cannot be given to someone without a mentoring permission');
select throws_ok(
  $$ select public.assign_mentoring_request('5eed0000-0000-4000-8015-000000000001',
       '10450000-0000-4000-8000-0000000000a1') $$,
  '23514', null, 'assigning refuses a scheduled request: it changes hands when it is scheduled again');
select lives_ok(
  $$ select public.assign_mentoring_request('10450000-0000-4000-8015-000000000002',
       '10450000-0000-4000-8000-0000000000a1') $$,
  'a coordinator assigns the open request to mentor A');
select lives_ok(
  $$ select public.schedule_mentoring_request('5eed0000-0000-4000-8015-000000000001', now() + interval '6 days',
       '10450000-0000-4000-8000-0000000000b1', null) $$,
  'a coordinator hands a scheduled session to mentor B by scheduling it');

set local request.jwt.claims = '{"sub": "10450000-0000-4000-8000-0000000000a1", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select status || '|' || coalesce(topic_detail, '') from public.list_staff_mentoring_requests()
    where id = '10450000-0000-4000-8015-000000000002'),
  'requested|detall sense assignar', 'once assigned, mentor A reads the request and its detail');
select is(
  (select count(*)::int from public.list_staff_mentoring_requests()
    where id = '5eed0000-0000-4000-8015-000000000001'),
  0, 'the session handed to mentor B stays out of A''s list');

select * from finish();
rollback;
