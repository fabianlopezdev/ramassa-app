-- What is stored encrypted, and who may see it, are two settings of a question (RAPP-1028).
--
-- WHY
--
-- In the demo of 2026-12-09 the club asked whether what is sensitive is
-- encrypted, and gave the case of a player with no papers, for whom even her
-- name is very sensitive, while every staff member must still see it. Until
-- now one setting did both jobs: a question's privacy level (Normal,
-- Personal, Sensitive) decided who on the team reads her answers, and only
-- the Sensitive level stored them encrypted. Moving the level converted the
-- stored answers, so anyone with the onboarding design permission could
-- lower a Sensitive question and turn every stored answer into plain text
-- readable at the lower level.
--
-- WHAT CHANGES
--
--   1. `profile_fields.stored_encrypted`: whether her answers to the question
--      are stored encrypted. Every question that is Sensitive today is set to
--      true, the others to false, so nothing is stored differently and nobody
--      reads more or less than before. A Sensitive question is always stored
--      encrypted (a check). A question that is Normal or Personal may be
--      stored encrypted too, and staff with its level still read it: the
--      server decrypts for whoever may read it, as it always has.
--   2. The level decides only who reads the answers. Changing it never
--      converts a stored answer. Raising a question to Sensitive switches its
--      storage on in the same save; lowering it leaves the storage as it is.
--   3. Switching the storage on or off converts every stored answer of the
--      question inside the save's transaction (`private.apply_field_change`).
--      A guard on `custom_answers` refuses a plain value for a question
--      stored encrypted, whatever the path.
--   4. Showing her answers to more of the team (a lower level) and storing
--      them in clear are administrator steps: `settings.organization`, the
--      permission that reads the question as it is now, a recent
--      authenticator code (`private.require_recent_second_factor`) and one
--      line in the audit list, `intake.field_protection_lowered`, with the
--      levels and storage before and after and no answer. The onboarding
--      design permission alone does neither.
--   5. Every copy keeps the storage: her name is copied to `profiles` only
--      while it is Normal and stored in clear; the staff record's audit line
--      holds no value for an answer stored encrypted; search never indexes an
--      encrypted answer (it reads only plain values, unchanged).
--   6. The catalog sends `stored_encrypted`, `save_profile_field` and
--      `preview_field_change` take it, and the preview counts what the new
--      storage would convert.
--
-- Docs: https://www.postgresql.org/docs/17/ddl-constraints.html (check constraints),
-- https://www.postgresql.org/docs/17/plpgsql-trigger.html (BEFORE row triggers).

-- 1. The setting ------------------------------------------------------------------------------------------------

alter table public.profile_fields add column stored_encrypted boolean not null default false;
comment on column public.profile_fields.stored_encrypted is
  'Whether her answers are stored encrypted in custom_answers.value_encrypted (RAPP-1028). Independent of privacy, which decides who reads them; always true at the Sensitive level.';

-- Every question that is Sensitive today stays encrypted. Only this column
-- changes, so no trigger on the level or the type fires.
update public.profile_fields set stored_encrypted = true where privacy = 'sensitive';

-- An answer of such a question found in clear is encrypted now (none is
-- expected: the old rule stored them encrypted). Nothing is ever decrypted here.
update public.custom_answers a
   set value_encrypted = public.encrypt_field(a.value::text), value = null
  from public.profile_fields f
 where f.id = a.question_id and f.stored_encrypted and a.value is not null;

alter table public.profile_fields
  add constraint profile_fields_sensitive_is_encrypted check (privacy <> 'sensitive' or stored_encrypted);

-- A question created at the Sensitive level by any path (the seeds, the
-- onboarding import) is stored encrypted without naming the column.
create or replace function private.new_field_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.stored_encrypted := new.stored_encrypted or new.privacy = 'sensitive';
  return new;
end;
$$;
revoke all on function private.new_field_storage() from public, anon, authenticated;

create trigger profile_fields_new_field_storage
  before insert on public.profile_fields
  for each row execute function private.new_field_storage();

-- No path stores a plain value for a question stored encrypted.
create or replace function private.guard_encrypted_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.value is not null
     and exists (select 1 from public.profile_fields f where f.id = new.question_id and f.stored_encrypted) then
    raise check_violation using message = 'this question is stored encrypted';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_encrypted_answer() from public, anon, authenticated;

create trigger custom_answers_encrypted_stays_encrypted
  before insert or update of value, question_id on public.custom_answers
  for each row execute function private.guard_encrypted_answer();

-- 2. Who may lower the protection -------------------------------------------------------------------------------

-- The order of the levels, from the one most of the team reads.
create or replace function private.privacy_rank(p_privacy text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_privacy when 'normal' then 0 when 'personal' then 1 when 'sensitive' then 2 end;
$$;
revoke all on function private.privacy_rank(text) from public, anon, authenticated;

-- Raises unless the caller may show a question's answers to more of the team
-- or store them in clear: the administrator's settings permission, the
-- permissions that read the question as it is now, and a recent
-- authenticator code. The permissions come first, so a designer is told no
-- before she is asked for a code.
create or replace function private.require_field_protection_lowering(p_field public.profile_fields)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.has_permission('settings.organization')) then
    raise insufficient_privilege
      using message = 'showing a question to more of the team or storing it in clear needs settings.organization';
  end if;
  if not (select public.has_permission(private.privacy_permission(p_field.privacy)))
     or (p_field.read_permission is not null and not (select public.has_permission(p_field.read_permission))) then
    raise insufficient_privilege
      using message = 'showing a question to more of the team or storing it in clear needs the permission that reads it';
  end if;
  perform private.require_recent_second_factor();
end;
$$;
revoke all on function private.require_field_protection_lowering(public.profile_fields)
  from public, anon, authenticated;

-- 3. Storing and converting her answers -------------------------------------------------------------------------

-- The body of the latest `apply_field_change`: the storage converts, the level alone does not.
CREATE OR REPLACE FUNCTION private.apply_field_change(p_old profile_fields, p_new profile_fields)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  type_changed boolean := p_old.question_type <> p_new.question_type;
  -- Storage follows the question's own setting, never its level (RAPP-1028).
  storage_changed boolean := p_old.stored_encrypted <> p_new.stored_encrypted;
  options jsonb := private.field_options_json(p_new.id);
  actor uuid := (select auth.uid());
  answer record;
  plain jsonb;
  converted jsonb;
  total integer := 0;
  kept integer := 0;
  set_aside integer := 0;
  encrypted integer := 0;
  decrypted integer := 0;
