-- The onboarding import accepts a new organisation (RAPP-1053).
--
-- WHY
--
-- `import_onboarding_setup` (RAPP-621) runs once per organisation and refuses
-- one that already holds onboarding settings, so a design that staff built is
-- never overwritten by accident. Since the legal texts became forms
-- (20261104150000, 20261104160000), creating an organisation row makes its
-- triggers add a season authorization draft and four form blocks (the app
-- terms text, points and signature, the authorization signature). The check
-- counted those as staff work, so every new organisation was refused with
-- "NOT_EMPTY (authorization, signature_blocks)", production included.
--
-- THE RULE
--
-- An organisation's authorization versions and form blocks count as untouched
-- when they are exactly the rows the triggers give a brand new organisation
-- today. To know those rows, the check creates a reference organisation inside
-- a subtransaction, reads its rows and rolls it back, so nothing of it stays.
-- Both sides are compared as a whole set with ids replaced by what they name
-- (the system form and the system screen a block sits on), so one changed
-- word, one moved or added block, a published or season-bound authorization or
-- any block on a staff form makes the sets differ and the import is refused.
-- An organisation seeded by older triggers also differs and stays refused,
-- which is the safe side. Every other blocker is unchanged.
--
-- WHAT ELSE
--
-- With the check passing, two more faults showed behind it, both fixed in
-- part 4 inside `private.apply_onboarding_setup`: writing an app field's
-- condition again when the file holds the same one, which a guard refused on
-- an app follow-up screen, and a new organisation's own export (only the
-- default authorization draft) that would have imported again and again.
--
-- Docs: https://www.postgresql.org/docs/current/plpgsql-control-structures.html#PLPGSQL-ERROR-TRAPPING
-- (a block with an EXCEPTION clause is a subtransaction: everything it did is
-- rolled back when the error is caught, while PL/pgSQL variables keep their
-- values) and https://www.postgresql.org/docs/current/xfunc-volatility.html
-- (a function that writes, even in a subtransaction, must be VOLATILE).

-- 1. The rows the triggers own, in a form two organisations can compare -----------------------------------

