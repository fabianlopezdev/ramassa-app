-- A participant's Activitat tab shows what players do in the app today (RAPP-998).
--
-- WHY
--
-- Fabián, 2026-12-08, on a player's Activitat tab: "any activity should be
-- related with what we can do now in the app". The tab offered Fòrum and
-- Material, and `participant_activity()` had no branch for either, so both
-- filters were always empty. Forum posts and replies, mentoring requests and
-- incident reports, all things a player does in the app, never appeared.
--
-- WHAT THIS MIGRATION DOES
--
--   1. `participant_activity()` keeps its signature, its columns, `stable`,
--      its empty search path, invoker mode and its grants. Its six branches
--      are copied unchanged from 20261026160000_names_fully_editable.sql, so
--      the encryption helpers and RLS keep deciding what each reader sees.
--   2. It gains four branches:
--      - forum_post: her posts and her replies, with the text cut to 160
--        characters. Detail 'post' or 'reply'. A deleted one has no text and
--        is left out. RLS on the forum tables already shows a hidden one only
--        to forum.moderate.
--      - mentoring: her requests, the topic code and the status code. The
--        free text she wrote is never read here. RLS shows the rows only to
--        mentoring.manage (and to herself).
--      - incident: her named reports, through the function in 3.
--      - equipment: the material handed to her, the built-in item key or the
--        Catalan name of a custom item, and the mode ('given' or 'lent'). RLS
--        on the deliveries shows them to the staff who read her material.
--   3. `private.participant_incident_activity()` reads her incident reports.
--      `incident_reports` has no policy and no grant to signed-in users, so an
--      invoker query would see nothing: this function is security definer and
--      checks incidents.manage itself, like `list_staff_incident_reports`.
--
-- ANONYMITY
--
-- 20261125140000_incident_form_on_the_engine.sql: anonymous means the team
-- never learns who sent it, on any surface. A report sent anonymously is left
-- out here by `not is_anonymous`, for every reader, admins included, so it can
-- never appear on her profile.
--
-- Deploy order: the dashboard and the phone read the new kinds and still work
-- with the old function, so the code may go first and this migration after.

