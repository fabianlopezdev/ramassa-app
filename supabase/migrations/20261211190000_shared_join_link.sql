-- One shared link lets a player join without staff typing her address (RAPP-1056).
--
-- WHY
--
-- The app is invite-only: a player asks for her sign-in code with
-- `shouldCreateUser: false`, so only an address that already has an account
-- gets one (20261010120000_player_invites_create_accounts.sql). For the first
-- download of the app the club posts one link in the team's WhatsApp group.
-- A player opens it, types her own address, and from then on she signs in
-- exactly like a player staff invited by email only.
--
-- WHAT A JOIN CREATES
--
-- The same rows as `create_participant_invite` with only an address: her
-- empty, confirmed auth account and identity, and a 30-day invitation. Her
-- profile is written by the wizard, as for any email-only invitation. The
-- invitation and the audit entry say the link created them. The audit entry
-- names the staff member who owns the link as its actor, because audit_log
-- needs one, under its own action code so the owner's own hourly invitation
-- limit is untouched.
--
-- WHY THE LINK BELONGS TO A STAFF MEMBER
--
-- An invitation names who invited her (`invites.invited_by`, a profile). The
-- link carries that person. A link stops working as soon as its owner leaves
-- the team or loses the permission to invite players.
--
-- WHY ONE ORGANISATION ONLY
--
-- A woman invited by email only joins the organisation that
-- `public.default_organization_id()` names when she finishes the wizard, and
-- that function only answers while exactly one organisation exists. A join
-- therefore runs only while the link's organisation is the only one, so she
-- can never land in another organisation than the link's.
--
-- WHAT THE CALLER LEARNS
--
-- Nothing about any person. `public.join_with_link` is the one function anon
-- may call that creates something. It answers the same empty reply for a live link with a new
-- address, an address that already has an account or an open invitation, a
-- wrong token, a switched off link and a link over a limit, and it never
-- raises. It sends no email: her code comes when she signs in from the app.
-- `public.join_link_install_url` gives the page the Android install address of
-- a live link and nothing for any other token. It shows that a token is live,
-- which only someone who already holds the link can ask.
--
-- THE TOKEN
--
-- 32 random bytes (256 bits), handed to the operator once by
-- `private.create_join_link` and stored only as its SHA-256 digest. The
-- lookup compares digests, so how long a comparison takes tells nothing about
-- the token. It reaches the server in the request body, never in a URL, so it
-- appears in no access log or referrer, and it is never written to the audit
-- log.
--
-- LIMITS
--
-- At most 60 joins per link in any hour and 150 in any day, on top of the
-- link's optional `max_uses`. A team of about 40 joins well inside the hourly
-- ceiling, with room for a few women who join again with a corrected address.
-- Someone who holds the link can create at most 150 empty accounts a day,
-- and the nightly purge removes each one 30 days later. Postgres sees the
-- dashboard Worker as the caller, so it has no reliable address per person to
-- limit on.
--
-- Docs: https://www.postgresql.org/docs/current/plpgsql-control-structures.html#PLPGSQL-ERROR-TRAPPING
-- (a block with an EXCEPTION clause runs as a subtransaction, so a failure
-- leaves nothing behind) and https://supabase.com/docs/guides/database/functions#security-definer-vs-invoker
-- (a security definer function sets an empty search_path).

-- 1. The links ------------------------------------------------------------------------------------

create table private.join_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  -- The staff member the invitations it creates name as their inviter.
  owner_id uuid not null references public.profiles (id),
  -- What the operator calls it, for the list of links.
  label text check (label is null or length(label) between 1 and 120),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  -- The off switch: a link with a value here refuses every join at once.
  disabled_at timestamptz,
  -- Empty means no limit.
  max_uses integer check (max_uses is null or max_uses > 0),
  use_count integer not null default 0 check (use_count >= 0),
  -- Empty means no expiry.
  expires_at timestamptz,
  last_used_at timestamptz,
  -- Where the page sends her to install the Android app. It changes with each
  -- build, so the operator sets it; https only. Empty shows no download button.
  install_url text check (
    install_url is null
    or (length(install_url) <= 2000 and install_url ~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
  ),
  created_at timestamptz not null default now()
);

comment on table private.join_links is 'Shared links a player opens to give her own address and join (RAPP-1056). The token is stored only as its SHA-256 digest. Managed by the operator in SQL, never from the API.';

create index join_links_org_id_idx on private.join_links (org_id);
create index join_links_owner_id_idx on private.join_links (owner_id);

alter table private.join_links enable row level security;
alter table private.join_links force row level security;
revoke all on private.join_links from public, anon, authenticated, service_role;

