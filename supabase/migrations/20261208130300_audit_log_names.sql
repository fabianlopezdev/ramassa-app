-- The audit log reads as names and labels a person understands (RAPP-1003).
--
-- 1. get_audit_log_page keeps its signature, permission check, filters,
--    cursor and page size, and still runs as the caller. Each row now also
--    carries:
--      - actor_name through private.display_name, the name rule of every other
--        staff screen. The inner join on the actor's profile goes, so a row is
--        never dropped from the RGPD record because the reader cannot read the
--        actor's profile row; an anonymised actor shows ''.
--      - target_name (a person or a season), target_title (a form or a survey,
--        localized jsonb), target_is_participant (the name may link to her
--        record), target_missing (the thing was erased or anonymised).
--      - field_labels: the labels of the profile fields whose ids are keys of
--        `changes`. Labels only, never answers.
--    Forms, surveys, seasons and profile fields are read as the caller under
--    their own RLS: a row the caller may not read gives null.
-- 2. get_audit_log_actors lists the people who appear as actors, for the
--    person filter of the dashboard.

create or replace function public.get_audit_log_page(
  p_actor_id uuid default null,
  p_action text default null,
  p_target_type text default null,
  p_target_id uuid default null,
  p_start_date date default null,
  p_end_date date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not (select public.has_permission('audit.view')) then
    raise insufficient_privilege using message = 'audit viewer requires admin access';
  end if;
  if p_page_size < 1 or p_page_size > 100 then
    raise invalid_parameter_value using message = 'audit page size must be between 1 and 100';
  end if;
  if (p_cursor_created_at is null) <> (p_cursor_id is null) then
    raise invalid_parameter_value using message = 'audit cursor is incomplete';
  end if;
  if p_start_date is not null and p_end_date is not null and p_start_date > p_end_date then
    raise invalid_datetime_format using message = 'invalid audit period';
  end if;

  with filtered as (
    select
      log.id,
      log.actor_id,
      -- Her names at the level the reader may read; '' when the person is
      -- anonymised, so the phone's schema (a string) keeps parsing.
      coalesce(private.display_name(log.actor_id), '') as actor_name,
      log.action,
      log.target_type,
      log.target_id,
      log.changes,
      log.created_at
    from public.audit_log log
    where log.org_id = (select public.current_org_id())
      and (p_actor_id is null or log.actor_id = p_actor_id)
      and (p_action is null or log.action = p_action)
      and (p_target_type is null or log.target_type = p_target_type)
      and (p_target_id is null or log.target_id = p_target_id)
      and (p_start_date is null or log.created_at >= p_start_date::timestamp at time zone 'Europe/Madrid')
      and (p_end_date is null or log.created_at < (p_end_date + 1)::timestamp at time zone 'Europe/Madrid')
      and (
        p_cursor_created_at is null
        or (log.created_at, log.id) < (p_cursor_created_at, p_cursor_id)
      )
    order by log.created_at desc, log.id desc
    limit p_page_size + 1
  ), page as (
    select * from filtered
    order by created_at desc, id desc
    limit p_page_size
  ), labelled as (
    select
      page.*,
      case page.target_type
        when 'profile' then private.display_name(page.target_id)
        when 'season' then (select season.name from public.seasons season where season.id = page.target_id)
      end as target_name,
      case page.target_type
        when 'custom_form' then (select form.name from public.custom_forms form where form.id = page.target_id)
        when 'survey' then (select survey.title from public.surveys survey where survey.id = page.target_id)
      end as target_title,
      coalesce(
        (select p.role in ('player', 'invited') and p.anonymized_at is null
           from public.profiles p
          where page.target_type = 'profile' and p.id = page.target_id),
        false) as target_is_participant,
      case when page.target_type in ('profile', 'season', 'custom_form', 'survey') then
        not exists (
          select 1 from public.profiles p
           where page.target_type = 'profile' and p.id = page.target_id and p.anonymized_at is null
          union all
          select 1 from public.seasons s
           where page.target_type = 'season' and s.id = page.target_id
          union all
          select 1 from public.custom_forms f
           where page.target_type = 'custom_form' and f.id = page.target_id
          union all
          select 1 from public.surveys v
           where page.target_type = 'survey' and v.id = page.target_id)
      else false end as target_missing,
      case when jsonb_typeof(page.changes) = 'object' then
        (select coalesce(jsonb_object_agg(field.id::text, field.label), '{}'::jsonb)
           from public.profile_fields field
          where field.org_id = (select public.current_org_id())
            and field.id::text in (select jsonb_object_keys(page.changes)))
      else '{}'::jsonb end as field_labels
    from page
  ), last_row as (
    select created_at, id from page order by created_at, id limit 1
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(labelled) order by created_at desc, id desc) from labelled), '[]'::jsonb),
    'has_more', (select count(*) from filtered) > p_page_size,
    'next_cursor_created_at', (select created_at from last_row),
    'next_cursor_id', (select id from last_row)
  ) into result;

  return result;
end;
$$;

revoke all on function public.get_audit_log_page(uuid, text, text, uuid, date, date, timestamptz, uuid, integer)
  from public, anon;
grant execute on function public.get_audit_log_page(uuid, text, text, uuid, date, date, timestamptz, uuid, integer)
  to authenticated;
comment on function public.get_audit_log_page(uuid, text, text, uuid, date, date, timestamptz, uuid, integer) is
  'Admin-only tenant audit viewer with actor, exact action, target, inclusive Europe/Madrid period filters, and stable created_at plus id cursor pagination. Each row carries the actor''s and the target''s names at the level the caller may read, form and survey titles, profile field labels for the keys of its changes, and whether the target still exists (RAPP-1003). Audit rows are retained for the life of the organization unless a documented legal retention policy supersedes that operational default.';

create or replace function public.get_audit_log_actors()
returns table (id uuid, name text)
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (select public.has_permission('audit.view')) then
    raise insufficient_privilege using message = 'audit viewer requires admin access';
  end if;
  return query
    select actors.actor_id, coalesce(private.display_name(actors.actor_id), '')
      from (select distinct log.actor_id
              from public.audit_log log
             where log.org_id = (select public.current_org_id())) actors
     order by 2;
end;
$$;

revoke all on function public.get_audit_log_actors() from public, anon;
grant execute on function public.get_audit_log_actors() to authenticated;
comment on function public.get_audit_log_actors() is
  'The people who appear as actors in the organization''s audit log, for the person filter (RAPP-1003). Names at the level the caller may read.';
