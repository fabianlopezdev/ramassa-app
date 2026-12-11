-- The onboarding import accepts a new organisation and still refuses an edited
-- one (RAPP-1053).
-- Run with: bunx supabase test db
--
-- What these assertions defend:
--   1. An organisation created as the production runbook creates it (name,
--      slug, colour) has no blockers: the authorization draft and the form
--      blocks its triggers add are recognised as untouched defaults, and an
--      admin imports a setup exported from another organisation.
--   2. The import's safety stays: one changed word in the authorization, one
--      changed word in a block (even with the legal form sync switched off, so
--      only the block check can see it), a moved block or a deleted block make
--      the organisation refuse the import.
--   3. The reference organisation the check builds leaves nothing behind.
--
-- Seed: admin ...001 of organization ...000 (exports the setup).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

create temp table run (label text primary key, doc jsonb) on commit drop;
grant all on run to authenticated;

-- A new organisation, made the way the production runbook makes it.
create function pg_temp.new_org(p_id uuid, p_slug text) returns uuid language sql as $$
  insert into public.organizations (name, slug, primary_color, id) values ('AE Prova 1053', p_slug, '#001F60', p_id)
  returning id;
$$;

-- The setup to import, exported by the seed admin.
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
insert into run (label, doc) values ('setup', public.export_onboarding_setup('rapp1053'));
reset role;

insert into run (label, doc)
select 'orgs_before', to_jsonb(count(*)) from public.organizations;

-- 1. A new organisation ------------------------------------------------------------------------------

select pg_temp.new_org('5eed0000-0000-4000-8000-000000105300', 'prova-1053-a');

select ok(
  (select count(*) > 0 from public.authorization_versions where org_id = '5eed0000-0000-4000-8000-000000105300')
  and (select count(*) > 0 from public.form_blocks where org_id = '5eed0000-0000-4000-8000-000000105300'),
  'a new organisation gets its authorization draft and form blocks from the triggers'
);
select is(
  private.onboarding_setup_blockers('5eed0000-0000-4000-8000-000000105300'),
  array[]::text[],
  'those trigger rows are untouched defaults: nothing blocks the import'
);
select is(
  private.onboarding_setup_blockers('5eed0000-0000-4000-8000-000000105300'),
  array[]::text[],
  'and the answer is the same when asked again'
);
select is(
  (select count(*) from public.organizations)::integer,
  (select (doc #>> '{}')::integer + 1 from run where label = 'orgs_before'),
  'the reference organisation the check builds is rolled back'
);
select is(
  (select count(*) from public.organizations where slug like 'onboarding-setup-reference-%')::integer, 0,
  'and no row of it is left'
);

-- Its admin previews and imports the setup.
insert into auth.users (id, email) values ('5eed0000-0000-4000-8000-000000105301', 'admin-1053@example.test');
insert into public.profiles (id, org_id, role, first_name, last_name)
values ('5eed0000-0000-4000-8000-000000105301', '5eed0000-0000-4000-8000-000000105300', 'admin', 'Admin', 'Nova')
on conflict (id) do update set org_id = excluded.org_id, role = excluded.role;
insert into public.team_member_permissions (org_id, profile_id, permission_code)
values ('5eed0000-0000-4000-8000-000000105300', '5eed0000-0000-4000-8000-000000105301', 'settings.organization')
on conflict do nothing;

set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000105301", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select ok(
  (select (p ->> 'can_import')::boolean and p -> 'blockers' = '[]'::jsonb and p ->> 'problem' is null
     from public.preview_onboarding_setup_import((select doc from run where label = 'setup')) p),
  'the preview says the new organisation can import'
);
select lives_ok(
  $$ select public.import_onboarding_setup((select doc from run where label = 'setup')) $$,
  'the admin of the new organisation imports the setup'
);
select ok(
  (select p -> 'blockers' ? 'questions' from public.preview_onboarding_setup_import((select doc from run where label = 'setup')) p),
  'and a second import is refused'
);
reset role;
select is(
  (select count(*) from public.profile_fields
    where org_id = '5eed0000-0000-4000-8000-000000105300' and kind = 'custom'
      and not coalesce(system_key = any (private.authorization_field_keys()), false))::integer,
  (select count(*) from run, jsonb_array_elements(doc -> 'fields') f where label = 'setup' and f ->> 'kind' = 'custom')::integer,
  'every Ramassà question of the file arrives'
);

-- 2. An edited organisation is refused ---------------------------------------------------------------------

-- One word of the authorization draft.
select pg_temp.new_org('5eed0000-0000-4000-8000-000000105310', 'prova-1053-b');
update public.authorization_versions
   set content = jsonb_set(content, '{title,ca}', '"Autorització editada"')
 where org_id = '5eed0000-0000-4000-8000-000000105310' and published_at is null;
select is(
  private.onboarding_setup_blockers('5eed0000-0000-4000-8000-000000105310'),
  array['authorization']::text[],
  'a changed word in the authorization blocks the import'
);

-- One word of a block, with the legal form sync off so the authorization
-- draft does not follow: only the block comparison can see it.
select pg_temp.new_org('5eed0000-0000-4000-8000-000000105320', 'prova-1053-c');
select set_config('ramassa.app_terms_form_sync', 'on', true);
update public.form_blocks
   set body = jsonb_set(body, '{ca}', '"Signo i accepto."')
 where org_id = '5eed0000-0000-4000-8000-000000105320' and kind = 'signature'
   and settings ->> 'system' = 'authorization_signature';
select set_config('ramassa.app_terms_form_sync', '', true);
select is(
  private.onboarding_setup_blockers('5eed0000-0000-4000-8000-000000105320'),
  array['signature_blocks']::text[],
  'a changed word in a block blocks the import, even when nothing else followed it'
);

-- A block moved inside its screen.
select pg_temp.new_org('5eed0000-0000-4000-8000-000000105330', 'prova-1053-d');
select set_config('ramassa.app_terms_form_sync', 'on', true);
update public.form_blocks set sort_order = sort_order + 1
 where org_id = '5eed0000-0000-4000-8000-000000105330' and kind = 'text';
select set_config('ramassa.app_terms_form_sync', '', true);
select ok(
  private.onboarding_setup_blockers('5eed0000-0000-4000-8000-000000105330') @> array['signature_blocks'],
  'a moved block blocks the import'
);

-- A block removed.
select pg_temp.new_org('5eed0000-0000-4000-8000-000000105340', 'prova-1053-e');
select set_config('ramassa.app_terms_form_sync', 'on', true);
delete from public.form_blocks where org_id = '5eed0000-0000-4000-8000-000000105340' and kind = 'points';
select set_config('ramassa.app_terms_form_sync', '', true);
select ok(
  private.onboarding_setup_blockers('5eed0000-0000-4000-8000-000000105340') @> array['signature_blocks'],
  'a removed block blocks the import'
);

select * from finish();
rollback;
