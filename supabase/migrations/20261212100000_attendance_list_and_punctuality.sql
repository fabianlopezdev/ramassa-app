-- 1. An activity's attendance list prints with chosen fields (RAPP-1033).
-- 2. Attendance records punctual or not punctual (RAPP-1032).
--
-- 1. THE LIST
--
-- WHY
--
-- The club is often asked for the names and document numbers of the players
-- who came to an activity, and today writes them out by hand. Staff now print
-- or download one session's list from its attendance page, choosing the
-- columns from Dades de les jugadores and whether to list every player of the
-- sheet or only those present.
--
-- HOW
--
-- The list is one more dataset of `create_data_export`, `attendance_list`, so
-- it follows the rules every export follows, in the one function that holds
-- them: a recent authenticator code, the staff member's export permission, a
-- reason and a confirmation for the full scope, the rate limit, and one line
-- in the audit list. A Sensitive field such as the document number only goes
-- in the full scope, with the permissions the full participants export asks
-- for. Answers are read the way the participants export reads them.
--
-- Three parameters are added at the end with defaults, so every existing call
-- reads as before: the session, the fields in the order asked, and whether to
-- list only the players marked present.

-- 2. PUNCTUALITY (RAPP-1032)
--
-- After "Present", staff may say whether she came on time: punctual, not
-- punctual, or nothing. Absent and excused marks carry no punctuality, and
-- marks from before this change read as unknown. The three states and every
-- figure stay as they were; the figures gain the two counts.
--
-- The value is a column of the mark, so it travels with the mark: the same
-- tap time decides between two devices, Realtime carries it, and the phone's
-- offline queue sends it. A mark that leaves "Present" loses it, so an older
-- phone that only knows the three states can never leave a stale value.
-- The reports read it for staff only: the player's own history shows none.

alter table public.attendance add column punctual boolean;
comment on column public.attendance.punctual is
  'After a Present mark, whether she came on time (RAPP-1032): true punctual, false not punctual, null not said. Always null for absent and excused.';
alter table public.attendance
  add constraint attendance_punctual_only_when_present
  check (punctual is null or status = 'present');

grant insert (punctual) on table public.attendance to authenticated;
grant update (punctual) on table public.attendance to authenticated;

create or replace function private.prepare_attendance_mark()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  actor_id uuid := (select auth.uid());
  actor_org_id uuid;
  occurrence_org_id uuid;
  participant_org_id uuid;
  participant_role text;
begin
  if not (select public.has_permission('attendance.mark')) then
    raise exception 'ATTENDANCE/STAFF_ONLY'
      using errcode = 'insufficient_privilege';
  end if;

  actor_org_id := (select public.current_org_id());

  select event_occurrences.org_id
  into occurrence_org_id
  from public.event_occurrences
  where event_occurrences.id = new.occurrence_id;

  select profiles.org_id, profiles.role
  into participant_org_id, participant_role
  from public.profiles
  where profiles.id = new.player_id;

  if occurrence_org_id is null or participant_org_id is null then
    raise exception 'ATTENDANCE/RELATED_ROW_NOT_FOUND'
      using errcode = 'foreign_key_violation';
  end if;

  if occurrence_org_id <> actor_org_id or participant_org_id <> actor_org_id then
    raise exception 'ATTENDANCE/WRONG_ORGANIZATION'
      using errcode = 'insufficient_privilege';
  end if;

  if participant_role <> 'player' then
    raise exception 'ATTENDANCE/PARTICIPANT_REQUIRED'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' and (
    new.org_id <> old.org_id
    or new.occurrence_id <> old.occurrence_id
    or new.player_id <> old.player_id
  ) then
    raise exception 'ATTENDANCE/IDENTITY_IMMUTABLE'
      using errcode = 'insufficient_privilege';
  end if;

  -- An offline retry can arrive after another device has already written a
  -- later tap. Returning OLD makes that retry succeed idempotently while
  -- preserving the authoritative status and marker together.
  if tg_op = 'UPDATE' and new.marked_at <= old.marked_at then
    return old;
  end if;

  -- Punctuality belongs to a Present mark only (RAPP-1032).
  if new.status <> 'present' then
    new.punctual := null;
  end if;

  new.org_id := actor_org_id;
  new.marked_by := actor_id;
  new.updated_at := now();
  return new;
end;
$$;

