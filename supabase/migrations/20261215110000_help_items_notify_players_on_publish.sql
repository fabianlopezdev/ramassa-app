-- Players are notified when a document or guide is published (RAPP-1077).
--
-- WHY
--
-- Avisos and activities push every player when they are published
-- (20260806115107_push_send_pipeline.sql). Help items in Ajuda, documents and
-- guides, did not. The club asked for the same, chosen by staff when they
-- publish, so a correction to a published document does not notify everyone.
--
-- THE CHOICE
--
-- `notify_players` on the article, off by default. While it is on and the
-- item is published and live, one push publication is queued for it: at once
-- for a publication now, by the one-minute scheduler for a scheduled one. The
-- publication is unique per item, as for avisos, so an item notifies once.
-- Stories are not help items and never carry the choice.
--
-- THE PUSH
--
-- The same pipeline as avisos: one delivery per device of every active player
-- of the organisation whose own push switch is on, in her app language. The
-- title is the item's title in her language; the body is the catalog's short
-- line (`knowledgeFallbackBody`), as the item has no text to quote. Tapping it
-- opens the item (`knowledge_article` in the phone's push links).

alter table public.knowledge_articles
  add column notify_players boolean not null default false;

comment on column public.knowledge_articles.notify_players is
  'RAPP-1077: staff chose to notify every player when this help item is published. Off by default.';

alter table public.knowledge_articles
  add constraint knowledge_articles_notify_players_help_items
    check (not notify_players or content_type <> 'participant_story');

grant insert (notify_players), update (notify_players)
  on public.knowledge_articles to authenticated;

-- Notifying every player is part of publishing: only `knowledge.publish` turns it on.
create function private.guard_knowledge_notify_players()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or not (select public.is_team_member()) then
    return new;
  end if;

  if new.notify_players
    and (tg_op = 'INSERT' or not old.notify_players)
    and not (select public.has_permission('knowledge.publish')) then
    raise insufficient_privilege using message = 'notifying the players needs knowledge.publish';
  end if;
  return new;
end;
$$;

create trigger knowledge_articles_guard_notify_players
  before insert or update of notify_players on public.knowledge_articles
  for each row execute function private.guard_knowledge_notify_players();

alter table public.push_publications
  drop constraint push_publications_content_type_check,
  add constraint push_publications_content_type_check check (
    content_type = any (array[
      'announcement', 'event', 'message', 'forum_flag', 'referral_update',
      'mentoring_update', 'targeted_notification', 'custom_form', 'incident_report',
      'knowledge_article'
    ])
  );

create function private.enqueue_knowledge_push_on_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  queued integer;
begin
  if new.notify_players
    and new.is_published
    and new.content_type <> 'participant_story'
    and new.published_at <= now()
    and (new.expires_at is null or new.expires_at > now()) then
    insert into public.push_publications (org_id, content_type, content_id, scheduled_for)
    values (new.org_id, 'knowledge_article', new.id, new.published_at)
    on conflict (content_type, content_id) do nothing;
    get diagnostics queued = row_count;

    if queued > 0 then
      perform private.invoke_push_dispatch('immediate');
    end if;
  end if;

  return null;
end;
$$;

create trigger knowledge_articles_enqueue_push_on_publish
  after insert or update on public.knowledge_articles
  for each row execute function private.enqueue_knowledge_push_on_publish();

-- A scheduled help item is queued when its time comes, as avisos are.
create or replace function private.enqueue_due_push_publications(due_at timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  inserted_count integer;
begin
  with due_content as (
    select
      announcements.org_id,
      'announcement'::text as content_type,
      announcements.id as content_id,
      announcements.published_at as scheduled_for
    from public.announcements
    where announcements.status = 'published'
      and announcements.published_at <= due_at
      and (announcements.expires_at is null or announcements.expires_at > due_at)

    union all

    select
      events.org_id,
      'event'::text as content_type,
      events.id as content_id,
      events.published_at as scheduled_for
    from public.events
    where events.status = 'published'
      and events.published_at <= due_at
      and (events.expires_at is null or events.expires_at > due_at)

    union all

    -- A help item staff chose to announce (RAPP-1077).
    select
      knowledge_articles.org_id,
      'knowledge_article'::text as content_type,
      knowledge_articles.id as content_id,
      knowledge_articles.published_at as scheduled_for
    from public.knowledge_articles
    where knowledge_articles.notify_players
      and knowledge_articles.is_published
      and knowledge_articles.content_type <> 'participant_story'
      and knowledge_articles.published_at <= due_at
      and (knowledge_articles.expires_at is null or knowledge_articles.expires_at > due_at)
  ), inserted as (
    insert into public.push_publications (
      org_id, content_type, content_id, scheduled_for
    )
    select
      due_content.org_id,
      due_content.content_type,
      due_content.content_id,
      due_content.scheduled_for
    from due_content
    on conflict (content_type, content_id) do nothing
    returning 1
  )
  select count(*)::integer into inserted_count from inserted;

  return inserted_count;
end;
$function$;

-- The push carries the item's title; its body comes from the catalog.
create or replace function private.claim_push_deliveries(dispatch_secret text, claiming_worker_id uuid, claimed_at timestamp with time zone DEFAULT now(), claim_limit integer DEFAULT 500)
 RETURNS TABLE(delivery_id uuid, publication_id uuid, push_token_id uuid, recipient_id uuid, token text, language text, content_type text, content_id uuid, title jsonb, body jsonb, expires_at timestamp with time zone, attempt_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.push_dispatch_secret_matches(dispatch_secret) then
    raise exception 'PUSH-1' using errcode = '28000';
  end if;
  if claim_limit < 1 or claim_limit > 1000 then
    raise exception 'claim_limit must be between 1 and 1000'
      using errcode = 'invalid_parameter_value';
  end if;

  perform private.enqueue_due_push_publications(claimed_at);
  update public.push_deliveries as stale
  set
    state = case when stale.expo_ticket_id is null then 'retry' else 'ticketed' end,
    worker_id = null,
    lease_expires_at = null,
    next_attempt_at = claimed_at,
    receipt_due_at = case when stale.expo_ticket_id is null then null else claimed_at end,
    last_error_code = 'PUSH-8'
  where stale.state in ('sending', 'checking_receipt')
    and stale.lease_expires_at <= claimed_at;

  with pending_publications as (
    select publication.id, publication.org_id
    from public.push_publications as publication
    where publication.state = 'pending'
      and publication.content_type <> 'targeted_notification'
      and publication.scheduled_for <= claimed_at
    order by publication.scheduled_for, publication.id
    for update skip locked
  )
  insert into public.push_deliveries (
    org_id, publication_id, push_token_id, recipient_id, language, next_attempt_at
  )
  select
    publication.org_id,
    publication.id,
    push_token.id,
    profile.id,
    case when profile.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
      then profile.preferred_language else 'ca' end,
    claimed_at
  from pending_publications as publication
  join public.profiles as profile
    on profile.org_id = publication.org_id
   and profile.role = 'player'
   and profile.is_active
   and profile.push_notifications_enabled
  join public.push_tokens as push_token on push_token.user_id = profile.id
  on conflict on constraint push_deliveries_publication_token_unique do nothing;

  perform private.refresh_push_publication_states(claimed_at);

  return query
  with candidates as (
    select delivery.id
    from public.push_deliveries as delivery
    join public.push_publications as publication
      on publication.org_id = delivery.org_id
     and publication.id = delivery.publication_id
    where delivery.state in ('pending', 'retry')
      and delivery.next_attempt_at <= claimed_at
      and delivery.push_token_id is not null
      and publication.scheduled_for <= claimed_at
    order by delivery.next_attempt_at, delivery.id
    limit claim_limit
    for update of delivery skip locked
  ), claimed as (
    update public.push_deliveries as delivery
    set state = 'sending', worker_id = claiming_worker_id,
      lease_expires_at = claimed_at + interval '5 minutes',
      attempt_count = delivery.attempt_count + 1
    from candidates
    where delivery.id = candidates.id
    returning delivery.*
  ), marked_publications as (
    update public.push_publications as publication
    set state = 'processing', completed_at = null
    where (publication.org_id, publication.id) in (
      select distinct claimed.org_id, claimed.publication_id from claimed
    )
    returning publication.id
  )
  select
    claimed.id,
    claimed.publication_id,
    claimed.push_token_id,
    claimed.recipient_id,
    push_token.token,
    claimed.language,
    publication.content_type,
    publication.content_id,
    case
      when publication.content_type = 'announcement' then announcement.title
      when publication.content_type = 'targeted_notification' then targeted_send.title
      when publication.content_type = 'custom_form' then custom_form.name
      when publication.content_type = 'knowledge_article' then knowledge_article.title
      else event.title
    end,
    case
      when publication.content_type = 'announcement' then announcement.body
      when publication.content_type = 'targeted_notification' then targeted_send.body
      when publication.content_type = 'custom_form' then null
      when publication.content_type = 'knowledge_article' then null
      else event.description
    end,
    case
      when publication.content_type = 'announcement' then announcement.expires_at
      when publication.content_type = 'event' then event.expires_at
      when publication.content_type = 'knowledge_article' then knowledge_article.expires_at
      else null
    end,
    claimed.attempt_count
  from claimed
  join marked_publications on marked_publications.id = claimed.publication_id
  join public.push_publications as publication
    on publication.org_id = claimed.org_id and publication.id = claimed.publication_id
  join public.push_tokens as push_token
    on push_token.user_id = claimed.recipient_id and push_token.id = claimed.push_token_id
  left join public.announcements as announcement
    on publication.content_type = 'announcement'
   and announcement.org_id = publication.org_id and announcement.id = publication.content_id
  left join public.events as event
    on publication.content_type = 'event'
   and event.org_id = publication.org_id and event.id = publication.content_id
  left join public.targeted_notification_sends as targeted_send
    on publication.content_type = 'targeted_notification'
   and targeted_send.org_id = publication.org_id and targeted_send.id = publication.content_id
  left join public.custom_form_responses as form_response
    on publication.content_type = 'custom_form'
   and form_response.org_id = publication.org_id and form_response.id = publication.content_id
  left join public.custom_forms as custom_form on custom_form.id = form_response.form_id
  left join public.knowledge_articles as knowledge_article
    on publication.content_type = 'knowledge_article'
   and knowledge_article.org_id = publication.org_id
   and knowledge_article.id = publication.content_id
  order by claimed.id;
end;
$function$;