create or replace function private.participant_incident_activity(p_participant_id uuid)
returns table (id uuid, occurred_at timestamptz, title text, detail text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    report.id,
    report.created_at,
    case when length(decrypted.what) > 160 then left(decrypted.what, 160) || '…' else decrypted.what end,
    report.status
  from public.incident_reports as report
  cross join lateral (select public.decrypt_field(report.what_encrypted) as what) as decrypted
  where report.player_id = p_participant_id
    and report.org_id = (select public.current_org_id())
    and not report.is_anonymous
    and (select public.has_permission('incidents.manage'))
    and (
      not (select private.sees_only_test_players())
      or private.authored_by_test_or_team(report.player_id)
    );
$$;

comment on function private.participant_incident_activity(uuid) is
  'Her named incident reports for her activity timeline (RAPP-998), for incidents.manage only. '
  'An anonymous report is never returned, to anyone.';

revoke all on function private.participant_incident_activity(uuid) from public, anon;
grant execute on function private.participant_incident_activity(uuid) to authenticated;

create or replace function public.participant_activity(participant_id uuid)
returns table (id uuid, kind text, occurred_at timestamptz, title text, detail text)
language sql
stable
set search_path to ''
as $function$
  select events.id, events.kind, events.occurred_at, events.title, events.detail
  from (
    select
      interest.id,
      'service_interest'::text as kind,
      interest.created_at as occurred_at,
      coalesce(service.title->>'ca', service.title->>'en', '') as title,
      nullif(concat_ws(' · ', nullif(service.provider_name, ''), nullif(category.name->>'ca', '')), '') as detail,
      interest.user_id as profile_id
    from public.service_interests as interest
    join public.services as service
      on service.org_id = interest.org_id and service.id = interest.service_id
    join public.service_categories as category
      on category.org_id = service.org_id and category.id = service.category_id

    union all

    select
      message.id,
      'message'::text,
      message.created_at,
      concat_ws(' ', private.shown_name(sender.id, 'first_name'), private.shown_name(sender.id, 'last_name')),
      message.content,
      conversation.user_id
    from public.messages as message
    join public.conversations as conversation
      on conversation.org_id = message.org_id and conversation.id = message.conversation_id
    join public.profiles as sender
      on sender.org_id = message.org_id and sender.id = message.sender_id
    where conversation.user_id = participant_id

    union all

    select
      referral_update.id,
      'referral_update'::text,
      referral_update.created_at,
      concat_ws(' ', entity.first_name, entity.last_name),
      private.referral_update_content(referral_update.id),
      referral.referred_profile_id
    from public.referral_updates as referral_update
    join public.entity_referrals as referral
      on referral.org_id = referral_update.org_id and referral.id = referral_update.referral_id
    join public.profiles as entity
      on entity.org_id = referral.org_id and entity.id = referral.entity_user_id
    where referral.referred_profile_id = participant_id

    union all

    select
      submission.id,
      'feedback'::text,
      submission.created_at,
      submission.type,
      private.feedback_content(submission.id),
      submission.author_id
    from public.feedback_submissions as submission
    where submission.author_id = participant_id

    union all

    select
      mark.id,
      'attendance'::text,
      occurrence.starts_at,
      coalesce(event.title->>'ca', event.title->>'en', ''),
      mark.status,
      mark.player_id
    from public.attendance as mark
    join public.event_occurrences as occurrence
      on occurrence.org_id = mark.org_id and occurrence.id = mark.occurrence_id
    join public.events as event
      on event.org_id = occurrence.org_id and event.id = occurrence.event_id
    where mark.player_id = participant_id

    union all

    select
      signup.id,
      'event_signup'::text,
      signup.created_at,
      coalesce(event.title->>'ca', event.title->>'en', ''),
      signup.state,
      signup.player_id
    from public.event_signups as signup
    join public.events as event
      on event.org_id = signup.org_id and event.id = signup.event_id
    where signup.player_id = participant_id

    -- RAPP-998: her posts and replies in the forum. A deleted one has no text.

    union all

    select
      post.id,
      'forum_post'::text,
      post.created_at,
      case when length(post.content) > 160 then left(post.content, 160) || '…' else post.content end,
      'post'::text,
      post.author_id
    from public.forum_posts as post
    where post.author_id = participant_id
      and post.visibility <> 'deleted'

    union all

    select
      reply.id,
      'forum_post'::text,
      reply.created_at,
      case when length(reply.content) > 160 then left(reply.content, 160) || '…' else reply.content end,
      'reply'::text,
      reply.author_id
    from public.forum_replies as reply
    where reply.author_id = participant_id
      and reply.visibility <> 'deleted'

    -- RAPP-998: her mentoring requests, topic and status codes only. The
    -- free text she wrote stays in the mentoring queue.

    union all

    select
      request.id,
      'mentoring'::text,
      request.created_at,
      request.topic,
      request.status,
      request.player_id
    from public.mentoring_requests as request
    where request.player_id = participant_id

    -- RAPP-998: her named incident reports. Anonymous ones never come back.

    union all

    select
      incident.id,
      'incident'::text,
      incident.occurred_at,
      incident.title,
      incident.detail,
      participant_id
    from private.participant_incident_activity(participant_id) as incident

    -- RAPP-998: the material handed to her, built-in key or custom name, and
    -- whether it was given or lent.

    union all

    select
      delivery.id,
      'equipment'::text,
      delivery.created_at,
      case
        when item_type.is_builtin is false then coalesce(nullif(item_type.name->>'ca', ''), delivery.item)
        else delivery.item
      end,
      delivery.mode,
      delivery.profile_id
    from public.equipment_deliveries as delivery
    left join public.equipment_item_types as item_type
      on item_type.org_id = (select public.current_org_id()) and item_type.key = delivery.item
    where delivery.profile_id = participant_id
  ) as events
  where events.profile_id = participant_id
  order by events.occurred_at desc, events.id;
$function$;

-- participant_activity is read by signed-in users only.
revoke all on function public.participant_activity(uuid) from public, anon;
grant execute on function public.participant_activity(uuid) to authenticated;
