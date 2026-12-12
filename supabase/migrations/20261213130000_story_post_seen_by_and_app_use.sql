-- The team sees who has opened a story or a forum post, and how many players
-- opened the app lately (RAPP-1059).
--
-- WHY
--
-- The club asked how many people use the app and how many saw a story or a
-- forum post, for the team only. RAPP-1048 answered it for an avís with
-- `public.announcement_seen_by`. This migration gives the same answer for a
-- story and a forum post, and one count of players who opened the app.
--
-- NOTHING NEW IS RECORDED
--
-- Every answer reads what the app already writes:
--   * `public.knowledge_article_reads` and `public.forum_post_reads`
--     (20261120120000): one row when a player opens a story or a post that is
--     new for her, written by `mark_tab_items_seen`.
--   * `auth.users.last_sign_in_at` and `auth.sessions` (the sign-in service):
--     the last sign-in, and the last time the app renewed her session. The
--     app renews it when it runs and its access token is older than one hour
--     (`jwt_expiry = 3600`); it runs no task in the background.
-- No table, column, trigger or policy is added or changed.
--
-- WHO A STORY OR A POST REACHED
--
-- The app records an open only while the thing is new for her: shown to her
-- after the later of the start of the record (`private.tab_news_started_at`)
-- and the day her account was made (`private.my_tab_news`). So the players
-- counted are the active players of the organization, less the author, whose
-- account existed when the story was published or the post was written, and
-- only for a story or post that became visible after the record started.
-- A test player sees only what test players and the team wrote, the policy
-- rule, so she counts only for those. A team member limited to test players
-- sees no real player (RAPP-615).
--
-- WHO MAY ASK
--
-- The team members who may open the thing in the dashboard: for a story the
-- holders of `knowledge.edit` or `knowledge.publish` (the Històries page), for
-- a post the holders of `forum.moderate`, and for the app count the holders
-- of `impact.view` (the dashboard figures). A player holds no permission, so
-- she gets an error. No policy changes: a player still reads her own rows only.
--
-- Docs: https://www.postgresql.org/docs/17/sql-createfunction.html

-- 1. The answer, shared by the story and the post ----------------------------------------------------------

-- The same shape `announcement_seen_by` returns: when the record started, how
-- many players it reached, how many opened it, and who has not, by shown name.
create function private.seen_by_answer(
  p_since timestamptz,
  p_audience_ids uuid[],
  p_seen_ids uuid[]
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with audience as (
    select audience_id as id, audience_id = any (p_seen_ids) as has_seen
    from unnest(p_audience_ids) as audience_id
  ), not_seen as (
    select audience.id, coalesce(private.display_name(audience.id), '') as full_name
    from audience
    where not audience.has_seen
  )
  select jsonb_build_object(
    'since', p_since,
    'audience_count', (select count(*) from audience),
    'seen_count', (select count(*) from audience where audience.has_seen),
    'not_seen', coalesce(
      (select jsonb_agg(
                jsonb_build_object('participant_id', not_seen.id, 'full_name', not_seen.full_name)
                order by not_seen.full_name, not_seen.id)
         from not_seen),
      '[]'::jsonb
    )
  );
$$;

comment on function private.seen_by_answer(timestamptz, uuid[], uuid[]) is
  'Builds the "seen by N of M" answer from the players reached and those who opened the thing (RAPP-1059).';

-- The active players of the caller's organization the thing reached: their
-- account existed when it became visible, it became visible after the record
-- started, and the author is left out. A test player counts only for what a
-- test player or the team wrote.
create function private.seen_by_audience(
  p_org_id uuid,
  p_visible_from timestamptz,
  p_author_id uuid,
  p_since timestamptz
)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(profile.id), '{}'::uuid[])
  from public.profiles as profile
  where p_visible_from is not null
    and p_visible_from <= now()
    and p_visible_from > p_since
    and profile.org_id = p_org_id
    and profile.role = 'player'
    and profile.is_active
    and profile.anonymized_at is null
    and profile.id is distinct from p_author_id
    and profile.created_at < p_visible_from
    and (not profile.is_test_account or private.authored_by_test_or_team(p_author_id))
    -- A team member limited to test players sees no real player (RAPP-615).
    and (not (select private.sees_only_test_players()) or profile.is_test_account);
$$;

comment on function private.seen_by_audience(uuid, timestamptz, uuid, timestamptz) is
  'The players a story or a forum post reached, as the app records opens (RAPP-1059).';

-- 2. A story -----------------------------------------------------------------------------------------------