begin
  for answer in
    select a.profile_id, a.question_id, a.season_key, a.season_id, a.value, a.value_encrypted, a.source,
           a.answered_at
      from public.custom_answers a where a.question_id = p_new.id for update
  loop
    total := total + 1;
    -- A new level alone leaves the answer as it is stored.
    if not type_changed and not storage_changed then
      kept := kept + 1;
      continue;
    end if;
    plain := coalesce(answer.value, public.decrypt_field(answer.value_encrypted)::jsonb);
    converted := case when type_changed
      then private.converted_answer(p_old.question_type, plain, p_new.question_type, p_new.settings, options)
      else plain end;
    if converted is null then
      set_aside := set_aside + 1;
      -- Her answer history: out of the field, kept encrypted whatever its level.
      insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
      values (p_new.org_id, actor, 'intake.answer_set_aside', 'profile', answer.profile_id,
              jsonb_build_object('field_id', p_new.id, 'season_id', answer.season_id,
                                 'type', p_old.question_type, 'source', answer.source,
                                 'answered_at', answer.answered_at,
                                 'value_encrypted', encode(public.encrypt_field(plain::text), 'base64')));
      delete from public.custom_answers
       where profile_id = answer.profile_id and question_id = answer.question_id
         and season_key = answer.season_key;
    else
      kept := kept + 1;
      if p_new.stored_encrypted and answer.value is not null then
        encrypted := encrypted + 1;
      elsif not p_new.stored_encrypted and answer.value_encrypted is not null then
        decrypted := decrypted + 1;
      end if;
      update public.custom_answers
         set value = case when p_new.stored_encrypted then null else converted end,
             value_encrypted = case when p_new.stored_encrypted
                                    then public.encrypt_field(converted::text) end
       where profile_id = answer.profile_id and question_id = answer.question_id
         and season_key = answer.season_key;
    end if;
  end loop;

  -- A referral not yet joined keeps its answers encrypted at every level: only the type matters.
  for answer in
    select r.referral_id, r.value_encrypted from public.referral_custom_answers r
     where r.question_id = p_new.id for update
  loop
    total := total + 1;
    if not type_changed then
      kept := kept + 1;
      continue;
    end if;
    plain := public.decrypt_field(answer.value_encrypted)::jsonb;
    converted := private.converted_answer(
      p_old.question_type, plain, p_new.question_type, p_new.settings, options);
    if converted is null then
      set_aside := set_aside + 1;
      insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
      values (p_new.org_id, actor, 'intake.answer_set_aside', 'entity_referral', answer.referral_id,
              jsonb_build_object('field_id', p_new.id, 'type', p_old.question_type, 'source', 'entity',
                                 'value_encrypted', answer.value_encrypted));
      delete from public.referral_custom_answers
       where referral_id = answer.referral_id and question_id = p_new.id;
    else
      kept := kept + 1;
      update public.referral_custom_answers
         set value_encrypted = public.encrypt_field(converted::text)
       where referral_id = answer.referral_id and question_id = p_new.id;
    end if;
  end loop;

  return jsonb_build_object(
    'type_from', p_old.question_type, 'type_to', p_new.question_type,
    'privacy_from', p_old.privacy, 'privacy_to', p_new.privacy,
    'encrypted_from', p_old.stored_encrypted, 'encrypted_to', p_new.stored_encrypted,
    'answers', total, 'converted', kept, 'not_converted', set_aside,
    'encrypted', encrypted, 'decrypted', decrypted);
end;
$function$;

