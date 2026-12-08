-- The audit log carries names and labels a person understands (RAPP-1003).

begin;
select plan(19);

select has_function(
  'public',
  'get_audit_log_actors',
  array[]::text[],
  'one function lists the people who appear in the audit log'
);
select is(
  has_function_privilege('anon', 'public.get_audit_log_actors()', 'EXECUTE'),
  false,
  'DENIAL: anonymous callers cannot list audit actors'
);

insert into public.organizations (id, name, slug) values
  ('10030000-0000-4000-8000-000000000001', 'RAPP-1003 Audit', 'rapp-1003-audit'),
  ('10030000-0000-4000-8000-000000000002', 'RAPP-1003 Other', 'rapp-1003-other');

insert into auth.users (id, email) values
  ('10030000-0000-4000-8100-000000000001', 'rapp1003.admin@example.test'),
  ('10030000-0000-4000-8100-000000000002', 'rapp1003.staff@example.test'),
  ('10030000-0000-4000-8100-000000000003', 'rapp1003.player@example.test'),
  ('10030000-0000-4000-8100-000000000004', 'rapp1003.gone@example.test'),
  ('10030000-0000-4000-8100-000000000005', 'rapp1003.other.admin@example.test');

insert into public.profiles (
  id, org_id, role, first_name, last_name, preferred_language, is_active, created_at
) values
  ('10030000-0000-4000-8100-000000000001', '10030000-0000-4000-8000-000000000001', 'admin', 'Núria', 'Auditora', 'ca', true, '2026-12-01T08:00:00Z'),
  ('10030000-0000-4000-8100-000000000002', '10030000-0000-4000-8000-000000000001', 'staff', 'Pau', 'Tècnic', 'ca', true, '2026-12-01T08:00:00Z'),
  ('10030000-0000-4000-8100-000000000003', '10030000-0000-4000-8000-000000000001', 'player', 'Amina', 'Torelló', 'ca', true, '2026-12-01T08:00:00Z'),
  ('10030000-0000-4000-8100-000000000004', '10030000-0000-4000-8000-000000000001', 'player', 'Lena', 'Esborrada', 'ca', true, '2026-12-01T08:00:00Z'),
  ('10030000-0000-4000-8100-000000000005', '10030000-0000-4000-8000-000000000002', 'admin', 'Other', 'Admin', 'ca', true, '2026-12-01T08:00:00Z');

-- An anonymised person: her names are blanked and her record is kept.
update public.profiles
   set first_name = '', last_name = '', anonymized_at = '2026-12-02T08:00:00Z', is_active = false
 where id = '10030000-0000-4000-8100-000000000004';

insert into public.audit_log (id, org_id, actor_id, action, target_type, target_id, changes, created_at) values
  -- The admin opened the player's record.
  ('10030000-0000-4000-8200-000000000001', '10030000-0000-4000-8000-000000000001',
   '10030000-0000-4000-8100-000000000001', 'profile.view_sensitive', 'profile',
   '10030000-0000-4000-8100-000000000003', null, '2026-12-08T10:00:00Z'),
  -- The admin changed a staff member's account.
  ('10030000-0000-4000-8200-000000000002', '10030000-0000-4000-8000-000000000001',
   '10030000-0000-4000-8100-000000000001', 'team.test_account_update', 'profile',
   '10030000-0000-4000-8100-000000000002', '{"is_test_account":{"old":true,"new":false}}', '2026-12-08T10:01:00Z'),
  -- The admin acted on the person who is now anonymised.
  ('10030000-0000-4000-8200-000000000003', '10030000-0000-4000-8000-000000000001',
   '10030000-0000-4000-8100-000000000001', 'profile.view', 'profile',
   '10030000-0000-4000-8100-000000000004', '{}', '2026-12-08T10:02:00Z'),
  -- The anonymised person acted herself before she left.
  ('10030000-0000-4000-8200-000000000004', '10030000-0000-4000-8000-000000000001',
   '10030000-0000-4000-8100-000000000004', 'survey_response_completed', 'survey',
   gen_random_uuid(), null, '2026-12-08T10:03:00Z'),
  -- Another organization's row.
  ('10030000-0000-4000-8200-000000000006', '10030000-0000-4000-8000-000000000002',
   '10030000-0000-4000-8100-000000000005', 'profile.view', 'profile',
   '10030000-0000-4000-8100-000000000005', null, '2026-12-08T10:05:00Z');