create function private.story_seen_by(p_article_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_org uuid := (select public.current_org_id());
  record_since timestamptz := private.tab_news_started_at();
  story_author uuid;
  story_visible_from timestamptz;
  audience_ids uuid[];
begin
  if actor_org is null
    or not (
      (select public.has_permission('knowledge.edit'))
      or (select public.has_permission('knowledge.publish'))
    )
  then
    raise exception 'STORIES/SEEN_BY_STAFF_ONLY' using errcode = '42501';
  end if;

  select
    article.author_id,
    case when article.is_published then article.published_at end
    into story_author, story_visible_from
    from public.knowledge_articles as article
   where article.id = p_article_id
     and article.org_id = actor_org
     and article.content_type = 'participant_story';
  if not found then
    raise exception 'STORIES/NOT_FOUND' using errcode = 'P0002';
  end if;

  audience_ids := private.seen_by_audience(actor_org, story_visible_from, story_author, record_since);

  return private.seen_by_answer(
    record_since,
    audience_ids,
    coalesce(
      (select array_agg(seen.user_id)
         from public.knowledge_article_reads as seen
        where seen.article_id = p_article_id
          and seen.org_id = actor_org
          and seen.user_id = any (audience_ids)),
      '{}'::uuid[]
    )
  );
end;
$$;

comment on function private.story_seen_by(uuid) is
  'For one story: how many players it reached, how many opened it, and who has not. Team members who may open stories only (RAPP-1059).';

create function public.story_seen_by(p_article_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.story_seen_by(p_article_id);
$$;

comment on function public.story_seen_by(uuid) is
  'Who has opened a story, for the team (RAPP-1059). The permission is checked inside.';

-- 3. A forum post ------------------------------------------------------------------------------------------

create function private.forum_post_seen_by(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_org uuid := (select public.current_org_id());
  record_since timestamptz := private.tab_news_started_at();
  post_author uuid;
  post_written_at timestamptz;
  audience_ids uuid[];
begin
  if actor_org is null or not (select public.has_permission('forum.moderate')) then
    raise exception 'FORUM/SEEN_BY_STAFF_ONLY' using errcode = '42501';
  end if;

  select post.author_id, post.created_at
    into post_author, post_written_at
    from public.forum_posts as post
   where post.id = p_post_id
     and post.org_id = actor_org;
  if not found then
    raise exception 'FORUM/NOT_FOUND' using errcode = 'P0002';
  end if;

  audience_ids := private.seen_by_audience(actor_org, post_written_at, post_author, record_since);

  return private.seen_by_answer(
    record_since,
    audience_ids,
    coalesce(
      (select array_agg(seen.user_id)
         from public.forum_post_reads as seen
        where seen.post_id = p_post_id
          and seen.org_id = actor_org
          and seen.user_id = any (audience_ids)),
      '{}'::uuid[]
    )
  );
end;
$$;

comment on function private.forum_post_seen_by(uuid) is
  'For one forum post: how many players it reached, how many opened it, and who has not. Forum moderators only (RAPP-1059).';

create function public.forum_post_seen_by(p_post_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.forum_post_seen_by(p_post_id);
$$;

comment on function public.forum_post_seen_by(uuid) is
  'Who has opened a forum post, for the team (RAPP-1059). The permission is checked inside.';

-- 4. How many players opened the app ------------------------------------------------------------------------

-- Counts only: no name, no time per player leaves the database. A player
-- counts as having opened the app in a window when she signed in, or the app
-- renewed her session, inside it. The renewal happens within an hour of any
-- use, so a figure can lag by up to one hour.
create function private.players_app_use()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_org uuid := (select public.current_org_id());
  result jsonb;
begin
  if actor_org is null or not (select public.has_permission('impact.view')) then
    raise exception 'IMPACT/APP_USE_STAFF_ONLY' using errcode = '42501';
  end if;

  with players as (
    select
      profile.id,
      greatest(
        account.last_sign_in_at,
        (select max(greatest(session.updated_at, session.refreshed_at at time zone 'UTC'))
           from auth.sessions as session
          where session.user_id = profile.id)
      ) as last_opened_at
    from public.profiles as profile
    left join auth.users as account on account.id = profile.id
    where profile.org_id = actor_org
      and profile.role = 'player'
      and profile.is_active
      and profile.anonymized_at is null
      -- A team member limited to test players sees no real player (RAPP-615).
      and (not (select private.sees_only_test_players()) or profile.is_test_account)
  )
  select jsonb_build_object(
    'active_players', count(*),
    'opened_last_7_days', count(*) filter (where players.last_opened_at >= now() - interval '7 days'),
    'opened_last_30_days', count(*) filter (where players.last_opened_at >= now() - interval '30 days')
  )
  into result
  from players;

  return result;
end;
$$;

comment on function private.players_app_use() is
  'How many active players opened the app in the last 7 and 30 days, from sign-ins and session renewals. Counts only, for impact.view holders (RAPP-1059).';

create function public.players_app_use()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.players_app_use();
$$;

comment on function public.players_app_use() is
  'How many players opened the app lately, for the team (RAPP-1059). The permission is checked inside.';

-- 5. Grants -------------------------------------------------------------------------------------------------

revoke all on function private.seen_by_answer(timestamptz, uuid[], uuid[]) from public, anon, authenticated;
revoke all on function private.seen_by_audience(uuid, timestamptz, uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.story_seen_by(uuid) from public, anon, authenticated;
revoke all on function public.story_seen_by(uuid) from public, anon, authenticated;
revoke all on function private.forum_post_seen_by(uuid) from public, anon, authenticated;
revoke all on function public.forum_post_seen_by(uuid) from public, anon, authenticated;
revoke all on function private.players_app_use() from public, anon, authenticated;
revoke all on function public.players_app_use() from public, anon, authenticated;
grant execute on function private.story_seen_by(uuid) to authenticated;
grant execute on function public.story_seen_by(uuid) to authenticated;
grant execute on function private.forum_post_seen_by(uuid) to authenticated;
grant execute on function public.forum_post_seen_by(uuid) to authenticated;
grant execute on function private.players_app_use() to authenticated;
grant execute on function public.players_app_use() to authenticated;
