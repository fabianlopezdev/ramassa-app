-- What a player writes in the forum reads in each reader's language (RAPP-1038).
--
-- WHY
--
-- A forum post and an answer were one text in the language its author wrote
-- it in. The club asked that every player reads what the others write in the
-- language her own app is set to, with no button to press and with no
-- original shown beside it. Staff content is already translated before it is
-- published; player text is new to this.
--
-- WHAT IS STORED
--
-- Each post and each answer keeps its text exactly as she wrote it
-- (`content`) and gains two columns:
--
-- * `content_language`, the language she wrote in. Her app sends its own
--   language with the text. An older app build sends none, and then her
--   profile's preferred language is used, or Catalan.
-- * `translations`, one text per other language, filled by the translation
--   Worker. Empty until the Worker has answered.
--
-- A reader whose language has no translation yet reads the text as written.
-- The translations live on the same row as the text, so every rule that
-- decides who reads the row decides who reads its translations too: a post
-- hidden or waiting for review hides its translations, and a removed post
-- loses them with it. Staff read `content`, which is always what she wrote.
--
-- WHEN IT IS TRANSLATED
--
-- Once, when she writes or edits the text, into the five other languages,
-- and stored. Reading never calls the Worker. This follows the push pipeline
-- (20260806115107_push_send_pipeline.sql), the existing way the database
-- hands work to an outside service after a write:
--
-- 1. A trigger queues a job in `private.forum_translation_jobs` and calls the
--    Worker through pg_net, so the translation normally arrives seconds after
--    the post. The post itself is visible to everyone at once.
-- 2. The Worker claims jobs with a secret that only the database and the
--    Worker know, translates them, and records the result through a
--    secret-checked function. No app and no person can write a translation.
-- 3. A one-minute cron job calls the Worker again while any job is due, so a
--    failed or missed call is retried with a growing wait, up to eight times.
--
-- An edit clears the old translations in the same statement and queues the
-- text again, so a reader never reads a translation of an older text. A
-- result that arrives for a text that has changed since is dropped. Deleting
-- a post (by her or by moderation) clears its text and its translations and
-- drops its job.
--
-- WHAT IT NEEDS TO RUN
--
-- Two Vault secrets, set by hand on each hosted project and never in a
-- migration: `forum_translation_secret` (32 to 256 characters, the same value
-- the database sends to the Worker in a header) and `translation_worker_url`
-- (the Worker's address). Without them nothing is sent, every reader sees the
-- text as written, and the jobs wait.

-- 1. The columns ------------------------------------------------------------------------------------------------

alter table public.forum_posts
  add column content_language text,
  add column translations jsonb not null default '{}'::jsonb;

alter table public.forum_replies
  add column content_language text,
  add column translations jsonb not null default '{}'::jsonb;

-- Existing rows take their author's preferred language. The timestamps stay as
-- they are: filling a new column is not an edit.
alter table public.forum_posts disable trigger forum_posts_set_updated_at;
alter table public.forum_replies disable trigger forum_replies_set_updated_at;

update public.forum_posts as post
set content_language = case
  when profile.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
    then profile.preferred_language
  else 'ca'
end
from public.profiles as profile
where profile.id = post.author_id;

update public.forum_replies as reply
set content_language = case
  when profile.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
    then profile.preferred_language
  else 'ca'
end
from public.profiles as profile
where profile.id = reply.author_id;

update public.forum_posts set content_language = 'ca' where content_language is null;
update public.forum_replies set content_language = 'ca' where content_language is null;

alter table public.forum_posts enable trigger forum_posts_set_updated_at;
alter table public.forum_replies enable trigger forum_replies_set_updated_at;

alter table public.forum_posts
  alter column content_language set not null,
  add constraint forum_posts_content_language_check
    check (content_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')),
  add constraint forum_posts_translations_object_check
    check (jsonb_typeof(translations) = 'object');

alter table public.forum_replies
  alter column content_language set not null,
  add constraint forum_replies_content_language_check
    check (content_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')),
  add constraint forum_replies_translations_object_check
    check (jsonb_typeof(translations) = 'object');

comment on column public.forum_posts.content_language is
  'The language she wrote `content` in: her app language when she posted, else her preferred language, else Catalan (RAPP-1038).';
comment on column public.forum_posts.translations is
  'Machine translations of `content` into the other languages, keyed by language code. Written only by the translation Worker; cleared whenever `content` changes (RAPP-1038).';
comment on column public.forum_replies.content_language is
  'The language she wrote `content` in: her app language when she answered, else her preferred language, else Catalan (RAPP-1038).';
comment on column public.forum_replies.translations is
  'Machine translations of `content` into the other languages, keyed by language code. Written only by the translation Worker; cleared whenever `content` changes (RAPP-1038).';

-- 2. The job queue ----------------------------------------------------------------------------------------------

-- In `private`: no app reads it. Each job belongs to one post or one answer and
-- goes with it when the row is removed for real (an account erasure).
create table private.forum_translation_jobs (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.forum_posts (id) on delete cascade,
  reply_id uuid references public.forum_replies (id) on delete cascade,
  state text not null default 'pending'
    check (state in ('pending', 'processing', 'retry', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  worker_id uuid,
  lease_expires_at timestamptz,
  last_error_code text check (last_error_code is null or length(last_error_code) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint forum_translation_jobs_one_target_check
    check ((post_id is null) <> (reply_id is null)),
  constraint forum_translation_jobs_post_unique unique (post_id),
  constraint forum_translation_jobs_reply_unique unique (reply_id)
);

comment on table private.forum_translation_jobs is
  'One translation job per forum post or answer whose translations are missing (RAPP-1038). Holds no text.';

create index forum_translation_jobs_due_idx
  on private.forum_translation_jobs (next_attempt_at, id)
  where state in ('pending', 'retry');

create trigger forum_translation_jobs_set_updated_at
  before update on private.forum_translation_jobs
  for each row execute function public.set_updated_at();

alter table private.forum_translation_jobs enable row level security;
alter table private.forum_translation_jobs force row level security;
revoke all on table private.forum_translation_jobs
  from public, anon, authenticated, service_role;

-- 3. The secret and the call to the Worker ---------------------------------------------------------------------

create or replace function private.forum_translation_secret_matches(candidate text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select candidate is not null
    and length(candidate) >= 32
    and length(candidate) <= 256
    and exists (
      select 1
      from vault.decrypted_secrets as secret
      where secret.name = 'forum_translation_secret'
        and extensions.digest(candidate, 'sha256') =
          extensions.digest(secret.decrypted_secret, 'sha256')
    );
$$;

comment on function private.forum_translation_secret_matches(text) is
  'Checks the secret the translation Worker sends back. It grants no table or RLS-bypass authority by itself.';

create or replace function private.invoke_forum_translation_dispatch(reason text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  worker_url text;
  dispatch_secret text;
  request_id bigint;
begin
  select decrypted_secret into worker_url
  from vault.decrypted_secrets
  where name = 'translation_worker_url'
  limit 1;

  select decrypted_secret into dispatch_secret
  from vault.decrypted_secrets
  where name = 'forum_translation_secret'
  limit 1;

  if worker_url is null or dispatch_secret is null then
    return null;
  end if;

  select net.http_post(
    url := rtrim(worker_url, '/') || '/forum-translations',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-forum-translation-secret', dispatch_secret
    ),
    body := jsonb_build_object('reason', reason),
    timeout_milliseconds := 10000
  ) into request_id;

  return request_id;
end;
$$;

-- 4. The write rules on the rows -------------------------------------------------------------------------------

-- Before insert: a new text starts with no translations and always has a
-- language. Runs after `*_set_authorship` (triggers of one event fire in name
-- order), so `author_id` is already the writer.
create or replace function private.prepare_forum_text_language()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.translations := '{}'::jsonb;
  if new.content_language is null then
    select case
      when profile.preferred_language in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
        then profile.preferred_language
      else 'ca'
    end
    into new.content_language
    from public.profiles as profile
    where profile.id = new.author_id;
    new.content_language := coalesce(new.content_language, 'ca');
  end if;
  return new;
end;
$$;

-- Before update: a new text or a new language clears the translations, and
-- only the Worker's recording function may write them. Recording a
-- translation is not an edit, so it leaves `updated_at` alone. Named to fire
-- after `*_set_updated_at`.
create or replace function private.guard_forum_translations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.content is distinct from old.content
    or new.content_language is distinct from old.content_language
    or new.content is null
    or new.visibility = 'deleted'
  then
    new.translations := '{}'::jsonb;
    return new;
  end if;

  if new.translations is distinct from old.translations then
    if coalesce(current_setting('ramassa.forum_translation_write', true), '') <> 'on' then
      raise exception 'forum translations are written only by the translation service'
        using errcode = 'insufficient_privilege';
    end if;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

-- After insert or update: queue the text for translation, or drop its job when
-- the text is gone.
create or replace function private.queue_forum_translation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_post boolean := tg_table_name = 'forum_posts';
begin
  if new.content is null or new.visibility = 'deleted' then
    if is_post then
      delete from private.forum_translation_jobs where post_id = new.id;
    else
      delete from private.forum_translation_jobs where reply_id = new.id;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.content is not distinct from old.content
    and new.content_language is not distinct from old.content_language
  then
    return new;
  end if;

  if is_post then
    insert into private.forum_translation_jobs (post_id)
    values (new.id)
    on conflict (post_id) do update
    set state = 'pending', attempt_count = 0, next_attempt_at = now(),
        worker_id = null, lease_expires_at = null, last_error_code = null;
  else
    insert into private.forum_translation_jobs (reply_id)
    values (new.id)
    on conflict (reply_id) do update
    set state = 'pending', attempt_count = 0, next_attempt_at = now(),
        worker_id = null, lease_expires_at = null, last_error_code = null;
  end if;

  perform private.invoke_forum_translation_dispatch('write');
  return new;
end;
$$;

create trigger forum_posts_text_language
  before insert on public.forum_posts
  for each row execute function private.prepare_forum_text_language();
create trigger forum_replies_text_language
  before insert on public.forum_replies
  for each row execute function private.prepare_forum_text_language();

create trigger forum_posts_text_translations
  before update on public.forum_posts
  for each row execute function private.guard_forum_translations();
create trigger forum_replies_text_translations
  before update on public.forum_replies
  for each row execute function private.guard_forum_translations();

create trigger forum_posts_translation_queue
  after insert or update of content, content_language, visibility on public.forum_posts
  for each row execute function private.queue_forum_translation();
create trigger forum_replies_translation_queue
  after insert or update of content, content_language, visibility on public.forum_replies
  for each row execute function private.queue_forum_translation();

-- 5. What the Worker calls -------------------------------------------------------------------------------------

-- The fingerprint of one text in one language. The Worker sends it back with
-- the translations, so a result for a text edited since is dropped.
create or replace function private.forum_text_fingerprint(content_language text, content text)
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(content_language || ':' || content);
$$;

create or replace function private.claim_forum_translation_jobs(
  dispatch_secret text,
  claiming_worker_id uuid,
  claim_limit integer default 10
)
returns table (
  target_type text,
  target_id uuid,
  source_language text,
  content text,
  content_fingerprint text,
  target_languages text[]
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed_at timestamptz := now();
begin
  if not private.forum_translation_secret_matches(dispatch_secret) then
    raise exception 'AUTH-2' using errcode = '28000';
  end if;
  if claiming_worker_id is null then
    raise exception 'claiming_worker_id is required' using errcode = 'invalid_parameter_value';
  end if;
  if claim_limit < 1 or claim_limit > 50 then
    raise exception 'claim_limit must be between 1 and 50'
      using errcode = 'invalid_parameter_value';
  end if;

  -- A Worker that stopped half way gives its jobs back.
  update private.forum_translation_jobs as stale
  set state = 'retry', worker_id = null, lease_expires_at = null,
      next_attempt_at = claimed_at, last_error_code = 'TRANSLATION-1'
  where stale.state = 'processing'
    and stale.lease_expires_at <= claimed_at;

  return query
  with candidates as (
    select job.id
    from private.forum_translation_jobs as job
    left join public.forum_posts as post on post.id = job.post_id
    left join public.forum_replies as reply on reply.id = job.reply_id
    where job.state in ('pending', 'retry')
      and job.next_attempt_at <= claimed_at
      -- Only what readers can see goes out. A hidden text waits.
      and coalesce(post.visibility, reply.visibility) = 'visible'
      and coalesce(post.content, reply.content) is not null
    order by job.next_attempt_at, job.id
    limit claim_limit
    for update of job skip locked
  ), claimed as (
    update private.forum_translation_jobs as job
    set state = 'processing',
        worker_id = claiming_worker_id,
        lease_expires_at = claimed_at + interval '5 minutes',
        attempt_count = job.attempt_count + 1
    from candidates
    where job.id = candidates.id
    returning job.post_id, job.reply_id
  ), texts as (
    select
      case when claimed.post_id is null then 'reply' else 'post' end as kind,
      coalesce(claimed.post_id, claimed.reply_id) as id,
      coalesce(post.content_language, reply.content_language) as language,
      coalesce(post.content, reply.content) as text,
      coalesce(post.translations, reply.translations) as done
    from claimed
    left join public.forum_posts as post on post.id = claimed.post_id
    left join public.forum_replies as reply on reply.id = claimed.reply_id
  )
  select
    texts.kind,
    texts.id,
    texts.language,
    texts.text,
    private.forum_text_fingerprint(texts.language, texts.text),
    array(
      select candidate.code
      from unnest(array['ca', 'es', 'en', 'fr', 'ar', 'fa']) as candidate(code)
      where candidate.code <> texts.language
        and not (texts.done ? candidate.code)
    )
  from texts
  order by texts.id;
end;
$$;

comment on function private.claim_forum_translation_jobs is
  'Secret-checked: hands the translation Worker the forum texts waiting for translation, with the languages each still needs (RAPP-1038).';

create or replace function private.record_forum_translation_results(
  dispatch_secret text,
  recording_worker_id uuid,
  results jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  result record;
  job private.forum_translation_jobs%rowtype;
  current_language text;
  current_content text;
  current_done jsonb;
  accepted jsonb;
  still_missing integer;
  recorded_count integer := 0;
begin
  if not private.forum_translation_secret_matches(dispatch_secret) then
    raise exception 'AUTH-2' using errcode = '28000';
  end if;
  if jsonb_typeof(results) is distinct from 'array' then
    raise exception 'results must be a JSON array' using errcode = 'invalid_parameter_value';
  end if;

  for result in
    select *
    from jsonb_to_recordset(results) as item(
      target_type text,
      target_id uuid,
      content_fingerprint text,
      translations jsonb,
      error_code text
    )
  loop
    if result.target_type = 'post' then
      select * into job from private.forum_translation_jobs
      where post_id = result.target_id for update;
    elsif result.target_type = 'reply' then
      select * into job from private.forum_translation_jobs
      where reply_id = result.target_id for update;
    else
      continue;
    end if;

    -- Only the Worker that claimed the job answers for it. An edit made
    -- meanwhile queued the job again with no Worker, so its result is dropped.
    if not found
      or job.state <> 'processing'
      or job.worker_id is distinct from recording_worker_id
    then
      continue;
    end if;

    if result.target_type = 'post' then
      select post.content_language, post.content, post.translations
      into current_language, current_content, current_done
      from public.forum_posts as post where post.id = result.target_id for update;
    else
      select reply.content_language, reply.content, reply.translations
      into current_language, current_content, current_done
      from public.forum_replies as reply where reply.id = result.target_id for update;
    end if;

    -- A deleted text needs no translation. A text that is no longer the one
    -- the Worker translated is sent again as it is now.
    if current_content is null then
      delete from private.forum_translation_jobs where id = job.id;
      continue;
    end if;
    if result.content_fingerprint is distinct from
      private.forum_text_fingerprint(current_language, current_content)
    then
      update private.forum_translation_jobs
      set state = 'pending', worker_id = null, lease_expires_at = null, next_attempt_at = now()
      where id = job.id;
      continue;
    end if;

    -- Keeps only a non-empty text, of a bounded length, for each other language.
    select coalesce(jsonb_object_agg(entry.key, btrim(entry.value)), '{}'::jsonb)
    into accepted
    from jsonb_each_text(
      case when jsonb_typeof(result.translations) = 'object' then result.translations
      else '{}'::jsonb end
    ) as entry
    where entry.key in ('ca', 'es', 'en', 'fr', 'ar', 'fa')
      and entry.key <> current_language
      and length(btrim(entry.value)) between 1 and 10000;

    if accepted <> '{}'::jsonb then
      perform set_config('ramassa.forum_translation_write', 'on', true);
      if result.target_type = 'post' then
        update public.forum_posts
        set translations = translations || accepted
        where id = result.target_id;
      else
        update public.forum_replies
        set translations = translations || accepted
        where id = result.target_id;
      end if;
      perform set_config('ramassa.forum_translation_write', 'off', true);
    end if;

    select count(*)::integer into still_missing
    from unnest(array['ca', 'es', 'en', 'fr', 'ar', 'fa']) as candidate(code)
    where candidate.code <> current_language
      and not ((current_done || accepted) ? candidate.code);

    if still_missing = 0 then
      delete from private.forum_translation_jobs where id = job.id;
    else
      -- A wait that grows with each attempt: 2, 4, 8, 16, 32, 60, 60 minutes,
      -- then the job stops and readers keep the text as written.
      update private.forum_translation_jobs
      set state = case when job.attempt_count >= 8 then 'failed' else 'retry' end,
          worker_id = null,
          lease_expires_at = null,
          next_attempt_at = now() + make_interval(mins => least(power(2, job.attempt_count)::integer, 60)),
          last_error_code = left(coalesce(result.error_code, 'TRANSLATION-1'), 64)
      where id = job.id;
    end if;
    recorded_count := recorded_count + 1;
  end loop;

  return recorded_count;
end;
$$;

comment on function private.record_forum_translation_results is
  'Secret-checked: stores the translations the Worker made for the jobs it claimed, and schedules a retry for any language still missing (RAPP-1038).';

-- The Worker calls through PostgREST, which exposes `public` only. The thin
-- public wrappers carry no authority of their own: each checks the secret
-- through the private function.
create or replace function public.claim_forum_translation_jobs(
  dispatch_secret text,
  claiming_worker_id uuid,
  claim_limit integer default 10
)
returns table (
  target_type text,
  target_id uuid,
  source_language text,
  content text,
  content_fingerprint text,
  target_languages text[]
)
language sql
security invoker
set search_path = ''
as $$
  select * from private.claim_forum_translation_jobs(
    dispatch_secret, claiming_worker_id, claim_limit
  );
$$;

create or replace function public.record_forum_translation_results(
  dispatch_secret text,
  recording_worker_id uuid,
  results jsonb
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select private.record_forum_translation_results(
    dispatch_secret, recording_worker_id, results
  );
$$;

-- 6. The retry sweep -------------------------------------------------------------------------------------------

create or replace function private.run_forum_translation_scheduler()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from private.forum_translation_jobs as job
    where (job.state in ('pending', 'retry') and job.next_attempt_at <= now())
      or (job.state = 'processing' and job.lease_expires_at <= now())
  ) then
    perform private.invoke_forum_translation_dispatch('scheduled');
  end if;
end;
$$;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'ramassa-forum-translation';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'ramassa-forum-translation',
    '* * * * *',
    'select private.run_forum_translation_scheduler();'
  );
end;
$$;

-- Every text already in the forum is queued once, so earlier posts read in
-- each language too. The sweep above sends them in batches.
insert into private.forum_translation_jobs (post_id)
select post.id from public.forum_posts as post
where post.visibility <> 'deleted' and post.content is not null
on conflict (post_id) do nothing;

insert into private.forum_translation_jobs (reply_id)
select reply.id from public.forum_replies as reply
where reply.visibility <> 'deleted' and reply.content is not null
on conflict (reply_id) do nothing;

-- 7. The app's write boundary takes her app language ---------------------------------------------------------

-- Each function gains a last argument with a default, so an older app build
-- that does not send it still resolves to the same function.
drop function public.create_forum_post(uuid, text, text, real, real);

create function public.create_forum_post(
  p_category_id uuid,
  p_content text,
  p_image_url text,
  p_image_focus_x real default null,
  p_image_focus_y real default null,
  p_content_language text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  result uuid;
  stored_image_url text := nullif(btrim(p_image_url), '');
begin
  insert into public.forum_posts (
    org_id, category_id, author_id, author_first_name, content, image_url,
    image_focus_x, image_focus_y, content_language
  ) values (
    (select public.current_org_id()),
    p_category_id,
    (select auth.uid()),
    'pending',
    nullif(btrim(p_content), ''),
    stored_image_url,
    case when stored_image_url is null then null else p_image_focus_x end,
    case when stored_image_url is null then null else p_image_focus_y end,
    p_content_language
  ) returning id into result;
  return result;
end;
$$;

revoke all on function public.create_forum_post(uuid, text, text, real, real, text)
  from public, anon;
grant execute on function public.create_forum_post(uuid, text, text, real, real, text)
  to authenticated, service_role;

drop function public.create_forum_reply(uuid, text, uuid);

create function public.create_forum_reply(
  p_post_id uuid,
  p_content text,
  p_parent_reply_id uuid default null,
  p_content_language text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result uuid;
begin
  insert into public.forum_replies (
    org_id, post_id, parent_reply_id, author_id, author_first_name, content, content_language
  ) values (
    (select public.current_org_id()),
    p_post_id,
    p_parent_reply_id,
    (select auth.uid()),
    'pending',
    nullif(btrim(p_content), ''),
    p_content_language
  ) returning id into result;
  return result;
end;
$$;

revoke all on function public.create_forum_reply(uuid, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_forum_reply(uuid, text, uuid, text) to authenticated;

drop function public.edit_own_forum_post(uuid, text);

create function public.edit_own_forum_post(
  p_post_id uuid,
  p_content text,
  p_content_language text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.forum_posts
  set content = nullif(btrim(p_content), ''),
      content_language = coalesce(p_content_language, content_language)
  where id = p_post_id and org_id = (select public.current_org_id());
  if not found then
    raise exception 'forum post is not editable' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

revoke all on function public.edit_own_forum_post(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.edit_own_forum_post(uuid, text, text) to authenticated;

-- 8. Grants -----------------------------------------------------------------------------------------------------

revoke all on function private.forum_translation_secret_matches(text)
  from public, anon, authenticated, service_role;
revoke all on function private.invoke_forum_translation_dispatch(text)
  from public, anon, authenticated, service_role;
revoke all on function private.prepare_forum_text_language()
  from public, anon, authenticated, service_role;
revoke all on function private.guard_forum_translations()
  from public, anon, authenticated, service_role;
revoke all on function private.queue_forum_translation()
  from public, anon, authenticated, service_role;
revoke all on function private.forum_text_fingerprint(text, text)
  from public, anon, authenticated, service_role;
revoke all on function private.claim_forum_translation_jobs(text, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function private.record_forum_translation_results(text, uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function private.run_forum_translation_scheduler()
  from public, anon, authenticated, service_role;
revoke all on function public.claim_forum_translation_jobs(text, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.record_forum_translation_results(text, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- The Worker calls as `anon` with the publishable key, as the push Edge
-- Function does; the secret is its authority.
grant usage on schema private to anon;
grant execute on function private.forum_translation_secret_matches(text) to anon;
grant execute on function private.claim_forum_translation_jobs(text, uuid, integer) to anon;
grant execute on function private.record_forum_translation_results(text, uuid, jsonb) to anon;
grant execute on function public.claim_forum_translation_jobs(text, uuid, integer) to anon;
grant execute on function public.record_forum_translation_results(text, uuid, jsonb) to anon;
