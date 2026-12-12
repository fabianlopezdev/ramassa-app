-- What is stored encrypted, and who may see it, are two settings of a question (RAPP-1028).
-- Run with: bunx supabase test db supabase/tests/0205_what_is_encrypted_apart_from_who_sees_it_test.sql
--
-- What these assertions defend:
--   1. After the migration every Sensitive question is stored encrypted, every
--      other one in clear, and no answer of an encrypted question is in clear.
--      A Sensitive question can never be stored in clear, whatever the path.
--   2. Nobody reads more or less than before: a reader without the Sensitive
--      level still does not read the phone, a reader with it still does.
--   3. A Normal question may be stored encrypted (a name for a player with no
--      papers): its answer is only in value_encrypted, a reader with the
--      Normal level reads it in clear through the server, search never
--      indexes it, her name is not copied in clear, and the staff record's
--      audit line holds no value.
--   4. The level alone never converts a stored answer. Switching the storage
--      on or off converts every answer in the same save, and the preview
--      counts it.
--   5. Showing a question to more of the team, or storing it in clear, needs
--      settings.organization, the permission that reads it now and a recent
--      authenticator code, and leaves one audit line with no answer. The
--      onboarding design permission alone does neither, even with the
--      Sensitive level. Raising the level and encrypting stay with the
--      designers.
--   6. No plain value reaches a question stored encrypted by any path, and
--      the new helpers stay private.
--
-- Seed: organization ...000, admin ...001 (settings.organization, every
-- level), staff ...003 (every level, trimmed below), the design account
-- ...097 (onboarding.design only), players ...011 and ...012.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(46);

create temp table run (label text primary key, id uuid, bytes bytea);
grant all on run to authenticated;

create function pg_temp.id(p_label text) returns uuid language sql as $$
  select id from run where label = p_label;
$$;
create function pg_temp.sys(p_key text) returns uuid language sql security definer as $$
  select id from public.profile_fields
   where org_id = '5eed0000-0000-4000-8000-000000000000' and system_key = p_key;
$$;
create function pg_temp.label(p_field uuid) returns jsonb language sql security definer as $$
  select label from public.profile_fields where id = p_field;
$$;
create function pg_temp.section() returns uuid language sql security definer as $$
  select id from public.profile_sections where org_id = '5eed0000-0000-4000-8000-000000000000' and key = 'support';
$$;
-- How her answer to a field is stored: 'encrypted', 'clear' or null.
create function pg_temp.stored(p_profile uuid, p_field uuid) returns text language sql security definer as $$
  select case when value is null and value_encrypted is not null then 'encrypted'
              when value is not null and value_encrypted is null then 'clear' end
    from public.custom_answers where profile_id = p_profile and question_id = p_field;
$$;
-- Answers of a question stored encrypted that are in clear, across the table.
create function pg_temp.clear_encrypted_answers() returns integer language sql security definer as $$
  select count(*)::integer from public.custom_answers a
    join public.profile_fields f on f.id = a.question_id
   where f.stored_encrypted and a.value is not null;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- 1. After the migration ---------------------------------------------------------------------------------------

select is(
  (select count(*)::integer from public.profile_fields where privacy = 'sensitive' and not stored_encrypted),
  0, 'every Sensitive question is stored encrypted');
select is(
  (select count(*)::integer from public.profile_fields where privacy <> 'sensitive' and stored_encrypted),
  0, 'every other question is stored in clear, as before');
select ok(
  (select count(*) from public.custom_answers a join public.profile_fields f on f.id = a.question_id
    where f.privacy = 'sensitive') > 0,
  'the seed holds Sensitive answers to check');
select is(pg_temp.clear_encrypted_answers(), 0, 'no answer of an encrypted question is in clear');
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.sys('phone')), 'encrypted',
  'her phone is stored encrypted');
select throws_ok(
  $$ update public.profile_fields set stored_encrypted = false where id = pg_temp.sys('phone') $$,
  '23514', null::text, 'a Sensitive question can never be stored in clear');
