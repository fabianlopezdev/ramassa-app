-- Outside mentors reach the mentoring requests assigned to them, and nothing else (RAPP-1045).
--
-- WHY
--
-- In the demo of 2026-12-09 the club asked that mentors who are not part of
-- the club's own team enter the dashboard and schedule mentoring sessions for
-- the players they have. Until now one permission, `mentoring.manage`, opened
-- every request of the organisation, with its private detail decrypted. The
-- owner's decision for this build: an outside mentor sees and schedules only
-- the requests assigned to her. The database is the gate.
--
-- WHO READS WHAT BEFORE THIS MIGRATION
--
--   * The player: her own requests (`list_own_mentoring_requests`, the row
--     policy on `player_id`).
--   * A holder of `mentoring.manage`: every row of `mentoring_requests` in her
--     organisation (row policy), every request with the topic detail, the
--     team's notes and the player's answers decrypted
--     (`list_staff_mentoring_requests`), and she schedules, reassigns and
--     completes any of them.
--   * Any other team member: no row, no decrypted text (`decrypt_field` is not
--     callable by clients since 20261021220000).
--
-- WHAT THIS MIGRATION DOES
--
--   1. A permission, `mentoring.manage_assigned`, and a built-in profile,
--      `mentor` ("Mentora"), that holds only it. Admin holds it too, as it
--      holds every permission. Staff keeps the full `mentoring.manage`.
--   2. `private.may_handle_mentoring_request(assigned)`: a holder of
--      `mentoring.manage` handles every request; a holder of
--      `mentoring.manage_assigned` handles a request assigned to her. The row
--      policy, the staff list, scheduling and completing all ask it.
--   3. A request can be assigned before it has a date, so a coordinator hands
--      it to a mentor and the mentor schedules it: `assign_mentoring_request`
--      (coordinators only). A mentor schedules only for herself and never
--      reassigns.
--   4. `list_mentoring_staff`: who a request can be given to, the people who
--      hold either mentoring permission. A mentor reads only herself.
--   5. The narrow profiles read no real player's rows: `limited_to_test_players`,
--      which already shuts the onboarding design role out of every player
--      profile row, forum post, reply, photo, story and the player preview
--      session, now also counts `mentoring.manage_assigned` as narrow.
--   6. The player's name on a request assigned to her mentor: shown while the
--      name field stays at the Normal level, the level her teammates read it at.
--      Any higher level keeps the member label (`private.shown_name`).

-- 1. The permission and the profile ------------------------------------------------------------------------

update public.permissions set sort_order = sort_order + 1000;
-- permission-catalog:start
insert into public.permissions (code, area, sort_order) values
  ('participants.view', 'participants', 1),
  ('participants.view_personal', 'participants', 2),
  ('participants.view_sensitive', 'participants', 3),
  ('participants.view_health', 'participants', 4),
  ('consents.collect', 'participants', 5),
  ('participants.notes', 'participants', 6),
  ('participants.invite', 'participants', 7),
  ('participants.deactivate', 'participants', 8),
  ('rgpd.erase', 'participants', 9),
  ('test_players.manage', 'participants', 10),
  ('equipment.handover', 'material', 11),
  ('equipment.receive', 'material', 12),
  ('equipment.count', 'material', 13),
  ('equipment.items', 'material', 14),
  ('attendance.mark', 'attendance', 15),
  ('attendance.reports', 'attendance', 16),
  ('announcements.edit', 'content', 17),
  ('announcements.publish', 'content', 18),
  ('events.edit', 'content', 19),
  ('events.publish', 'content', 20),
  ('knowledge.edit', 'content', 21),
  ('knowledge.publish', 'content', 22),
  ('services.edit', 'content', 23),
  ('services.publish', 'content', 24),
  ('services.review', 'content', 25),
  ('forum.moderate', 'community', 26),
  ('gallery.moderate', 'community', 27),
  ('messages.inbox', 'community', 28),
  ('mentoring.manage', 'community', 29),
  ('mentoring.manage_assigned', 'community', 30),
  ('incidents.manage', 'community', 31),
  ('feedback.view', 'community', 32),
  ('surveys.manage', 'community', 33),
  ('surveys.results', 'community', 34),
  ('notifications.send', 'community', 35),
  ('referrals.manage', 'entities', 36),
  ('entities.manage', 'entities', 37),
  ('impact.view', 'impact', 38),
  ('export.participants', 'impact', 39),
  ('export.participants_sensitive', 'impact', 40),
  ('export.attendance', 'impact', 41),
  ('export.events', 'impact', 42),
  ('audit.view', 'impact', 43),
  ('settings.organization', 'settings', 44),
  ('onboarding.design', 'settings', 45),
  ('settings.branding', 'settings', 46),
  ('settings.documents', 'settings', 47),
  ('team.manage', 'settings', 48)