-- The narrow upsert with punctuality. The four-argument one stays for the
-- phones that do not send it yet; it leaves the stored value as it is, and
-- the trigger clears it when the mark leaves Present.
create or replace function public.mark_attendance(
  attendance_occurrence_id uuid,
  attendance_player_id uuid,
  attendance_status text,
  attendance_marked_at timestamptz,
  attendance_punctual boolean
)
returns public.attendance
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into public.attendance (occurrence_id, player_id, status, marked_at, punctual)
  values (
    attendance_occurrence_id,
    attendance_player_id,
    attendance_status,
    attendance_marked_at,
    attendance_punctual
  )
  on conflict (occurrence_id, player_id)
  do update set
    status = excluded.status,
    marked_at = excluded.marked_at,
    punctual = excluded.punctual
  returning attendance.*;
$$;

revoke all on function public.mark_attendance(uuid, uuid, text, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.mark_attendance(uuid, uuid, text, timestamptz, boolean)
  to authenticated;

-- The report rows carry punctuality for the team only, as the last column.
create or replace view public.attendance_report_rows with (security_invoker = true) as
select attendance.id as attendance_id,
    attendance.org_id,
    attendance.occurrence_id,
    occurrence.event_id,
    event.category_id,
    attendance.player_id,
    private.shown_name(profile.id, 'first_name') as first_name,
    private.shown_name(profile.id, 'last_name') as last_name,
    attendance.status,
    attendance.marked_at,
    occurrence.starts_at,
    occurrence.ends_at,
    event.title as event_title,
    event.location as event_location,
    category.name as category_name,
    category.color as category_color,
    (select private.is_test_player(attendance.player_id) as is_test_player) as is_test_account,
    -- The team members who read every mark (the select policy's staff branch).
    case when (select public.has_permission('attendance.mark'))
           or (select public.has_permission('attendance.reports'))
           or (select public.has_permission('participants.view'))
         then attendance.punctual end as punctual
   from public.attendance
     join public.event_occurrences occurrence on occurrence.id = attendance.occurrence_id and occurrence.org_id = attendance.org_id
     join public.events event on event.id = occurrence.event_id and event.org_id = occurrence.org_id
     join public.event_categories category on category.id = event.category_id and category.org_id = event.org_id
     join public.profiles profile on profile.id = attendance.player_id and profile.org_id = attendance.org_id;

-- Her totals gain the two counts, zero for a reader who is not staff.
create or replace view public.attendance_participant_stats
with (security_invoker = true)
as
select
  org_id,
  player_id,
  first_name,
  last_name,
  count(*) filter (where status = 'present')::integer as present_count,
  count(*) filter (where status = 'absent')::integer as absent_count,
  count(*) filter (where status = 'excused')::integer as excused_count,
  count(*)::integer as marked_count,
  coalesce(
    round(
      100.0 * count(*) filter (where status = 'present')
      / nullif(count(*) filter (where status in ('present', 'absent')), 0),
      2
    ),
    0.00
  ) as attendance_rate,
  max(starts_at) as latest_occurrence_at,
  count(*) filter (where punctual)::integer as punctual_count,
  count(*) filter (where not punctual)::integer as not_punctual_count
from public.attendance_report_rows
group by org_id, player_id, first_name, last_name;

-- 1. THE LIST (continued)

drop function public.create_data_export(text, text, text, date, date, text, boolean);

create function public.create_data_export(p_dataset text, p_scope text, p_format text, p_start_date date DEFAULT NULL::date, p_end_date date DEFAULT NULL::date, p_reason text DEFAULT NULL::text, p_confirmed boolean DEFAULT false, p_occurrence_id uuid DEFAULT NULL::uuid, p_field_ids uuid[] DEFAULT NULL::uuid[], p_present_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  actor_org uuid := (select public.current_org_id());
  export_id uuid := gen_random_uuid();
  export_columns jsonb;
  field_columns jsonb;
  export_rows jsonb;
  start_instant timestamptz;
  end_instant timestamptz;
begin
  perform private.require_recent_second_factor();
  if actor is null or actor_org is null or not (
    -- Custom answers (RAPP-307) need what the participants export needs.
    case (case when p_dataset in ('custom_answers', 'consents') then 'participants' else p_dataset end)
      when 'participants' then case
        when p_scope = 'full' then (select public.has_permission('export.participants_sensitive'))
          and (select public.has_permission('participants.view_sensitive'))
        else (select public.has_permission('export.participants'))
      end
      when 'attendance' then (select public.has_permission('export.attendance'))
      -- One session's list (RAPP-1033): the attendance permission, and for
      -- player fields what the participants export asks for that scope.
      when 'attendance_list' then (select public.has_permission('export.attendance'))
        and (case
          when p_scope = 'full' then (select public.has_permission('export.participants_sensitive'))
            and (select public.has_permission('participants.view_sensitive'))
          when coalesce(cardinality(p_field_ids), 0) = 0 then true
          else (select public.has_permission('export.participants'))
        end)
      when 'events' then (select public.has_permission('export.events'))
      -- An unknown dataset falls through to the validation below for anyone
      -- who may export something, so the error names the real problem.
      else (select public.has_permission('export.participants'))
        or (select public.has_permission('export.attendance'))
        or (select public.has_permission('export.events'))
    end
  ) then
    raise insufficient_privilege using message = 'data exports require admin access';
  end if;
  if p_dataset not in ('participants', 'custom_answers', 'consents', 'attendance', 'attendance_list', 'events') then
    raise invalid_parameter_value using message = 'unsupported export dataset';
  end if;
  if p_scope not in ('default', 'full') then
    raise invalid_parameter_value using message = 'unsupported export scope';
  end if;
  if p_format not in ('csv', 'xlsx') then
    raise invalid_parameter_value using message = 'unsupported export format';
  end if;
  if p_start_date is not null and p_end_date is not null and p_start_date > p_end_date then
    raise invalid_datetime_format using message = 'invalid export period';
  end if;
  if p_scope = 'full' and not p_confirmed then
    raise invalid_parameter_value using message = 'full export requires explicit confirmation';
  end if;
  if p_scope = 'full' and length(btrim(coalesce(p_reason, ''))) < 10 then
    raise invalid_parameter_value using message = 'full export requires a reason of at least 10 characters';
  end if;
  if length(coalesce(p_reason, '')) > 500 then
    raise invalid_parameter_value using message = 'export reason is too long';
  end if;
  if (
    select count(*)
    from public.audit_log log
    where log.actor_id = actor
      and log.action like 'data_export.%'
      and log.created_at >= now() - interval '1 minute'
  ) >= 5 then
    raise sqlstate '42901' using message = 'export rate limit exceeded';
  end if;

  if p_dataset = 'attendance_list' then
    if p_occurrence_id is null or not exists (
      select 1 from public.event_occurrences occurrence
       where occurrence.id = p_occurrence_id and occurrence.org_id = actor_org
    ) then
      raise invalid_parameter_value using message = 'unknown attendance session';
    end if;
    -- Every field asked for is one of Dades de les jugadores the caller may
    -- read at this scope: a Sensitive field only in the full scope.
    if exists (
      select 1
        from unnest(coalesce(p_field_ids, array[]::uuid[])) as asked(id)
        left join public.profile_fields f
          on f.id = asked.id and f.org_id = actor_org and f.kind <> 'survey' and not f.is_archived
         and f.system_key is distinct from 'first_name' and f.system_key is distinct from 'last_name'
       where f.id is null
          or (p_scope <> 'full' and f.privacy = 'sensitive')
          or (f.read_permission is not null and not (select public.has_permission(f.read_permission)))
    ) or coalesce(cardinality(p_field_ids), 0)
         <> (select count(distinct asked.id) from unnest(coalesce(p_field_ids, array[]::uuid[])) as asked(id))
    then
      raise invalid_parameter_value using message = 'unsupported attendance list field';
    end if;
  end if;

  start_instant := case
    when p_start_date is null then null
    else p_start_date::timestamp at time zone 'Europe/Madrid'
  end;
  end_instant := case
    when p_end_date is null then null
    else (p_end_date + 1)::timestamp at time zone 'Europe/Madrid'
  end;

  if p_dataset = 'participants' then
    -- One column per field (RAPP-662, D9): her names and account, then every
    -- field of Dades de les jugadores in its order, by its system key or its
    -- Catalan name. The level decides: the default scope holds Normal and
    -- Personal fields, the full scope Sensitive ones too. Each value is her
    -- current answer (this season's for a seasonal field) as text, the way
    -- the custom answers export writes it.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', named.id, 'column_name', named.column_name, 'season_key', named.season_key)
             order by named.section_order, named.sort_order, named.id), '[]'::jsonb)
      into field_columns
      from (
        select f.id, s.sort_order as section_order, f.sort_order,
               case when private.field_is_seasonal(f.id)
                    then private.current_season_id(f.org_id)
                    else '00000000-0000-0000-0000-000000000000'::uuid end as season_key,
               -- Two fields with one name, or a name a fixed column has, get
               -- the start of their id so no column hides another.
               case when count(*) over (partition by coalesce(f.system_key, f.label ->> 'ca')) > 1
                      or coalesce(f.system_key, f.label ->> 'ca')
                         in ('id', 'first_name', 'last_name', 'preferred_language', 'is_active', 'created_at')
                    then coalesce(f.system_key, f.label ->> 'ca') || ' (' || left(f.id::text, 8) || ')'
                    else coalesce(f.system_key, f.label ->> 'ca') end as column_name
          from public.profile_fields f
          join public.profile_sections s on s.id = f.section_id
         where f.org_id = actor_org
           and f.kind <> 'survey'
           -- Her names are columns of their own (D2).
           and f.system_key is distinct from 'first_name'
           and f.system_key is distinct from 'last_name'
           and (p_scope = 'full' or f.privacy <> 'sensitive')
           -- Her health only for someone with the health permission (RAPP-698).
           and (f.read_permission is null or (select public.has_permission(f.read_permission)))
      ) named;
    export_columns := '["id","first_name","last_name","preferred_language"]'::jsonb
      || coalesce((select jsonb_agg(c -> 'column_name' order by ordinality)
                     from jsonb_array_elements(field_columns) with ordinality as listed(c, ordinality)), '[]'::jsonb)
      || '["is_active","created_at"]'::jsonb;
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'id', profile.id,
               'first_name', private.shown_name(profile.id, 'first_name'),
               'last_name', private.shown_name(profile.id, 'last_name'),
               'preferred_language', profile.preferred_language,
               'is_active', profile.is_active,
               'created_at', profile.created_at)
             || coalesce((
               select jsonb_object_agg(
                        c.column_name,
                        private.custom_answer_text(
                          field, coalesce(answer.value, (public.decrypt_field(answer.value_encrypted))::jsonb)))
                 from jsonb_to_recordset(field_columns) as c(id uuid, column_name text, season_key uuid)
                 join public.profile_fields field on field.id = c.id
                 join public.custom_answers answer
                   on answer.profile_id = profile.id and answer.question_id = c.id
                  and answer.season_key = c.season_key), '{}'::jsonb)
             order by private.shown_name(profile.id, 'last_name'), private.shown_name(profile.id, 'first_name'), profile.id), '[]'::jsonb)
    into export_rows
    from public.profiles profile
    where profile.org_id = actor_org
      and profile.role = 'player'
      and not profile.is_test_account;
  elsif p_dataset = 'custom_answers' then
    -- Answers to every field (RAPP-307, RAPP-662), one row per answer. The
    -- default scope holds Normal and Personal answers; Sensitive answers only
    -- the full scope, which needs participants.view_sensitive above.
    export_columns := '["participant_id","first_name","last_name","section","question","privacy","season","answer","answered_at"]'::jsonb;
    select coalesce(jsonb_agg(jsonb_build_object(
      'participant_id', profile.id,
      'first_name', private.shown_name(profile.id, 'first_name'),
      'last_name', private.shown_name(profile.id, 'last_name'),
      'section', section.title ->> 'ca',
      'question', field.label ->> 'ca',
      'privacy', field.privacy,
      'season', season.name,
      'answer', private.custom_answer_text(
        field, coalesce(answer.value, (public.decrypt_field(answer.value_encrypted))::jsonb)),
      'answered_at', answer.answered_at
    ) order by private.shown_name(profile.id, 'last_name'), private.shown_name(profile.id, 'first_name'), profile.id, section.sort_order, field.sort_order,
             season.starts_on), '[]'::jsonb)
    into export_rows
    from public.custom_answers answer
    -- Her Fitxa: every field, in the section the team reads it (RAPP-656).
    join public.profile_fields field on field.id = answer.question_id
    join public.profile_sections section on section.id = field.section_id
    join public.profiles profile on profile.id = answer.profile_id
    left join public.seasons season on season.id = answer.season_id
    where answer.org_id = actor_org
      and profile.role = 'player'
      and not profile.is_test_account
      and (p_scope = 'full' or field.privacy <> 'sensitive')
      and (field.read_permission is null or (select public.has_permission(field.read_permission)));
  elsif p_dataset = 'consents' then
    -- Every consent decision with the words she was shown (RAPP-614): one row
    -- per decision, signing and later changes alike. No health answer, no
    -- signature: a consent's wording is the organization's own text.
    export_columns := '["participant_id","first_name","last_name","season","version","consent_key","consent","language","required","granted","method","decided_at"]'::jsonb;
    select coalesce(jsonb_agg(jsonb_build_object(
      'participant_id', profile.id,
      'first_name', private.shown_name(profile.id, 'first_name'),
      'last_name', private.shown_name(profile.id, 'last_name'),
      'season', season.name,
      'version', version.version_number,
      'consent_key', event.consent_key,
      'consent', event.wording,
      'language', event.language,
      'required', event.required,
      'granted', event.granted,
      'method', event.method,
      'decided_at', event.decided_at
    ) order by private.shown_name(profile.id, 'last_name'), private.shown_name(profile.id, 'first_name'), profile.id, event.decided_at, event.id), '[]'::jsonb)
    into export_rows
    from public.consent_events event
    join public.profiles profile on profile.id = event.profile_id
    left join public.authorization_versions version on version.id = event.version_id
    left join public.seasons season on season.id = version.season_id
    where event.org_id = actor_org
      and profile.role = 'player'
      and not profile.is_test_account
      and (start_instant is null or event.decided_at >= start_instant)
      and (end_instant is null or event.decided_at < end_instant);
  elsif p_dataset = 'attendance' then
    export_columns := '["attendance_id","occurrence_id","event_id","category_id","player_id","first_name","last_name","status","punctual","marked_at","starts_at","ends_at","event_title_ca","event_title_es","event_title_en","event_title_fr","event_title_ar","event_title_fa","event_location","category_name_ca","category_name_es","category_name_en","category_name_fr","category_name_ar","category_name_fa"]'::jsonb;
    select coalesce(jsonb_agg(jsonb_build_object(
      'attendance_id', report.attendance_id,
      'occurrence_id', report.occurrence_id,
      'event_id', report.event_id,
      'category_id', report.category_id,
      'player_id', report.player_id,
      'first_name', report.first_name,
      'last_name', report.last_name,
      'status', report.status,
      'punctual', report.punctual,
      'marked_at', report.marked_at,
      'starts_at', report.starts_at,
      'ends_at', report.ends_at,
      'event_title_ca', report.event_title ->> 'ca',
      'event_title_es', report.event_title ->> 'es',
      'event_title_en', report.event_title ->> 'en',
      'event_title_fr', report.event_title ->> 'fr',
      'event_title_ar', report.event_title ->> 'ar',
      'event_title_fa', report.event_title ->> 'fa',
      'event_location', report.event_location,
      'category_name_ca', report.category_name ->> 'ca',
      'category_name_es', report.category_name ->> 'es',
      'category_name_en', report.category_name ->> 'en',
      'category_name_fr', report.category_name ->> 'fr',
      'category_name_ar', report.category_name ->> 'ar',
      'category_name_fa', report.category_name ->> 'fa'
    ) order by report.starts_at, report.last_name, report.first_name, report.attendance_id), '[]'::jsonb)
    into export_rows
    from public.attendance_report_rows report
    where report.org_id = actor_org
      and not report.is_test_account
      and (start_instant is null or report.starts_at >= start_instant)
      and (end_instant is null or report.starts_at < end_instant);
  elsif p_dataset = 'attendance_list' then
    -- One session's list (RAPP-1033): the players its sheet shows, by name,
    -- with her mark and the fields asked for, in the order they were asked.
    -- A field's column is its id; the dashboard and the phone label it.
    -- Each value is read the way the participants export reads it.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', f.id, 'column_name', f.id::text,
             'season_key', case when private.field_is_seasonal(f.id)
                                then private.current_season_id(f.org_id)
                                else '00000000-0000-0000-0000-000000000000'::uuid end)
             order by asked.ordinality), '[]'::jsonb)
      into field_columns
      from unnest(coalesce(p_field_ids, array[]::uuid[])) with ordinality as asked(id, ordinality)
      join public.profile_fields f on f.id = asked.id;
    export_columns := '["first_name","last_name","status","punctual"]'::jsonb
      || coalesce((select jsonb_agg(c -> 'column_name' order by ordinality)
                     from jsonb_array_elements(field_columns) with ordinality as listed(c, ordinality)), '[]'::jsonb);
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'first_name', private.shown_name(profile.id, 'first_name'),
               'last_name', private.shown_name(profile.id, 'last_name'),
               'status', mark.status,
               'punctual', mark.punctual)
             || coalesce((
               select jsonb_object_agg(
                        c.column_name,
                        private.custom_answer_text(
                          field, coalesce(answer.value, (public.decrypt_field(answer.value_encrypted))::jsonb)))
                 from jsonb_to_recordset(field_columns) as c(id uuid, column_name text, season_key uuid)
                 join public.profile_fields field on field.id = c.id
                 join public.custom_answers answer
                   on answer.profile_id = profile.id and answer.question_id = c.id
                  and answer.season_key = c.season_key), '{}'::jsonb)
             order by private.shown_name(profile.id, 'first_name'), private.shown_name(profile.id, 'last_name'), profile.id), '[]'::jsonb)
    into export_rows
    from public.event_occurrences occurrence
    join public.profiles profile
      on profile.org_id = occurrence.org_id and profile.role = 'player'
    left join public.attendance mark
      on mark.occurrence_id = occurrence.id and mark.player_id = profile.id
    where occurrence.id = p_occurrence_id
      -- The players the session's sheet lists: every active player and
      -- anyone signed up.
      and (profile.is_active or exists (
        select 1 from public.event_signups signup
         where signup.event_id = occurrence.event_id and signup.player_id = profile.id
           and signup.state <> 'cancelled'))
      and (not p_present_only or mark.status = 'present');
  else
    export_columns := '["id","category_id","title_ca","title_es","title_en","title_fr","title_ar","title_fa","location","starts_at","ends_at","time_zone","status","signup_mode","max_participants","created_at"]'::jsonb;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', event.id,
      'category_id', event.category_id,
      'title_ca', event.title ->> 'ca',
      'title_es', event.title ->> 'es',
      'title_en', event.title ->> 'en',
      'title_fr', event.title ->> 'fr',
      'title_ar', event.title ->> 'ar',
      'title_fa', event.title ->> 'fa',
      'location', event.location,
      'starts_at', event.starts_at,
      'ends_at', event.ends_at,
      'time_zone', event.time_zone,
      'status', event.status,
      'signup_mode', event.signup_mode,
      'max_participants', event.max_participants,
      'created_at', event.created_at
    ) order by event.starts_at, event.id), '[]'::jsonb)
    into export_rows
    from public.events event
    where event.org_id = actor_org
      and (start_instant is null or event.starts_at >= start_instant)
      and (end_instant is null or event.starts_at < end_instant);
  end if;

  insert into public.audit_log (id, org_id, actor_id, action, target_type, target_id, changes)
  values (
    gen_random_uuid(), actor_org, actor, 'data_export.' || p_scope, 'data_export', export_id,
    jsonb_strip_nulls(jsonb_build_object(
      'dataset', p_dataset,
      'format', p_format,
      'scope', p_scope,
      'start_date', p_start_date,
      'end_date', p_end_date,
      'occurrence_id', p_occurrence_id,
      'reason', case when p_scope = 'full' then btrim(p_reason) else null end,
      'row_count', jsonb_array_length(export_rows)
    ))
    -- Each field a session's list held, by its id, so the audit list names it.
    || coalesce((select jsonb_object_agg(asked.id::text, true)
                   from unnest(p_field_ids) as asked(id)
                  where p_dataset = 'attendance_list'), '{}'::jsonb)
  );

  return jsonb_build_object(
    'version', 1,
    'export_id', export_id,
    'dataset', p_dataset,
    'scope', p_scope,
    'format', p_format,
    'generated_at', now(),
    'columns', export_columns,
    'rows', export_rows
  );
end;
$function$;

revoke all on function public.create_data_export(text, text, text, date, date, text, boolean, uuid, uuid[], boolean)
  from public, anon;
grant execute on function public.create_data_export(text, text, text, date, date, text, boolean, uuid, uuid[], boolean)
  to authenticated;
comment on function public.create_data_export(text, text, text, date, date, text, boolean, uuid, uuid[], boolean) is
  'The one guarded function that owns every data export, a session''s attendance list included (RAPP-1033): recent second factor, permission per dataset and scope, rate limit and an audit row.';
