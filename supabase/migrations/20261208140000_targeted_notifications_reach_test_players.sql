-- A test player receives a targeted notification a test account sends (RAPP-1013).
--
-- WHY
--
-- The testers of the player app on staging sign in as test players
-- (`profiles.is_test_account`). Since RAPP-619 a test player is in no
-- notification audience, so the Notificacions page could never reach the demo
-- phones: for them it answers "Tria un públic amb almenys un dispositiu
-- elegible.". RAPP-885 (20261120190000) gave surveys and forms the rule the
-- owner approved: a test player gets what a test account of her organization
-- published. This migration gives targeted notifications the same rule.
-- Real players are reached exactly as before, whoever sends.
--
-- WHAT THIS MIGRATION DOES
--
--   1. `private.sender_is_test_account()` says whether the signed-in team
--      member is a test account of her current organization. It reads the
--      profile as its owner, because a signed-in caller cannot read
--      `profiles.is_test_account` (the same reason `private.is_test_player`
--      exists), and it has the same grants as that function.
--   2. `public.preview_notification_audience` lists a test player when the
--      team member asking is a test account.
--   3. `private.create_targeted_notification_send` writes her deliveries under
--      the same condition. The send takes its recipients from the preview, so
--      both must agree.
--
-- Both bodies are copied whole from their latest version,
-- 20261115120000_french_language.sql, with only the test player condition
-- changed. `create or replace` keeps every grant as it was.
--
-- Reports, counts and exports still leave every test player out (RAPP-619).
--
-- Docs: https://www.postgresql.org/docs/17/sql-createfunction.html

-- 1. Who is sending ----------------------------------------------------------------------------------------------

create or replace function private.sender_is_test_account()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles as sender
     where sender.id = (select auth.uid())
       and sender.org_id = (select public.current_org_id())
       and sender.is_test_account
       and sender.role in ('staff', 'admin')
  );
$$;

revoke all on function private.sender_is_test_account() from public, anon;
grant execute on function private.sender_is_test_account() to authenticated;

