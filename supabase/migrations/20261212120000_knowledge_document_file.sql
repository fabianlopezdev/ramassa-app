-- A document in Ajuda can be an uploaded file (RAPP-1039).
--
-- WHY
--
-- The club keeps its base documents (the code of conduct, the safeguarding
-- protocol) as files, and it will not type them again as an article. Staff may
-- now upload a PDF as the document. The title is still written and translated
-- into every language, as for any guide. The file is one for every reader.
--
-- WHERE THE FILE LIVES
--
-- In the `knowledge-base` folder of the media Worker, the folder the guides'
-- step photos already use. Only holders of `knowledge.edit` or
-- `knowledge.publish` may write to it, and the Worker serves it to anyone in
-- the organisation with the cache of organisation-wide content. The staff's
-- internal documents keep their own `documents` folder, which stays staff
-- only: the check below accepts no key outside this organisation's
-- `knowledge-base` folder, so a document cannot point a player at an internal
-- document.
--
-- THE SHAPE
--
-- Four columns, as `internal_documents` stores a file: the object key, the
-- file's own name, its type and its size. All four are set or none is. A
-- document with a file has no written body (an empty object), no video and no
-- external link, and it is a staff article: a participant story never holds a
-- file. Publishing it needs the title in every language, as before; the body
-- check applies only to a written document.
--
-- PDF only for now: it opens on every phone. The size limit is the one of the
-- internal documents, 10 MB.
--
-- WRITE RULES
--
-- Whoever may write the article may write its file, through new column grants
-- beside the existing ones. No new policy.

alter table public.knowledge_articles
  add column file_object_key text,
  add column file_name text,
  add column file_content_type text,
  add column file_size bigint;

alter table public.knowledge_articles
  add constraint knowledge_articles_file_valid check (
    (
      file_object_key is null
      and file_name is null
      and file_content_type is null
      and file_size is null
    )
    or (
      file_object_key ~ (
        '^' || org_id::text
        || '/knowledge-base/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
        || '/[0-9]{4}/(0[1-9]|1[0-2])/[0-9a-f]{32}\.pdf$'
      )
      and file_name is not null
      and length(btrim(file_name)) between 1 and 255
      and file_content_type = 'application/pdf'
      and file_size between 1 and 10485760
      and content_type = 'article'
      and body = '{}'::jsonb
      and video_url is null
      and external_url is null
    )
  );

-- A document with a file has an empty body; every other row keeps the rules
-- it had (20260805220000_player_knowledge_story_submission.sql).
alter table public.knowledge_articles
  drop constraint knowledge_articles_body_valid,
  drop constraint knowledge_articles_published_languages_complete;

alter table public.knowledge_articles
  add constraint knowledge_articles_body_valid
    check (
      case
        when file_object_key is not null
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
        and (file_object_key is not null or public.is_knowledge_body_valid(body, true))
      )
    );

grant insert (file_object_key, file_name, file_content_type, file_size),
  update (file_object_key, file_name, file_content_type, file_size)
  on public.knowledge_articles to authenticated;

comment on column public.knowledge_articles.file_object_key is
  'RAPP-1039: the uploaded file of a document, a key in this organisation''s knowledge-base media folder. Null for a written article.';
comment on column public.knowledge_articles.file_name is
  'RAPP-1039: the file''s own name, given to the reader''s phone when she opens it.';
comment on column public.knowledge_articles.file_content_type is
  'RAPP-1039: the file''s type. PDF only for now.';
comment on column public.knowledge_articles.file_size is
  'RAPP-1039: the file''s size in bytes, at most 10 MB as for the internal documents.';