-- 2. The invitation remembers the link ---------------------------------------------------------------

alter table public.invites
  add column join_link_id uuid references private.join_links (id);

comment on column public.invites.join_link_id is 'The shared link this invitation came through, if any (RAPP-1056). Empty for an invitation staff sent.';

-- The link's hourly and daily ceilings count its recent invitations.
create index invites_join_link_created_at_idx on public.invites (join_link_id, created_at)
  where join_link_id is not null;

-- 3. Her empty account, shared by staff invitations and the link ----------------------------------

-- Her account, so her first code request succeeds. Confirmed, because the
-- address is the one she or staff typed for her; empty, because the wizard
-- writes her profile. Moved out of `create_participant_invite` unchanged.
create function private.create_invited_account(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := extensions.gen_random_uuid();
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    email_change_token_current, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', account_id,
    'authenticated', 'authenticated', p_email, '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now(), now(), '', '', '', '', '', ''
  );

  insert into auth.identities (
    provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    account_id::text,
    account_id,
    jsonb_build_object('sub', account_id::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  return account_id;
end;
$$;

comment on function private.create_invited_account(text) is 'Creates the empty, confirmed auth account and email identity of an invited player, so her first sign-in code request succeeds. Used by create_participant_invite and join_with_link.';

revoke all on function private.create_invited_account(text) from public, anon, authenticated, service_role;

-- The staff function, with its account step moved into the helper above and
-- nothing else changed (latest body: 20261025192700_referral_writers_write_field_answers.sql).
CREATE OR REPLACE FUNCTION public.create_participant_invite(payload jsonb)
 RETURNS TABLE(invite_id uuid, email text, expires_at timestamp with time zone, profile_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  actor_org uuid;
  email_value text := lower(btrim(payload ->> 'email'));
  reference_entity_value text := nullif(btrim(payload ->> 'reference_entity'), '');
  referral_value uuid := nullif(btrim(payload ->> 'referral_id'), '')::uuid;
  entity_season text;
  referrer uuid;
  account_id uuid;
  new_invite_id uuid;
  invite_expires_at timestamptz := now() + interval '30 days';
  first_name_value text := nullif(private.name_trim(payload ->> 'first_name'), '');
  last_name_value text := nullif(private.name_trim(payload ->> 'last_name'), '');
  creates_profile boolean;
  -- A test player (RAPP-615): only a team member sets this, here, at creation.
  test_account_value boolean := coalesce((payload ->> 'is_test_account')::boolean, false);
  -- A caller who creates test players only must not learn whether an address
  -- belongs to a real person: every refusal of the address is the same one.
  test_players_only boolean := not (select public.has_permission('participants.invite'));
  -- What staff confirmed her wizard asks (RAPP-618): Ask and Don't ask only.
  question_states_value jsonb := nullif(payload -> 'question_states', '{}'::jsonb);
  -- Hers to answer, in the shared payload: names, language, season count and
  -- answers by field. `reference_entity` is the invitation's own: the entity
  -- her wizard offers first.
  prefill_payload jsonb := payload - 'email' - 'referral_id' - 'is_test_account' - 'question_states'
                                   - 'reference_entity';
begin
  -- participants.invite creates any player. test_players.manage creates test
  -- players only, so for a caller who holds just that the option is forced on.
  if not (select public.has_permission('participants.invite'))
    and not (test_account_value and (select public.has_permission('test_players.manage')))
  then
    raise exception 'inviting a participant is a staff action'
      using errcode = 'insufficient_privilege';
  end if;

  if payload is null or jsonb_typeof(payload) <> 'object'
     or prefill_payload - array['first_name', 'last_name', 'preferred_language', 'season_number', 'answers']
        <> '{}'::jsonb then
    raise invalid_parameter_value
      using message = 'an invitation takes her address, her names, her settings and her answers by field';
  end if;

  -- The same shape the CHECK constraint enforces, raised here as a clean error
  -- rather than as a constraint violation, because this one is shown to a staff
  -- member who mistyped an address.
  if email_value is null
    or length(email_value) > 254
    or email_value !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  then
    if test_players_only then
      raise exception 'this address cannot be used for a test player'
        using errcode = 'invalid_parameter_value';
    end if;
    raise exception 'create_participant_invite requires a valid email address'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Her name creates her profile with the account (RAPP-300). A first name
  -- alone is a typo, so both or neither.
  if (first_name_value is null) <> (last_name_value is null) then
    raise exception 'create_participant_invite needs both her first and last name, or neither'
      using errcode = 'invalid_parameter_value';
  end if;
  creates_profile := first_name_value is not null;

  -- The question states belong to her profile, so they need her name.
  if question_states_value is not null and not creates_profile then
    raise exception 'the questions she is asked need her first and last name'
      using errcode = 'invalid_parameter_value';
  end if;

  -- The flag lives on her profile, so a test player always has one. She is
  -- made up, so she carries no real referral.
  if test_account_value and not creates_profile then
    raise exception 'a test player needs her first and last name'
      using errcode = 'invalid_parameter_value';
  end if;
  if test_account_value and referral_value is not null then
    raise exception 'a test player cannot answer a referral'
      using errcode = 'invalid_parameter_value';
  end if;

  perform public.assert_within_hourly_limit('invite.create', 30);

  actor_org := (select public.current_org_id());

  if referral_value is not null and not exists (
    select 1 from public.entity_referrals referral
    where referral.id = referral_value
      and referral.org_id = actor_org
      and referral.status = 'pending'
  ) then
    raise exception 'an invitation can only carry a pending referral of this organization'
      using errcode = 'invalid_parameter_value';
  end if;

  select account.id into account_id
  from auth.users account
  where lower(account.email) = email_value;

  -- The same refusal whether the address has a profile, an account only, or
  -- is malformed, so the design role cannot test whether a real person is
  -- registered (RAPP-615).
  if test_players_only and account_id is not null then
    raise exception 'this address cannot be used for a test player'
      using errcode = 'invalid_parameter_value';
  end if;

  if account_id is not null
    and exists (select 1 from public.profiles profile where profile.id = account_id)
  then
    raise exception 'this address already belongs to an account'
      using errcode = 'unique_violation';
  end if;

  -- A test player is always a new account: an address that already has one
  -- may be a real woman's (an email-only invitation has no profile yet), and
  -- a test player can be deleted outright (RAPP-617).
  if test_account_value and account_id is not null then
    raise exception 'a test player needs an address that has no account yet'
      using errcode = 'unique_violation';
  end if;

  -- Her account, so her first code request succeeds (RAPP-1056 moved the
  -- writes into private.create_invited_account, unchanged).
  if account_id is null then
    account_id := private.create_invited_account(email_value);
  end if;

  insert into public.invites (org_id, email, reference_entity, referral_id, invited_by, expires_at)
  values (actor_org, email_value, reference_entity_value, referral_value, actor, invite_expires_at)
  returning id into new_invite_id;

  -- Her profile, created with the account and without consent: role
  -- 'invited' keeps her out of every player list, count and audience until
  -- she accepts the terms herself in the wizard (RAPP-300).
  if creates_profile then
    insert into public.profiles (id, org_id, role, first_name, last_name, preferred_language, is_test_account)
    values (
      account_id, actor_org, 'invited', first_name_value, last_name_value,
      coalesce((select o.locked_default_language from public.organizations o where o.id = actor_org), 'ca'),
      test_account_value
    );
    perform private.apply_profile_prefill(account_id, prefill_payload, 'staff');

    -- From a referral (RAPP-303): the entity's answers fill every field the
    -- team left empty, recorded as given by the entity. The referral then
    -- keeps no copy: her answers live on her profile only.
    if referral_value is not null then
      select (public.decrypt_field(referral.intake_answers)::jsonb) ->> 'season_number', referral.entity_user_id
        into entity_season, referrer
        from public.entity_referrals referral
       where referral.id = referral_value;
      if entity_season is not null and nullif(prefill_payload ->> 'season_number', '') is null then
        perform private.apply_profile_prefill(
          account_id, jsonb_build_object('season_number', entity_season), 'entity', referrer);
      end if;
      perform private.adopt_referral_answers(referral_value, account_id);
      update public.entity_referrals
         set intake_answers = null, referred_phone = null, referred_email = null, updated_at = now()
       where id = referral_value;
    end if;

    -- The questions staff confirmed before inviting her (RAPP-618), checked
    -- and audited as on her page (RAPP-301). Any refusal undoes the whole
    -- invitation: account, profile and invite.
    if question_states_value is not null then
      if not (select private.participant_permission(account_id, 'participants.view_personal')) then
        raise exception 'choosing her questions needs participants.view_personal'
          using errcode = 'insufficient_privilege';
      end if;
      perform private.apply_intake_question_states(account_id, question_states_value, actor, actor_org);
    end if;
  end if;

  insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
  values (
    actor_org,
    actor,
    'invite.create',
    'invite',
    new_invite_id,
    -- The referring entity and the referral are programme data, so they are
    -- recorded. The invited ADDRESS stays out: the audit trail says who invited
    -- and when, and the invite row itself holds who was invited.
    jsonb_build_object(
      'reference_entity', reference_entity_value,
      'referral_id', referral_value,
      'profile_created', creates_profile,
      'test_account', test_account_value,
      'question_states', question_states_value is not null
    )
  );

  -- Her profile id, so staff can open her record and complete it; null for
  -- an email-only invitation, which creates no profile.
  return query select new_invite_id, email_value, invite_expires_at,
    case when creates_profile then account_id end;
end;
$function$;

-- 4. Joining through the link ------------------------------------------------------------------------

-- The link a token names when it is live: switched on, before its expiry, its
-- organisation the only one (see the header) and its owner still inviting
-- players there. Its use limits are checked by join_with_link only, so a
-- player who already joined can still come back for the app.
create function private.live_join_link(p_token text)
returns private.join_links
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- A longer value is no token of ours; it is cut so hashing it costs nothing.
  token_digest bytea := extensions.digest(convert_to(left(coalesce(p_token, ''), 128), 'UTF8'), 'sha256');
  link private.join_links;
begin
  select * into link
    from private.join_links candidate
   where candidate.token_hash = token_digest;

  if link.id is null
    or link.disabled_at is not null
    or (link.expires_at is not null and link.expires_at <= now())
    or (select count(*) from public.organizations) <> 1
    or not exists (select 1 from public.organizations organization where organization.id = link.org_id)
    or not exists (select 1 from public.profiles owner_profile
                    where owner_profile.id = link.owner_id and owner_profile.org_id = link.org_id)
    or not (select private.profile_has_permission(link.owner_id, 'participants.invite'))
  then
    return null;
  end if;

  return link;
end;
$$;

comment on function private.live_join_link(text) is 'The join link a raw token names, when it is live; nothing otherwise (RAPP-1056).';

revoke all on function private.live_join_link(text) from public, anon, authenticated, service_role;

create function public.join_with_link(p_token text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Normalised and checked as create_participant_invite does it.
  email_value text := lower(btrim(coalesce(p_email, '')));
  link private.join_links;
  account_id uuid;
  new_invite_id uuid;
begin
  if email_value = ''
    or length(email_value) > 254
    or email_value !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  then
    return;
  end if;

  link := private.live_join_link(p_token);
  if link.id is null then
    return;
  end if;

  -- Locked and read again, so two joins at the same moment count against the
  -- limits in turn.
  select * into link from private.join_links locked where locked.id = link.id for update;
  if link.max_uses is not null and link.use_count >= link.max_uses then
    return;
  end if;

  if (select count(*) from public.invites recent
       where recent.join_link_id = link.id
         and recent.created_at > now() - interval '1 hour') >= 60
    or (select count(*) from public.invites recent
       where recent.join_link_id = link.id
         and recent.created_at > now() - interval '1 day') >= 150
  then
    return;
  end if;

  -- An address that already has an account or an open invitation of any kind
  -- needs nothing more: she signs in with it, or staff already invited her.
  if exists (select 1 from auth.users existing where lower(existing.email) = email_value)
    or exists (select 1 from public.invites open_invite
                where open_invite.email = email_value and open_invite.accepted_at is null)
    or exists (select 1 from public.staff_invitations staff
                where lower(staff.email) = email_value and staff.accepted_at is null)
    or exists (select 1 from public.entity_invitations entity
                where lower(entity.email) = email_value and entity.accepted_at is null)
  then
    return;
  end if;

  account_id := private.create_invited_account(email_value);

  insert into public.invites (org_id, email, invited_by, expires_at, join_link_id)
  values (link.org_id, email_value, link.owner_id, now() + interval '30 days', link.id)
  returning id into new_invite_id;

  update private.join_links
     set use_count = use_count + 1, last_used_at = now()
   where id = link.id;

  -- The link and the invitation, never the token or the address.
  insert into public.audit_log (org_id, actor_id, action, target_type, target_id, changes)
  values (link.org_id, link.owner_id, 'invite.join_link', 'invite', new_invite_id,
          jsonb_build_object('join_link_id', link.id));
exception
  -- Whatever went wrong is undone with the subtransaction and answered the
  -- same way, so a failure tells the caller nothing either.
  when others then
    return;
end;
$$;

comment on function public.join_with_link(text, text) is 'A player joins through a shared link (RAPP-1056): with a live link and a new address it creates what an email-only staff invitation creates. Always the same empty answer, never an error. Open to anon, with join_link_install_url.';

revoke all on function public.join_with_link(text, text) from public, authenticated, service_role;
grant execute on function public.join_with_link(text, text) to anon;

-- Where a player downloads the app: the install address of a live link, and
-- nothing for a wrong, switched off or expired one. It names no person and
-- creates nothing, so it may answer a player who joined before and comes back
-- for the app.
create function public.join_link_install_url(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select (private.live_join_link(p_token)).install_url;
$$;

comment on function public.join_link_install_url(text) is 'The Android install address of a live join link, or nothing (RAPP-1056). Open to anon with join_with_link.';

revoke all on function public.join_link_install_url(text) from public, authenticated, service_role;
grant execute on function public.join_link_install_url(text) to anon;

-- 5. The operator creates a link ---------------------------------------------------------------------

-- Run in the SQL editor by the database owner (docs/join-link-operations.md).
-- Returns the raw token, which exists nowhere else afterwards.
create function private.create_join_link(
  p_owner_email text,
  p_label text default null,
  p_max_uses integer default null,
  p_expires_at timestamptz default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_profile public.profiles;
  raw_token text;
begin
  select profile.* into owner_profile
    from auth.users account
    join public.profiles profile on profile.id = account.id
   where lower(account.email) = lower(btrim(p_owner_email));

  if owner_profile.id is null
    or not (select private.profile_has_permission(owner_profile.id, 'participants.invite'))
  then
    raise exception 'the owner of a join link is an active team member who may invite players'
      using errcode = 'invalid_parameter_value';
  end if;

  if (select count(*) from public.organizations) <> 1 then
    raise exception 'a join link works only while exactly one organisation exists'
      using errcode = 'invalid_parameter_value';
  end if;

  -- 32 random bytes as base64url: 43 characters, safe in a URL fragment.
  raw_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');

  insert into private.join_links (org_id, owner_id, label, token_hash, max_uses, expires_at)
  values (owner_profile.org_id, owner_profile.id, nullif(btrim(p_label), ''),
          extensions.digest(convert_to(raw_token, 'UTF8'), 'sha256'), p_max_uses, p_expires_at);

  return raw_token;
end;
$$;

comment on function private.create_join_link(text, text, integer, timestamptz) is 'Creates a shared join link owned by a team member who may invite players and returns its raw token once (RAPP-1056). Only the digest is stored.';

revoke all on function private.create_join_link(text, text, integer, timestamptz)
  from public, anon, authenticated, service_role;

-- 6. The nightly purge covers women who joined through a link -----------------------------------------

-- A woman who joined through a link has no profile until she finishes the
-- wizard, and the purge removed only 'invited' profiles. Her account now goes
-- too once her link invitation has expired unused, unless another open
-- invitation of any kind still stands on her address. Accounts from staff
-- invitations are left exactly as before.
create or replace function private.purge_unjoined_participants(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  with gone as (
    delete from auth.users account
     using public.profiles profile
     where profile.id = account.id
       and profile.role = 'invited'
       and not exists (
         select 1 from public.invites open_invite
          where open_invite.email = lower(account.email)
            and open_invite.accepted_at is null
            and open_invite.expires_at > p_now
       )
    returning lower(account.email) as email
  ),
  expired_invites as (
    delete from public.invites stale
     using gone
     where stale.email = gone.email
       and stale.accepted_at is null
  ),
  gone_from_link as (
    delete from auth.users account
     where not exists (select 1 from public.profiles profile where profile.id = account.id)
       and exists (
         select 1 from public.invites link_invite
          where link_invite.email = lower(account.email)
            and link_invite.join_link_id is not null
            and link_invite.accepted_at is null
            and link_invite.expires_at <= p_now
       )
       and not exists (
         select 1 from public.invites other
          where other.email = lower(account.email)
            and other.accepted_at is null
            and (other.expires_at > p_now or other.join_link_id is null)
       )
       and not exists (
         select 1 from public.staff_invitations staff
          where lower(staff.email) = lower(account.email) and staff.accepted_at is null
       )
       and not exists (
         select 1 from public.entity_invitations entity
          where lower(entity.email) = lower(account.email) and entity.accepted_at is null
       )
    returning lower(account.email) as email
  ),
  expired_link_invites as (
    delete from public.invites stale
     using gone_from_link
     where stale.email = gone_from_link.email
       and stale.accepted_at is null
  )
  select (select count(*) from gone)::integer + (select count(*) from gone_from_link)::integer
    into removed;

  return removed;
end;
$$;

comment on function private.purge_unjoined_participants is 'Removes invited women who never joined once their invitation has expired: the profile, the account and the expired invitation (RAPP-300), and the empty account of a woman who joined through a shared link and never finished (RAPP-1056). Scheduled daily.';

revoke all on function private.purge_unjoined_participants(timestamptz)
  from public, anon, authenticated, service_role;
