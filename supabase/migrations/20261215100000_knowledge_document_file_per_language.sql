-- A document in Ajuda holds one file per app language (RAPP-1076).
--
-- WHY
--
-- The first build (20261212120000_knowledge_document_file.sql, then
-- 20261213100000_knowledge_document_word_and_excel.sql) stored one file "for
-- every reader". The club keeps the players' guide in several languages, and
-- wants one entry in Ajuda that opens in each player's language.
--
-- THE SHAPE
--
-- `files` is an object keyed by app language (ca, es, en, fr, ar, fa). Each
-- value is one file as the dashboard stores it: the object key, the file's own
-- name, its type and its size. Each file passes the same checks the single file
-- did: a key in this organisation's `knowledge-base` folder, a PDF, Word or
-- Excel file whose key ends in its own extension, at most 10 MB. A document
-- with files has no written body, no video and no external link, and it is a
-- staff article.
--
-- Her phone opens the file in her language; with none, the Spanish one; with
-- none, the first one in the app's language order (the shared
-- `resolveKnowledgeFile`).
--
-- THE OLD COLUMNS
--
-- The four single-file columns stay, because the phones already installed read
-- and write them until they take the new version. They become a mirror of
-- `files`, kept by a trigger: the Spanish file, else the first one. A write
-- from an older phone that changes only the old columns is taken into `files`:
-- clearing them clears every file; a new file replaces the one the old columns
-- showed (the Catalan slot when there was none). Existing single-file rows move
-- into the Catalan slot, so every player keeps opening the same file as before.
--
-- STORAGE
--
-- A file removed from a document, replaced, or left by a deleted document is
-- queued in `knowledge_file_deletions`. The media Worker drains the queue for
-- the caller's organisation when staff save or delete a help item: it reads
-- the queue through `pending_knowledge_file_deletions`, deletes the objects,
-- and clears them with `complete_knowledge_file_deletions`. A key a document
-- still uses is never handed out. A failed purge leaves the keys queued for the
-- next one.
--
-- WRITE RULES
--
-- Whoever may write the article may write its files, through a column grant
-- beside the existing ones. No new policy.

alter table public.knowledge_articles
  add column files jsonb not null default '{}'::jsonb;

comment on column public.knowledge_articles.files is
  'RAPP-1076: the uploaded files of a document, one per app language: {"ca": {"objectKey", "name", "contentType", "size"}, ...}. Empty for a written resource.';

create function public.is_knowledge_files_valid(files jsonb, organisation_id uuid)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  language text;
  file jsonb;
begin
  if jsonb_typeof(files) <> 'object' then
    return false;
  end if;

  for language, file in select key, value from jsonb_each(files)
  loop
    if language <> all(array['ca', 'es', 'en', 'fr', 'ar', 'fa'])
      or jsonb_typeof(file) <> 'object'
      or exists (
        select 1 from jsonb_object_keys(file) as entry(name)
        where entry.name <> all(array['objectKey', 'name', 'contentType', 'size'])
      )
      or jsonb_typeof(file -> 'objectKey') <> 'string'
      or jsonb_typeof(file -> 'name') <> 'string'
      or jsonb_typeof(file -> 'contentType') <> 'string'
      or jsonb_typeof(file -> 'size') <> 'number' then
      return false;
    end if;

    if not (
      file ->> 'objectKey' ~ (
        '^' || organisation_id::text
        || '/knowledge-base/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
        || '/[0-9]{4}/(0[1-9]|1[0-2])/[0-9a-f]{32}\.(pdf|docx|xlsx)$'
      )
      and (
        (file ->> 'contentType' = 'application/pdf' and file ->> 'objectKey' ~ '\.pdf$')
        or (
          file ->> 'contentType'
            = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          and file ->> 'objectKey' ~ '\.docx$'
        )
        or (
          file ->> 'contentType'
            = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          and file ->> 'objectKey' ~ '\.xlsx$'
        )
      )
      and length(btrim(file ->> 'name')) between 1 and 255
      and (file ->> 'size')::numeric = trunc((file ->> 'size')::numeric)
      and (file ->> 'size')::numeric between 1 and 10485760
    ) then
      return false;
    end if;
  end loop;

  return true;
