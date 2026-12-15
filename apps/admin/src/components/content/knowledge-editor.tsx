import { pageClassName } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { purgeRemovedKnowledgeFilesQuietly } from '@/lib/knowledge-file-purge';
import { mediaWorkerUrl } from '@/lib/media-worker';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { requestTranslation } from '@/lib/translation-worker';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import { AppError, type AppErrorCode } from '@ramassa/shared/errors';
import {
  LANGUAGE_NATIVE_NAMES,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@ramassa/shared/i18n';
import { compressBrowserImage } from '@ramassa/shared/image-compression';
import {
  applyStepImageUrls,
  checkKnowledgeFile,
  createKnowledgeArticle,
  hasKnowledgeFiles,
  KNOWLEDGE_CONTENT_TYPES,
  knowledgeArticleFiles,
  knowledgeArticleInputSchema,
  MAX_KNOWLEDGE_TITLE_LENGTH,
  nextStoryPublicationState,
  normalizeVideoEmbedUrl,
  transitionParticipantStory,
  updateKnowledgeArticle,
  type KnowledgeArticleListRow,
  type KnowledgeCategoryRow,
  type KnowledgeContentType,
  type KnowledgeFile,
  type KnowledgeFiles,
  type LocalizedKnowledgeBody,
  type StoryStatus,
} from '@ramassa/shared/knowledge';
import { photoFocusFromColumns } from '@ramassa/shared/photo-focus';
import { uploadContentTypeSchema } from '@ramassa/shared/schemas';
import {
  isTranslationReviewPublishable,
  type CreateTranslationReviewOptions,
  type TranslationReview,
} from '@ramassa/shared/translation';
import { useTranslationReview } from '@ramassa/shared/translation/react';
import { uploadFile } from '@ramassa/shared/upload-client';
import { AuthenticatedMediaImage, downloadMediaObject } from './authenticated-media-image';
import { KnowledgeBodyEditor } from './knowledge-body-editor';
import { localDateTime, translateKnowledgeBody } from './knowledge-editor-helpers';
import { KnowledgeFileField } from './knowledge-file-field';
import { MultilingualEditor } from './multilingual-editor';
import { ScheduledPublishFields, type PublishMode } from './scheduled-publish-fields';
import { StructuredContentRenderer } from './structured-content-renderer';
import { TranslationReviewPanel } from './translation-review-panel';

const STAFF_CONTENT_TYPES = KNOWLEDGE_CONTENT_TYPES.filter(
  (type): type is Exclude<KnowledgeContentType, 'participant_story'> =>
    type !== 'participant_story',
);

export interface KnowledgeEditorProps {
  readonly article?: KnowledgeArticleListRow;
  readonly categories: readonly KnowledgeCategoryRow[];
  /** The category a new article starts in (RAPP-999): the base documents for a document. */
  readonly defaultCategoryId?: string;
  readonly onSaved: () => void | Promise<void>;
}

function reviewOptions(
  article: KnowledgeArticleListRow | undefined,
): CreateTranslationReviewOptions | undefined {
  if (article === undefined) return undefined;
  const sourceLanguage = article.submission_language ?? 'ca';
  const sourceText = article.title[sourceLanguage];
  if (sourceText === undefined) return undefined;
  const translations = Object.fromEntries(
    SUPPORTED_LANGUAGES.filter((language) => language !== sourceLanguage).flatMap((language) => {
      const text = article.title[language];
      return text === undefined ? [] : [[language, text]];
    }),
  );
  return Object.keys(translations).length === 0
    ? undefined
    : { sourceLanguage, sourceText, translations };
}

function approveAll(
  review: TranslationReview | undefined,
  approve: (language: SupportedLanguage) => void,
) {
  for (const suggestion of review?.suggestions ?? []) approve(suggestion.language);
}

/** A document is written here, or it is an uploaded file (RAPP-1039). */
type DocumentKind = 'written' | 'file';
const DOCUMENT_KINDS = ['written', 'file'] as const satisfies readonly DocumentKind[];
const DOCUMENT_KIND_KEYS = { written: 'kindWritten', file: 'typeFile' } as const;

type EditorError = AppErrorCode | 'FILE-REQUIRED';

function initialMode(article: KnowledgeArticleListRow | undefined): PublishMode {
  if (article?.is_published !== true) return 'draft';
  return article.published_at !== null && new Date(article.published_at).getTime() > Date.now()
    ? 'scheduled'
    : 'now';
}

export function KnowledgeEditor({
  article,
  categories,
  defaultCategoryId,
  onSaved,
}: KnowledgeEditorProps) {
  const { t } = useTranslation(['knowledge', 'errors']);
  const { session } = useAuth();
  const sourceLanguage = article?.submission_language ?? 'ca';
  const targetLanguages = SUPPORTED_LANGUAGES.filter((language) => language !== sourceLanguage);
  const [categoryId, setCategoryId] = useState(
    article?.category_id ?? defaultCategoryId ?? categories[0]?.id ?? '',
  );
  const [contentType, setContentType] = useState<KnowledgeContentType>(
    article?.content_type ?? 'article',
  );
  const [title, setTitle] = useState(article?.title[sourceLanguage] ?? '');
  // A document stored as a file has no body: writing it starts from one paragraph.
  const [body, setBody] = useState<LocalizedKnowledgeBody>(
    article !== undefined && Object.keys(article.body).length > 0
      ? article.body
      : { [sourceLanguage]: [{ type: 'paragraph', text: '' }] },
  );
  const [approvedBodyLanguages, setApprovedBodyLanguages] = useState<Set<SupportedLanguage>>(
    () =>
      new Set(
        SUPPORTED_LANGUAGES.filter(
          (language) => language !== sourceLanguage && article?.body[language] !== undefined,
        ),
      ),
  );
  const [stepFiles, setStepFiles] = useState<Record<number, File>>({});
  const [videoUrl, setVideoUrl] = useState(article?.video_url ?? '');
  const [externalUrl, setExternalUrl] = useState(article?.external_url ?? '');
  const [reviewerNote, setReviewerNote] = useState(article?.reviewer_note ?? '');
  const [mode, setMode] = useState<PublishMode>(() => initialMode(article));
  const [publishedAt, setPublishedAt] = useState(localDateTime(article?.published_at ?? null));
  const [expiresAt, setExpiresAt] = useState(localDateTime(article?.expires_at ?? null));
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorCode, setErrorCode] = useState<EditorError | null>(null);
  const titleReview = useTranslationReview(reviewOptions(article));
  const storedFiles = article === undefined ? {} : knowledgeArticleFiles(article);
  const hasStoredFiles = hasKnowledgeFiles(storedFiles);
  const [documentKind, setDocumentKind] = useState<DocumentKind>(
    hasStoredFiles ? 'file' : 'written',
  );
  // One file per language (RAPP-1076): files chosen here, and stored ones removed here.
  const [pickedFiles, setPickedFiles] = useState<Partial<Record<SupportedLanguage, File>>>({});
  const [removedLanguages, setRemovedLanguages] = useState<ReadonlySet<SupportedLanguage>>(
    () => new Set(),
  );
  const keptFiles: KnowledgeFiles = Object.fromEntries(
    Object.entries(storedFiles).filter(
      ([language]) =>
        !removedLanguages.has(language as SupportedLanguage) &&
        pickedFiles[language as SupportedLanguage] === undefined,
    ),
  );
  const hasFile = hasKnowledgeFiles(keptFiles) || Object.keys(pickedFiles).length > 0;
  // Publishing can notify every player (RAPP-1077); off by default so a correction pings no one.
  const [notifyPlayers, setNotifyPlayers] = useState(article?.notify_players ?? false);
  const isStory = article?.content_type === 'participant_story';
  // The choice is offered for the base documents, and kept for stored files
  // wherever they were moved.
  const offersFile =
    categories.find((category) => category.id === categoryId)?.is_base_documents === true ||
    hasStoredFiles;
  const isFile = offersFile && documentKind === 'file';

  async function generateTranslations() {
    setIsGenerating(true);
    setErrorCode(null);
    const result = await safeAsync(
      async () => {
        const sourceBlocks = body[sourceLanguage];
        if (!isFile && sourceBlocks === undefined) throw new AppError('VALIDATION-1');
        // A file has no text to translate: only its title (RAPP-1039).
        const [titleResult, translatedBody] = await Promise.all([
          requestTranslation(title, sourceLanguage, targetLanguages),
          isFile || sourceBlocks === undefined
            ? undefined
            : translateKnowledgeBody(sourceBlocks, sourceLanguage),
        ]);
        if (!titleResult.ok) throw titleResult.error;
        titleReview.start({
          sourceLanguage,
          sourceText: title,
          translations: Object.fromEntries(
            titleResult.value.suggestions.map((suggestion) => [
              suggestion.language,
              suggestion.machineText,
            ]),
          ),
        });
        if (translatedBody !== undefined) {
          setBody(translatedBody);
          setApprovedBodyLanguages(new Set());
        }
      },
      { code: 'TRANSLATION-1', context: { operation: 'translate-knowledge-resource' } },
    );
    if (!result.ok) setErrorCode(result.error.code);
    setIsGenerating(false);
  }

  async function uploadStepImages(): Promise<LocalizedKnowledgeBody> {
    const pending = Object.entries(stepFiles);
    if (pending.length === 0) return body;
    if (mediaWorkerUrl.length === 0) throw new AppError('UPLOAD-1');
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session === null) throw new AppError('AUTH-2');
    const uploaded = await Promise.all(
      pending.map(async ([rawIndex, file]) => {
        const contentType = uploadContentTypeSchema.safeParse(file.type);
        if (!contentType.success || !contentType.data.startsWith('image/')) {
          throw new AppError('UPLOAD-2');
        }
        const result = await uploadFile({
          mediaWorkerUrl,
          accessToken: data.session!.access_token,
          folder: 'knowledge-base',
          file: { data: file, contentType: contentType.data, byteLength: file.size },
          prepareFile: compressBrowserImage,
        });
        if (!result.ok) throw result.error;
        return [Number(rawIndex), result.value.objectKey] as const;
      }),
    );
    return applyStepImageUrls(body, Object.fromEntries(uploaded));
  }

  /** The document's files: the ones kept, and the ones chosen here, uploaded now. */
  async function uploadDocumentFiles(): Promise<KnowledgeFiles> {
    const uploaded = await Promise.all(
      Object.entries(pickedFiles).map(
        async ([language, picked]) => [language, await uploadDocumentFile(picked)] as const,
      ),
    );
    return { ...keptFiles, ...Object.fromEntries(uploaded) };
  }

  async function uploadDocumentFile(pickedFile: File): Promise<KnowledgeFile> {
    if (mediaWorkerUrl.length === 0) throw new AppError('UPLOAD-1');
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session === null) throw new AppError('AUTH-2');
    const checked = checkKnowledgeFile({
      name: pickedFile.name,
      contentType: pickedFile.type,
      size: pickedFile.size,
    });
    if (!checked.ok) throw new AppError(checked.code);
    const result = await uploadFile({
      mediaWorkerUrl,
      accessToken: data.session.access_token,
      folder: 'knowledge-base',
      file: { data: pickedFile, contentType: checked.contentType, byteLength: pickedFile.size },
    });
    if (!result.ok) throw result.error;
    return {
      objectKey: result.value.objectKey,
      name: pickedFile.name,
      contentType: checked.contentType,
      size: pickedFile.size,
    };
  }

  /** A PDF, Word or Excel file; any other file asks for one of those three. */
  function selectDocumentFile(language: SupportedLanguage, file: File) {
    setErrorCode(null);
    const checked = checkKnowledgeFile({
      name: file.name,
      contentType: file.type,
      size: file.size,
    });
    if (!checked.ok) {
      setErrorCode(checked.code === 'UPLOAD-2' ? 'FILE-REQUIRED' : checked.code);
      return;
    }
    setPickedFiles((current) => ({ ...current, [language]: file }));
  }

  function removeDocumentFile(language: SupportedLanguage) {
    setPickedFiles((current) =>
      Object.fromEntries(Object.entries(current).filter(([picked]) => picked !== language)),
    );
    setRemovedLanguages((current) => new Set([...current, language]));
  }

  function downloadStoredFile(file: KnowledgeFile) {
    void safeAsync(
      async () => {
        if (session === null || session === undefined) throw new AppError('AUTH-2');
        await downloadMediaObject({
          objectKey: file.objectKey,
          mediaWorkerUrl,
          accessToken: session.access_token,
          fileName: file.name,
        });
      },
      { code: 'UPLOAD-1', context: { operation: 'download-knowledge-file' } },
    ).then((result) => {
      if (!result.ok) setErrorCode(result.error.code);
    });
  }

  function publicationTime(): string | null {
    if (mode === 'draft') return null;
    if (mode === 'scheduled') return publishedAt ? new Date(publishedAt).toISOString() : null;
    if (article?.is_published && article.published_at !== null) return article.published_at;
    return new Date().toISOString();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCode(null);
    const publishing = mode !== 'draft';
    if (isFile && !hasFile) {
      setErrorCode('FILE-REQUIRED');
      return;
    }
    if (
      publishing &&
      (titleReview.review === undefined ||
        !isTranslationReviewPublishable(titleReview.review) ||
        (!isFile && !targetLanguages.every((language) => approvedBodyLanguages.has(language))))
    ) {
      setErrorCode('TRANSLATION-4');
      return;
    }

    setIsSaving(true);
    const result = await safeAsync(
      async () => {
        const storedBody = isFile ? {} : await uploadStepImages();
        const files = isFile ? await uploadDocumentFiles() : {};
        const input = {
          categoryId,
          title: {
            [sourceLanguage]: title.trim(),
            ...Object.fromEntries(
              (titleReview.review?.suggestions ?? [])
                .filter((suggestion) => suggestion.status === 'approved')
                .map((suggestion) => [suggestion.language, suggestion.reviewedText]),
            ),
          },
          body: storedBody,
          files,
          imageUrl: article?.image_url ?? null,
          // The cover is not edited here, so it keeps its focus (RAPP-932).
          imageFocus: photoFocusFromColumns(article?.image_focus_x, article?.image_focus_y),
          videoUrl: isFile ? null : videoUrl.trim() || null,
          externalUrl: isFile ? null : externalUrl.trim() || null,
          contentType: isFile ? 'article' : contentType,
          storyStatus: nextStoryPublicationState(article?.story_status ?? null, publishing),
          authorId: article?.author_id ?? null,
          submissionLanguage: article?.submission_language ?? null,
          storyImageUrls: [...(article?.story_image_urls ?? [])],
          publicationConsent: article?.publication_consent ?? null,
          publicationConsentAt: article?.publication_consent_at ?? null,
          publicationConsentVersion: article?.publication_consent_version ?? null,
          reviewerNote:
            article?.content_type === 'participant_story' ? reviewerNote.trim() || null : null,
          isPublished: publishing,
          publishedAt: publicationTime(),
          expiresAt: publishing && expiresAt ? new Date(expiresAt).toISOString() : null,
          notifyPlayers: !isStory && notifyPlayers,
        };
        const parsed = knowledgeArticleInputSchema.safeParse(input);
        if (!parsed.success) throw new AppError('VALIDATION-1');
        if (article === undefined) await createKnowledgeArticle(supabase, parsed.data);
        else await updateKnowledgeArticle(supabase, article.id, parsed.data);
        // Removed or replaced files leave storage (RAPP-1076).
        await purgeRemovedKnowledgeFilesQuietly();
        await onSaved();
      },
      {
        code: 'DB-1',
        context: { operation: article === undefined ? 'create-knowledge' : 'update-knowledge' },
      },
    );
    if (!result.ok) setErrorCode(result.error.code);
    setIsSaving(false);
  }

  async function completeStoryReview(
    status: Extract<StoryStatus, 'changes_requested' | 'rejected'>,
  ) {
    if (article?.story_status !== 'in_review') return;
    setIsSaving(true);
    const result = await safeAsync(
      async () => {
        await transitionParticipantStory(
          supabase,
          article.id,
          'in_review',
          status,
          reviewerNote.trim() || null,
        );
        await onSaved();
      },
      { code: 'DB-1', context: { operation: `story-${status}` } },
    );
    if (!result.ok) setErrorCode(result.error.code);
    setIsSaving(false);
  }

  const normalizedVideo = videoUrl.trim() ? normalizeVideoEmbedUrl(videoUrl) : null;
  return (
    <form className={pageClassName()} onSubmit={submit} data-testid="knowledge-editor">
      <h1 className="text-2xl font-semibold">
        {article === undefined ? t('knowledge:newAction') : t('knowledge:editTitle')}
      </h1>
      <KnowledgeMetadataFields
        categories={categories}
        categoryId={categoryId}
        contentType={contentType}
        isParticipantStory={article?.content_type === 'participant_story'}
        isFile={isFile}
        videoUrl={videoUrl}
        externalUrl={externalUrl}
        onCategoryChange={setCategoryId}
        onContentTypeChange={setContentType}
        onVideoUrlChange={setVideoUrl}
        onExternalUrlChange={setExternalUrl}
      />
      {offersFile ? (
        <section className="flex flex-col gap-2">
          <span id="knowledge-document-kind" className="text-sm font-medium">
            {t('knowledge:fieldDocumentKind')}
          </span>
          <ToggleGroup
            type="single"
            variant="outline"
            value={documentKind}
            onValueChange={(next) => {
              // Pressing the chosen one again keeps it.
              if (next !== '') setDocumentKind(next as DocumentKind);
            }}
            aria-labelledby="knowledge-document-kind"
            className="w-fit"
          >
            {DOCUMENT_KINDS.map((kind) => (
              <ToggleGroupItem
                key={kind}
                value={kind}
                className="px-3 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
                data-testid={`knowledge-document-kind-${kind}`}
              >
                {t(`knowledge:${DOCUMENT_KIND_KEYS[kind]}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </section>
      ) : null}
      <MultilingualEditor
        fieldId="knowledge-title"
        sourceLabel={
          article?.submission_language === null || article?.submission_language === undefined
            ? t('knowledge:fieldTitle')
            : t('knowledge:fieldSourceTitle', {
                language: LANGUAGE_NATIVE_NAMES[sourceLanguage],
              })
        }
        sourceValue={title}
        sourceLanguage={sourceLanguage}
        review={titleReview.review}
        maxLength={MAX_KNOWLEDGE_TITLE_LENGTH}
        translationNamespace="knowledge"
        onSourceChange={(value) => {
          setTitle(value);
          titleReview.reset();
        }}
        onTranslationChange={titleReview.edit}
      />
      <TranslationReviewPanel
        fieldId="knowledge-title"
        review={titleReview.review}
        translationNamespace="knowledge"
        onApprove={titleReview.approve}
        onReject={titleReview.reject}
        onApproveAll={() => approveAll(titleReview.review, titleReview.approve)}
      />
      {isFile ? (
        <KnowledgeFileField
          storedFiles={keptFiles}
          pickedFiles={pickedFiles}
          disabled={isSaving}
          onSelect={selectDocumentFile}
          onRemove={removeDocumentFile}
          onDownload={downloadStoredFile}
        />
      ) : (
        <KnowledgeBodyEditor
          body={body}
          sourceLanguage={sourceLanguage}
          approvedLanguages={approvedBodyLanguages}
          stepImageNames={Object.fromEntries(
            Object.entries(stepFiles).map(([index, file]) => [index, file.name]),
          )}
          onSourceChange={(blocks) => {
            setBody({ [sourceLanguage]: blocks });
            setApprovedBodyLanguages(new Set());
          }}
          onTranslationChange={(language, blocks) => {
            setBody((current) => ({ ...current, [language]: blocks }));
            setApprovedBodyLanguages((current) => {
              const next = new Set(current);
              next.delete(language);
              return next;
            });
          }}
          onStepImageSelect={(index, file) =>
            setStepFiles((current) => ({ ...current, [index]: file }))
          }
          onApprove={(language) =>
            setApprovedBodyLanguages((current) => new Set(current).add(language))
          }
        />
      )}
      <Button
        type="button"
        size="lg"
        variant="secondary"
        data-testid="knowledge-generate"
        disabled={!title.trim() || isGenerating}
        onClick={() => void generateTranslations()}
      >
        {isGenerating ? t('knowledge:generatingTranslations') : t('knowledge:generateTranslations')}
      </Button>
      {isFile ? null : (
        <StructuredContentRenderer
          title={title}
          blocks={body[sourceLanguage] ?? []}
          videoUrl={normalizedVideo}
          mediaWorkerUrl={mediaWorkerUrl}
          accessToken={session?.access_token}
        />
      )}
      {article?.content_type === 'participant_story' && article.publication_consent === true ? (
        <section className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-4">
          <h2 className="font-semibold">{t('knowledge:consentRecorded')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('knowledge:consentRecordedDetail', {
              language: article.submission_language,
              date:
                article.publication_consent_at === null
                  ? ''
                  : new Date(article.publication_consent_at).toLocaleString(),
              version: article.publication_consent_version,
            })}
          </p>
        </section>
      ) : null}
      {article?.story_image_urls.map((objectKey, index) => (
        <AuthenticatedMediaImage
          key={objectKey}
          objectKeyOrUrl={objectKey}
          alt={t('knowledge:storyPhoto', { number: index + 1, title })}
          mediaWorkerUrl={mediaWorkerUrl}
          accessToken={session?.access_token}
          className="max-h-80 rounded-md object-contain"
        />
      ))}
      {article?.content_type === 'participant_story' ? (
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t('knowledge:reviewerNote')}</span>
          <Textarea
            data-testid="knowledge-reviewer-note"
            value={reviewerNote}
            onChange={(event) => setReviewerNote(event.target.value)}
          />
        </label>
      ) : null}
      <ScheduledPublishFields
        fieldId="knowledge"
        translationNamespace="knowledge"
        mode={mode}
        publishedAt={publishedAt}
        expiresAt={expiresAt}
        onModeChange={setMode}
        onPublishedAtChange={setPublishedAt}
        onExpiresAtChange={setExpiresAt}
      />
      {isStory || mode === 'draft' ? null : (
        <Field orientation="horizontal">
          <Checkbox
            id="knowledge-notify-players"
            data-testid="knowledge-notify-players"
            checked={notifyPlayers}
            onCheckedChange={(checked) => setNotifyPlayers(checked === true)}
          />
          <FieldLabel htmlFor="knowledge-notify-players" className="font-normal">
            {t('knowledge:notifyPlayers')}
          </FieldLabel>
        </Field>
      )}
      {errorCode === null ? null : (
        <p role="alert" data-testid="knowledge-form-error" className="text-sm text-destructive">
          {errorCode === 'TRANSLATION-4'
            ? t('knowledge:translationRequired')
            : errorCode === 'FILE-REQUIRED'
              ? t('knowledge:fileRequired')
              : t(`errors:${errorCode}`)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" data-testid="knowledge-save" disabled={isSaving}>
          {mode === 'draft'
            ? t('knowledge:saveDraft')
            : article === undefined
              ? t('knowledge:publish')
              : t('knowledge:update')}
        </Button>
        {article?.story_status === 'in_review' ? (
          <>
            <Button
              type="button"
              variant="outline"
              data-testid="knowledge-request-changes"
              disabled={isSaving}
              onClick={() => void completeStoryReview('changes_requested')}
            >
              {t('knowledge:requestChanges')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="bg-destructive text-white hover:bg-destructive/90"
              data-testid="knowledge-decline"
              disabled={isSaving}
              onClick={() => void completeStoryReview('rejected')}
            >
              {t('knowledge:decline')}
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}

interface KnowledgeMetadataFieldsProps {
  readonly categories: readonly KnowledgeCategoryRow[];
  readonly categoryId: string;
  readonly contentType: KnowledgeContentType;
  readonly isParticipantStory: boolean;
  /** A document with a file (RAPP-1039) has no content type, video or link. */
  readonly isFile: boolean;
  readonly videoUrl: string;
  readonly externalUrl: string;
  readonly onCategoryChange: (value: string) => void;
  readonly onContentTypeChange: (value: KnowledgeContentType) => void;
  readonly onVideoUrlChange: (value: string) => void;
  readonly onExternalUrlChange: (value: string) => void;
}

function KnowledgeMetadataFields(props: KnowledgeMetadataFieldsProps) {
  const { t } = useTranslation('knowledge');
  return (
    <section className="grid gap-4 md:grid-cols-2">
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('fieldCategory')}</span>
        <NativeSelect
          data-testid="knowledge-category"
          value={props.categoryId}
          onChange={(event) => props.onCategoryChange(event.target.value)}
        >
          {props.categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name.ca}
            </option>
          ))}
        </NativeSelect>
      </label>
      {props.isFile ? null : <KnowledgeContentFields {...props} />}
    </section>
  );
}

function KnowledgeContentFields(props: KnowledgeMetadataFieldsProps) {
  const { t } = useTranslation('knowledge');
  return (
    <>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('fieldContentType')}</span>
        <NativeSelect
          data-testid="knowledge-content-type"
          value={props.contentType}
          disabled={props.isParticipantStory}
          onChange={(event) =>
            props.onContentTypeChange(event.target.value as KnowledgeContentType)
          }
        >
          {(props.isParticipantStory ? (['participant_story'] as const) : STAFF_CONTENT_TYPES).map(
            (type) => (
              <option key={type} value={type}>
                {t(
                  `type${type
                    .split('_')
                    .map((part) => `${part[0]?.toUpperCase()}${part.slice(1)}`)
                    .join('')}`,
                )}
              </option>
            ),
          )}
        </NativeSelect>
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('fieldVideo')}</span>
        <Input
          data-testid="knowledge-video-url"
          value={props.videoUrl}
          onChange={(event) => props.onVideoUrlChange(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('fieldExternal')}</span>
        <Input
          data-testid="knowledge-external-url"
          value={props.externalUrl}
          onChange={(event) => props.onExternalUrlChange(event.target.value)}
        />
      </label>
    </>
  );
}
