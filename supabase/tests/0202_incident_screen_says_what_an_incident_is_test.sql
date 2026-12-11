-- The incident screen says what an incident is and who reads it (RAPP-1042).
-- Run with: bunx supabase test db
--
-- What these assertions defend:
--   1. AE Ramassà's incident form opens with her text as the introduction of
--      its fixed screen, in the six languages, the Spanish word for word.
--   2. It is text the screen editor accepts, so staff edit it there.
--   3. Her phone reads it with the form, on the screen above the questions.
--   4. Another organization's incident form gets no text: it names Ramassà.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

create temporary table ids (key text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'screen', s.id
  from public.custom_form_screens s
  join public.custom_forms f on f.id = s.form_id
  join public.organizations o on o.id = f.org_id
 where o.slug = 'ramassa' and f.system_key = 'incident' and s.system_screen = 'incident_report'
   and not s.is_archived;
insert into ids select 'player', p.id
  from public.profiles p
  join public.organizations o on o.id = p.org_id
 where o.slug = 'ramassa' and p.role = 'player' and p.is_active
 order by p.id
 limit 1;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aal', 'aal2',
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', 4102444800)))::text, true);
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- 1. Her text, in the six languages ---------------------------------------------------------------------

select results_eq(
  $$ select array_agg(key order by key) from public.custom_form_screens s, jsonb_object_keys(s.intro) key
      where s.id = (select id from ids where key = 'screen') $$,
  $$ values (array['ar', 'ca', 'en', 'es', 'fa', 'fr']) $$,
  'the incident screen has its introduction in the six languages');
select is(
  (select s.intro ->> 'es' from public.custom_form_screens s where s.id = (select id from ids where key = 'screen')),
  'Si viviste o viste algo que no está bien, o que te hizo sentir insegura o incómoda, puedes contárnoslo aquí. Estamos para escucharte.' || E'\n\n' || 'Esta información es confidencial y será recibida por el equipo de coordinación de Ramassà.' || E'\n\n' || 'Puedes elegir si reportarlo de forma anónima o con tu nombre, para que podamos contactarte. Si eliges la opción anónima, no podremos contactarte para darte seguimiento.',
  'the Spanish is her text, word for word');

-- 2. The screen editor accepts it ------------------------------------------------------------------------

select ok(
  (select private.localized_text_valid(s.intro) from public.custom_form_screens s
    where s.id = (select id from ids where key = 'screen')),
  'it is text the screen editor saves and edits');

-- 3. Her phone reads it -----------------------------------------------------------------------------------

select isnt((select id from ids where key = 'player'), null, 'the organization has an active player');
set local role authenticated;
select pg_temp.as_user((select id from ids where key = 'player'));
select is(
  (select screen -> 'intro' ->> 'es'
     from jsonb_array_elements(public.my_incident_form() -> 'content' -> 'screens') screen
    where screen ->> 'system_screen' = 'incident_report'),
  'Si viviste o viste algo que no está bien, o que te hizo sentir insegura o incómoda, puedes contárnoslo aquí. Estamos para escucharte.' || E'\n\n' || 'Esta información es confidencial y será recibida por el equipo de coordinación de Ramassà.' || E'\n\n' || 'Puedes elegir si reportarlo de forma anónima o con tu nombre, para que podamos contactarte. Si eliges la opción anónima, no podremos contactarte para darte seguimiento.',
  'her phone reads it on the fixed screen of the form');
reset role;

-- 4. Another organization gets none -----------------------------------------------------------------------

insert into public.organizations (id, name, slug)
values ('10420000-0000-4000-8000-000000000000', 'Proves 1042', 'proves-1042');
select is(
  (select s.intro from public.custom_form_screens s
     join public.custom_forms f on f.id = s.form_id
    where f.org_id = '10420000-0000-4000-8000-000000000000' and f.system_key = 'incident'
      and s.system_screen = 'incident_report'),
  null::jsonb,
  'a new organization''s incident screen has no introduction');

select * from finish();
rollback;
