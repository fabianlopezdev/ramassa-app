-- A document in Ajuda can also be a Word file or an Excel file (RAPP-1039).
--
-- WHY
--
-- In the demo of 2026-12-09 (00:42:33) the club asked that a document can be
-- an uploaded file, and a PDF, a Word file or an Excel file were named. The
-- first build (20261212120000_knowledge_document_file.sql) accepted a PDF only.
-- This one replaces its check so that a document's file may also be a Word
-- file (.docx) or an Excel file (.xlsx).
--
-- The older Word and Excel formats (.doc, .xls) stay refused: every current
-- Office saves the newer ones, and the old ones can carry macros onto the
-- players' phones.
--
-- WHAT STAYS AS IT WAS
--
-- The file still lives in this organisation's `knowledge-base` folder, is at
-- most 10 MB, sits beside an empty body with no video and no external link,
-- and belongs to a staff article. All four file columns are set or none is.
--
-- TYPE AND EXTENSION AGREE
--
-- Each accepted type is accepted only with its own extension on the stored
-- key, which the media Worker derives from the type at upload. A key ending in
-- `.docx` stored as a PDF, or the other way round, is refused.
--
-- Every row the first check accepted (a `.pdf` key stored as
-- `application/pdf`) passes this one, so no existing row changes.

alter table public.knowledge_articles
  drop constraint knowledge_articles_file_valid,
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
        || '/[0-9]{4}/(0[1-9]|1[0-2])/[0-9a-f]{32}\.(pdf|docx|xlsx)$'
      )
      and (
        (file_content_type = 'application/pdf' and file_object_key ~ '\.pdf$')
        or (
          file_content_type
            = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          and file_object_key ~ '\.docx$'
        )
        or (
          file_content_type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          and file_object_key ~ '\.xlsx$'
        )
      )
      and file_name is not null
      and length(btrim(file_name)) between 1 and 255
      and file_size between 1 and 10485760
      and content_type = 'article'
      and body = '{}'::jsonb
      and video_url is null
      and external_url is null
    )
  );

comment on column public.knowledge_articles.file_content_type is
  'RAPP-1039: the file''s type: a PDF, a Word file (.docx) or an Excel file (.xlsx), matching the extension of its key.';
