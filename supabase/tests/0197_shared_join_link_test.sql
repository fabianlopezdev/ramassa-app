-- A player joins through one shared link (RAPP-1056).
-- Run with: bunx supabase test db
--
-- What these assertions defend:
--   1. Only join_with_link is open to anon, and nobody reaches the links table
--      or the operator functions through the API.
--   2. A live link with a new address creates exactly what an email-only staff
--      invitation creates, marked as coming through the link, with no token
--      and no address in the audit log.
--   3. Every refusal gives the same empty answer and creates nothing: a known
--      address, an open invitation, a wrong token, a malformed address, a
--      switched off link, a used up or expired link, the hourly and daily
--      ceilings, an owner without the permission, a second organisation.
--   4. A team of 40 joins inside the hourly ceiling.
--   5. A signed-in player or team member cannot call it at all.
--   6. She signs in like any invited player, and the nightly purge removes
--      her account when she never finishes.

begin;
select plan(54);

create temp table link_token (token text not null);
grant select on link_token to anon, authenticated;
-- A seeded player's address, read here because anon cannot read auth.users.
create temp table known_player as
  select email from auth.users where id = '5eed0000-0000-4000-8000-000000000011';
grant select on known_player to anon;

-- Rows written by the function, counted outside it.
create function pg_temp.created(p_email text) returns integer language sql security definer as $$
  select (select count(*) from auth.users where email = p_email)::integer
       + (select count(*) from public.invites where email = p_email)::integer;
$$;

insert into link_token (token)
select private.create_join_link(
  (select email from auth.users where id = '5eed0000-0000-4000-8000-000000000002'), 'Monday team');

-- 1. Who can reach what ---------------------------------------------------------------------------

select ok(
  has_function_privilege('anon', 'public.join_with_link(text, text)', 'execute'),
  'anon may call join_with_link'
);
select ok(
  not has_function_privilege('authenticated', 'public.join_with_link(text, text)', 'execute')
  and not has_function_privilege('service_role', 'public.join_with_link(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.join_link_install_url(text)', 'execute'),
  'a signed-in account and the service role may not'
);
select is(
  array(
    select format('%I.%I', n.nspname, p.proname)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname, p.proname) in (
             ('public', 'join_with_link'), ('public', 'join_link_install_url'),
             ('public', 'create_participant_invite'), ('private', 'live_join_link'),
             ('private', 'create_invited_account'), ('private', 'create_join_link'),
             ('private', 'purge_unjoined_participants'))
       and has_function_privilege('anon', p.oid, 'execute')
     order by 1),
  array['public.join_link_install_url', 'public.join_with_link'],
  'of the functions RAPP-1056 adds or changes, only the two page functions are open to anon'
);
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'join_with_link'
      and pg_get_function_identity_arguments(p.oid) = 'p_token text, p_email text'),
  1, 'it takes the token and the address, nothing else'
);
select ok(
  not has_table_privilege('anon', 'private.join_links', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'private.join_links', 'select,insert,update,delete'),
  'neither anon nor a signed-in account reaches the links table'
);
select is(
  (select octet_length(token_hash) from private.join_links),
  32, 'the link keeps a SHA-256 digest'
);
select ok(
  (select length(token) >= 43 from link_token)
  and not exists (select 1 from private.join_links l, link_token t
                   where position(convert_to(t.token, 'UTF8') in l.token_hash) > 0),
  'the token has at least 256 bits and is not stored'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select * from private.join_links $$,
  '42501', null, 'anon cannot read the links'
);
select throws_ok(
  $$ insert into private.join_links (org_id, owner_id, token_hash)
     values ('5eed0000-0000-4000-8000-000000000000', '5eed0000-0000-4000-8000-000000000002', '\x00') $$,
  '42501', null, 'anon cannot write a link'
);

-- 2. A live link with a new address ---------------------------------------------------------------