-- The body of the latest `write_custom_answer`: the question's storage decides.
CREATE OR REPLACE FUNCTION private.write_custom_answer(p_profile_id uuid, p_field profile_fields, p_value jsonb, p_source text, p_answered_by uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  is_seasonal boolean := private.field_is_seasonal(p_field.id);
  season uuid := case when is_seasonal then private.current_season_id(p_field.org_id) end;
  key uuid := coalesce(season, '00000000-0000-0000-0000-000000000000'::uuid);
  is_empty boolean := private.custom_answer_is_empty(p_value);
  stored jsonb := private.custom_answer_tidied(p_field.question_type, p_value);
  -- Her own answers name nobody; a staff write with no name given is the
  -- signed-in team member's.
  author uuid := case
    when p_source = 'player' then null
    when p_source = 'staff' then coalesce(p_answered_by, (select auth.uid()))
    else p_answered_by
  end;
begin
  if private.field_is_hers_only(p_field.question_type, p_field.settings) and p_source <> 'player'
     and not private.is_test_player(p_profile_id) then
    raise insufficient_privilege using message = 'a file is hers to give';
  end if;
  -- With no current season there is nowhere to keep a seasonal answer. Her
  -- registration never stops on it; staff are told.
  if is_seasonal and season is null then
    if p_source = 'player' then
      return;
    end if;
    raise check_violation using message = 'a seasonal question needs a current season';
  end if;
  if is_empty then
    delete from public.custom_answers
     where profile_id = p_profile_id and question_id = p_field.id and season_key = key;
    return;
  end if;
  if not private.custom_answer_valid(p_field, stored) then
    raise check_violation using message = 'the answer does not fit the question';
  end if;
  -- Her file lives in her own private folder of her organization.
  if p_field.question_type = 'file_upload'
     and (split_part(stored ->> 'key', '/', 1) <> p_field.org_id::text
          or split_part(stored ->> 'key', '/', 3) <> p_profile_id::text) then
    raise check_violation using message = 'the answer does not fit the question';
  end if;
  insert into public.custom_answers (
    profile_id, question_id, season_key, season_id, org_id, value, value_encrypted, source,
    answered_by, answered_at)
  values (
    p_profile_id, p_field.id, key, season, p_field.org_id,
    -- The question's own storage decides, whatever its level (RAPP-1028).
    case when p_field.stored_encrypted then null else stored end,
    case when p_field.stored_encrypted then public.encrypt_field(stored::text) end,
    p_source, author, now())
  on conflict (profile_id, question_id, season_key) do update
    set value = excluded.value, value_encrypted = excluded.value_encrypted,
        source = excluded.source, answered_by = excluded.answered_by, answered_at = now();
end;
$function$;

-- 4. Saving and previewing a question ---------------------------------------------------------------------------

-- One more parameter at the end, so every existing call reads as before.
drop function private.write_profile_field(uuid, uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, uuid);
-- The body of the latest `write_profile_field`, with the storage and the guard.
CREATE OR REPLACE FUNCTION private.write_profile_field(p_org_id uuid, p_id uuid, p_section_id uuid, p_type text, p_label jsonb, p_help jsonb, p_privacy text, p_default_required boolean, p_options jsonb, p_settings jsonb, p_survey_form_id uuid DEFAULT NULL::uuid, p_encrypted boolean DEFAULT NULL::boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  existing public.profile_fields;
  saved public.profile_fields;
  saved_id uuid;
  is_choice boolean := p_type in ('single_choice', 'multiple_choice', 'search_choice');
  clean_settings jsonb := coalesce(nullif(p_settings, 'null'::jsonb), '{}'::jsonb);
  options jsonb := coalesce(nullif(p_options, 'null'::jsonb), '[]'::jsonb);
  option_item jsonb;
  position_index integer := 0;
  kept_ids uuid[] := '{}';
  option_id uuid;
  creator uuid := (select auth.uid());
  conditions_cleared integer := 0;
  change jsonb;
  -- Whether her answers are stored encrypted (RAPP-1028).
  encrypted boolean;
  lowers_protection boolean := false;
begin
  -- A survey's question belongs to its survey and no section (RAPP-929); so
  -- does a question of the suggestions form (RAPP-939) and of the mentoring
  -- form (RAPP-940).
  if p_survey_form_id is not null
     and not exists (select 1 from public.custom_forms f
                      where f.id = p_survey_form_id and f.org_id = p_org_id
                        and (f.kind = 'survey' or f.system_key = any (private.on_demand_form_keys()))) then
    raise no_data_found using message = 'no such survey';
  end if;
  if p_section_id is not null
     and not exists (select 1 from public.profile_sections where id = p_section_id and org_id = p_org_id) then
    raise no_data_found using message = 'no such section';
  end if;
  if not private.catalan_text_valid(p_label) then
    raise check_violation using message = 'a question needs a label in Catalan';
  end if;
  if nullif(p_help, 'null'::jsonb) is not null and not private.localized_text_valid(p_help) then
    raise check_violation using message = 'the help is text in the five languages';
  end if;

  if p_id is not null then
    select * into existing from public.profile_fields where id = p_id and org_id = p_org_id for update;
    if existing.id is null then
      raise no_data_found using message = 'no such question';
    end if;
  end if;

  if not (p_type = any (private.custom_question_types())) then
    raise check_violation using message = 'not a question type';
  end if;
  if p_type = 'rating' and coalesce(p_survey_form_id, existing.survey_form_id) is null then
    raise check_violation using message = 'a rating is asked on a survey only';
  end if;
  if p_privacy is null or p_privacy not in ('normal', 'personal', 'sensitive') then
    raise check_violation using message = 'the privacy level is normal, personal or sensitive';
  end if;
  -- A Sensitive answer is always stored encrypted. A new question is stored
  -- in clear unless asked otherwise; a saved one keeps its storage.
  if p_privacy = 'sensitive' and p_encrypted is false then
    raise check_violation using message = 'a sensitive question is stored encrypted';
  end if;
  encrypted := p_privacy = 'sensitive'
    or coalesce(p_encrypted, case when p_id is null then false else existing.stored_encrypted end);
  if not private.custom_question_settings_valid(p_type, clean_settings) then
    raise check_violation using message = 'the settings do not fit the type';
  end if;
  if jsonb_typeof(options) <> 'array' then
    raise check_violation using message = 'options must be a list';
  end if;
  if is_choice and jsonb_array_length(options) < 2 then
    raise check_violation using message = 'a choice question needs at least two options';
  end if;
  if not is_choice and jsonb_array_length(options) > 0 then
    raise check_violation using message = 'only a choice question has options';
  end if;
  if jsonb_array_length(options) > (case when p_type = 'search_choice' then 500 else 60 end) then
    raise check_violation using message = 'too many options';
  end if;
  -- A file or a consent she signs is hers to give: it never goes on the entity form.
  if p_id is not null and private.field_is_hers_only(p_type, clean_settings)
     and exists (select 1 from public.field_placements where field_id = p_id and surface = 'entity_form') then
    raise check_violation using message = 'a file or a signature is asked of her only';
  end if;

  -- Showing her answers to more of the team, or storing them in clear, is
  -- an administrator's step with a recent authenticator code (RAPP-1028).
  if p_id is not null
     and (private.privacy_rank(p_privacy) < private.privacy_rank(existing.privacy)
          or (existing.stored_encrypted and not encrypted)) then
    perform private.require_field_protection_lowering(existing);
    lowers_protection := true;
  end if;

  if p_id is null then
    if p_section_id is null and p_survey_form_id is null then
      raise no_data_found using message = 'no such section';
    end if;
    insert into public.profile_fields (
      org_id, section_id, kind, survey_form_id, question_type, label, help, privacy, stored_encrypted,
      default_required, settings, sort_order, created_by)
    values (
      p_org_id, case when p_survey_form_id is null then p_section_id end,
      case when p_survey_form_id is null then 'custom' else 'survey' end, p_survey_form_id,
      p_type, p_label, nullif(p_help, 'null'::jsonb), p_privacy, encrypted,
      coalesce(p_default_required, false), clean_settings,
      case when p_survey_form_id is null
           then coalesce((select max(f.sort_order) + 1 from public.profile_fields f where f.section_id = p_section_id), 0)
           else coalesce((select max(f.sort_order) + 1 from public.profile_fields f where f.survey_form_id = p_survey_form_id), 0) end,
      case when exists (select 1 from public.profiles where id = creator) then creator end)
    returning id into saved_id;
  else
    -- A one-choice field that stops being one frees the fields that opened on its options.
    if existing.question_type = 'single_choice' and p_type <> 'single_choice' then
      update public.profile_fields
         set show_when_field_id = null, show_when_option_id = null, updated_at = now()
       where show_when_field_id = p_id;
      get diagnostics conditions_cleared = row_count;
    end if;
    update public.profile_fields
       set label = p_label, help = nullif(p_help, 'null'::jsonb), question_type = p_type, privacy = p_privacy,
           stored_encrypted = encrypted,
           settings = clean_settings,
           -- An app field's required default follows the app's required list.
           default_required = case when kind = 'builtin' then default_required
                                   else coalesce(p_default_required, default_required) end,
           section_id = case when kind = 'survey' then null else coalesce(p_section_id, section_id) end,
           sort_order = case when p_section_id is null or p_section_id = section_id then sort_order
                             else coalesce((select max(f.sort_order) + 1 from public.profile_fields f
                                             where f.section_id = p_section_id), 0) end,
           is_archived = false, updated_at = now()
     where id = p_id;
    saved_id := p_id;
  end if;

  for option_item in select value from jsonb_array_elements(options) loop
    if not private.catalan_text_valid(option_item -> 'label') then
      raise check_violation using message = 'every option needs a label in Catalan';
    end if;
    option_id := nullif(option_item ->> 'id', '')::uuid;
    if option_id is not null then
      update public.custom_question_options
         set label = option_item -> 'label', sort_order = position_index, is_archived = false
       where id = option_id and question_id = saved_id;
      if not found then
        raise no_data_found using message = 'no such option';
      end if;
    else
      insert into public.custom_question_options (org_id, question_id, label, sort_order)
      values (p_org_id, saved_id, option_item -> 'label', position_index)
      returning id into option_id;
    end if;
    kept_ids := kept_ids || option_id;
    position_index := position_index + 1;
  end loop;
  update public.custom_question_options
     set is_archived = true
   where question_id = saved_id and not (id = any (kept_ids)) and not is_archived;

  -- Her answers follow the field, in this transaction (D8). A new level
  -- alone leaves them as stored; a new type or storage converts them.
  if p_id is not null and (existing.question_type <> p_type or existing.privacy <> p_privacy
                           or existing.stored_encrypted <> encrypted) then
    select * into saved from public.profile_fields where id = p_id;
    change := private.apply_field_change(existing, saved)
              || jsonb_build_object('conditions_cleared', conditions_cleared);
    if (change ->> 'answers')::integer > 0 or conditions_cleared > 0 then
      insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
      values (p_org_id, creator, 'intake.field_change', 'profile_field', p_id, change);
    end if;
  end if;

  if lowers_protection then
    insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
    values (p_org_id, creator, 'intake.field_protection_lowered', 'profile_field', p_id,
            jsonb_build_object('privacy_from', existing.privacy, 'privacy_to', p_privacy,
                               'encrypted_from', existing.stored_encrypted, 'encrypted_to', encrypted));
  end if;

  return saved_id;
end;
$function$;

revoke all on function private.write_profile_field(uuid, uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, uuid, boolean)
  from public, anon, authenticated;

drop function public.save_profile_field(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb);
create function public.save_profile_field(
  p_id uuid, p_section_id uuid, p_type text, p_label jsonb, p_help jsonb, p_privacy text,
  p_default_required boolean default false, p_options jsonb default '[]'::jsonb,
  p_settings jsonb default '{}'::jsonb,
  -- Whether her answers are stored encrypted; null keeps a saved question's
  -- storage, and a new one is stored in clear unless Sensitive (RAPP-1028).
  p_encrypted boolean default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_org uuid := private.require_question_builder();
  saved_id uuid;
begin
  saved_id := private.write_profile_field(
    actor_org, p_id, p_section_id, p_type, p_label, p_help, p_privacy, p_default_required,
    p_options, p_settings, null, p_encrypted);
  -- The shape only: names and help are in the row.
  insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
  values (actor_org, (select auth.uid()), 'intake.field_save', 'profile_field', saved_id,
          jsonb_build_object('created', p_id is null, 'type', p_type, 'privacy', p_privacy,
                             'encrypted', (select f.stored_encrypted from public.profile_fields f where f.id = saved_id),
                             'default_required', coalesce(p_default_required, false),
                             'options', (select count(*) from public.custom_question_options o
                                          where o.question_id = saved_id and not o.is_archived),
                             'settings', coalesce(nullif(p_settings, 'null'::jsonb), '{}'::jsonb)));
  return saved_id;
end;
$$;
revoke all on function public.save_profile_field(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, boolean)
  from public, anon;
grant execute on function public.save_profile_field(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, jsonb, boolean)
  to authenticated;

drop function public.preview_field_change(uuid, text, text, jsonb, jsonb);
-- The body of the latest `preview_field_change`, counting by storage.
CREATE OR REPLACE FUNCTION public.preview_field_change(p_field_id uuid, p_type text, p_privacy text, p_options jsonb DEFAULT NULL::jsonb, p_settings jsonb DEFAULT NULL::jsonb, p_encrypted boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_org uuid := private.require_question_builder();
  field public.profile_fields;
  to_type text;
  to_privacy text;
  to_encrypted boolean;
  to_settings jsonb;
  options jsonb := '[]'::jsonb;
  type_changed boolean;
  answer record;
  plain jsonb;
  converted jsonb;
  total integer := 0;
  kept integer := 0;
  not_kept integer := 0;
  to_encrypt integer := 0;
  to_decrypt integer := 0;
  permission_before text;
  permission_after text;
begin
  select * into field from public.profile_fields where id = p_field_id and org_id = actor_org;
  if field.id is null then
    raise no_data_found using message = 'no such question';
  end if;
  to_type := coalesce(p_type, field.question_type);
  to_privacy := coalesce(p_privacy, field.privacy);
  if not (to_type = any (private.custom_question_types())) then
    raise check_violation using message = 'not a question type';
  end if;
  if to_privacy not in ('normal', 'personal', 'sensitive') then
    raise check_violation using message = 'the privacy level is normal, personal or sensitive';
  end if;
  if to_privacy = 'sensitive' and p_encrypted is false then
    raise check_violation using message = 'a sensitive question is stored encrypted';
  end if;
  -- Storage is the question's own setting (RAPP-1028); Sensitive is always encrypted.
  to_encrypted := to_privacy = 'sensitive' or coalesce(p_encrypted, field.stored_encrypted);
  type_changed := to_type <> field.question_type;
  to_settings := coalesce(nullif(p_settings, 'null'::jsonb),
                          case when type_changed then '{}'::jsonb else field.settings end);
  if to_type in ('single_choice', 'multiple_choice', 'search_choice') then
    if nullif(p_options, 'null'::jsonb) is null then
      options := private.field_options_json(field.id);
    elsif jsonb_typeof(p_options) <> 'array' then
      raise check_violation using message = 'options must be a list';
    else
      -- A saved option keeps its key, so an answer still matches it by key.
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', saved.id::text, 'key', saved.key, 'label', x.o -> 'label') order by x.position), '[]'::jsonb)
        into options
        from jsonb_array_elements(p_options) with ordinality as x(o, position)
        left join public.custom_question_options saved
          on saved.question_id = field.id and saved.id::text = x.o ->> 'id';
    end if;
  end if;

  for answer in
    select a.value, a.value_encrypted, false as is_referral
      from public.custom_answers a where a.question_id = field.id
    union all
    select null::jsonb, r.value_encrypted, true from public.referral_custom_answers r where r.question_id = field.id
  loop
    total := total + 1;
    if not type_changed then
      converted := '"kept"'::jsonb;
    else
      plain := coalesce(answer.value, public.decrypt_field(answer.value_encrypted)::jsonb);
      converted := private.converted_answer(field.question_type, plain, to_type, to_settings, options);
    end if;
    if converted is null then
      not_kept := not_kept + 1;
    else
      kept := kept + 1;
      if not answer.is_referral then
        if to_encrypted and answer.value is not null then
          to_encrypt := to_encrypt + 1;
        elsif not to_encrypted and answer.value_encrypted is not null then
          to_decrypt := to_decrypt + 1;
        end if;
      end if;
    end if;
  end loop;

  permission_before := private.privacy_permission(field.privacy);
  permission_after := private.privacy_permission(to_privacy);
  return jsonb_build_object(
    'type_from', field.question_type, 'type_to', to_type,
    'privacy_from', field.privacy, 'privacy_to', to_privacy,
    'encrypted_from', field.stored_encrypted, 'encrypted_to', to_encrypted,
    'answers', total, 'converted', kept, 'not_converted', not_kept,
    'to_encrypt', to_encrypt, 'to_decrypt', to_decrypt,
    'permission_before', permission_before, 'permission_after', permission_after,
    -- The permission a reader needs on top, whatever the privacy (RAPP-698).
    'read_permission', field.read_permission,
    -- Team members who will read these answers, or stop reading them.
    'readers_gaining', (
      select count(*) from public.profiles member
       where member.org_id = actor_org
         and private.profile_has_permission(member.id, permission_after)
         and not private.profile_has_permission(member.id, permission_before)
         and (field.read_permission is null
              or private.profile_has_permission(member.id, field.read_permission))),
    'readers_losing', (
      select count(*) from public.profiles member
       where member.org_id = actor_org
         and private.profile_has_permission(member.id, permission_before)
         and not private.profile_has_permission(member.id, permission_after)
         and (field.read_permission is null
              or private.profile_has_permission(member.id, field.read_permission))),
    -- The same people by role (RAPP-692), for the warning that names them.
    'roles_losing', private.readers_by_role(actor_org, permission_before, permission_after, field.read_permission),
    'roles_gaining', private.readers_by_role(actor_org, permission_after, permission_before, field.read_permission),
    -- The registry's features that read this field (D7), before and after.
    'features', coalesce((
      select jsonb_agg(jsonb_build_object(
               'feature', r.feature,
               'fits_now', field.question_type = any (r.accepted_types),
               'fits_after', to_type = any (r.accepted_types)) order by r.feature)
        from private.field_features() r where r.system_key = field.system_key), '[]'::jsonb),
    'conditions_cleared', case when field.question_type = 'single_choice' and to_type <> 'single_choice'
      then (select count(*) from public.profile_fields child where child.show_when_field_id = field.id)
      else 0 end);
end;
$function$;

revoke all on function public.preview_field_change(uuid, text, text, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.preview_field_change(uuid, text, text, jsonb, jsonb, boolean) to authenticated;

-- 5. The copies of her answers ----------------------------------------------------------------------------------

-- The body of the latest `cached_name`.
CREATE OR REPLACE FUNCTION private.cached_name(p_profile_id uuid, p_key text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    -- A name stored encrypted is never copied in clear (RAPP-1028).
    case when f.privacy = 'normal' and not f.stored_encrypted then private.name_answer_text(p.id, p_key) end,
    case p_key when 'first_name' then private.member_label(p.member_number, o.default_language) else '' end)
    from public.profiles p
    join public.organizations o on o.id = p.org_id
    left join public.profile_fields f on f.org_id = p.org_id and f.system_key = p_key
   where p.id = p_profile_id;
$function$;

-- The body of the latest `update_participant_profile`, with the audit rule.
CREATE OR REPLACE FUNCTION public.update_participant_profile(participant_id uuid, payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  actor_org uuid := (select public.current_org_id());
  target public.profiles;
  sees_sensitive boolean;
  before_answers jsonb;
  after_answers jsonb;
  changed uuid[];
  changes jsonb := '{}'::jsonb;
  account_key text;
begin
  if not (select private.participant_permission(participant_id, 'participants.view_personal')) then
    raise exception 'update_participant_profile is the staff path; a participant edits herself through update_own_profile()'
      using errcode = 'insufficient_privilege';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object'
     or payload - array['first_name', 'last_name', 'preferred_language', 'media_consent', 'season_number',
                        'answers'] <> '{}'::jsonb then
    raise invalid_parameter_value
      using message = 'her record takes her names, her settings and her answers by field';
  end if;
  -- Her first name, last name and app language are always required (RAPP-611).
  if (payload ? 'first_name' and nullif(private.name_trim(payload ->> 'first_name'), '') is null)
     or (payload ? 'last_name' and nullif(private.name_trim(payload ->> 'last_name'), '') is null) then
    raise check_violation using message = 'her first name, last name and app language are always required';
  end if;
  if coalesce(nullif(payload ->> 'season_number', '') not in ('1', '2', '3', '4', '5'), false) then
    raise invalid_parameter_value using message = 'a season answer is outside its choices';
  end if;

  select * into target from public.profiles p
   where p.id = participant_id and p.org_id = actor_org for update;
  -- No such participant in this organization: nothing to change, nothing to audit.
  if target.id is null then
    return;
  end if;
  sees_sensitive := (select private.participant_permission(participant_id, 'participants.view_sensitive'));

  -- Her answers as they stand, for the audit below: decrypted here and never
  -- logged when the field is Sensitive.
  select coalesce(jsonb_object_agg(f.id::text, private.field_answer_now(participant_id, f)), '{}'::jsonb)
    into before_answers
    from public.profile_fields f where f.org_id = actor_org;

  update public.profiles p set
    first_name = case when payload ? 'first_name' then private.name_trim(payload ->> 'first_name') else p.first_name end,
    last_name = case when payload ? 'last_name' then private.name_trim(payload ->> 'last_name') else p.last_name end,
    preferred_language = coalesce(nullif(payload ->> 'preferred_language', ''), p.preferred_language),
    -- Her consent stays hers until she joins (RAPP-300).
    media_consent_at = case
      when target.role <> 'player' or not (payload ? 'media_consent') then p.media_consent_at
      when (payload ->> 'media_consent')::boolean then coalesce(p.media_consent_at, now())
      else null
    end,
    season_number = case when payload ? 'season_number'
      then nullif(payload ->> 'season_number', '')::smallint else p.season_number end,
    prior_seasons = case when target.role = 'invited' and nullif(payload ->> 'season_number', '') is not null
      then greatest((payload ->> 'season_number')::smallint - 1, 0) else p.prior_seasons end,
    updated_at = now()
  where p.id = participant_id;

  -- A Sensitive field changes only for a caller who may read it. For anyone
  -- else it stays as stored, whatever the payload says (RAPP-230).
  changed := private.write_field_answers(
    participant_id, payload -> 'answers', 'staff', actor, false,
    case when sees_sensitive then 'write' else 'skip' end);
  changed := changed || private.apply_document_rule(participant_id, target.role = 'player');

  select coalesce(jsonb_object_agg(f.id::text, private.field_answer_now(participant_id, f)), '{}'::jsonb)
    into after_answers
    from public.profile_fields f where f.org_id = actor_org and f.id = any (changed);
  select coalesce(jsonb_object_agg(f.id::text,
           -- An answer stored encrypted never enters the log in clear (RAPP-1028).
           case when f.privacy = 'sensitive' or f.stored_encrypted then jsonb_build_object('changed', true)
                else jsonb_build_object('old', before_answers -> f.id::text, 'new', after_answers -> f.id::text) end),
           '{}'::jsonb)
    into changes
    from public.profile_fields f where f.id = any (changed);

  foreach account_key in array array['first_name', 'last_name', 'preferred_language', 'season_number'] loop
    if payload ? account_key and (to_jsonb(target) ->> account_key) is distinct from (
         select to_jsonb(p) ->> account_key from public.profiles p where p.id = participant_id) then
      changes := changes || jsonb_build_object(account_key, jsonb_build_object(
        'old', to_jsonb(target) -> account_key,
        'new', (select to_jsonb(p) -> account_key from public.profiles p where p.id = participant_id)));
    end if;
  end loop;

  insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
  values (actor_org, actor, 'profile.update', 'profile', participant_id, changes);
end;
$function$;

-- 6. The catalog sends the storage --------------------------------------------------------------------------

-- The body of the latest `intake_catalog_core`, with one more key per field.
CREATE OR REPLACE FUNCTION private.intake_catalog_core(p_with_surveys boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- A woman who started on her own has no profile until she completes the
  -- wizard: she reads the default organization's questions.
  actor_org uuid := coalesce((select public.current_org_id()), (select public.default_organization_id()));
  with_archived boolean := (select private.can_design_onboarding());
  reads_team_forms boolean := with_archived or (select public.has_permission('participants.view'))
    -- The survey builder reads its surveys' drafts (RAPP-929).
    or (p_with_surveys and (select public.has_permission('surveys.results')));
  forms_shown uuid[];
  forms_json jsonb;
  -- The forms she sends when she wants, sent apart to the dashboard by key
  -- (`feedback_form` RAPP-939, `mentoring_form` RAPP-940).
  on_demand_json jsonb;
  form_placements_json jsonb;
  form_blocks_json jsonb;
  form_consents_json jsonb;
  -- The old Health screen an older build draws: the questions of the
  -- authorization she is shown (RAPP-773). Designers read the form itself.
  old_health_json jsonb := case when with_archived then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', private.stable_uuid((x.p ->> 'id') || ':authorization'), 'field_id', x.p -> 'field_id',
             'surface', 'authorization', 'screen_key', null, 'sort_order', x.place,
             'required', x.p -> 'required', 'label_override', x.p -> 'label_override',
             'help_override', x.p -> 'help_override')
           order by x.place)
      from (select value as p, row_number() over (order by (value ->> 'sort_order')::integer) - 1 as place
              from jsonb_array_elements(coalesce(
                     private.authorization_snapshot_for(actor_org, (select auth.uid())) -> 'placements',
                     '[]'::jsonb))) x
      join public.profile_fields f on f.id = (x.p ->> 'field_id')::uuid and not f.is_archived), '[]'::jsonb) end;
  -- The entity form as an older build reads it (RAPP-938): one order across its screens.
  entity_places jsonb := coalesce((
    select jsonb_object_agg(o.id::text, o.place) from private.entity_form_order(actor_org) o), '{}'::jsonb);
begin
  if (select auth.uid()) is null or actor_org is null then
    raise insufficient_privilege using message = 'the question catalog needs an account';
  end if;
  if reads_team_forms then
    -- The team reads each form's draft, and designers its published versions.
    select coalesce(array_agg(f.id), array[]::uuid[]) into forms_shown
      from public.custom_forms f
     where f.org_id = actor_org and (with_archived or not f.is_archived)
       -- Surveys only for the dashboard that asks for them (RAPP-929).
       and (p_with_surveys or f.kind <> 'survey')
       -- The referral form is sent as `entity_form` (RAPP-938): an older build lists these.
       and f.system_key is distinct from 'entity_referral'
       -- The suggestions and mentoring forms only for the dashboard that asks
       -- for them (RAPP-939, RAPP-940).
       and (p_with_surveys or f.system_key is null
            or not (f.system_key = any (private.on_demand_form_keys())));
    forms_json := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'name', f.name, 'filled_by', f.filled_by, 'mandatory', f.mandatory,
        'deadline', f.deadline,
        -- A survey's activity and closing time (RAPP-929).
        'event_id', f.event_id, 'closes_at', f.closes_at,
        -- What an older build reads (RAPP-700).
        'appears', case when f.audience = 'chosen' then 'sent'
                        when f.repeats_each_season then 'every_season' else 'once' end,
        'audience', f.audience, 'repeats_each_season', f.repeats_each_season,
        -- Legal or other, and the app's own legal forms (RAPP-771).
        'kind', f.kind, 'system_key', f.system_key,
        'recipient_count', (select count(*) from public.custom_form_recipients r where r.form_id = f.id),
        'version', f.version, 'published_at', f.published_at, 'is_archived', f.is_archived,
        'versions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'version', v.version, 'season_id', v.season_id, 'is_correction', v.is_correction,
            'published_at', v.published_at) order by v.version desc)
            from public.custom_form_versions v where v.form_id = f.id and f.system_key is null), '[]'::jsonb)
          -- The app terms' versions are their ledger's (RAPP-772).
          || coalesce((
          select jsonb_agg(jsonb_build_object(
            'version', v.version_number, 'season_id', null, 'is_correction', v.is_correction,
            'published_at', v.published_at) order by v.version_number desc)
            from public.app_terms_versions v
           where f.system_key = 'app_terms' and v.org_id = f.org_id and v.published_at is not null), '[]'::jsonb)
          -- The authorization's are its ledger's, numbered per season (RAPP-773).
          || coalesce((
          select jsonb_agg(jsonb_build_object(
            'version', v.version_number, 'season_id', v.season_id, 'is_correction', v.is_correction,
            'published_at', v.published_at) order by v.published_at desc, v.version_number desc)
            from public.authorization_versions v
           where f.system_key = 'season_authorization' and v.org_id = f.org_id
             and v.published_at is not null), '[]'::jsonb),
        'screens', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id, 'title', s.title, 'intro', s.intro, 'sort_order', s.sort_order,
            'is_hidden', s.is_hidden,
            -- The answer that opens it (RAPP-715); null: it always shows.
            'show_when_field_id', s.show_when_field_id, 'show_when_values', to_jsonb(s.show_when_values),
            -- Its help line and buttons, and its locked part (RAPP-771).
            'texts', s.texts, 'system_screen', s.system_screen,
            -- The season documents (RAPP-773).
            'attachments', s.attachments)
            order by s.sort_order, s.created_at)
            from public.custom_form_screens s
           where s.form_id = f.id and not s.is_archived), '[]'::jsonb))
        order by f.created_at, f.id)
        from public.custom_forms f where f.id = any (forms_shown)), '[]'::jsonb);
    -- The forms she sends when she wants go apart (RAPP-939, RAPP-940): a
    -- list of forms never shows them.
    on_demand_json := (
      select jsonb_object_agg(k.key || '_form', (
               select e from jsonb_array_elements(forms_json) e where e ->> 'system_key' = k.key limit 1))
        from unnest(private.on_demand_form_keys()) k(key));
    forms_json := coalesce((
      select jsonb_agg(x.e order by x.n) from jsonb_array_elements(forms_json) with ordinality x(e, n)
       where x.e ->> 'system_key' is null
          or not (x.e ->> 'system_key' = any (private.on_demand_form_keys()))), '[]'::jsonb);
    form_placements_json := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'field_id', p.field_id, 'surface', p.surface, 'screen_key', p.screen_key,
        'custom_form_id', p.custom_form_id, 'sort_order', p.sort_order, 'required', p.required,
        'label_override', p.label_override, 'help_override', p.help_override)
        order by p.screen_key, p.sort_order, p.created_at)
        from public.field_placements p
        join public.profile_fields f on f.id = p.field_id and not f.is_archived
       where p.surface = 'custom_form' and p.custom_form_id = any (forms_shown)), '[]'::jsonb);
    form_blocks_json := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'surface', b.surface, 'screen_key', b.screen_key, 'custom_form_id', b.custom_form_id,
        'kind', b.kind, 'body', b.body, 'title', b.title, 'points', b.points,
        -- A legal form's own signature and its texts (RAPP-773).
        'settings', b.settings, 'sort_order', b.sort_order)
        order by b.screen_key, b.sort_order, b.created_at)
        from public.form_blocks b
       where b.surface = 'custom_form' and b.custom_form_id = any (forms_shown)), '[]'::jsonb);
    form_consents_json := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'consent_id', p.consent_id, 'surface', p.surface, 'screen_key', p.screen_key,
        'custom_form_id', p.custom_form_id, 'sort_order', p.sort_order, 'required', p.required,
        -- The form's own wording of the consent (RAPP-771).
        'body_override', p.body_override)
        order by p.screen_key, p.sort_order, p.created_at)
        from public.consent_placements p
        join public.consents c on c.id = p.consent_id and not c.is_archived
       where p.surface = 'custom_form' and p.custom_form_id = any (forms_shown)), '[]'::jsonb);
  else
    -- She reads the published version of each live form she fills in
    -- (RAPP-701); a test player the draft of a legal form (RAPP-771).
    with live as (
      select f.id, f.audience, f.repeats_each_season, f.published_at, f.kind, f.system_key, v.version, v.content
        from public.custom_forms f
        cross join lateral private.custom_form_version_for(f.id, (select auth.uid())) v
       where f.org_id = actor_org and f.filled_by = 'player' and not f.is_archived
         and f.system_key is null
         -- A survey reaches her through my_surveys, never the catalog (RAPP-929).
         and f.kind <> 'survey'
      union all
      -- The terms form as the version she is shown holds it (RAPP-772).
      select f.id, f.audience, f.repeats_each_season, f.published_at, f.kind, f.system_key,
             coalesce(v.version_number, (select coalesce(max(x.version_number), 0) + 1
                                           from public.app_terms_versions x where x.org_id = f.org_id)),
             private.app_terms_version_snapshot(v)
        from public.custom_forms f
        cross join lateral private.app_terms_version_for(f.org_id, (select auth.uid())) v
       where f.org_id = actor_org and f.system_key = 'app_terms' and v.id is not null
         and private.app_terms_version_snapshot(v) is not null
      union all
      -- The authorization form as the version she is shown holds it (RAPP-773).
      select f.id, f.audience, f.repeats_each_season, f.published_at, f.kind, f.system_key,
             coalesce(v.version_number, (select coalesce(max(x.version_number), 0) + 1
                                           from public.authorization_versions x where x.season_id = v.season_id)),
             private.authorization_version_snapshot(v)
        from public.custom_forms f
        cross join lateral private.authorization_version_for(f.org_id, (select auth.uid())) v
       where f.org_id = actor_org and f.system_key = 'season_authorization' and v.id is not null
         and private.authorization_version_snapshot(v) is not null)
    select
      coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'name', l.content -> 'name', 'filled_by', 'player',
        'mandatory', l.content ->> 'mandatory', 'deadline', l.content -> 'deadline',
        'appears', case when l.audience = 'chosen' then 'sent'
                        when l.repeats_each_season then 'every_season' else 'once' end,
        'audience', l.audience, 'repeats_each_season', l.repeats_each_season,
        'kind', l.kind, 'system_key', l.system_key,
        'version', l.version, 'published_at', l.published_at, 'is_archived', false,
        'screens', l.content -> 'screens')), '[]'::jsonb),
      coalesce((
        select jsonb_agg(p || jsonb_build_object('surface', 'custom_form', 'custom_form_id', l2.id))
          from live l2
          cross join lateral jsonb_array_elements(l2.content -> 'placements') p
          join public.profile_fields f on f.id = (p ->> 'field_id')::uuid and not f.is_archived), '[]'::jsonb),
      coalesce((
        -- A version published before RAPP-770 names no kind: its blocks are signatures.
        select jsonb_agg(b || jsonb_build_object('surface', 'custom_form', 'custom_form_id', l2.id,
                                                 'kind', coalesce(b ->> 'kind', 'signature')))
          from live l2
          cross join lateral jsonb_array_elements(l2.content -> 'blocks') b), '[]'::jsonb),
      coalesce((
        select jsonb_agg(p || jsonb_build_object('surface', 'custom_form', 'custom_form_id', l2.id))
          from live l2
          cross join lateral jsonb_array_elements(l2.content -> 'consent_placements') p
          join public.consents c on c.id = (p ->> 'consent_id')::uuid and not c.is_archived), '[]'::jsonb)
      into forms_json, form_placements_json, form_blocks_json, form_consents_json
      from live l;
  end if;
  return jsonb_build_object(
    -- Ramassà screens. The fields each one asks are its placements, below.
    'screens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'title', s.title, 'intro', s.intro, 'after_screen', s.after_screen,
        'sort_order', s.sort_order, 'is_archived', s.is_archived, 'is_hidden', s.is_hidden,
            -- The answer that opens it (RAPP-715); null: it always shows.
            'show_when_field_id', s.show_when_field_id, 'show_when_values', to_jsonb(s.show_when_values),
            -- Its help line and buttons (RAPP-771).
            'texts', s.texts)
        order by array_position(private.intake_builtin_screens(), s.after_screen), s.sort_order, s.created_at)
        from public.intake_screens s
       where s.org_id = actor_org and (with_archived or not s.is_archived)), '[]'::jsonb),
    -- The app's questions as staff worded or hid them (RAPP-666).
    'overrides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'question', q.question, 'label', p.label_override, 'help', p.help_override,
        'is_hidden', p.id is null) order by q.question)
        from unnest(private.wizard_intake_questions()) q(question)
        join public.profile_fields f
          on f.org_id = actor_org and f.system_key = private.question_system_key(q.question)
        left join public.field_placements p on p.field_id = f.id and p.surface = 'onboarding'
       where p.id is null or p.label_override is not null or p.help_override is not null), '[]'::jsonb),
    'presets', case when ((select public.has_permission('participants.view_personal')) or (select public.has_permission('onboarding.design'))) then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'states', p.states)
        order by p.name, p.id)
        from public.intake_state_presets p where p.org_id = actor_org), '[]'::jsonb)
      else '[]'::jsonb end,
    -- Staff wording of the built-in screens and their hide switch (RAPP-612).
    'builtin_screens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'screen', b.screen, 'texts', b.texts,
        'is_deleted', b.is_deleted,
        'is_hidden', b.is_deleted or (b.is_hidden and private.builtin_screen_hideable(b.screen)))
        order by b.screen)
        from public.intake_builtin_screens b where b.org_id = actor_org), '[]'::jsonb),
    -- The wizard steps as staff arranged them (RAPP-612); null is the app's order.
    'flow_order', (
      select to_jsonb(f.step_order) from public.intake_flow_orders f where f.org_id = actor_org),
    -- The built-in questions that need an answer (RAPP-611).
    'required_questions', to_jsonb(private.required_intake_questions(actor_org)),
    -- The app terms she accepts (RAPP-613, RAPP-772).
    'terms', (
      select jsonb_build_object('id', v.id, 'version_number', v.version_number,
                                'content', private.app_terms_version_content(v),
                                'is_draft', v.published_at is null,
                                'form_id', private.app_terms_form_id(actor_org),
                                'legacy_compatible', private.app_terms_version_compatible(v))
        from private.app_terms_version_for(actor_org, (select auth.uid())) v
       where v.id is not null),
    -- The profile layout (RAPP-649): sections, fields and where each is asked.
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'key', s.key, 'title', s.title, 'sort_order', s.sort_order, 'is_builtin', s.is_builtin)
        order by s.sort_order, s.created_at)
        from public.profile_sections s where s.org_id = actor_org), '[]'::jsonb),
    'fields', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'section_id', f.section_id, 'kind', f.kind, 'survey_form_id', f.survey_form_id, 'system_key', f.system_key,
        'question_type', f.question_type, 'label', f.label, 'help', f.help, 'privacy', f.privacy,
        'read_permission', f.read_permission,
        -- Whether her answers are stored encrypted (RAPP-1028).
        'stored_encrypted', f.stored_encrypted,
        'default_required', f.default_required, 'settings', f.settings,
        'show_when_field_id', f.show_when_field_id, 'show_when_option_id', f.show_when_option_id,
        'sort_order', f.sort_order, 'is_archived', f.is_archived, 'created_at', f.created_at,
        'created_by', case when with_archived then f.created_by end,
        'created_by_name', case when with_archived then (
          select nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
            from public.profiles p where p.id = f.created_by) end,
        'has_answers', case when with_archived then private.field_has_answers(f.id) end,
        'options', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', o.id, 'key', o.key, 'label', o.label, 'sort_order', o.sort_order, 'is_archived', o.is_archived)
            order by o.sort_order, o.id)
            from public.custom_question_options o where o.question_id = f.id), '[]'::jsonb))
        order by f.sort_order, f.created_at)
        from public.profile_fields f
       where f.org_id = actor_org and (with_archived or not f.is_archived)
         -- A survey's questions only for the dashboard that asks for them (RAPP-929).
         and (p_with_surveys or f.kind <> 'survey')), '[]'::jsonb),
    'placements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'field_id', p.field_id, 'surface', p.surface,
        -- The entity form as an older build reads it: no screen, one order (RAPP-938).
        'screen_key', case when p.surface = 'entity_form' then null else p.screen_key end,
        'sort_order', case when p.surface = 'entity_form'
                           then coalesce((entity_places ->> p.id::text)::integer, p.sort_order)
                           else p.sort_order end,
        'required', p.required,
        'label_override', p.label_override, 'help_override', p.help_override)
        order by p.surface, p.screen_key, p.sort_order, p.created_at)
        from public.field_placements p
        join public.profile_fields f on f.id = p.field_id
       where p.org_id = actor_org and p.surface <> 'custom_form'
         and (with_archived or not f.is_archived)), '[]'::jsonb) || old_health_json,
    -- The blocks of each screen and of the entity form (RAPP-690).
    'blocks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'surface', b.surface,
        'screen_key', case when b.surface = 'entity_form' then null else b.screen_key end,
        'kind', b.kind, 'body', b.body, 'title', b.title, 'points', b.points,
        'sort_order', case when b.surface = 'entity_form'
                           then coalesce((entity_places ->> b.id::text)::integer, b.sort_order)
                           else b.sort_order end)
        order by b.surface, b.screen_key, b.sort_order, b.created_at)
        from public.form_blocks b where b.org_id = actor_org and b.surface <> 'custom_form'), '[]'::jsonb),
    -- Dades legals (RAPP-699): the consents and where each is asked.
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'key', c.key, 'system_key', c.system_key, 'name', c.name, 'body', c.body,
        'is_archived', c.is_archived)
        order by c.created_at, c.key)
        from public.consents c
       where c.org_id = actor_org and (with_archived or not c.is_archived)), '[]'::jsonb),
    'consent_placements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'consent_id', p.consent_id, 'surface', p.surface, 'screen_key', p.screen_key,
        'sort_order', p.sort_order, 'required', p.required)
        order by p.surface, p.screen_key, p.sort_order, p.created_at)
        from public.consent_placements p
        join public.consents c on c.id = p.consent_id and not c.is_archived
       where p.org_id = actor_org and p.surface <> 'custom_form'), '[]'::jsonb),
    -- The forms the team created (RAPP-700, RAPP-701), with their screens in order.
    'custom_forms', forms_json,
    'custom_form_placements', form_placements_json,
    'custom_form_blocks', form_blocks_json,
    'custom_form_consent_placements', form_consents_json,
    -- The referral form (RAPP-938): its screens and the screen of each of its
    -- fields and blocks, by id. An older build drops this key.
    'entity_form', (
      select jsonb_build_object(
        'id', f.id, 'name', f.name,
        'screens', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id, 'title', s.title, 'intro', s.intro, 'sort_order', s.sort_order, 'texts', s.texts)
            order by s.sort_order, s.created_at)
            from public.custom_form_screens s
           where s.form_id = f.id and not s.is_archived), '[]'::jsonb),
        'items', coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'screen_key', i.screen_key))
            from (select p.id, p.screen_key from public.field_placements p
                   where p.org_id = actor_org and p.surface = 'entity_form'
                  union all
                  select b.id, b.screen_key from public.form_blocks b
                   where b.org_id = actor_org and b.surface = 'entity_form') i), '[]'::jsonb))
        from public.custom_forms f
       where f.org_id = actor_org and f.system_key = 'entity_referral')
  )
  -- The suggestions form (RAPP-939) and the mentoring form (RAPP-940), for the
  -- dashboard only, as `feedback_form` and `mentoring_form`: their screens are
  -- in a form's own shape and their questions among the fields and form placements.
  || case when p_with_surveys
          -- Each form she sends when she wants, null where none (RAPP-973).
          then coalesce(on_demand_json, (select jsonb_object_agg(k.key || '_form', null)
                                           from unnest(private.on_demand_form_keys()) k(key)))
          else '{}'::jsonb end;
end;
$function$;
