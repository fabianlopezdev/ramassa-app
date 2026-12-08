-- Staff add a photo to the gallery from the dashboard (RAPP-1009): the seed
-- staff member stores an item under her own key with the consent, it carries
-- her first name, and players see it only when it is for the whole community.

begin;
select plan(6);

create temporary table rapp1009_ids (kind text primary key, id uuid not null);
grant select, insert, update, delete on table pg_temp.rapp1009_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select lives_ok(
  $$ insert into pg_temp.rapp1009_ids values (
    'community',
    public.create_media_item(
      '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.jpg',
      '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.jpg',
      'image', 640000, 'Entrenament de dimarts', 'community', true, 'gallery-consent-v1', 0.3, 0.6
    )
  ) $$,
  'staff add a photo for the whole community, the photo its own thumbnail'
);
select lives_ok(
  $$ insert into pg_temp.rapp1009_ids values (
    'staff_only',
    public.create_media_item(
      '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/ffffffffffffffffffffffffffffffff.jpg',
      '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/ffffffffffffffffffffffffffffffff.jpg',
      'image', 640000, 'Només per a l''equip', 'staff_only', true, 'gallery-consent-v1'
    )
  ) $$,
  'staff add a photo for the staff only'
);
select throws_ok(
  $$ select public.create_media_item(
    '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/abababababababababababababababab.jpg',
    '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/abababababababababababababababab.jpg',
    'image', 640000, 'Sense consentiment', 'community', false, 'gallery-consent-v1'
  ) $$,
  '23514', null::text,
  'DENIAL: staff confirm the consent like players'
);

reset role;
select is(
  (select uploader_first_name from public.media_items where id = (select id from pg_temp.rapp1009_ids where kind = 'community')),
  (select first_name from public.profiles where id = '5eed0000-0000-4000-8000-000000000002'),
  'the item carries the staff member''s first name'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000011","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select count(*)::integer from public.media_items where id = (select id from pg_temp.rapp1009_ids where kind = 'community')),
  1,
  'a player sees the community photo'
);
select is(
  (select count(*)::integer from public.media_items where id = (select id from pg_temp.rapp1009_ids where kind = 'staff_only')),
  0,
  'a player does not see the staff-only photo'
);

select * from finish();
rollback;