exception when others then
  return false;
end;
$$;

comment on function public.is_knowledge_files_valid(jsonb, uuid) is
  'RAPP-1076: a document''s files per language pass the single file''s checks: this organisation''s knowledge-base folder, PDF, Word or Excel with a matching extension, at most 10 MB.';

-- Existing single files move into the Catalan slot. The row keeps its
-- modification time, so the dashboard lists keep their order.
alter table public.knowledge_articles disable trigger knowledge_articles_set_updated_at;

update public.knowledge_articles
set files = jsonb_build_object(
  'ca',
  jsonb_build_object(
    'objectKey', file_object_key,
    'name', file_name,
    'contentType', file_content_type,
    'size', file_size
  )
)
where file_object_key is not null;

alter table public.knowledge_articles enable trigger knowledge_articles_set_updated_at;

alter table public.knowledge_articles
  add constraint knowledge_articles_files_valid check (
    public.is_knowledge_files_valid(files, org_id)
    and (
      files = '{}'::jsonb
      or (
        content_type = 'article'
        and body = '{}'::jsonb
        and video_url is null
        and external_url is null
      )
    )
  );

-- A document with files has an empty body; every other row keeps the rules
-- it had (20261212120000_knowledge_document_file.sql).
alter table public.knowledge_articles
  drop constraint knowledge_articles_body_valid,
  drop constraint knowledge_articles_published_languages_complete;

alter table public.knowledge_articles
  add constraint knowledge_articles_body_valid
    check (
      case
        when files <> '{}'::jsonb
          then body = '{}'::jsonb
        when content_type = 'participant_story' and submission_language is not null
          then public.is_knowledge_body_valid_for_language(body, submission_language)
        else public.is_knowledge_body_valid(body, false)
      end
    ),
  add constraint knowledge_articles_published_languages_complete
    check (
      not is_published
      or (
        public.is_localized_content_valid(title, 200, true)
        and (files <> '{}'::jsonb or public.is_knowledge_body_valid(body, true))
      )
    );

-- The old columns mirror `files` for the phones that still read them.
create function private.sync_knowledge_article_files()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  legacy_changed boolean;
  legacy_file jsonb;
  mirrored_language text;
  language text;
begin
  legacy_file := case
    when new.file_object_key is null then null
    else jsonb_build_object(
      'objectKey', new.file_object_key,
      'name', new.file_name,
      'contentType', new.file_content_type,
      'size', new.file_size
    )
  end;

  if tg_op = 'INSERT' then
    legacy_changed := new.files = '{}'::jsonb and legacy_file is not null;
  else
    legacy_changed := new.files is not distinct from old.files
      and (new.file_object_key, new.file_name, new.file_content_type, new.file_size)
        is distinct from (old.file_object_key, old.file_name, old.file_content_type, old.file_size);
  end if;

  -- A write from an older phone: it knows one file only.
  if legacy_changed then
    if legacy_file is null then
      new.files := '{}'::jsonb;
    else
      mirrored_language := 'ca';
      foreach language in array array['es', 'ca', 'en', 'fr', 'ar', 'fa']
      loop
        if new.files ? language then
          mirrored_language := language;
          exit;
        end if;
      end loop;
      new.files := new.files || jsonb_build_object(mirrored_language, legacy_file);
    end if;
  end if;

  -- The mirror: the Spanish file, else the first in the app's language order.
  legacy_file := null;
  foreach language in array array['es', 'ca', 'en', 'fr', 'ar', 'fa']
  loop
    if new.files ? language then
      legacy_file := new.files -> language;
      exit;
    end if;
  end loop;

  new.file_object_key := legacy_file ->> 'objectKey';
  new.file_name := legacy_file ->> 'name';
  new.file_content_type := legacy_file ->> 'contentType';
  new.file_size := (legacy_file ->> 'size')::bigint;
  return new;