select is(
  (select public.join_with_link((select token from link_token), '  Nadia.Join@Example.com ')::text),
  '', 'a live link with a new address gives the empty answer'
);

reset role;

select is(
  (select count(*)::integer from auth.users where email = 'nadia.join@example.com'),
  1, 'her account is created, with the address normalised'
);

-- The rows a staff email-only invitation creates, for comparison.
set local role authenticated;
set local request.jwt.claims = '{"sub": "5eed0000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select lives_ok(
  $$ select public.create_participant_invite('{"email": "staff.made@example.com"}'::jsonb) $$,
  'staff invite an address by email only'
);
reset role;

select results_eq(
  $$ select u.aud, u.role, u.encrypted_password, u.email_confirmed_at is not null,
            u.raw_app_meta_data, u.raw_user_meta_data, i.provider,
            i.identity_data - 'sub' - 'email', i.identity_data ->> 'email' = u.email
       from auth.users u join auth.identities i on i.user_id = u.id
      where u.email = 'nadia.join@example.com' $$,
  $$ select u.aud, u.role, u.encrypted_password, u.email_confirmed_at is not null,
            u.raw_app_meta_data, u.raw_user_meta_data, i.provider,
            i.identity_data - 'sub' - 'email', i.identity_data ->> 'email' = u.email
       from auth.users u join auth.identities i on i.user_id = u.id
      where u.email = 'staff.made@example.com' $$,
  'her account and identity are the ones a staff invitation creates'
);
select results_eq(
  $$ select org_id, reference_entity, referral_id, invited_by, accepted_at,
            expires_at - created_at between interval '29 days 23 hours' and interval '30 days 1 minute'
       from public.invites where email = 'nadia.join@example.com' $$,
  $$ select org_id, reference_entity, referral_id, invited_by, accepted_at,
            expires_at - created_at between interval '29 days 23 hours' and interval '30 days 1 minute'
       from public.invites where email = 'staff.made@example.com' $$,
  'her invitation is the one a staff invitation creates, named after the link owner'
);
select ok(
  (select join_link_id = (select id from private.join_links) from public.invites
    where email = 'nadia.join@example.com')
  and (select join_link_id is null from public.invites where email = 'staff.made@example.com'),
  'the invitation says it came through the link'
);
select is(
  (select count(*)::integer from public.profiles p join auth.users u on u.id = p.id
    where u.email in ('nadia.join@example.com', 'staff.made@example.com')),
  0, 'neither creates a profile: the wizard writes it, so she is never a test account or staff'
);
select results_eq(
  $$ select actor_id, action, target_type, changes
       from public.audit_log
      where target_id = (select id from public.invites where email = 'nadia.join@example.com') $$,
  $$ values ('5eed0000-0000-4000-8000-000000000002'::uuid, 'invite.join_link', 'invite',
             jsonb_build_object('join_link_id', (select id from private.join_links))) $$,
  'the audit log records the join under its own action, with the link only'
);
select ok(
  not exists (select 1 from public.audit_log a, link_token t
               where a.changes::text like '%' || t.token || '%'
                  or a.changes::text like '%nadia.join%'),
  'the audit log holds neither the token nor her address'
);
select is(
  (select use_count from private.join_links), 1, 'the link counts one use'
);

-- She signs in like any invited player: her pending invitation is found.
set local role authenticated;
set local request.jwt.claims = '{"role": "authenticated", "email": "nadia.join@example.com"}';
select is(
  (select count(*)::integer from public.my_pending_invite()),
  1, 'the app finds her pending invitation at first sign-in'
);
reset role;