on conflict (code) do update set area = excluded.area, sort_order = excluded.sort_order;
-- permission-catalog:end

alter table public.permission_preset_defaults
  drop constraint permission_preset_defaults_builtin_key_check;
alter table public.permission_preset_defaults
  add constraint permission_preset_defaults_builtin_key_check
  check (builtin_key in ('coach', 'staff', 'admin', 'onboarding_design', 'mentor'));
alter table public.permission_presets
  drop constraint permission_presets_builtin_key_check;
alter table public.permission_presets
  add constraint permission_presets_builtin_key_check
  check (builtin_key in ('coach', 'staff', 'admin', 'onboarding_design', 'mentor'));

-- permission-preset-defaults:start
insert into public.permission_preset_defaults (builtin_key, permission_code) values
  ('mentor', 'mentoring.manage_assigned')
on conflict do nothing;
-- permission-preset-defaults:end
-- Admin holds every permission.
insert into public.permission_preset_defaults (builtin_key, permission_code) values
  ('admin', 'mentoring.manage_assigned')
on conflict do nothing;

create or replace function private.create_builtin_permission_presets(p_org_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  insert into public.permission_presets (org_id, builtin_key)
  select p_org_id, key
    from unnest(array['coach', 'staff', 'admin', 'onboarding_design', 'mentor']) as key
  on conflict (org_id, builtin_key) do nothing;

  insert into public.permission_preset_permissions (org_id, preset_id, permission_code)
  select p_org_id, preset.id, product_default.permission_code
  from public.permission_presets as preset
  join public.permission_preset_defaults as product_default
    on product_default.builtin_key = preset.builtin_key
  where preset.org_id = p_org_id
  on conflict do nothing;
end;
$$;

-- Existing organisations: the new profile, Admin's new permission, and the
-- admins themselves.
do $$
declare
  organization record;
begin
  for organization in select id from public.organizations loop
    perform private.create_builtin_permission_presets(organization.id);
  end loop;
end;
$$;
insert into public.team_member_permissions (org_id, profile_id, permission_code)
select access.org_id, access.profile_id, 'mentoring.manage_assigned'
  from public.team_member_access access
  join public.permission_presets preset on preset.id = access.preset_id
 where preset.builtin_key = 'admin'
union
select profile.org_id, profile.id, 'mentoring.manage_assigned'
  from public.profiles profile
 where profile.role = 'admin'
on conflict do nothing;

-- 2. Who handles a request -------------------------------------------------------------------------------

-- The signed-in person handles this request: a coordinator any request, a
-- mentor a request assigned to her.
create function private.may_handle_mentoring_request(p_assigned_staff_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- An unassigned request (null) belongs to no mentor, so the answer is false.
  select (select public.has_permission('mentoring.manage'))
      or (
        p_assigned_staff_id is not null
        and p_assigned_staff_id = (select auth.uid())
        and (select public.has_permission('mentoring.manage_assigned'))
      );
$$;
comment on function private.may_handle_mentoring_request is
  'True for a holder of mentoring.manage, and for a holder of mentoring.manage_assigned on a request assigned to her (RAPP-1045).';
-- The row policy calls it as the signed-in person. The private schema is not
-- exposed by the API, so it is no callable endpoint.
revoke all on function private.may_handle_mentoring_request(uuid) from public, anon;
grant execute on function private.may_handle_mentoring_request(uuid) to authenticated;

-- Whether someone else can be given a request: an active team member who
-- holds either mentoring permission.
create function private.can_take_mentoring(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.profile_has_permission(p_profile_id, 'mentoring.manage')
      or private.profile_has_permission(p_profile_id, 'mentoring.manage_assigned');
$$;
revoke all on function private.can_take_mentoring(uuid) from public, anon, authenticated;

alter policy mentoring_requests_select_owner_or_staff on public.mentoring_requests
  using (
    org_id = (select public.current_org_id())
    and (
      player_id = (select auth.uid())
      or private.may_handle_mentoring_request(assigned_staff_id)
    )
  );

-- 3. A request is assigned before it has a date ------------------------------------------------------------

alter table public.mentoring_requests drop constraint mentoring_requests_schedule_shape;
alter table public.mentoring_requests add constraint mentoring_requests_schedule_shape check (
  (status = 'requested' and scheduled_at is null and completed_at is null)
  or (status = 'scheduled' and scheduled_at is not null and assigned_staff_id is not null and completed_at is null)
  or (status = 'completed' and scheduled_at is not null and assigned_staff_id is not null and completed_at is not null)
  or (status = 'cancelled' and completed_at is null)
);

-- A coordinator gives an open request to a team member who takes mentoring,
-- or takes it back (null). A scheduled request changes hands by scheduling it
-- again, which tells the player.
create function public.assign_mentoring_request(p_request_id uuid, p_assigned_staff_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_org uuid := (select public.current_org_id());
  request public.mentoring_requests%rowtype;
begin
  if actor_org is null or not (select public.has_permission('mentoring.manage')) then
    raise exception 'only a mentoring coordinator assigns a request'
      using errcode = 'insufficient_privilege';
  end if;

  select row.* into request
  from public.mentoring_requests as row
  where row.org_id = actor_org and row.id = p_request_id
  for update;
  if not found then
    raise no_data_found using message = 'mentoring request not found';
  end if;

  if request.status <> 'requested'
    or (
      p_assigned_staff_id is not null
      and not exists (
        select 1 from public.profiles as staff
        where staff.org_id = actor_org
          and staff.id = p_assigned_staff_id
          and staff.is_active
          and private.can_take_mentoring(staff.id)
      )
    )
  then
    raise check_violation using message = 'invalid mentoring assignment';
  end if;

  update public.mentoring_requests
     set assigned_staff_id = p_assigned_staff_id
   where id = request.id;
end;
$$;
revoke all on function public.assign_mentoring_request(uuid, uuid) from public, anon;
grant execute on function public.assign_mentoring_request(uuid, uuid) to authenticated, service_role;

-- 4. Who a request can be given to ---------------------------------------------------------------------------

create function public.list_mentoring_staff()
returns table (id uuid, first_name text, last_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select staff.id, staff.first_name, staff.last_name
  from public.profiles as staff
  where staff.org_id = (select public.current_org_id())
    and staff.is_active
    -- Holding a permission already means an active team account.
    and private.can_take_mentoring(staff.id)
    and (
      (select public.has_permission('mentoring.manage'))
      or (
        staff.id = (select auth.uid())
        and (select public.has_permission('mentoring.manage_assigned'))
      )
    )
  order by staff.first_name, staff.last_name, staff.id;
$$;
revoke all on function public.list_mentoring_staff() from public, anon;
grant execute on function public.list_mentoring_staff() to authenticated, service_role;

-- 5. The narrow profiles read no real player -----------------------------------------------------------------

-- True for a team member whose every permission is a narrow one: the
-- onboarding design pair (RAPP-615) or the mentor's own requests (RAPP-1045).
-- Every caller of this function uses it to refuse: the player profile rows,
-- the community rows through `sees_only_test_players`, the player preview
-- session, and the screens that read them.
create or replace function private.limited_to_test_players()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.my_permissions() as held(code)
            where held.code in ('test_players.manage', 'onboarding.design', 'mentoring.manage_assigned'))
     and not exists (
           select 1 from public.my_permissions() as held(code)
            where held.code not in ('test_players.manage', 'onboarding.design', 'mentoring.manage_assigned'));
$$;
comment on function private.limited_to_test_players is
  'True for a team member limited to narrow permissions (onboarding design, test players, the mentor''s own requests): she reads no real player''s rows (RAPP-615, RAPP-1045).';

-- 6. The staff list -----------------------------------------------------------------------------------------

-- Her name as her assigned mentor reads it: her name while the name field is
-- at the Normal level, else what anyone without the participants' permission
-- reads (the member label).
create function private.mentoring_player_name(
  p_player_id uuid, p_assigned_staff_id uuid, p_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_assigned_staff_id = (select auth.uid())
     and exists (
       select 1
         from public.profiles as player
         join public.profile_fields as field
           on field.org_id = player.org_id and field.system_key = p_key
        where player.id = p_player_id
          and player.anonymized_at is null
          and field.privacy = 'normal'
     )
    then coalesce(private.name_answer_text(p_player_id, p_key), private.shown_name(p_player_id, p_key))
    else private.shown_name(p_player_id, p_key)
  end;
$$;
revoke all on function private.mentoring_player_name(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.list_staff_mentoring_requests()
 RETURNS TABLE(id uuid, player_id uuid, player_first_name text, player_last_name text, topic text, topic_detail text, preferred_date date, preferred_time time without time zone, status text, scheduled_at timestamp with time zone, assigned_staff_id uuid, assigned_staff_name text, staff_notes text, completed_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, answers jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    request.id,
    request.player_id,
    private.mentoring_player_name(player.id, request.assigned_staff_id, 'first_name'),
    private.mentoring_player_name(player.id, request.assigned_staff_id, 'last_name'),
    request.topic,
    case
      when request.topic_detail_encrypted is null then null
      else public.decrypt_field(request.topic_detail_encrypted)
    end,
    request.preferred_date,
    request.preferred_time,
    request.status,
    request.scheduled_at,
    request.assigned_staff_id,
    case
      when staff.id is null then null
      else concat_ws(' ', staff.first_name, staff.last_name)
    end,
    case
      when request.staff_notes_encrypted is null then null
      else public.decrypt_field(request.staff_notes_encrypted)
    end,
    request.completed_at,
    request.created_at,
    request.updated_at,
    -- Her answers to the questions staff added (RAPP-940); none before them.
    coalesce(public.decrypt_field(request.answers_encrypted)::jsonb, '[]'::jsonb)
  from public.mentoring_requests as request
  join public.profiles as player
    on player.org_id = request.org_id
   and player.id = request.player_id
  left join public.profiles as staff
    on staff.org_id = request.org_id
   and staff.id = request.assigned_staff_id
  where request.org_id = (select public.current_org_id())
    -- A coordinator reads every request, a mentor the ones assigned to her (RAPP-1045).
    and private.may_handle_mentoring_request(request.assigned_staff_id)
  order by
    case request.status
      when 'requested' then 0
      when 'scheduled' then 1
      when 'completed' then 2
      else 3
    end,
    request.created_at,
    request.id;
$function$;

-- 7. Scheduling and completing -------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.schedule_mentoring_request(p_request_id uuid, p_scheduled_at timestamp with time zone, p_assigned_staff_id uuid, p_staff_notes text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  actor_org uuid := public.current_org_id();
  coordinates boolean := public.has_permission('mentoring.manage');
  request public.mentoring_requests%rowtype;
  normalized_notes text := nullif(btrim(p_staff_notes), '');
  notification_kind text;
  notification_id uuid;
  publication_id uuid;
begin
  if actor_org is null
    or not (coordinates or public.has_permission('mentoring.manage_assigned'))
  then
    raise exception 'only staff may schedule mentoring'
      using errcode = 'insufficient_privilege';
  end if;

  select row.* into request
  from public.mentoring_requests as row
  where row.org_id = actor_org and row.id = p_request_id
  for update;

  -- A mentor reaches only the requests assigned to her: another one does not
  -- exist for her (RAPP-1045).
  if not found or not (coordinates or request.assigned_staff_id is not distinct from actor) then
    raise no_data_found using message = 'mentoring request not found';
  end if;

  -- A mentor schedules her requests for herself and never hands one on.
  if not coordinates and p_assigned_staff_id is distinct from actor then
    raise exception 'only a mentoring coordinator assigns a request'
      using errcode = 'insufficient_privilege';
  end if;

  if request.status not in ('requested', 'scheduled')
    or p_scheduled_at <= now()
    or normalized_notes is not null and length(normalized_notes) > 2000
    or not exists (
      select 1 from public.profiles as staff
      where staff.org_id = actor_org
        and staff.id = p_assigned_staff_id
        and private.can_take_mentoring(staff.id)
        and staff.is_active
    )
  then
    raise check_violation using message = 'invalid mentoring schedule';
  end if;

  notification_kind := case when request.status = 'requested' then 'scheduled' else 'changed' end;

  update public.mentoring_requests
  set
    status = 'scheduled',
    scheduled_at = p_scheduled_at,
    assigned_staff_id = p_assigned_staff_id,
    staff_notes_encrypted = case
      when normalized_notes is null then null
      else public.encrypt_field(normalized_notes)
    end,
    completed_at = null
  where id = request.id;

  insert into public.mentoring_notification_events (
    org_id, request_id, recipient_id, kind
  ) values (
    request.org_id, request.id, request.player_id, notification_kind
  )
  returning id into notification_id;

  insert into public.push_publications (
    org_id, content_type, content_id, recipient_id, scheduled_for, state
  ) values (
    request.org_id,
    'mentoring_update',
    notification_id,
    request.player_id,
    now(),
    'processing'
  )
  returning id into publication_id;

  insert into public.push_deliveries (
    org_id, publication_id, push_token_id, recipient_id, language, next_attempt_at
  )
  select
    request.org_id,
    publication_id,
    push_token.id,
    player.id,
    case
      when player.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
        then player.preferred_language
      else 'ca'
    end,
    now()
  from public.profiles as player
  join public.push_tokens as push_token on push_token.user_id = player.id
  where player.org_id = request.org_id
    and player.id = request.player_id
    and player.role = 'player'
    and player.is_active
    and player.push_notifications_enabled
  on conflict on constraint push_deliveries_publication_token_unique do nothing;

  perform private.invoke_push_dispatch('mentoring_update');
end;
$function$;

create or replace function public.complete_mentoring_request(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  actor_org uuid := public.current_org_id();
  assigned uuid;
begin
  if actor_org is null
    or not (public.has_permission('mentoring.manage') or public.has_permission('mentoring.manage_assigned'))
  then
    raise exception 'only staff may complete mentoring'
      using errcode = 'insufficient_privilege';
  end if;

  select request.assigned_staff_id into assigned
  from public.mentoring_requests as request
  where request.org_id = actor_org and request.id = p_request_id
  for update;
  -- A mentor completes only a session assigned to her (RAPP-1045).
  if not found or not coalesce(private.may_handle_mentoring_request(assigned), false) then
    raise no_data_found using message = 'mentoring request not found';
  end if;

  update public.mentoring_requests
  set status = 'completed', completed_at = now()
  where org_id = actor_org
    and id = p_request_id
    and status = 'scheduled';

  if not found then
    raise check_violation using message = 'only a scheduled mentoring request can be completed';
  end if;
end;
$$;