-- A profile.update row keyed by one of the organization's profile field ids.
insert into public.audit_log (id, org_id, actor_id, action, target_type, target_id, changes, created_at)
select '10030000-0000-4000-8200-000000000005', '10030000-0000-4000-8000-000000000001',
       '10030000-0000-4000-8100-000000000001', 'profile.update', 'profile',
       '10030000-0000-4000-8100-000000000003',
       jsonb_build_object(field.id::text, jsonb_build_object('old', 'Granollers', 'new', 'Mataró')),
       '2026-12-08T10:04:00Z'
  from public.profile_fields field
 where field.org_id = '10030000-0000-4000-8000-000000000001' and field.system_key = 'city';

create temporary table rapp1003_field (id uuid, label jsonb) on commit drop;
insert into rapp1003_field
select id, label from public.profile_fields
 where org_id = '10030000-0000-4000-8000-000000000001' and system_key = 'city';
grant select on rapp1003_field to authenticated;
select is(
  (select count(*)::integer from rapp1003_field),
  1,
  'the organization has the profile field the update row is keyed by'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"10030000-0000-4000-8100-000000000001","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

create temporary table rapp1003_rows (row_id uuid, data jsonb) on commit drop;
insert into rapp1003_rows
select (item ->> 'id')::uuid, item
  from jsonb_array_elements(public.get_audit_log_page(null, null, null, null, null, null, null, null, 50) -> 'rows') item;

select is(
  (select data ->> 'target_name' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000001'),
  private.display_name('10030000-0000-4000-8100-000000000003'),
  'a row about a player carries her name at the level the reader may read'
);
select ok(
  (select data ->> 'target_name' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000001') is not null,
  'the player target name is never empty for a reader with audit access'
);
select is(
  (select (data ->> 'target_is_participant')::boolean from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000001'),
  true,
  'a row about a player says the target is a participant'
);
select is(
  (select (data ->> 'target_is_participant')::boolean from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000002'),
  false,
  'a row about a staff member says the target is no participant'
);
select is(
  (select data ->> 'target_name' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000002'),
  'Pau Tècnic',
  'a row about a staff member carries the staff member''s name'
);
select is(
  (select data ->> 'actor_name' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000001'),
  'Núria Auditora',
  'the actor name is the staff member''s name'
);
select is(
  (select data -> 'target_name' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000003'),
  'null'::jsonb,
  'an anonymised target has no name'
);
select is(
  (select (data ->> 'target_missing')::boolean from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000003'),
  true,
  'an anonymised target is reported as missing'
);
select is(
  (select data ->> 'actor_name' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000004'),
  '',
  'a row whose actor was anonymised stays in the record with an empty actor name'
);
select is(
  (select data -> 'field_labels' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000005'),
  (select jsonb_build_object(id::text, label) from rapp1003_field),
  'a profile.update row carries the label of the field it changed'
);
select is(
  (select data -> 'field_labels' from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000003'),
  '{}'::jsonb,
  'a row with empty changes carries no field labels'
);
select is(
  (select count(*)::integer from rapp1003_rows where row_id = '10030000-0000-4000-8200-000000000006'),
  0,
  'another organization''s rows never appear in the page'
);
select is(
  (select array_agg(id order by id) from public.get_audit_log_actors()),
  array['10030000-0000-4000-8100-000000000001', '10030000-0000-4000-8100-000000000004']::uuid[],
  'the actor list holds exactly the people who acted in this organization'
);
select is(
  (select name from public.get_audit_log_actors() where id = '10030000-0000-4000-8100-000000000004'),
  '',
  'an anonymised actor is listed with an empty name'
);

set local request.jwt.claims = '{"sub":"10030000-0000-4000-8100-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select throws_ok(
  $$ select * from public.get_audit_log_actors() $$,
  '42501',
  'audit viewer requires admin access',
  'DENIAL: staff without audit access cannot list audit actors'
);
select throws_ok(
  $$ select public.get_audit_log_page(null, null, null, null, null, null, null, null, 50) $$,
  '42501',
  'audit viewer requires admin access',
  'DENIAL: staff without audit access cannot read the audit page'
);

reset role;
select * from finish();
rollback;