-- 3. Every refusal: the same answer, nothing created -------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select is(
  (select public.join_with_link((select token from link_token), 'nadia.join@example.com')::text),
  '', 'the same address again: same answer'
);
select is(
  (select public.join_with_link((select token from link_token), 'staff.made@example.com')::text),
  '', 'an address with an open staff invitation: same answer'
);
select is(
  (select public.join_with_link((select token from link_token), (select email from known_player))::text),
  '', 'an address that already belongs to a player: same answer'
);
select is(
  (select public.join_with_link('not-the-token-at-all-not-the-token-at-all-00', 'wrong.token@example.com')::text),
  '', 'a wrong token: same answer'
);
select is(
  (select public.join_with_link(null, null)::text),
  '', 'nothing at all: same answer'
);
select is(
  (select public.join_with_link((select token from link_token), 'not an address')::text),
  '', 'a malformed address: same answer'
);
reset role;

select is(
  (select count(*)::integer from public.invites where email = 'nadia.join@example.com')
  + (select count(*)::integer from public.invites where email = 'staff.made@example.com'),
  2, 'a known address gets no second invitation'
);
select is(
  (select count(*)::integer from public.invites
    where org_id is not null and email = (select email from auth.users where id = '5eed0000-0000-4000-8000-000000000011')),
  0, 'a player who already has an account gets no invitation'
);
select is(pg_temp.created('wrong.token@example.com'), 0, 'a wrong token creates nothing');
select is((select use_count from private.join_links), 1, 'refusals do not count as uses');

-- The off switch holds at once.
update private.join_links set disabled_at = now();
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.join_with_link((select token from link_token), 'switched.off@example.com')::text),
  '', 'a switched off link: same answer'
);
reset role;
select is(pg_temp.created('switched.off@example.com'), 0, 'a switched off link creates nothing');

-- Switched on again, it works.
update private.join_links set disabled_at = null;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'switched.on@example.com');
reset role;
select is(pg_temp.created('switched.on@example.com'), 2, 'switched on again, it works');

-- A link at its limit.
update private.join_links set max_uses = use_count;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'over.limit@example.com');
reset role;
select is(pg_temp.created('over.limit@example.com'), 0, 'a link at its limit creates nothing');
update private.join_links set max_uses = null;

-- An expired link.
update private.join_links set expires_at = now() - interval '1 minute';
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'expired.link@example.com');
reset role;
select is(pg_temp.created('expired.link@example.com'), 0, 'an expired link creates nothing');
update private.join_links set expires_at = null;

-- The install address -------------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.join_link_install_url((select token from link_token))),
  null, 'with no install address set the page gets nothing'
);
reset role;
select throws_ok(
  $$ update private.join_links set install_url = 'http://example.com/app.apk' $$,
  '23514', null, 'an install address must be https'
);
select throws_ok(
  $$ update private.join_links set install_url = 'javascript:alert(1)' $$,
  '23514', null, 'and nothing else'
);
update private.join_links set install_url = 'https://example.com/builds/ramassa.apk';
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.join_link_install_url((select token from link_token))),
  'https://example.com/builds/ramassa.apk', 'a live link gives its install address'
);
select is(
  (select public.join_link_install_url('not-the-token-at-all-not-the-token-at-all-00')),
  null, 'a wrong token gives nothing'
);
reset role;
update private.join_links set disabled_at = now();
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.join_link_install_url((select token from link_token))),
  null, 'a switched off link gives nothing'
);
reset role;
update private.join_links set disabled_at = null, max_uses = use_count;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.join_link_install_url((select token from link_token))),
  'https://example.com/builds/ramassa.apk', 'a link at its limit still gives the app to those who joined'
);
reset role;
update private.join_links set max_uses = null;

-- 4. A team of 40 within fifteen minutes, then the hourly ceiling -----------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select count(public.join_with_link((select token from link_token), format('team.%s@example.com', n)))
  from generate_series(1, 40) n;
reset role;
select is(
  (select count(*)::integer from public.invites where email like 'team.%@example.com'),
  40, 'a team of 40 joins well inside the hourly ceiling'
);

-- 42 joins so far this hour; 18 more reach the ceiling of 60.
insert into public.invites (org_id, email, invited_by, expires_at, join_link_id)
select '5eed0000-0000-4000-8000-000000000000', format('filler.%s@example.com', n),
       '5eed0000-0000-4000-8000-000000000002', now() + interval '30 days', (select id from private.join_links)
  from generate_series(1, 18) n;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'over.hour@example.com');
