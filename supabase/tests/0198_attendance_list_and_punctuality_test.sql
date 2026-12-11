-- A session's attendance list prints with chosen fields (RAPP-1033), and
-- attendance records punctual or not punctual (RAPP-1032).
-- Run with: bunx supabase test db
--
-- What these assertions defend:
--   1. The list is a dataset of the one export function: it asks for the
--      recent authenticator code, the export permission and leaves an audit
--      line that names the session and each field it held.
--   2. It holds the session's players with their mark and the fields asked
--      for, in that order; only those present when asked.
--   3. A Sensitive field such as the document number goes only in the full
--      scope, with its reason and confirmation; the default scope refuses it.
--   4. Punctuality belongs to a Present mark: it is stored with the mark,
--      cleared when the mark leaves Present, kept by a stale retry, counted
--      for staff and never shown to the player herself.
--
-- Seed: organization ...000, admin ...001 (every export permission), player
-- ...011 (active, with a date of birth and a document number).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

create temp table run (label text primary key, doc jsonb) on commit drop;
grant all on run to authenticated;
create temp table ids (label text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

insert into ids
select 'occurrence', id from public.event_occurrences
 where org_id = '5eed0000-0000-4000-8000-000000000000' order by starts_at limit 1;
insert into ids
select system_key, id from public.profile_fields
 where org_id = '5eed0000-0000-4000-8000-000000000000'
   and system_key in ('date_of_birth', 'document_number');

-- Her document number, encrypted as the app writes it.
select private.write_custom_answer('5eed0000-0000-4000-8000-000000000011', f, '"Y1234567Z"', 'staff',
                                   '5eed0000-0000-4000-8000-000000000002')
  from public.profile_fields f
 where f.id = (select id from ids where label = 'document_number');

set local role authenticated;

-- 1. The same guards as every export ---------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal1"}';
select throws_ok(
  $$select public.create_data_export('attendance_list', 'default', 'csv', null, null, null, false,
       (select id from ids where label = 'occurrence'), null, false)$$,
  '42501', 'step_up_required', 'the list needs a recent authenticator code');

set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

-- 2. The session's players with the fields asked for --------------------------------------------------------

select public.mark_attendance((select id from ids where label = 'occurrence'),
                              '5eed0000-0000-4000-8000-000000000011', 'present', now() + interval '1 hour');

insert into run values
  ('default', public.create_data_export('attendance_list', 'default', 'csv', null, null, null, false,
     (select id from ids where label = 'occurrence'),
     array[(select id from ids where label = 'date_of_birth')], false));

select is(
  (select doc -> 'columns' from run where label = 'default'),
  jsonb_build_array('first_name', 'last_name', 'status', 'punctual', (select id from ids where label = 'date_of_birth')::text),
  'the list has her names, her mark and each field asked for, by its id');
select is(
  (select r ->> 'status' from run, jsonb_array_elements(doc -> 'rows') r
    where label = 'default' and r ->> 'first_name' = (select private.shown_name('5eed0000-0000-4000-8000-000000000011', 'first_name'))),
  'present', 'her mark is in the list');
select ok(
  (select r ->> (select id from ids where label = 'date_of_birth')::text from run, jsonb_array_elements(doc -> 'rows') r
    where label = 'default' and r ->> 'first_name' = (select private.shown_name('5eed0000-0000-4000-8000-000000000011', 'first_name'))) is not null,
  'with her answer to the field asked for');
select is(
  (select count(*)::int from run, jsonb_array_elements(doc -> 'rows') r, jsonb_object_keys(r) k
    where label = 'default' and not (doc -> 'columns') ? k),
  0, 'no row carries a column the list does not declare');
select ok(
  (select jsonb_array_length(doc -> 'rows') from run where label = 'default') > 1,
  'every player of the sheet is listed');

insert into run values
  ('present', public.create_data_export('attendance_list', 'default', 'csv', null, null, null, false,
     (select id from ids where label = 'occurrence'), null, true));
select is(
  (select array_agg(distinct r ->> 'status') from run, jsonb_array_elements(doc -> 'rows') r where label = 'present'),
  array['present'], 'only those present, when asked');

-- 3. A Sensitive field only in the full scope ----------------------------------------------------------------

select throws_ok(
  $$select public.create_data_export('attendance_list', 'default', 'csv', null, null, null, false,
       (select id from ids where label = 'occurrence'),
       array[(select id from ids where label = 'document_number')], false)$$,
  '22023', 'unsupported attendance list field', 'the default scope refuses the document number');
select throws_ok(
  $$select public.create_data_export('attendance_list', 'full', 'csv', null, null, null, true,
       (select id from ids where label = 'occurrence'),
       array[(select id from ids where label = 'document_number')], false)$$,
  '22023', 'full export requires a reason of at least 10 characters', 'the full scope asks for a reason');

insert into run values
  ('full', public.create_data_export('attendance_list', 'full', 'csv', null, null, 'List asked by the venue', true,
     (select id from ids where label = 'occurrence'),
     array[(select id from ids where label = 'document_number')], true));
select is(
  (select r ->> (select id from ids where label = 'document_number')::text from run, jsonb_array_elements(doc -> 'rows') r
    where label = 'full' and r ->> 'first_name' = (select private.shown_name('5eed0000-0000-4000-8000-000000000011', 'first_name'))),
  'Y1234567Z', 'the full scope reads her document number');

-- 4. Punctuality ------------------------------------------------------------------------------------------

select is(
  (select doc -> 'columns' -> 3 from run where label = 'default'),
  '"punctual"'::jsonb, 'the list has a punctuality column after the mark');

select is(
  (public.mark_attendance((select id from ids where label = 'occurrence'),
     '5eed0000-0000-4000-8000-000000000011', 'present', now() + interval '2 hours', false)).punctual,
  false, 'a Present mark stores not punctual');
select is(
  (public.mark_attendance((select id from ids where label = 'occurrence'),
     '5eed0000-0000-4000-8000-000000000011', 'present', now() + interval '1 minute', true)).punctual,
  false, 'a stale retry keeps the newer value');
select is(
  (select punctual from public.attendance_report_rows
    where occurrence_id = (select id from ids where label = 'occurrence')
      and player_id = '5eed0000-0000-4000-8000-000000000011'),
  false, 'staff read it in the report rows');
select ok(
  (select not_punctual_count >= 1 from public.attendance_participant_stats
    where player_id = '5eed0000-0000-4000-8000-000000000011'),
  'and in her totals');
select ok(
  (select r ->> 'punctual' = 'false'
     from jsonb_array_elements(public.create_data_export('attendance', 'default', 'csv', null, null, null, false) -> 'rows') r
    where r ->> 'occurrence_id' = (select id from ids where label = 'occurrence')::text
      and r ->> 'player_id' = '5eed0000-0000-4000-8000-000000000011'),
  'the attendance export carries it');

set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000011", "role": "authenticated", "aal": "aal1"}';
select is(
  (select punctual from public.attendance_report_rows
    where occurrence_id = (select id from ids where label = 'occurrence')
      and player_id = '5eed0000-0000-4000-8000-000000000011'),
  null, 'the player reads her mark without punctuality');
select is(
  (select punctual_count + not_punctual_count from public.attendance_participant_stats
    where player_id = '5eed0000-0000-4000-8000-000000000011'),
  0, 'and her totals count none');

set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (public.mark_attendance((select id from ids where label = 'occurrence'),
     '5eed0000-0000-4000-8000-000000000011', 'absent', now() + interval '3 hours', true)).punctual,
  null, 'an Absent mark carries no punctuality');
