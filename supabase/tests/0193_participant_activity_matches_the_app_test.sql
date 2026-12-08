-- A participant's Activitat tab shows what players do in the app today (RAPP-998).
-- Run with: bunx supabase test db
--
-- What these assertions defend:
--   1. Her forum posts and replies are on her timeline, the text cut to 160
--      characters. A deleted post is not. A hidden post shows only to
--      forum.moderate.
--   2. Her mentoring requests show the topic and status codes, only to
--      mentoring.manage, and never the free text she wrote.
--   3. Her named incident reports show what happened and the status, only to
--      incidents.manage. A report she sent anonymously shows to nobody, an
--      admin who holds every permission included, on any path.
--   4. The material handed to her shows the item and whether it was given or
--      lent: the built-in key, or the Catalan name of a custom item.
--
-- The test builds its own organization: an admin ...001 with every permission,
-- a player ...002, a team member ...003 with incidents.manage only, one ...004
-- with mentoring.manage only and one ...005 with no permission.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(27);

insert into public.organizations (id, name, slug)
values ('99800000-0000-4000-8000-000000000000', 'Proves 998', 'proves-998');
insert into auth.users (id, email) values
  ('99800000-0000-4000-8000-000000000001', 'admin-998@example.test'),
  ('99800000-0000-4000-8000-000000000002', 'player-998@example.test'),
  ('99800000-0000-4000-8000-000000000003', 'incidents-998@example.test'),
  ('99800000-0000-4000-8000-000000000004', 'mentoring-998@example.test'),
  ('99800000-0000-4000-8000-000000000005', 'nothing-998@example.test');
insert into public.profiles (id, org_id, role, first_name, last_name, terms_accepted_at)
values
  ('99800000-0000-4000-8000-000000000001', '99800000-0000-4000-8000-000000000000', 'admin', 'Admin', 'Prova', now()),
  ('99800000-0000-4000-8000-000000000002', '99800000-0000-4000-8000-000000000000', 'player', 'Jugadora', 'Prova', now()),
  ('99800000-0000-4000-8000-000000000003', '99800000-0000-4000-8000-000000000000', 'staff', 'Incidents', 'Prova', now()),
  ('99800000-0000-4000-8000-000000000004', '99800000-0000-4000-8000-000000000000', 'staff', 'Mentora', 'Prova', now()),
  ('99800000-0000-4000-8000-000000000005', '99800000-0000-4000-8000-000000000000', 'staff', 'Res', 'Prova', now())
on conflict (id) do update set org_id = excluded.org_id, role = excluded.role;
delete from public.team_member_permissions
 where profile_id in ('99800000-0000-4000-8000-000000000001', '99800000-0000-4000-8000-000000000003',
                      '99800000-0000-4000-8000-000000000004', '99800000-0000-4000-8000-000000000005');
insert into public.team_member_permissions (org_id, profile_id, permission_code)
select '99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-000000000001', code
  from public.permissions;
insert into public.team_member_permissions (org_id, profile_id, permission_code) values
  ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-000000000003', 'incidents.manage'),
  ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-000000000004', 'mentoring.manage');

create temporary table ids (key text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

-- Her forum posts: a long visible one, a hidden one, a deleted one, and a reply.
insert into public.forum_categories (id, org_id, name, slug, icon, color)
values ('99800000-0000-4000-8000-0000000000c1', '99800000-0000-4000-8000-000000000000',
        '{"ca": "General"}', 'general-998', 'chat', 'primary');
with post as (
  insert into public.forum_posts (org_id, category_id, author_id, author_first_name, content)
  values ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-0000000000c1',
          '99800000-0000-4000-8000-000000000002', 'Jugadora', repeat('a', 150) || repeat('b', 50))
  returning id)
insert into ids select 'post', id from post;
with post as (
  insert into public.forum_posts (org_id, category_id, author_id, author_first_name, content, visibility)
  values ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-0000000000c1',
          '99800000-0000-4000-8000-000000000002', 'Jugadora', 'Publicació amagada', 'hidden')
  returning id)
insert into ids select 'hidden', id from post;
with post as (
  insert into public.forum_posts (org_id, category_id, author_id, author_first_name, content, image_url, visibility)
  values ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-0000000000c1',
          '99800000-0000-4000-8000-000000000002', 'Jugadora', null, null, 'deleted')
  returning id)
insert into ids select 'deleted', id from post;
with reply as (
  insert into public.forum_replies (org_id, post_id, author_id, author_first_name, content)
  values ('99800000-0000-4000-8000-000000000000', (select id from ids where key = 'post'),
          '99800000-0000-4000-8000-000000000002', 'Jugadora', 'Una resposta curta')
  returning id)
insert into ids select 'reply', id from reply;

-- Her mentoring request, with free text that must never reach the timeline.
with request as (
  insert into public.mentoring_requests (org_id, player_id, topic, topic_detail_encrypted)
  values ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-000000000002',
          'empowerment', public.encrypt_field('Text privat de mentoria'))
  returning id)