reset role;
select is(pg_temp.created('over.hour@example.com'), 0, 'the hourly ceiling holds at 60');

-- The day: 150 joins in the last 24 hours, none in the last hour.
update public.invites set created_at = now() - interval '2 hours'
 where join_link_id = (select id from private.join_links);
insert into public.invites (org_id, email, invited_by, expires_at, join_link_id, created_at)
select '5eed0000-0000-4000-8000-000000000000', format('day.%s@example.com', n),
       '5eed0000-0000-4000-8000-000000000002', now() + interval '30 days', (select id from private.join_links),
       now() - interval '3 hours'
  from generate_series(1, 90) n;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'over.day@example.com');
reset role;
select is(pg_temp.created('over.day@example.com'), 0, 'the daily ceiling holds at 150');

-- Below both ceilings again.
delete from public.invites where email like 'day.%@example.com' or email like 'filler.%@example.com';
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'under.ceilings@example.com');
reset role;
select is(pg_temp.created('under.ceilings@example.com'), 2, 'below the ceilings it works again');

-- 5. Signed-in callers gain nothing ---------------------------------------------------------------

-- A call the role may not make is checked by privilege: on the local stack a
-- refused function call from a test session ends the connection, whatever
-- the function (seen with test_sign_in_account too).
select ok(
  not has_function_privilege('authenticated', 'public.join_with_link(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.join_link_install_url(text)', 'execute')
  and not has_function_privilege('authenticated', 'private.create_join_link(text, text, integer, timestamptz)', 'execute'),
  'a signed-in player or team member can call none of them, so she gains nothing'
);

-- 6. The owner and the organisation -----------------------------------------------------------------

-- An owner who may no longer invite players.
create temp table removed_grant as
  select * from public.team_member_permissions
   where profile_id = '5eed0000-0000-4000-8000-000000000002' and permission_code = 'participants.invite';
delete from public.team_member_permissions
 where profile_id = '5eed0000-0000-4000-8000-000000000002' and permission_code = 'participants.invite';
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'owner.left@example.com');
reset role;
select is(pg_temp.created('owner.left@example.com'), 0, 'a link whose owner may no longer invite creates nothing');
insert into public.team_member_permissions select * from removed_grant;

-- A second organisation: she could not be placed in the link's.
insert into public.organizations (id, name, slug) values
  ('00000000-0000-0000-0000-00000000c056', 'Second organisation', 'second-organisation-1056');
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.join_with_link((select token from link_token), 'two.orgs@example.com');
reset role;
select is(pg_temp.created('two.orgs@example.com'), 0, 'with two organisations nothing is created');
select throws_ok(
  $$ select private.create_join_link((select email from auth.users where id = '5eed0000-0000-4000-8000-000000000002')) $$,
  '22023', null, 'and the operator cannot create a link'
);
delete from public.organizations where id = '00000000-0000-0000-0000-00000000c056';

select throws_ok(
  $$ select private.create_join_link((select email from auth.users where id = '5eed0000-0000-4000-8000-000000000011')) $$,
  '22023', null, 'a player cannot own a link'
);

-- 7. The nightly purge ------------------------------------------------------------------------------

-- Thirty days later neither invitation was used.
update public.invites set expires_at = now() - interval '1 day'
 where email in ('nadia.join@example.com', 'staff.made@example.com');
select ok(
  private.purge_unjoined_participants(now()) >= 1,
  'the purge runs'
);
select is(
  pg_temp.created('nadia.join@example.com'), 0,
  'a woman who joined through the link and never finished is removed with her invitation'
);
select is(
  (select count(*)::integer from auth.users where email = 'staff.made@example.com'),
  1, 'an account from a staff invitation is left exactly as before'
);

select * from finish();
rollback;
