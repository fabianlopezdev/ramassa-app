-- Staff write in the forum from the dashboard (RAPP-1008): a holder of
-- forum.moderate starts a thread and answers at both levels, under the
-- name the authorship trigger takes from her profile. The posting ban is a
-- player rule, so it never stops staff. The two-level limit still holds.

begin;
select plan(9);

create temporary table rapp1008_ids (kind text primary key, id uuid not null);
grant select, insert, update, delete on table pg_temp.rapp1008_ids to authenticated;

-- The staff member is banned from posting, to prove the ban is a player rule.
update public.profiles set is_forum_banned = true where id = '5eed0000-0000-4000-8000-000000000002';

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000002","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';

select ok(public.has_permission('forum.moderate'), 'the seed staff member holds forum.moderate');
select lives_ok(
  $$ insert into pg_temp.rapp1008_ids values (
    'post',
    public.create_forum_post(
      '5eed0000-0000-4000-8006-000000000002',
      'Prova de l''equip tècnic. Benvingudes!',
      null
    )
  ) $$,
  'staff with forum.moderate start a thread, even with the player ban set'
);
select lives_ok(
  $$ insert into pg_temp.rapp1008_ids values (
    'level-one',
    public.create_forum_reply((select id from pg_temp.rapp1008_ids where kind = 'post'), 'Primera resposta')
  ) $$,
  'staff answer the post'
);
select lives_ok(
  $$ insert into pg_temp.rapp1008_ids values (
    'level-two',
    public.create_forum_reply(
      (select id from pg_temp.rapp1008_ids where kind = 'post'),
      'Resposta a la resposta',
      (select id from pg_temp.rapp1008_ids where kind = 'level-one')
    )
  ) $$,
  'staff answer an answer'
);
select throws_ok(
  $$ select public.create_forum_reply(
    (select id from pg_temp.rapp1008_ids where kind = 'post'),
    'Un tercer nivell',
    (select id from pg_temp.rapp1008_ids where kind = 'level-two')
  ) $$,
  '23514', null::text,
  'DENIAL: staff cannot open a third level either'
);

reset role;
select is(
  (select author_first_name from public.forum_posts where id = (select id from pg_temp.rapp1008_ids where kind = 'post')),
  (select first_name from public.profiles where id = '5eed0000-0000-4000-8000-000000000002'),
  'the post carries the staff member''s first name'
);
select is(
  (select count(*)::integer from public.forum_replies
    where post_id = (select id from pg_temp.rapp1008_ids where kind = 'post')
      and author_first_name = (select first_name from public.profiles where id = '5eed0000-0000-4000-8000-000000000002')),
  2,
  'both answers carry the staff member''s first name'
);
select is(
  (select parent_reply_id from public.forum_replies where id = (select id from pg_temp.rapp1008_ids where kind = 'level-two')),
  (select id from pg_temp.rapp1008_ids where kind = 'level-one'),
  'the answer to an answer keeps its parent'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"5eed0000-0000-4000-8000-000000000011","role":"authenticated", "aal": "aal2", "amr": [{"method": "totp", "timestamp": 4102444800}]}';
select is(
  (select count(*)::integer from public.forum_posts where id = (select id from pg_temp.rapp1008_ids where kind = 'post')),
  1,
  'a player reads the staff post'
);

select * from finish();
rollback;