with made as (
  insert into public.profile_fields (org_id, section_id, kind, question_type, label, privacy)
  values ('5eed0000-0000-4000-8000-000000000000', pg_temp.section(), 'custom', 'short_text',
          '{"ca": "Creat per una altra via"}', 'sensitive')
  returning id)
insert into run select 'other path', id, null from made;
select ok((select stored_encrypted from public.profile_fields where id = pg_temp.id('other path')),
  'a Sensitive question created by another path is stored encrypted');

-- 2. Nobody reads more or less ---------------------------------------------------------------------------------

delete from public.team_member_permissions
 where profile_id = '5eed0000-0000-4000-8000-000000000003'
   and permission_code in ('participants.view_personal', 'participants.view_sensitive');

set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000003", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select count(*)::integer from public.participant_custom_answers('5eed0000-0000-4000-8000-000000000011')
    where question_id = pg_temp.sys('phone')),
  0, 'a reader with the Normal level only does not read her phone');
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select count(*)::integer from public.participant_custom_answers('5eed0000-0000-4000-8000-000000000011')
    where question_id = pg_temp.sys('phone')),
  1, 'a reader with the Sensitive level still reads it');

-- 3. A Normal question stored encrypted ------------------------------------------------------------------------

insert into run select 'secret', public.save_profile_field(
  null, pg_temp.section(), 'short_text', '{"ca": "Nom de la mare"}'::jsonb, null, 'normal',
  false, '[]'::jsonb, '{}'::jsonb, true), null;
insert into run select 'plain', public.save_profile_field(
  null, pg_temp.section(), 'short_text', '{"ca": "Equip preferit"}'::jsonb, null, 'normal'), null;
select throws_ok(
  $$ select public.save_profile_field(null, pg_temp.section(), 'short_text', '{"ca": "Salut"}'::jsonb, null,
       'sensitive', false, '[]'::jsonb, '{}'::jsonb, false) $$,
  '23514', 'a sensitive question is stored encrypted', 'a Sensitive question asked in clear is refused');
select is(
  (select concat_ws('/', privacy, stored_encrypted::text) from public.profile_fields where id = pg_temp.id('secret')),
  'normal/true', 'a Normal question is stored encrypted when asked');
select is(
  (select stored_encrypted from public.profile_fields where id = pg_temp.id('plain')),
  false, 'and a new one is stored in clear by default');

reset role;
select private.write_custom_answer('5eed0000-0000-4000-8000-000000000011',
  (select f from public.profile_fields f where f.id = pg_temp.id('secret')), '"Zuhura"', 'staff',
  '5eed0000-0000-4000-8000-000000000001');
select private.write_custom_answer('5eed0000-0000-4000-8000-000000000011',
  (select f from public.profile_fields f where f.id = pg_temp.id('plain')), '"Barça"', 'staff',
  '5eed0000-0000-4000-8000-000000000001');
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.id('secret')), 'encrypted',
  'her answer is only in value_encrypted');
select ok(
  not (select normal_document @@ to_tsquery('simple', 'zuhura') from public.participant_search_documents
        where profile_id = '5eed0000-0000-4000-8000-000000000011'),
  'search never indexes it');
select ok(
  (select normal_document @@ to_tsquery('simple', 'barça') from public.participant_search_documents
    where profile_id = '5eed0000-0000-4000-8000-000000000011'),
  'while a Normal answer in clear is indexed as before');
select throws_ok(
  $$ update public.custom_answers set value = '"Zuhura"', value_encrypted = null
      where profile_id = '5eed0000-0000-4000-8000-000000000011' and question_id = pg_temp.id('secret') $$,
  '23514', 'this question is stored encrypted', 'no path stores it in clear');

set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000003", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select value from public.participant_custom_answers('5eed0000-0000-4000-8000-000000000011')
    where question_id = pg_temp.id('secret')),
  '"Zuhura"'::jsonb, 'a reader with the Normal level reads it in clear through the server');