select public.mark_attendance((select id from ids where label = 'occurrence'),
  '5eed0000-0000-4000-8000-000000000011', 'present', now() + interval '4 hours', true);
select public.mark_attendance((select id from ids where label = 'occurrence'),
  '5eed0000-0000-4000-8000-000000000011', 'excused', now() + interval '5 hours');
select is(
  (select punctual from public.attendance
    where occurrence_id = (select id from ids where label = 'occurrence')
      and player_id = '5eed0000-0000-4000-8000-000000000011'),
  null, 'a phone that only knows the three states clears it by leaving Present');

reset role;
select is(
  (select changes ->> 'dataset' || '|' || (changes ->> 'occurrence_id') || '|' || (changes ->> (select id from ids where label = 'document_number')::text)
     from public.audit_log
    where actor_id = '5eed0000-0000-4000-8000-000000000001' and action = 'data_export.full'
    order by created_at desc limit 1),
  'attendance_list|' || (select id from ids where label = 'occurrence')::text || '|true',
  'the audit line names the list, its session and the field it held');
select ok(
  (select changes ->> 'reason' = 'List asked by the venue' from public.audit_log
    where actor_id = '5eed0000-0000-4000-8000-000000000001' and action = 'data_export.full'
    order by created_at desc limit 1),
  'with the reason given');

delete from public.team_member_permissions
 where profile_id = '5eed0000-0000-4000-8000-000000000001' and permission_code = 'export.participants_sensitive';
set local role authenticated;
select throws_ok(
  $$select public.create_data_export('attendance_list', 'full', 'csv', null, null, 'List asked by the venue', true,
       (select id from ids where label = 'occurrence'),
       array[(select id from ids where label = 'document_number')], false)$$,
  '42501', 'data exports require admin access', 'without the sensitive export permission the full list is refused');

reset role;
delete from public.team_member_permissions
 where profile_id = '5eed0000-0000-4000-8000-000000000001' and permission_code = 'export.attendance';
set local role authenticated;
select throws_ok(
  $$select public.create_data_export('attendance_list', 'default', 'csv', null, null, null, false,
       (select id from ids where label = 'occurrence'), null, false)$$,
  '42501', 'data exports require admin access', 'without the attendance export permission the list is refused');

reset role;
select * from finish();
rollback;