end;
$$;

create trigger knowledge_articles_sync_files
  before insert or update on public.knowledge_articles
  for each row execute function private.sync_knowledge_article_files();

grant insert (files), update (files) on public.knowledge_articles to authenticated;

-- Storage objects a document no longer uses, waiting for the media Worker.
create table public.knowledge_file_deletions (
  object_key text primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  queued_at timestamptz not null default now()
);

comment on table public.knowledge_file_deletions is
  'RAPP-1076: files removed from Ajuda documents, queued until the media Worker deletes the stored objects.';

create index knowledge_file_deletions_org_id_idx
  on public.knowledge_file_deletions (org_id, queued_at);

alter table public.knowledge_file_deletions enable row level security;
-- Nobody reads or writes it directly: only the two functions below do.
create policy knowledge_file_deletions_select_none on public.knowledge_file_deletions
  for select to authenticated using (false);
revoke all on table public.knowledge_file_deletions from anon, authenticated;

create function private.queue_removed_knowledge_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.knowledge_file_deletions (object_key, org_id)
  select distinct removed.value ->> 'objectKey', old.org_id
  from jsonb_each(old.files) as removed
  where tg_op = 'DELETE'
    or not exists (
      select 1 from jsonb_each(new.files) as kept
      where kept.value ->> 'objectKey' = removed.value ->> 'objectKey'
    )
  on conflict (object_key) do nothing;
  return null;
end;
$$;

-- Any change of `files`, the one an older phone's write makes too.
create trigger knowledge_articles_queue_replaced_files
  after update on public.knowledge_articles
  for each row
  when (old.files is distinct from new.files)
  execute function private.queue_removed_knowledge_files();

create trigger knowledge_articles_queue_deleted_files
  after delete on public.knowledge_articles
  for each row execute function private.queue_removed_knowledge_files();