-- Her name stored encrypted: shown to whoever reads its level, never copied in clear.
reset role;
insert into run select 'her name', null, convert_to(first_name, 'UTF8')
  from public.profiles where id = '5eed0000-0000-4000-8000-000000000011';
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select lives_ok(
  $$ select public.save_profile_field(pg_temp.sys('first_name'), null, 'short_text',
       pg_temp.label(pg_temp.sys('first_name')), null, 'normal', true, '[]'::jsonb, '{}'::jsonb, true) $$,
  'her first name is stored encrypted at the Normal level');
reset role;
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.sys('first_name')), 'encrypted',
  'her first name is only in value_encrypted');
select isnt((select first_name from public.profiles where id = '5eed0000-0000-4000-8000-000000000011'),
  (select convert_from(bytes, 'UTF8') from run where label = 'her name'),
  'and the profile keeps no copy of it in clear');
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000003", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select first_name from public.list_participants() where id = '5eed0000-0000-4000-8000-000000000011'),
  (select convert_from(bytes, 'UTF8') from run where label = 'her name'),
  'the participant list still shows her name to a reader with the Normal level');

-- The staff record's audit line holds no value of an encrypted answer.
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select lives_ok(
  $$ select public.update_participant_profile('5eed0000-0000-4000-8000-000000000011',
       jsonb_build_object('answers', jsonb_build_object(pg_temp.id('secret')::text, 'Amina'))) $$,
  'staff change the encrypted answer');
reset role;
select is(
  (select changes -> pg_temp.id('secret')::text from public.audit_log
    where action = 'profile.update' and target_id = '5eed0000-0000-4000-8000-000000000011'
    order by created_at desc limit 1),
  '{"changed": true}'::jsonb, 'the audit line says it changed and holds no value');
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.id('secret')), 'encrypted',
  'the new answer is stored encrypted too');

-- 4. The level alone never converts ----------------------------------------------------------------------------

update run set bytes = (select value_encrypted from public.custom_answers
                         where profile_id = '5eed0000-0000-4000-8000-000000000011' and question_id = pg_temp.id('secret'))
 where label = 'secret';
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000097", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select concat_ws('/', p ->> 'to_encrypt', p ->> 'to_decrypt', p ->> 'encrypted_to')
     from public.preview_field_change(pg_temp.id('secret'), 'short_text', 'personal') p),
  '0/0/true', 'the preview of a new level alone converts nothing');
select lives_ok(
  $$ select public.save_profile_field(pg_temp.id('secret'), null, 'short_text', pg_temp.label(pg_temp.id('secret')),
       null, 'personal') $$,
  'the design role raises the level');
reset role;
select ok(
  (select value_encrypted = (select bytes from run where label = 'secret') from public.custom_answers
    where profile_id = '5eed0000-0000-4000-8000-000000000011' and question_id = pg_temp.id('secret')),
  'the stored answer is left exactly as it was');

set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000097", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select concat_ws('/', p ->> 'to_encrypt', p ->> 'to_decrypt')
     from public.preview_field_change(pg_temp.id('plain'), 'short_text', 'normal', null, null, true) p),
  '1/0', 'the preview counts the answers that encrypting converts');
select lives_ok(
  $$ select public.save_profile_field(pg_temp.id('plain'), null, 'short_text', pg_temp.label(pg_temp.id('plain')),
       null, 'normal', false, '[]'::jsonb, '{}'::jsonb, true) $$,
  'the design role switches the storage on');
reset role;
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.id('plain')), 'encrypted',
  'her answer is converted in the same save');
select ok(
  not (select normal_document @@ to_tsquery('simple', 'barça') from public.participant_search_documents
        where profile_id = '5eed0000-0000-4000-8000-000000000011'),
  'and leaves the search index');

-- 5. Lowering the protection is an administrator's step ----------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000097", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select public.save_profile_field(pg_temp.sys('phone'), null, 'phone', pg_temp.label(pg_temp.sys('phone')),
       null, 'personal') $$,
  '42501', null::text, 'the design role cannot show her phone to more of the team');
select throws_ok(
  $$ select public.save_profile_field(pg_temp.id('plain'), null, 'short_text', pg_temp.label(pg_temp.id('plain')),
       null, 'normal', false, '[]'::jsonb, '{}'::jsonb, false) $$,
  '42501', null::text, 'nor store an answer in clear');