create or replace function private.onboarding_setup_seeded_rows(p_org_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  -- Ids differ per organisation, so each row is described by what it is:
  -- the authorization by its state and text, a block by its system form, its
  -- system screen and its content. A block on a staff form keeps that form's
  -- id, which a fresh organisation never has, so it never matches.
  select jsonb_build_object(
    'authorization', coalesce((
      select jsonb_agg(row_value order by row_value::text)
        from (select jsonb_build_object(
                       'has_season', v.season_id is not null,
                       'version_number', v.version_number,
                       'is_published', v.published_at is not null,
                       'is_correction', v.is_correction,
                       'legacy_compatible', v.legacy_compatible,
                       'content', v.content) as row_value
                from public.authorization_versions v
               where v.org_id = p_org_id) authorization_rows), '[]'::jsonb),
    'blocks', coalesce((
      select jsonb_agg(row_value order by row_value::text)
        from (select jsonb_build_object(
                       'surface', b.surface,
                       'form', case when b.custom_form_id is null then null
                                    else coalesce(f.system_key, b.custom_form_id::text) end,
                       'screen', case when s.id is null then to_jsonb(b.screen_key)
                                      else jsonb_build_object('system_screen', s.system_screen,
                                                              'sort_order', s.sort_order,
                                                              'is_archived', s.is_archived) end,
                       'kind', b.kind, 'body', b.body, 'title', b.title, 'points', b.points,
                       'sort_order', b.sort_order, 'settings', b.settings) as row_value
                from public.form_blocks b
                left join public.custom_forms f on f.id = b.custom_form_id
                left join public.custom_form_screens s on s.id::text = b.screen_key and s.form_id = b.custom_form_id
               where b.org_id = p_org_id) block_rows), '[]'::jsonb));
$$;

revoke all on function private.onboarding_setup_seeded_rows(uuid) from public, anon, authenticated;

-- 2. What the triggers give a brand new organisation today ------------------------------------------------

create or replace function private.onboarding_setup_fresh_rows(p_like_org_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  reference_org uuid := gen_random_uuid();
  fresh jsonb;
begin
  -- The reference copies the languages of the organisation it is compared
  -- with, in case a seed ever depends on them. It is created and read inside
  -- this block, and the error below rolls it back with every row its
  -- triggers made; the variable keeps what was read.
  begin
    insert into public.organizations (id, name, slug, default_language, available_languages,
                                      locked_default_language)
    select reference_org, 'onboarding setup reference', 'onboarding-setup-reference-' || replace(reference_org::text, '-', ''),
           o.default_language, o.available_languages, o.locked_default_language
      from public.organizations o where o.id = p_like_org_id;
    if not found then
      insert into public.organizations (id, name, slug)
      values (reference_org, 'onboarding setup reference', 'onboarding-setup-reference-' || replace(reference_org::text, '-', ''));
    end if;
    fresh := private.onboarding_setup_seeded_rows(reference_org);
    raise exception using errcode = 'RA053', message = 'reference only';
  exception
    when sqlstate 'RA053' then null;
  end;
  return fresh;
end;
$$;

revoke all on function private.onboarding_setup_fresh_rows(uuid) from public, anon, authenticated;

-- 3. The blockers: the trigger rows no longer count as staff work ----------------------------------------
--
-- The same list and order as 20261026210000, with blockers 11 and 12 asking
-- whether the rows differ from a fresh organisation's. It becomes PL/pgSQL and
-- VOLATILE because the reference organisation is written and rolled back.
-- Its only callers are the preview and the import, both VOLATILE.

create or replace function private.onboarding_setup_blockers(p_org_id uuid)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  seeded jsonb := private.onboarding_setup_seeded_rows(p_org_id);
  fresh jsonb;
begin
  -- An organisation without these rows is empty as before; the reference is
  -- only built when there is something to compare.
  if seeded -> 'authorization' <> '[]'::jsonb or seeded -> 'blocks' <> '[]'::jsonb then
    fresh := private.onboarding_setup_fresh_rows(p_org_id);
  end if;
  return (
    select coalesce(array_agg(blocker.code order by blocker.ordinal), array[]::text[])
      from (values
        (1, 'screens', exists (select 1 from public.intake_screens where org_id = p_org_id)),
        -- The authorization's own fields come with every organization (RAPP-698).
        (2, 'questions', exists (select 1 from public.profile_fields
                                  where org_id = p_org_id and kind = 'custom'
                                    and not coalesce(system_key = any (private.authorization_field_keys()), false))),
        -- Staff wording on an app question (RAPP-666: on its placements).
        (3, 'builtin_question_overrides', exists (
           select 1 from public.field_placements p
             join public.profile_fields f on f.id = p.field_id and f.kind = 'builtin'
            where p.org_id = p_org_id and (p.label_override is not null or p.help_override is not null))),
        (4, 'builtin_screens', exists (select 1 from public.intake_builtin_screens where org_id = p_org_id)),
        (5, 'flow_order', exists (select 1 from public.intake_flow_orders where org_id = p_org_id)),
        -- An app question made required or optional (RAPP-666: on its placements).
        (6, 'required_questions', exists (
           select 1 from unnest(private.wizard_intake_questions()) q(question)
            where (q.question = any (private.required_intake_questions(p_org_id)))
                  <> (q.question = any (private.default_required_intake_questions()
                                        || private.locked_required_intake_questions())))),
        (7, 'presets', exists (select 1 from public.intake_state_presets where org_id = p_org_id)),
        (8, 'document_step_explanation', exists (select 1 from public.organizations
                                                  where id = p_org_id and document_step_explanation is not null)),
        (9, 'app_terms', exists (select 1 from public.app_terms_versions v
                                  where v.org_id = p_org_id
                                    and (v.version_number is distinct from 1
                                         or v.content <> private.app_terms_version_one()))),
        (10, 'seasons', exists (select 1 from public.seasons where org_id = p_org_id and not is_test_fixture)),
        (11, 'authorization', seeded -> 'authorization' <> '[]'::jsonb
                              and seeded -> 'authorization' is distinct from fresh -> 'authorization'),
        (12, 'signature_blocks', seeded -> 'blocks' <> '[]'::jsonb
                                 and seeded -> 'blocks' is distinct from fresh -> 'blocks')
      ) as blocker(ordinal, code, present)
     where blocker.present);
end;
$$;

revoke all on function private.onboarding_setup_blockers(uuid) from public, anon, authenticated;

-- 4. The import sets a condition only where the file changes it ----------------------------------------
--
-- The body of `20261104130000_text_and_points_blocks.sql`, with one change in
-- the conditions step. A new organisation's app fields already carry the
-- app's conditions, and some sit on an app follow-up screen (RAPP-720), such
-- as "Detalls de la condició" after "Situació". Writing the same condition
-- again fired `guard_profile_field_condition`, which only accepts a condition
-- on the same screen as its question, so the import of any file failed there
-- once the emptiness check let it through. The update now skips a field whose
-- condition is already the file's, and a changed condition is still checked.
--
-- A second change keeps pending fix 33 (an empty export is never imported
-- again and again): a new organisation's export holds only the default
-- authorization draft, so a file whose one content is that draft is refused
-- as EMPTY, as a file with only the bundled app terms always was.

create or replace function private.apply_onboarding_setup(p_document jsonb, p_org_id uuid, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  season_map jsonb := '{}'::jsonb;
  screen_map jsonb := '{}'::jsonb;
  option_map jsonb := '{}'::jsonb;
  section_map jsonb := '{}'::jsonb;
  field_map jsonb := '{}'::jsonb;
  -- A file of an older version is read as version 3 (RAPP-656).
  document jsonb := private.onboarding_setup_as_version_3(p_document, p_org_id);
  new_field uuid;
  placed_screen text;
  item record;
  option_item record;
  new_id uuid;
  new_screen uuid;
  question_count integer := 0;
  option_ties boolean;
  steps text[];
  legal jsonb := private.onboarding_setup_legal_plan(p_document);
  flow_problem text;
  opening text[];
  -- An older file's follow-up fields, by system key (RAPP-720).
  older_own_fields text[] := array[]::text[];
  placed_key text;
begin
  -- A file with nothing to import is refused, or an empty export could be
  -- imported again and again (pending fix 33).
  -- RAPP-1053: a new organisation's own export holds the authorization draft
  -- its triggers made. That draft is the app's default, as the bundled app
  -- terms are, so such a file is empty too.
  if private.onboarding_setup_is_empty(p_document)
     or (private.onboarding_setup_is_empty(p_document - 'authorization')
         and jsonb_array_length(private.json_array_or_empty(p_document -> 'authorization' -> 'published')) = 0
         and exists (select 1
                       from jsonb_array_elements(private.onboarding_setup_fresh_rows(p_org_id) -> 'authorization') fresh
                      where not (fresh ->> 'is_published')::boolean
                        and fresh -> 'content' = p_document -> 'authorization' -> 'draft' -> 'content')) then
    raise invalid_parameter_value using message = 'ONBOARDING_SETUP/EMPTY: the file holds no onboarding setup to import';
  end if;

  -- Ids inside the file are unique per type, or references are ambiguous.
  if (select count(*) <> count(distinct s ->> 'id') from jsonb_array_elements(document -> 'screens') s)
     or (select count(*) <> count(distinct s ->> 'id') from jsonb_array_elements(document -> 'seasons') s)
     or (select count(*) <> count(distinct s ->> 'id') from jsonb_array_elements(document -> 'sections') s)
     or (select count(*) <> count(distinct f ->> 'id') from jsonb_array_elements(document -> 'fields') f)
     or (select count(*) <> count(distinct o ->> 'id')
           from jsonb_array_elements(document -> 'fields') f, jsonb_array_elements(f -> 'options') o)
  then
    raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: an id appears twice';
  end if;

  -- Seasons.
  for item in select value from jsonb_array_elements(p_document -> 'seasons') loop
    insert into public.seasons (org_id, name, starts_on, is_current)
    values (p_org_id, item.value ->> 'name', (item.value ->> 'starts_on')::date,
            coalesce((item.value ->> 'is_current')::boolean, false))
    returning id into new_id;
    season_map := season_map || jsonb_build_object(item.value ->> 'id', new_id);
  end loop;

  -- Ramassà screens. Fields reach them through placements, below.
  for item in select value, ordinality from jsonb_array_elements(document -> 'screens') with ordinality loop
    insert into public.intake_screens (
      org_id, title, intro, after_screen, sort_order, home_after_screen, home_sort_order, is_archived,
      is_hidden, created_at, updated_at)
    values (
      p_org_id, item.value -> 'title', private.json_value_or_null(item.value -> 'intro'),
      item.value ->> 'after_screen', (item.value ->> 'sort_order')::integer,
      coalesce(item.value ->> 'home_after_screen', item.value ->> 'after_screen'),
      coalesce((item.value ->> 'home_sort_order')::integer, (item.value ->> 'sort_order')::integer),
      coalesce((item.value ->> 'is_archived')::boolean, false),
      -- An older file has no hide flag: the screen shows (RAPP-711).
      coalesce((item.value ->> 'is_hidden')::boolean, false),
      now() + item.ordinality * interval '1 microsecond', now())
    returning id into new_screen;
    screen_map := screen_map || jsonb_build_object(item.value ->> 'id', new_screen);
  end loop;

  -- The profile layout (RAPP-649): built-in sections and fields by their key,
  -- the others new; then where each is asked; then conditions.
  for item in select value from jsonb_array_elements(document -> 'sections') loop
    new_id := null;
    if coalesce((item.value ->> 'is_builtin')::boolean, false) then
      update public.profile_sections
         set title = item.value -> 'title', sort_order = (item.value ->> 'sort_order')::integer, updated_at = now()
       where org_id = p_org_id and key = item.value ->> 'key' and is_builtin
      returning id into new_id;
    end if;
    if new_id is null then
      new_id := gen_random_uuid();
      insert into public.profile_sections (id, org_id, key, title, sort_order)
      values (new_id, p_org_id, 'custom_' || replace(new_id::text, '-', ''), item.value -> 'title',
              (item.value ->> 'sort_order')::integer);
    end if;
    section_map := section_map || jsonb_build_object(item.value ->> 'id', new_id);
  end loop;

  for item in select value, ordinality from jsonb_array_elements(document -> 'fields') with ordinality loop
    if section_map ->> (item.value ->> 'section_id') is null then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a question names a section that is not in the file';
    end if;
    if item.value ->> 'kind' = 'builtin' then
      update public.profile_fields
         set label = item.value -> 'label', help = private.json_value_or_null(item.value -> 'help'),
             section_id = (section_map ->> (item.value ->> 'section_id'))::uuid,
             sort_order = (item.value ->> 'sort_order')::integer, updated_at = now()
       where org_id = p_org_id and system_key = private.setup_system_key(item.value)
      returning id into new_field;
      if new_field is null then
        raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: an app question this app does not know';
      end if;
      -- Its options are the app's: a condition in the file finds them by key.
      for option_item in select value from jsonb_array_elements(item.value -> 'options') loop
        select o.id into new_id from public.custom_question_options o
         where o.question_id = new_field and o.key = option_item.value ->> 'key';
        if new_id is not null then
          option_map := option_map || jsonb_build_object(option_item.value ->> 'id', new_id);
        end if;
      end loop;
    else
      question_count := question_count + 1;
      insert into public.profile_fields (
        org_id, section_id, kind, question_type, label, help, privacy, default_required, settings,
        sort_order, created_by, is_archived, created_at, updated_at)
      values (
        p_org_id, (section_map ->> (item.value ->> 'section_id'))::uuid, 'custom', item.value ->> 'question_type',
        item.value -> 'label', private.json_value_or_null(item.value -> 'help'), item.value ->> 'privacy',
        coalesce((item.value ->> 'default_required')::boolean, false),
        coalesce(private.json_value_or_null(item.value -> 'settings'), '{}'::jsonb),
        (item.value ->> 'sort_order')::integer,
        p_actor, coalesce((item.value ->> 'is_archived')::boolean, false),
        now() + question_count * interval '1 microsecond', now())
      returning id into new_field;
      select count(*) <> count(distinct o ->> 'sort_order') into option_ties
        from jsonb_array_elements(item.value -> 'options') o;
      for option_item in select value, ordinality from jsonb_array_elements(item.value -> 'options') with ordinality loop
        insert into public.custom_question_options (org_id, question_id, label, sort_order, is_archived)
        values (p_org_id, new_field, option_item.value -> 'label',
                case when option_ties then option_item.ordinality::integer - 1
                     else (option_item.value ->> 'sort_order')::integer end,
                coalesce((option_item.value ->> 'is_archived')::boolean, false))
        returning id into new_id;
        option_map := option_map || jsonb_build_object(option_item.value ->> 'id', new_id);
      end loop;
    end if;
    field_map := field_map || jsonb_build_object(item.value ->> 'id', new_field);
  end loop;

  -- The built-in fields the file names are placed as the file says. A file
  -- converted from version 1 names none, so theirs stay as they are.
  -- The parts of a split field go with their first part, and the parts shown
  -- on a condition go first, so no condition is left without its field.
  delete from public.field_placements p
   using public.profile_fields f
   where f.id = p.field_id and f.org_id = p_org_id and f.kind = 'builtin'
     and p.surface <> 'custom_form'
     and f.show_when_field_id is not null
     and private.question_system_key(private.system_key_question(f.system_key))
         in (select private.question_system_key(private.system_key_question(private.setup_system_key(b)))
               from jsonb_array_elements(document -> 'fields') b where b ->> 'kind' = 'builtin');
  delete from public.field_placements p
   using public.profile_fields f
   where f.id = p.field_id and f.org_id = p_org_id and f.kind = 'builtin'
     and p.surface <> 'custom_form'
     and private.question_system_key(private.system_key_question(f.system_key))
         in (select private.question_system_key(private.system_key_question(private.setup_system_key(b)))
               from jsonb_array_elements(document -> 'fields') b where b ->> 'kind' = 'builtin');
  -- The follow-ups after the screens they follow, so a field's condition is
  -- placed before it (RAPP-720).
  for item in
    select value from jsonb_array_elements(document -> 'placements') with ordinality as p(value, place)
     order by private.is_app_follow_up(value ->> 'screen_key'), place
  loop
    if field_map ->> (item.value ->> 'field_id') is null then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a placement names a question that is not in the file';
    end if;
    placed_screen := private.json_value_or_null(item.value -> 'screen_key') #>> '{}';
    -- An older file asks a follow-up's own field beside its question, where
    -- nothing drew it: it lands on its follow-ups as they start (RAPP-720).
    select f.system_key into placed_key from public.profile_fields f
     where f.id = (field_map ->> (item.value ->> 'field_id'))::uuid;
    if item.value ->> 'surface' = 'onboarding' and not private.is_app_follow_up(placed_screen)
       and exists (select 1 from private.app_follow_up_own_fields() o where o.system_key = placed_key) then
      older_own_fields := array_append(older_own_fields, placed_key);
      continue;
    end if;
    if private.is_uuid_text(placed_screen) then
      placed_screen := screen_map ->> placed_screen;
      if placed_screen is null then
        raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a placement names a screen that is not in the file';
      end if;
    end if;
    insert into public.field_placements (
      org_id, field_id, surface, screen_key, sort_order, required, label_override, help_override)
    values (
      p_org_id, (field_map ->> (item.value ->> 'field_id'))::uuid, item.value ->> 'surface', placed_screen,
      (item.value ->> 'sort_order')::integer, coalesce((item.value ->> 'required')::boolean, false),
      private.json_value_or_null(item.value -> 'label_override'),
      private.json_value_or_null(item.value -> 'help_override'));
  end loop;
  -- The blocks (RAPP-690), each on its screen; an older file has none, and a
  -- file from before RAPP-770 holds signatures only.
  for item in select value from jsonb_array_elements(private.json_array_or_empty(p_document -> 'signature_blocks')) loop
    placed_screen := private.json_value_or_null(item.value -> 'screen_key') #>> '{}';
    if private.is_uuid_text(placed_screen) then
      placed_screen := screen_map ->> placed_screen;
      if placed_screen is null then
        raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a block names a screen that is not in the file';
      end if;
    end if;
    insert into public.form_blocks (org_id, surface, screen_key, kind, body, title, points, sort_order)
    values (p_org_id, item.value ->> 'surface', placed_screen,
            coalesce(item.value ->> 'kind', 'signature'),
            private.json_value_or_null(item.value -> 'body'),
            private.json_value_or_null(item.value -> 'title'),
            private.json_value_or_null(item.value -> 'points'),
            coalesce((item.value ->> 'sort_order')::integer, 0));
  end loop;
  -- Dades legals (RAPP-699); an older file has none. A system consent takes
  -- the file's wording by key; a staff consent is made by key, or takes the
  -- file's wording when the key exists.
  for item in select value from jsonb_array_elements(private.json_array_or_empty(p_document -> 'consents')) loop
    insert into public.consents (org_id, key, system_key, name, body, is_archived, created_by)
    values (p_org_id, item.value ->> 'key',
            case when item.value ->> 'key' = any (private.system_consent_keys()) then item.value ->> 'key' end,
            item.value -> 'name', item.value -> 'body', coalesce((item.value ->> 'is_archived')::boolean, false),
            case when item.value ->> 'key' = any (private.system_consent_keys()) then null else p_actor end)
    on conflict (org_id, key) do update
      set name = excluded.name, body = excluded.body, is_archived = excluded.is_archived, updated_at = now();
  end loop;
  for item in select value from jsonb_array_elements(private.json_array_or_empty(p_document -> 'consent_placements')) loop
    placed_screen := item.value ->> 'screen_key';
    if private.is_uuid_text(placed_screen) then
      placed_screen := screen_map ->> placed_screen;
      if placed_screen is null then
        raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a consent names a screen that is not in the file';
      end if;
    end if;
    select id into new_id from public.consents
     where org_id = p_org_id and key = item.value ->> 'consent_key' and not is_archived;
    if new_id is null then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a consent placement names a consent that is not in the file';
    end if;
    insert into public.consent_placements (org_id, consent_id, surface, screen_key, sort_order, required)
    values (p_org_id, new_id, 'onboarding', placed_screen, coalesce((item.value ->> 'sort_order')::integer, 0),
            coalesce((item.value ->> 'required')::boolean, false)
              and item.value ->> 'consent_key' <> 'image_rights')
    on conflict (consent_id, surface, custom_form_id) do nothing;
  end loop;
  -- A file from before the split places the first parts only.
  perform private.place_system_field_parts(p_org_id);
  perform private.seed_follow_up_fields(p_org_id, older_own_fields);

  for item in
    select value from jsonb_array_elements(document -> 'fields')
     where private.json_value_or_null(value -> 'show_when_field_id') is not null
  loop
    if field_map ->> (item.value ->> 'show_when_field_id') is null
       or option_map ->> (item.value ->> 'show_when_option_id') is null then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a condition names a question or option that is not in the file';
    end if;
    update public.profile_fields
       set show_when_field_id = (field_map ->> (item.value ->> 'show_when_field_id'))::uuid,
           show_when_option_id = (option_map ->> (item.value ->> 'show_when_option_id'))::uuid
     where id = (field_map ->> (item.value ->> 'id'))::uuid
       -- RAPP-1053: the same condition is left alone (see the header of part 4).
       and (show_when_field_id, show_when_option_id) is distinct from
           ((field_map ->> (item.value ->> 'show_when_field_id'))::uuid,
            (option_map ->> (item.value ->> 'show_when_option_id'))::uuid);
  end loop;

  -- The screens that depend on an answer (RAPP-715): the question and its
  -- answers of the file, as this organization's. An older file has none.
  for item in
    select value from jsonb_array_elements(document -> 'screens')
     where private.json_value_or_null(value -> 'show_when_field_id') is not null
  loop
    opening := array(
      select coalesce(option_map ->> v.value, case when v.value in ('yes', 'no', 'maybe') then v.value end)
        from jsonb_array_elements_text(
               case when jsonb_typeof(item.value -> 'show_when_values') = 'array'
                    then item.value -> 'show_when_values' else '[]'::jsonb end) with ordinality as v(value, n)
       order by v.n);
    if field_map ->> (item.value ->> 'show_when_field_id') is null
       or cardinality(opening) = 0 or array_position(opening, null) is not null then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a screen depends on a question or answer that is not in the file';
    end if;
    update public.intake_screens
       set show_when_field_id = (field_map ->> (item.value ->> 'show_when_field_id'))::uuid,
           show_when_values = opening
     where id = (screen_map ->> (item.value ->> 'id'))::uuid;
  end loop;

  -- An older file's required list, then its wording, hiding and option
  -- changes of the app's questions, land on their fields and placements
  -- (RAPP-666). A hide counts only while the question is optional.
  for item in select value from jsonb_array_elements(p_document -> 'required_questions') loop
    if not (item.value ->> 'question' = any (private.wizard_intake_questions())) then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a required question this app does not know';
    end if;
    if jsonb_typeof(item.value -> 'is_required') is distinct from 'boolean' then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: the file is incomplete or damaged';
    end if;
    continue when item.value ->> 'question' = any (private.locked_required_intake_questions());
    perform private.set_app_question_required(p_org_id, item.value ->> 'question', (item.value ->> 'is_required')::boolean);
  end loop;
  for item in select value from jsonb_array_elements(p_document -> 'builtin_question_overrides') loop
    if not (item.value ->> 'question' = any (private.wizard_intake_questions())) then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: a change to an app question this app does not know';
    end if;
    perform private.fold_app_option_overrides(
      p_org_id, item.value ->> 'question', private.json_value_or_null(item.value -> 'option_overrides'));
    if coalesce((item.value ->> 'is_hidden')::boolean, false)
       and not (item.value ->> 'question' = any (private.required_intake_questions(p_org_id))) then
      perform private.set_app_question_hidden(p_org_id, item.value ->> 'question', true);
    end if;
    perform private.set_app_question_wording(
      p_org_id, item.value ->> 'question',
      private.json_value_or_null(item.value -> 'label'), private.json_value_or_null(item.value -> 'help'));
  end loop;

  -- The app screens' wording. An older file's single document follow-up
  -- lands on the three document screens (RAPP-715).
  insert into public.intake_builtin_screens (org_id, screen, texts, is_hidden, is_deleted, updated_by)
  select p_org_id, coalesce(split.screen, b ->> 'screen'),
         coalesce(private.json_value_or_null(b -> 'texts'), '{}'::jsonb),
         coalesce((b ->> 'is_hidden')::boolean, false), coalesce((b ->> 'is_deleted')::boolean, false), p_actor
    from jsonb_array_elements(p_document -> 'builtin_screens') b
    left join lateral unnest(
      case when b ->> 'screen' = 'documentation-details'
           then array['documentation-nie', 'documentation-passport', 'documentation-other'] end) as split(screen)
      on true
  on conflict (org_id, screen) do nothing;

  -- The flow order, staff screens remapped.
  if jsonb_typeof(document -> 'flow_order') = 'array' then
    select array_agg(
             case when step.value like 'custom:%' then 'custom:' || (screen_map ->> substr(step.value, 8))
                  else step.value end
             order by step.ordinality)
      into steps
      from jsonb_array_elements_text(document -> 'flow_order') with ordinality as step(value, ordinality);
    -- The same checks as save_intake_flow_order (pending fix 31), on the
    -- screens just created with the file's archived flags.
    flow_problem := private.intake_flow_order_problem(p_org_id, coalesce(steps, array[]::text[]));
    if flow_problem is not null then
      raise invalid_parameter_value using message = 'ONBOARDING_SETUP/MALFORMED: ' || case flow_problem
        when 'too_many' then 'the flow order has more than 200 steps'
        when 'repeated' then 'the flow order names a step twice'
        when 'fixed_end' then 'the summary, the terms and the authorization always end the onboarding'
        when 'archived_screen' then 'the flow order names an archived screen'
        else 'the flow order names a step that is not in the file' end;
    end if;
    if cardinality(steps) > 0 then
      insert into public.intake_flow_orders (org_id, step_order, updated_by) values (p_org_id, steps, p_actor);
    end if;
  end if;
  -- Every follow-up right after its parent (RAPP-715).
  perform private.keep_branches_after_parents(p_org_id, p_actor);

  -- A screen that asks something required or holds a signature shows (RAPP-711).
  update public.intake_screens s set is_hidden = false
   where s.org_id = p_org_id and s.is_hidden
     and private.screen_must_show(p_org_id, 'onboarding', s.id::text);

  -- Presets and the document step note.
  if exists (
    select 1 from jsonb_array_elements(p_document -> 'presets') p
     where jsonb_typeof(p -> 'states') is distinct from 'object'
        or exists (select 1 from jsonb_each_text(p -> 'states') entry
                    where not (entry.key = any (private.wizard_intake_questions()))
                       or entry.value not in ('ask', 'skip'))
  ) then
    raise check_violation using message = 'ONBOARDING_SETUP/MALFORMED: a preset sets ask or skip on wizard questions';
  end if;
  insert into public.intake_state_presets (org_id, name, states, created_by)
  select p_org_id, btrim(p ->> 'name'), p -> 'states', p_actor
    from jsonb_array_elements(p_document -> 'presets') p;

  update public.organizations
     set document_step_explanation = private.json_value_or_null(p_document -> 'document_step_explanation')
   where id = p_org_id;

  -- The legal texts: drafts only, through the draft functions that validate them.
  if (legal -> 'app_terms' ->> 'imported')::boolean then
    perform public.save_app_terms_draft(legal -> 'app_terms' -> 'content');
  end if;
  if (legal -> 'authorization' ->> 'imported')::boolean then
    perform public.save_authorization_draft(legal -> 'authorization' -> 'content');
  end if;

  return jsonb_build_object(
    'counts', private.onboarding_setup_import_counts(p_document),
    'legal', jsonb_build_object(
      'app_terms', (legal -> 'app_terms') - 'content',
      'authorization', (legal -> 'authorization') - 'content'));
end;
$function$;

revoke all on function private.apply_onboarding_setup(jsonb, uuid, uuid) from public, anon, authenticated;