-- 2. The audience preview ----------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.preview_notification_audience(p_audience_kind text, p_audience_config jsonb DEFAULT '{}'::jsonb)
 RETURNS TABLE(participant_id uuid, full_name text, language text, device_count integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if not (select public.has_permission('notifications.send')) then
    raise exception 'NOTIFICATIONS/STAFF_ONLY' using errcode = '42501';
  end if;
  if p_audience_kind not in ('all', 'interest', 'signup', 'entity', 'custom_group') then
    raise exception 'NOTIFICATIONS/INVALID_AUDIENCE' using errcode = '22023';
  end if;

  return query
  select
    profile.id,
    btrim(private.shown_name(profile.id, 'first_name') || ' ' || private.shown_name(profile.id, 'last_name')),
    case
      when profile.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
        then profile.preferred_language
      else 'ca'
    end,
    count(distinct push_token.id)::integer
  from public.profiles as profile
  join public.push_tokens as push_token on push_token.user_id = profile.id
  where profile.org_id = (select public.current_org_id())
    and profile.role = 'player'
    and profile.is_active
    -- A test player is in the audience when a test account of her organization
    -- sends (RAPP-1013); a real player is not affected by who sends.
    and (
      not (select private.is_test_player(profile.id))
      or (select private.sender_is_test_account())
    )
    and profile.push_notifications_enabled
    and (
      p_audience_kind = 'all'
      or (
        p_audience_kind = 'interest'
        and exists (
          select 1
          from public.service_interests as interest
          join public.services as service
            on service.org_id = interest.org_id
           and service.id = interest.service_id
          where interest.org_id = profile.org_id
            and interest.user_id = profile.id
            and service.category_id = nullif(p_audience_config->>'service_category_id', '')::uuid
        )
      )
      or (
        p_audience_kind = 'signup'
        and exists (
          select 1
          from public.event_signups as signup
          where signup.org_id = profile.org_id
            and signup.player_id = profile.id
            and signup.event_id = nullif(p_audience_config->>'event_id', '')::uuid
            and signup.state in ('interested', 'confirmed')
        )
      )
      or (
        p_audience_kind = 'entity'
        -- Her entity at its field's level (RAPP-662, D9).
        and lower(private.entity_audience_text(profile.id)) =
          lower(btrim(nullif(p_audience_config->>'entity_name', '')))
      )
      or (
        p_audience_kind = 'custom_group'
        and exists (
          select 1
          from public.custom_notification_group_members as membership
          where membership.org_id = profile.org_id
            and membership.participant_id = profile.id
            and membership.group_id = nullif(p_audience_config->>'custom_group_id', '')::uuid
        )
      )
    )
  group by profile.id, private.shown_name(profile.id, 'first_name'), private.shown_name(profile.id, 'last_name'), profile.preferred_language
  order by private.shown_name(profile.id, 'last_name'), private.shown_name(profile.id, 'first_name'), profile.id;
end;
$function$;

-- 3. The send ----------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.create_targeted_notification_send(p_template_id uuid, p_title jsonb, p_body jsonb, p_audience_kind text, p_audience_config jsonb, p_expected_recipient_count integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  actor_org uuid := (select public.current_org_id());
  recipient_ids uuid[];
  actual_recipient_count integer;
  actual_device_count integer;
  send_id uuid;
  publication_id uuid;
begin
  if not (select public.has_permission('notifications.send')) then
    raise exception 'NOTIFICATIONS/STAFF_ONLY' using errcode = '42501';
  end if;
  if not private.valid_notification_copy(p_title, 120)
    or not private.valid_notification_copy(p_body, 1000)
    or p_expected_recipient_count < 1
  then
    raise exception 'NOTIFICATIONS/INVALID_SEND' using errcode = '23514';
  end if;
  if p_template_id is not null and not exists (
    select 1 from public.notification_templates
    where id = p_template_id and org_id = actor_org
  ) then
    raise exception 'NOTIFICATIONS/TEMPLATE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select
    coalesce(array_agg(audience.participant_id), '{}'::uuid[]),
    count(*)::integer,
    coalesce(sum(audience.device_count), 0)::integer
  into recipient_ids, actual_recipient_count, actual_device_count
  from public.preview_notification_audience(p_audience_kind, coalesce(p_audience_config, '{}'::jsonb)) audience;

  if actual_recipient_count <> p_expected_recipient_count then
    raise exception 'NOTIFICATIONS/AUDIENCE_CHANGED' using errcode = 'P0001';
  end if;

  insert into public.targeted_notification_sends (
    org_id, template_id, title, body, audience_kind, audience_config,
    recipient_count, sent_by
  ) values (
    actor_org, p_template_id, p_title, p_body, p_audience_kind,
    coalesce(p_audience_config, '{}'::jsonb), actual_recipient_count, actor
  ) returning id into send_id;

  insert into public.push_publications (
    org_id, content_type, content_id, scheduled_for, recipient_count
  ) values (
    actor_org, 'targeted_notification', send_id, now(), actual_device_count
  ) returning id into publication_id;

  insert into public.push_deliveries (
    org_id, publication_id, push_token_id, recipient_id, language, next_attempt_at
  )
  select
    actor_org,
    publication_id,
    push_token.id,
    profile.id,
    case when profile.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
      then profile.preferred_language else 'ca' end,
    now()
  from public.profiles as profile
  join public.push_tokens as push_token on push_token.user_id = profile.id
  where profile.org_id = actor_org
    and profile.id = any(recipient_ids)
    and profile.role = 'player'
    and profile.is_active
    -- A test player gets the send when a test account of her organization
    -- sends it (RAPP-1013); a real player is not affected by who sends.
    and (
      not profile.is_test_account
      or (select private.sender_is_test_account())
    )
    and profile.push_notifications_enabled;

  insert into public.audit_log (
    org_id, actor_id, action, target_type, target_id, changes
  ) values (
    actor_org,
    actor,
    'targeted_notification_sent',
    'targeted_notification_send',
    send_id,
    jsonb_build_object(
      'audience_kind', p_audience_kind,
      'recipient_count', actual_recipient_count,
      'template_id', p_template_id
    )
  );

  perform private.invoke_push_dispatch('targeted');
  return send_id;
end;
$function$;