reset role;
insert into public.team_member_permissions (org_id, profile_id, permission_code)
values ('5eed0000-0000-4000-8000-000000000000', '5eed0000-0000-4000-8000-000000000097', 'participants.view_sensitive');
set local role authenticated;
select throws_ok(
  $$ select public.save_profile_field(pg_temp.sys('phone'), null, 'phone', pg_temp.label(pg_temp.sys('phone')),
       null, 'personal') $$,
  '42501', null::text, 'not even when she reads the Sensitive level herself');

reset role;
select is(
  (select concat_ws('/', privacy, stored_encrypted::text) from public.profile_fields where id = pg_temp.sys('phone')),
  'sensitive/true', 'her phone stays as it was');

-- An administrator whose code is old is asked for it again.
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 1000000000}]}';
select throws_ok(
  $$ select public.save_profile_field(pg_temp.sys('phone'), null, 'phone', pg_temp.label(pg_temp.sys('phone')),
       null, 'personal') $$,
  '42501', 'step_up_required', 'an administrator needs a recent authenticator code');

-- An administrator who does not read the question cannot show it to others.
reset role;
delete from public.team_member_permissions
 where profile_id = '5eed0000-0000-4000-8000-000000000001' and permission_code = 'participants.view_sensitive';
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select public.save_profile_field(pg_temp.sys('phone'), null, 'phone', pg_temp.label(pg_temp.sys('phone')),
       null, 'personal') $$,
  '42501', null::text, 'an administrator needs the permission that reads it now');
reset role;
insert into public.team_member_permissions (org_id, profile_id, permission_code)
values ('5eed0000-0000-4000-8000-000000000000', '5eed0000-0000-4000-8000-000000000001', 'participants.view_sensitive');

set local role authenticated;
select lives_ok(
  $$ select public.save_profile_field(pg_temp.sys('phone'), null, 'phone', pg_temp.label(pg_temp.sys('phone')),
       null, 'personal') $$,
  'an administrator with a recent code shows her phone at the Personal level');
reset role;
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.sys('phone')), 'encrypted',
  'the phone stays encrypted at the lower level');
select is(
  (select changes from public.audit_log
    where action = 'intake.field_protection_lowered' and target_id = pg_temp.sys('phone')),
  '{"privacy_from": "sensitive", "privacy_to": "personal", "encrypted_from": true, "encrypted_to": true}'::jsonb,
  'one audit line names the levels and the storage, and no answer');

set local role authenticated;
select lives_ok(
  $$ select public.save_profile_field(pg_temp.id('plain'), null, 'short_text', pg_temp.label(pg_temp.id('plain')),
       null, 'normal', false, '[]'::jsonb, '{}'::jsonb, false) $$,
  'an administrator with a recent code stores an answer in clear');
reset role;
select is(pg_temp.stored('5eed0000-0000-4000-8000-000000000011', pg_temp.id('plain')), 'clear',
  'her answer is converted in the same save');
select is(
  (select changes ->> 'encrypted_to' from public.audit_log
    where action = 'intake.field_protection_lowered' and target_id = pg_temp.id('plain')),
  'false', 'and it is in the audit list');

-- 6. Nothing in clear, and the helpers stay private -----------------------------------------------------------

select is(pg_temp.clear_encrypted_answers(), 0, 'after every path, no answer of an encrypted question is in clear');
select is(
  (select count(*)::integer from unnest(array[
     'private.require_field_protection_lowering(public.profile_fields)',
     'private.privacy_rank(text)',
     'private.guard_encrypted_answer()',
     'private.new_field_storage()',
     'private.write_profile_field(uuid, uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, uuid, boolean)'])
     as fn(signature)
    where has_function_privilege('authenticated', fn.signature, 'execute')),
  0, 'the helpers are private');
select ok(
  not has_function_privilege('anon', 'public.save_profile_field(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.save_profile_field(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, boolean)', 'execute'),
  'saving a question is for signed-in callers, who must be builders');

select * from finish();
rollback;