insert into ids select 'mentoring', id from request;

-- Her incident reports: one named, one anonymous.
with report as (
  insert into public.incident_reports (org_id, player_id, is_anonymous, what_encrypted, happened_on, where_encrypted)
  values ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-000000000002', false,
          public.encrypt_field('Em van empènyer al camp'), current_date, public.encrypt_field('Al camp'))
  returning id)
insert into ids select 'named', id from report;
with report as (
  insert into public.incident_reports (org_id, player_id, is_anonymous, what_encrypted, happened_on, where_encrypted)
  values ('99800000-0000-4000-8000-000000000000', '99800000-0000-4000-8000-000000000002', true,
          public.encrypt_field('Informe anonim secret'), current_date, public.encrypt_field('Al vestidor'))
  returning id)
insert into ids select 'anonymous', id from report;

-- Her material: built-in boots lent, and a custom item given.
insert into public.equipment_item_types (org_id, key, name, kind, sizes, is_builtin)
values ('99800000-0000-4000-8000-000000000000', 'custom_998', '{"ca": "Samarreta de gala"}', 'player_kit',
        array['M'], false);
with delivery as (
  insert into public.equipment_deliveries (profile_id, item, size, delivered_on, delivered_by, mode, signature_state)
  values ('99800000-0000-4000-8000-000000000002', 'boots', '40', current_date,
          '99800000-0000-4000-8000-000000000001', 'lent', 'not_collected')
  returning id)
insert into ids select 'boots', id from delivery;
with delivery as (
  insert into public.equipment_deliveries (profile_id, item, size, delivered_on, delivered_by, mode, signature_state)
  values ('99800000-0000-4000-8000-000000000002', 'custom_998', 'M', current_date,
          '99800000-0000-4000-8000-000000000001', 'given', 'not_collected')
  returning id)
insert into ids select 'custom', id from delivery;

-- Her timeline as one reader sees it.
create function pg_temp.activity(p_user uuid)
returns table (id uuid, kind text, title text, detail text)
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aal', 'aal2',
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', 4102444800)))::text, true);
  set local role authenticated;
  return query
    select a.id, a.kind, a.title, a.detail
      from public.participant_activity('99800000-0000-4000-8000-000000000002') as a;
  reset role;
end;
$$;
create function pg_temp.incident_rows(p_user uuid)
returns table (id uuid, title text)
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aal', 'aal2',
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', 4102444800)))::text, true);
  set local role authenticated;
  return query
    select r.id, r.title
      from private.participant_incident_activity('99800000-0000-4000-8000-000000000002') as r;
  reset role;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- 1. The forum ----------------------------------------------------------------------------------------------

select results_eq(
  $$ select a.id, a.detail from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
      where a.kind = 'forum_post' order by a.id $$,
  $$ select i.id, case i.key when 'reply' then 'reply' else 'post' end
       from ids i where i.key in ('post', 'hidden', 'reply') order by i.id $$,
  'forum.moderate sees her posts, her hidden post and her reply, each marked post or reply');
select is(
  (select a.title from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
    where a.id = (select id from ids where key = 'post')),
  repeat('a', 150) || repeat('b', 10) || '…',
  'a long post is cut to 160 characters');
select is(
  (select a.title from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
    where a.id = (select id from ids where key = 'reply')),
  'Una resposta curta', 'a short reply shows whole');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
    where a.id = (select id from ids where key = 'deleted')),
  0, 'a deleted post is not on her timeline');
select results_eq(
  $$ select a.id from pg_temp.activity('99800000-0000-4000-8000-000000000005') a
      where a.kind = 'forum_post' order by a.id $$,
  $$ select i.id from ids i where i.key in ('post', 'reply') order by i.id $$,
  'DENIAL: without forum.moderate the hidden post does not show');

-- 2. Mentoring ----------------------------------------------------------------------------------------------

select results_eq(
  $$ select a.id, a.title, a.detail from pg_temp.activity('99800000-0000-4000-8000-000000000004') a
      where a.kind = 'mentoring' $$,
  $$ select (select id from ids where key = 'mentoring'), 'empowerment'::text, 'requested'::text $$,
  'mentoring.manage sees her request with the topic and status codes');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
    where a.kind = 'mentoring'),
  1, 'an admin with mentoring.manage sees it too');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000003') a
    where a.kind = 'mentoring'),
  0, 'DENIAL: incidents.manage alone does not see it');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000005') a
    where a.kind = 'mentoring'),
  0, 'DENIAL: a team member with no permission does not see it');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
    where a.title like '%Text privat%' or a.detail like '%Text privat%'),
  0, 'the free text she wrote never reaches the timeline');

-- 3. Incidents ----------------------------------------------------------------------------------------------