-- The keys of the caller's organisation that no document uses any more.
create function public.pending_knowledge_file_deletions()
returns table (object_key text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (
    (select public.has_permission('knowledge.edit'))
    or (select public.has_permission('knowledge.publish'))
  ) then
    raise insufficient_privilege using message = 'purging help files needs knowledge.edit';
  end if;

  return query
  select queued.object_key
  from public.knowledge_file_deletions as queued
  where queued.org_id = (select public.current_org_id())
    and not exists (
      select 1
      from public.knowledge_articles as article, jsonb_each(article.files) as kept
      where article.org_id = queued.org_id
        and kept.value ->> 'objectKey' = queued.object_key
    )
  order by queued.queued_at, queued.object_key
  limit 500;
end;
$$;

create function public.complete_knowledge_file_deletions(p_object_keys text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleared integer;
begin
  if not (
    (select public.has_permission('knowledge.edit'))
    or (select public.has_permission('knowledge.publish'))
  ) then
    raise insufficient_privilege using message = 'purging help files needs knowledge.edit';
  end if;

  delete from public.knowledge_file_deletions as queued
  where queued.org_id = (select public.current_org_id())
    and queued.object_key = any(p_object_keys)
    and not exists (
      select 1
      from public.knowledge_articles as article, jsonb_each(article.files) as kept
      where article.org_id = queued.org_id
        and kept.value ->> 'objectKey' = queued.object_key
    );
  get diagnostics cleared = row_count;
  return cleared;
end;
$$;

revoke all on function public.pending_knowledge_file_deletions() from public, anon;
revoke all on function public.complete_knowledge_file_deletions(text[]) from public, anon;
grant execute on function public.pending_knowledge_file_deletions() to authenticated;
grant execute on function public.complete_knowledge_file_deletions(text[]) to authenticated;

-- The erasure registry names every public table: the queue holds
-- storage keys of club documents, no personal data.
create or replace function public.personal_data_disposition()
 RETURNS TABLE(table_name text, participant_column text, disposition text, reason text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select * from (values
    ('app_terms_signatures', 'profile_id', 'purge', 'The app terms signature and photo/video choice.'),
    ('profiles', 'id', 'purge', 'The participant profile and its encrypted fields.'),
    ('participant_notes', 'profile_id', 'purge', 'Staff prose about the participant.'),
    ('push_tokens', 'user_id', 'purge', 'Registered participant devices.'),
    ('push_deliveries', 'recipient_id', 'purge', 'Per-device notification delivery history.'),
    ('custom_notification_group_members', 'participant_id', 'purge', 'Curated notification membership.'),
    ('terms_acceptances', 'profile_id', 'purge', 'Participant consent records.'),
    ('deletion_requests', 'profile_id', 'purge', 'Participant erasure requests.'),
    ('invites', 'accepted_by', 'purge', 'The invitation that admitted the participant.'),
    ('entity_invitations', 'profile_id', 'purge', 'The invitation that admitted an entity collaborator.'),
    ('equipment_deliveries', 'profile_id', 'purge', 'Participant equipment history.'),
    ('event_signups', 'player_id', 'purge', 'Participant event activity.'),
    ('attendance', 'player_id', 'purge', 'Participant attendance history.'),
    ('service_interests', 'user_id', 'purge', 'Participant service interests.'),
    ('conversations', 'user_id', 'purge', 'Participant direct correspondence.'),
    ('messages', 'sender_id', 'purge', 'Participant-authored messages.'),
    ('conversation_read_states', 'user_id', 'purge', 'Participant message read history.'),
    ('conversation_assignment_history', 'user_id', 'purge', 'Participant conversation handling history.'),
    ('forum_posts', 'author_id', 'purge', 'Participant-authored forum posts.'),
    ('forum_replies', 'author_id', 'purge', 'Participant-authored forum replies.'),
    ('forum_flags', 'flagger_id', 'purge', 'Participant safety reports and optional comments.'),
    ('media_items', 'uploaded_by', 'purge', 'Participant gallery media and its consent record.'),
    ('entity_referrals', 'referred_profile_id', 'purge', 'Referral intake cascades with the linked participant.'),
    ('referral_updates', 'author_id', 'purge', 'Referral updates authored by the participant.'),
    ('mentoring_requests', 'player_id', 'purge', 'Private support requests belonging to the player.'),
    ('mentoring_notification_events', 'recipient_id', 'purge', 'Technical mentoring schedule notifications.'),
    ('feedback_submissions', 'author_id', 'purge', 'Encrypted feedback and its private attachment key.'),
    ('audit_log', 'actor_id', 'purge', 'Rows where the participant acted.'),
    ('audit_log', 'target_id', 'retain', 'Opaque lawful-access and erasure record.'),
    ('entity_referrals', null, 'retain_limited', 'Unlinked referral intake is purged after 24 months.'),
    ('entity_invitations', null, 'retain_limited', 'Expired entity invitations are purged after 24 months.'),
    ('notification_templates', null, 'not_personal', 'Organization-owned notification copy.'),
    ('custom_notification_groups', null, 'not_personal', 'Organization-owned audience definitions.'),
    ('targeted_notification_sends', null, 'not_personal', 'Aggregate organization send history.'),
    ('staff_invitations', null, 'not_personal', 'Organization staff access administration history.'),
    ('internal_documents', null, 'not_personal', 'Organization-owned private operational documents.'),
    ('announcements', null, 'not_personal', 'Organization-owned operational content.'),
    ('event_categories', null, 'not_personal', 'Organization-owned event vocabulary.'),
    ('events', null, 'not_personal', 'Organization-owned schedules.'),
    ('event_occurrences', null, 'not_personal', 'Materialized organization schedules.'),
    ('knowledge_categories', null, 'not_personal', 'Organization-owned knowledge vocabulary.'),
    ('knowledge_file_deletions', null, 'not_personal', 'Storage keys of files removed from Ajuda documents, waiting for deletion.'),
    ('knowledge_articles', 'author_id', 'purge', 'Participant-authored knowledge stories.'),
    ('push_publications', 'recipient_id', 'purge', 'Recipient-specific push publications.'),
    ('service_categories', null, 'not_personal', 'Organization-owned service vocabulary.'),
    ('services', null, 'not_personal', 'Organization-owned directory content.'),
    ('service_images', null, 'not_personal', 'Organization-owned service media.'),
    ('service_submission_comments', null, 'not_personal', 'Organization review correspondence.'),
    ('service_submission_notifications', null, 'not_personal', 'Organization staff queue.'),
    ('forum_categories', null, 'not_personal', 'Organization-owned forum vocabulary.'),
    ('collaborating_entities', null, 'not_personal', 'A tenant-owned partner organization.'),
    ('organizations', null, 'not_personal', 'A tenant, not a person.'),
    ('municipality_catalog', null, 'not_personal', 'Official geography with no participant data.'),
    ('permissions', null, 'not_personal', 'The product permission catalog.'),
    ('permission_preset_defaults', null, 'not_personal', 'Product default permissions of the built-in presets.'),
    ('permission_presets', null, 'not_personal', 'Organization-owned access presets.'),
    ('permission_preset_permissions', null, 'not_personal', 'Organization-owned access presets.'),
    ('team_member_access', null, 'not_personal', 'Team access administration; players never hold permissions.'),
    ('team_member_permissions', null, 'not_personal', 'Team access administration; players never hold permissions.'),
    ('equipment_item_types', null, 'not_personal', 'The organization''s material catalog.'),
    ('stock_movements', 'participant_id', 'purge', 'Stock movements keep their quantity so stock stays right; her link is cleared by ON DELETE SET NULL.'),
    ('stock_alerts', null, 'not_personal', 'Stock that went below zero, for the team to count.'),
    ('equipment_arrivals', null, 'not_personal', 'Goods received: source, problems and cost. No participant data.'),
    ('equipment_arrival_photos', null, 'not_personal', 'Photos of goods received and their receipts.'),
    ('stock_counts', null, 'not_personal', 'Stock counts: what was expected and what was on the shelf.'),
    ('staff_checkouts', null, 'not_personal', 'Material lent to a staff member for a trip or an event.'),
    ('photo_handoffs', null, 'not_personal', 'A staff member''s request to take a document photo with the phone.'),
    ('seasons', null, 'not_personal', 'The organization''s seasons.'),
    ('authorization_versions', null, 'not_personal', 'The organization''s published authorization texts.'),
    ('app_terms_versions', null, 'not_personal', 'The organization''s app terms texts, draft and published.'),
    ('authorization_signatures', 'profile_id', 'purge', 'Her signed or paper authorizations, with her drawn signature.'),
    ('consent_events', 'profile_id', 'purge', 'Each consent she gave or withdrew, with the text she was shown. Anonymizing keeps them as proof without her name and clears a staff reason; deleting her account deletes them.'),
    ('consents', null, 'not_personal', 'The consents of the organization, defined once (Dades legals).'),
    ('consent_placements', null, 'not_personal', 'Where each consent is asked.'),
    ('walk_in_signings', null, 'retain_limited', 'A walk-in''s tablet signing until staff confirm it; purged after 60 days.'),
    ('intake_screens', null, 'not_personal', 'Registration screens staff built.'),
    ('profile_sections', null, 'not_personal', 'Sections of the player profile layout.'),
    ('profile_fields', null, 'not_personal', 'The pieces of information the profile holds, and who created each.'),
    ('field_placements', null, 'not_personal', 'Where each piece of information is asked.'),
    ('form_blocks', null, 'not_personal', 'The blocks of the forms: a signature with the text it asks to accept, a text, a list of points.'),
    ('form_signatures', 'profile_id', 'purge', 'Her signatures of the form blocks, and the entity''s for her on a referral, with the strokes.'),
    ('walk_in_consents', null, 'retain_limited', 'A walk-in''s ticks of the Onboarding consents on the tablet until staff confirm her; moved to her consent history then, or purged with the walk-in.'),
    ('walk_in_form_signatures', null, 'retain_limited', 'A walk-in''s signatures of the Onboarding blocks until staff confirm her; moved to her profile then, or purged with the walk-in.'),
    ('custom_question_options', null, 'not_personal', 'Options of those questions.'),
    ('intake_builtin_screens', null, 'not_personal', 'Staff wording of the built-in onboarding screens and which are hidden.'),
    ('intake_flow_orders', null, 'not_personal', 'The order of the onboarding screens staff arranged.'),
    ('intake_state_presets', null, 'not_personal', 'Organization presets for which questions are asked.'),
    ('custom_answers', 'profile_id', 'purge', 'Every answer of her record, the app''s fields and the team''s. Anonymizing deletes them all and keeps only her birth year.'),
    ('referral_custom_answers', null, 'retain_limited', 'Extra answers sent with a referral; moved to her profile when she is invited, or purged with the referral.'),
    ('custom_question_states', 'profile_id', 'purge', 'Which fields staff chose to ask or not ask her, the app''s and the team''s.'),
    ('participant_search_documents', 'profile_id', 'purge', 'Her names and her Normal and Personal text answers, indexed for the participants search.'),
    ('staff_notifications', null, 'not_personal', 'The team''s bell: one row per team member; names render live from the source row and params hold no personal value.'),
    ('custom_forms', null, 'not_personal', 'Forms the team created: their names and choices.'),
    ('custom_form_screens', null, 'not_personal', 'The screens of the forms the team created.'),
    ('custom_form_responses', 'profile_id', 'purge', 'Each time she was asked a form, and when and by whom it was answered.'),
    ('custom_form_recipients', 'profile_id', 'purge', 'The forms the team picked her for.'),
    ('custom_form_versions', null, 'not_personal', 'The forms the team created as each was published.'),
    ('custom_form_reminders', null, 'not_personal', 'When the team was reminded to renew a repeating form.'),
    ('announcement_reads', 'user_id', 'purge', 'The announcements she has seen.'),
    ('event_reads', 'user_id', 'purge', 'The activities she has opened.'),
    ('onboarding_form_chains', null, 'not_personal', 'The order of the forms after Onboarding, set by the team.'),
    ('list_visits', 'user_id', 'purge', 'When she last saw each list of posts, photos, stories, activities, services or guides.'),
    ('forum_post_reads', 'user_id', 'purge', 'The forum posts she has opened, and when she last opened her own.'),
    ('media_item_reads', 'user_id', 'purge', 'The gallery items she has opened.'),
    ('knowledge_article_reads', 'user_id', 'purge', 'The guides and stories she has opened.'),
    ('service_reads', 'user_id', 'purge', 'The services she has opened.'),
    ('mentoring_request_reads', 'user_id', 'purge', 'When she last opened each of her mentoring requests.'),
    ('feedback_submission_reads', 'user_id', 'purge', 'When she last opened each of her suggestions.'),
    ('custom_form_progress', 'profile_id', 'purge', 'Her answers so far to a form she left half way, encrypted, and the screen she left it on. Removed when she sends or deletes the form, and with the ask or her account.'),
    -- Her answers to a survey, kept apart from her record (RAPP-929).
    ('survey_answers', 'profile_id', 'purge', 'Her answers to a survey, encrypted, kept with the response and never on her record. Removed with the ask or her account.'),
    -- Her incident reports (RAPP-973), an anonymous one too.
    ('incident_reports', 'player_id', 'purge', 'Her incident reports, encrypted, with her answers. An anonymous one keeps her id only to go with her account and for the sending limit; the team never reads it.')
  ) as disposition(table_name, participant_column, disposition, reason);
$function$;
