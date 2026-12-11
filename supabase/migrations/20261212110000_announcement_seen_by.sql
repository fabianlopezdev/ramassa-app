-- The team sees who has opened an avís (RAPP-1048).
--
-- WHY
--
-- `public.announcement_reads` (20261118120000) records, per player, each avís
-- she opens, with the time. Its only select policy lets each person read her
-- own rows, so the team could not tell who still has to read an urgent avís.
-- The club asked to see, on an avís, how many players opened it and who did
-- not, to write to those players directly.
--
-- WHAT THIS MIGRATION DOES
--
--   1. `private.announcement_seen_by(id)` answers for one avís: when the record
--      started on this database, how many players the avís was sent to, how
--      many of them opened it, and the id and shown name of each player who
--      has not opened it. The names of the players who opened it are not
--      returned: the screen does not show them.
--   2. `public.announcement_seen_by(id)` calls it as the signed-in caller.
--
-- WHO THE AVÍS WAS SENT TO
--
-- An avís has no audience of its own: a published avís is shown to every
-- player of the organization (policy `announcements_select_org_staff_or_visible_player`)
-- and its push goes to every active player (`private.claim_push_deliveries`).
-- Test players are not left out of either, so they are counted here too.
-- The audience is every active player of the organization, less a player
-- whose account was made after the avís expired, because she never had it.
--
-- WHO MAY ASK
--
-- The team members who may open the avís in the dashboard: the holders of
-- `announcements.edit` or `announcements.publish`, the permissions the
-- announcements policies use. A player holds no permission, so she gets an
-- error. No policy on `announcement_reads` changes: a player still reads her
-- own rows only.
--
-- What is recorded, and when, does not change.
--
-- Docs: https://www.postgresql.org/docs/17/sql-createfunction.html

-- 1. The answer ---------------------------------------------------------------------------------------------

create function private.announcement_seen_by(p_announcement_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_org uuid := (select public.current_org_id());
  announcement_expires_at timestamptz;
  result jsonb;
begin
  if actor_org is null
    or not (
      (select public.has_permission('announcements.edit'))
      or (select public.has_permission('announcements.publish'))
    )
  then
    raise exception 'ANNOUNCEMENTS/SEEN_BY_STAFF_ONLY' using errcode = '42501';
  end if;

  select announcement.expires_at
    into announcement_expires_at
    from public.announcements as announcement
   where announcement.id = p_announcement_id
     and announcement.org_id = actor_org;
  if not found then
    raise exception 'ANNOUNCEMENTS/NOT_FOUND' using errcode = 'P0002';
  end if;

  with audience as (
    select
      profile.id,
      exists (
        select 1
          from public.announcement_reads as seen
         where seen.announcement_id = p_announcement_id
           and seen.org_id = actor_org
           and seen.user_id = profile.id
      ) as has_seen
    from public.profiles as profile
    where profile.org_id = actor_org
      and profile.role = 'player'
      and profile.is_active
      and profile.anonymized_at is null
      and (announcement_expires_at is null or profile.created_at < announcement_expires_at)
      -- A team member limited to test players sees no real player (RAPP-615).
      and (
        not (select private.sees_only_test_players())
        or profile.is_test_account
      )
  ), not_seen as (
    select audience.id, coalesce(private.display_name(audience.id), '') as full_name
    from audience
    where not audience.has_seen
  )
  select jsonb_build_object(
    'since', private.home_seen_started_at(),
    'audience_count', (select count(*) from audience),
    'seen_count', (select count(*) from audience where audience.has_seen),
    'not_seen', coalesce(
      (select jsonb_agg(
                jsonb_build_object('participant_id', not_seen.id, 'full_name', not_seen.full_name)
                order by not_seen.full_name, not_seen.id)
         from not_seen),
      '[]'::jsonb
    )
  )
  into result;

  return result;
end;
$$;

comment on function private.announcement_seen_by(uuid) is
  'For one avís: how many players it was sent to, how many opened it, and who has not opened it. Team members who may open the avís only (RAPP-1048).';

-- 2. The callable function ----------------------------------------------------------------------------------

create function public.announcement_seen_by(p_announcement_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.announcement_seen_by(p_announcement_id);
$$;

comment on function public.announcement_seen_by(uuid) is
  'Who has opened an avís, for the team (RAPP-1048). The permission is checked inside.';

revoke all on function private.announcement_seen_by(uuid) from public, anon, authenticated;
revoke all on function public.announcement_seen_by(uuid) from public, anon, authenticated;
grant execute on function private.announcement_seen_by(uuid) to authenticated;
grant execute on function public.announcement_seen_by(uuid) to authenticated;