select results_eq(
  $$ select a.id, a.title, a.detail from pg_temp.activity('99800000-0000-4000-8000-000000000003') a
      where a.kind = 'incident' $$,
  $$ select (select id from ids where key = 'named'), 'Em van empènyer al camp'::text, 'open'::text $$,
  'incidents.manage sees her named report with what happened and the status');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000004') a
    where a.kind = 'incident'),
  0, 'DENIAL: mentoring.manage alone sees no report');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000005') a
    where a.kind = 'incident'),
  0, 'DENIAL: a team member with no permission sees no report');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000002') a
    where a.kind = 'incident'),
  0, 'DENIAL: she reads none on this timeline either');
select results_eq(
  $$ select a.id from pg_temp.activity('99800000-0000-4000-8000-000000000001') a where a.kind = 'incident' $$,
  $$ select id from ids where key = 'named' $$,
  'an admin with every permission sees only the named report');

-- The anonymous report, on every path and for every reader.
select is(
  (select count(*)::integer from (
     select a.id, a.title from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
     union all select a.id, a.title from pg_temp.activity('99800000-0000-4000-8000-000000000002') a
     union all select a.id, a.title from pg_temp.activity('99800000-0000-4000-8000-000000000003') a
     union all select a.id, a.title from pg_temp.activity('99800000-0000-4000-8000-000000000004') a
     union all select a.id, a.title from pg_temp.activity('99800000-0000-4000-8000-000000000005') a
   ) as every_reader
   where every_reader.id = (select id from ids where key = 'anonymous')
      or every_reader.title like '%anonim secret%'),
  0, 'ANONYMITY: the anonymous report reaches no profile, for any reader');
select is(
  (select count(*)::integer from (
     select r.id, r.title from pg_temp.incident_rows('99800000-0000-4000-8000-000000000001') r
     union all select r.id, r.title from pg_temp.incident_rows('99800000-0000-4000-8000-000000000003') r
   ) as direct
   where direct.id = (select id from ids where key = 'anonymous') or direct.title like '%anonim secret%'),
  0, 'ANONYMITY: nor through the private function, called straight');
select set_config('request.jwt.claims', '', true);
select is(
  (select count(*)::integer from private.participant_incident_activity('99800000-0000-4000-8000-000000000002')),
  0, 'the private function returns nothing without a signed-in reader');
select is(
  (select count(*)::integer from pg_temp.incident_rows('99800000-0000-4000-8000-000000000004')),
  0, 'DENIAL: the private function returns nothing to mentoring.manage');
select ok(
  not has_function_privilege('anon', 'private.participant_incident_activity(uuid)', 'execute'),
  'DENIAL: anon cannot run the private function');
select ok(
  has_function_privilege('authenticated', 'private.participant_incident_activity(uuid)', 'execute'),
  'signed-in users run it, and it checks incidents.manage itself');

-- A long report is cut as the forum is.
update public.incident_reports set what_encrypted = public.encrypt_field(repeat('x', 170))
 where id = (select id from ids where key = 'named');
select is(
  (select a.title from pg_temp.activity('99800000-0000-4000-8000-000000000003') a where a.kind = 'incident'),
  repeat('x', 160) || '…', 'a long report is cut to 160 characters');

-- 4. Material -----------------------------------------------------------------------------------------------

select results_eq(
  $$ select a.id, a.title, a.detail from pg_temp.activity('99800000-0000-4000-8000-000000000001') a
      where a.kind = 'equipment' order by a.title $$,
  $$ values ((select id from ids where key = 'boots'), 'boots'::text, 'lent'::text),
            ((select id from ids where key = 'custom'), 'Samarreta de gala'::text, 'given'::text) $$,
  'her material shows the built-in key or the custom name, and given or lent');
select is(
  (select count(*)::integer from pg_temp.activity('99800000-0000-4000-8000-000000000005') a
    where a.kind = 'equipment'),
  0, 'DENIAL: a team member who cannot read her material sees none of it');

-- Every kind the tab offers, and nothing else -----------------------------------------------------------------

select is(
  (select array_agg(distinct a.kind order by a.kind) from pg_temp.activity('99800000-0000-4000-8000-000000000001') a),
  array['equipment', 'forum_post', 'incident', 'mentoring']::text[],
  'the admin reads the four new kinds of her timeline');
select ok(
  (select bool_and(a.kind in ('attendance', 'event_signup', 'message', 'forum_post', 'feedback', 'mentoring',
                              'incident', 'equipment', 'service_interest', 'referral_update'))
     from pg_temp.activity('99800000-0000-4000-8000-000000000001') a),
  'every kind returned is one the screens know');
select results_eq(
  $$ select p.prosecdef, p.provolatile::text from pg_proc p
      where p.oid = 'public.participant_activity(uuid)'::regprocedure $$,
  $$ values (false, 's') $$,
  'participant_activity stays a stable invoker function, so RLS still decides');

select * from finish();
rollback;
