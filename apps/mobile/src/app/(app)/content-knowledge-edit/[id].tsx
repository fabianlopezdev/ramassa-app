/**
 * Writing a knowledge resource on the phone (RAPP-343), with the web admin's
 * fields and rules: category, content type, the title and the block body in
 * the source language (Catalan, or a story's own language), video and
 * external links, and the publication. "Generate translations" drafts the
 * title and every block in the four other languages; publishing needs the
 * title drafts and every translated body approved. A story in review can be
 * published or scheduled here as well; starting the review, the note to her,
 * publishing now, requesting changes and declining sit on its detail
 * (RAPP-801).
 *
 * A document in the base documents can be a PDF, a Word or an Excel file
 * instead of a written body (RAPP-1039): she chooses the kind, then a file per
 * language from the phone's files (RAPP-1076). Publishing can notify every
 * player (RAPP-1077).
 *
 * The form is kept on the device while she writes (`knowledge-draft.ts`); a
 * chosen step photo or file is not kept, as it is uploaded only at save. Without
 * `knowledge.publish` the publication is shown and kept as it is.
 */
import { AnnouncementFeedSkeleton } from '@/components/announcements/feed-states';
import { AuthTextField } from '@/components/auth/auth-text-field';
import { DateTimeField } from '@/components/content/date-time-field';
import {
  KnowledgeBlockSheet,
  type StepPhotoChange,
} from '@/components/content/knowledge-block-sheet';
import {
  KnowledgeSourceBlocks,
  KnowledgeTranslatedBodies,
} from '@/components/content/knowledge-body-editor';
import { KnowledgeFileSlots } from '@/components/content/knowledge-file-slots';
import { KNOWLEDGE_TYPE_KEYS } from '@/components/content/knowledge-labels';
import { MultilingualField } from '@/components/content/multilingual-field';
import { ChoiceOption } from '@/components/equipment/choice-option';
import { FailureNotice } from '@/components/error-code-line';
import { FieldLabel } from '@/components/forms/field-label';
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { SwitchCard } from '@/components/forms/switch-card';
import { KnowledgeArticle } from '@/components/knowledge/knowledge-article';
import { WizardFrame } from '@/components/onboarding/wizard-frame';
import { DraftPreviewSheet } from '@/components/preview/draft-preview-sheet';
import { PUBLISH_MODES } from '@/lib/announcement-draft';
import {
  contentKnowledgeRoot,
  purgeRemovedKnowledgeFilesQuietly,
  useContentKnowledgeArticle,
  useContentKnowledgeCategories,
} from '@/lib/content-knowledge';
import {
  draftLocalizedContent,
  reviewHandlers,
  reviewOptions,
  reviewTexts,
} from '@/lib/content-translations';
import { uploadContentImage, type PickedPhoto } from '@/lib/content-upload';
import { playHaptic } from '@/lib/haptics/haptics';
import {
  areKnowledgeTranslationsApproved,
  clearKnowledgeDraft,
  completeSourceBlocks,
  DOCUMENT_KINDS,
  draftKnowledgeBody,
  emptyBlock,
  generatedBody,
  initialKnowledgeMode,
  isKnowledgePublishing,
  knowledgeSourceLanguage,
  knowledgeTargetLanguages,
  moveBlock,
  movePendingImages,
  PENDING_IMAGE,
  readKnowledgeDraft,
  removeBlock,
  removePendingImage,
  startingKnowledgeDraft,
  toKnowledgeInput,
  withSourceBlocks,
  withTranslatedBlocks,
  writeKnowledgeDraft,
  type DocumentKind,
  type FormBlock,
  type FormBlockType,
  type KnowledgeDraft,
} from '@/lib/knowledge-draft';
import { safeAsync } from '@/lib/observability';
import { mediaWorkerUrl, sessionAccessToken } from '@/lib/open-stored-document';
import { readFileBytes } from '@/lib/read-file-bytes';
import { privateStorage } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import { generateDrafts, translateText } from '@/lib/translation-worker';
import { uploadFile } from '@/lib/uploads';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@ramassa/shared/auth';
import { AppError, getErrorMessageKey, type AppErrorCode } from '@ramassa/shared/errors';
import {
  LANGUAGE_NATIVE_NAMES,
  SUPPORTED_LANGUAGES,
  useLanguage,
  type SupportedLanguage,
} from '@ramassa/shared/i18n';
import {
  checkKnowledgeFile,
  createKnowledgeArticle,
  hasKnowledgeFiles,
  KNOWLEDGE_CONTENT_TYPES,
  KNOWLEDGE_FILE_CONTENT_TYPES,
  knowledgeArticleFiles,
  knowledgeArticleInputSchema,
  MAX_KNOWLEDGE_TITLE_LENGTH,
  resolveKnowledgeFile,
  translateKnowledgeBody,
  updateKnowledgeArticle,
  type KnowledgeArticleListRow,
  type KnowledgeCategoryRow,
  type KnowledgeFile,
  type KnowledgeFileContentType,
  type KnowledgeFiles,
} from '@ramassa/shared/knowledge';
import { useTranslationReview } from '@ramassa/shared/translation/react';

const MODE_KEYS = { draft: 'modeDraft', now: 'modeNow', scheduled: 'modeScheduled' } as const;
const STAFF_TYPES = KNOWLEDGE_CONTENT_TYPES.filter((type) => type !== 'participant_story');
const DOCUMENT_KIND_KEYS = { written: 'kindWritten', file: 'typeFile' } as const;

type FormError = AppErrorCode | 'invalid' | 'FILE-REQUIRED';

/** A PDF, Word or Excel file chosen from the phone's files, uploaded at save (RAPP-1039). */
interface PickedFile {
  readonly uri: string;
  readonly name: string;
  readonly contentType: KnowledgeFileContentType;
  readonly size: number;
}

/** A stand-in key for a chosen file that is not uploaded yet, so checks see a file. */
const PENDING_FILE_KEY = 'pending-upload';

async function uploadPickedFile(picked: PickedFile): Promise<KnowledgeFile> {
  const bytes = await readFileBytes(picked.uri);
  const uploaded = await uploadFile({
    mediaWorkerUrl: mediaWorkerUrl(),
    accessToken: await sessionAccessToken(),
    folder: 'knowledge-base',
    file: { data: bytes, contentType: picked.contentType, byteLength: bytes.byteLength },
  });
  if (!uploaded.ok) throw uploaded.error;
  return {
    objectKey: uploaded.value.objectKey,
    name: picked.name,
    contentType: picked.contentType,
    size: bytes.byteLength,
  };
}

function KnowledgeForm({
  articleId,
  article,
  categories,
}: {
  readonly articleId: string;
  readonly article: KnowledgeArticleListRow | undefined;
  readonly categories: readonly KnowledgeCategoryRow[];
}) {
  const { t } = useTranslation('knowledge');
  const { t: tAnnouncements } = useTranslation('announcements');
  const { t: tErrors } = useTranslation('errors');
  const { t: tCommon } = useTranslation('common');
  const { language } = useLanguage();
  const fontClass = useLanguageFontClass();
  const { back } = useRouter();
  const queryClient = useQueryClient();
  const { user, session } = useAuth();
  const userId = user?.id ?? '';
  const canPublish = useAccountAccess().permissions.has('knowledge.publish');
  const source = knowledgeSourceLanguage(article);
  const targets = knowledgeTargetLanguages(source);
  const isStory = article?.content_type === 'participant_story';
  const [restored] = useState(() => readKnowledgeDraft(privateStorage, userId, articleId));
  const [form, setForm] = useState<KnowledgeDraft>(
    () => restored ?? startingKnowledgeDraft(article, categories[0]?.id ?? ''),
  );
  const [pendingPhotos, setPendingPhotos] = useState<Record<number, PickedPhoto>>({});
  const storedFiles = useMemo(
    () => (article === undefined ? {} : knowledgeArticleFiles(article)),
    [article],
  );
  // Files chosen here per language, uploaded at save; and stored ones she removed.
  const [pickedFiles, setPickedFiles] = useState<Partial<Record<SupportedLanguage, PickedFile>>>(
    {},
  );
  const [removedLanguages, setRemovedLanguages] = useState<readonly SupportedLanguage[]>([]);
  const [isPickingFile, setIsPickingFile] = useState(false);
  // The stored files that stay as they are.
  const keptFiles: KnowledgeFiles = Object.fromEntries(
    SUPPORTED_LANGUAGES.flatMap((language) => {
      const stored = storedFiles[language];
      return stored === undefined ||
        removedLanguages.includes(language) ||
        pickedFiles[language] !== undefined
        ? []
        : [[language, stored]];
    }),
  );
  const shownFiles = { ...keptFiles, ...pickedFiles };
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  // Saved on the device only once she changes something, so opening a screen
  // and leaving it does not leave a draft behind.
  const [isTouched, setIsTouched] = useState(restored !== null);
  const touch = () => setIsTouched(true);
  const update = (next: (current: KnowledgeDraft) => KnowledgeDraft) => {
    touch();
    setForm(next);
  };
  const set = (patch: Partial<KnowledgeDraft>) => update((current) => ({ ...current, ...patch }));

  const titleReview = useTranslationReview(
    reviewOptions(form.title, restored?.titleTranslations ?? article?.title ?? null),
  );
  const sourceBlocks = form.body[source] ?? [];
  // The choice is offered for the base documents, and kept for a stored file
  // wherever it was moved (RAPP-1039).
  const offersFile =
    !isStory &&
    (categories.find((category) => category.id === form.categoryId)?.is_base_documents === true ||
      hasKnowledgeFiles(storedFiles));
  const isFile = offersFile && form.documentKind === 'file';
  const hasShownFile = Object.keys(shownFiles).length > 0;
  // The player preview of this draft (RAPP-373): its unsaved text in every language.
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const previewTitle = draftLocalizedContent(form.title, titleReview.review, source);
  const previewBody = draftKnowledgeBody(
    form,
    Object.fromEntries(Object.entries(pendingPhotos).map(([index, photo]) => [index, photo.uri])),
  );
  const pendingSet = useMemo(
    () => new Set(Object.keys(pendingPhotos).map(Number)),
    [pendingPhotos],
  );

  useEffect(() => {
    if (userId.length === 0 || !isTouched) return;
    writeKnowledgeDraft(privateStorage, userId, articleId, {
      ...form,
      titleTranslations: reviewTexts(titleReview.review),
    });
  }, [articleId, form, isTouched, titleReview.review, userId]);

  const setSourceBlocks = (blocks: readonly FormBlock[]) =>
    update((current) => withSourceBlocks(current, source, blocks));

  const finishBlock = (block: FormBlock, photo: StepPhotoChange) => {
    const index = editingIndex;
    setEditingIndex(null);
    if (index === null) return;
    if (photo === 'removed') setPendingPhotos((current) => removePendingImage(current, index));
    if (typeof photo === 'object') setPendingPhotos((current) => ({ ...current, [index]: photo }));
    // An unchanged block keeps the translations.
    if (photo === 'kept' && JSON.stringify(block) === JSON.stringify(sourceBlocks[index])) return;
    setSourceBlocks(
      sourceBlocks.map((current, position) => (position === index ? block : current)),
    );
  };
  const addBlock = (type: FormBlockType) => {
    setSourceBlocks([...sourceBlocks, emptyBlock(type)]);
    setEditingIndex(sourceBlocks.length);
  };
  const moveSourceBlock = (index: number, offset: -1 | 1) => {
    setPendingPhotos((current) => movePendingImages(current, sourceBlocks.length, index, offset));
    setSourceBlocks(moveBlock(sourceBlocks, index, offset));
  };
  const removeSourceBlock = (index: number) => {
    setPendingPhotos((current) => removePendingImage(current, index));
    setSourceBlocks(removeBlock(sourceBlocks, index));
  };

  const completeBlocks = completeSourceBlocks(sourceBlocks, pendingSet);
  const canGenerate = form.title.trim().length > 0 && (isFile || completeBlocks !== null);

  const pickFile = async (language: SupportedLanguage) => {
    setError(null);
    setIsPickingFile(true);
    const picked = await safeAsync(
      () =>
        DocumentPicker.getDocumentAsync({
          type: [...KNOWLEDGE_FILE_CONTENT_TYPES],
          copyToCacheDirectory: true,
        }),
      { code: 'UPLOAD-1', context: { operation: 'pick-knowledge-file' } },
    );
    setIsPickingFile(false);
    if (!picked.ok) {
      setError(picked.error.code);
      return;
    }
    const asset = picked.value.canceled ? undefined : picked.value.assets[0];
    if (asset === undefined) return;
    const size = asset.size ?? 0;
    const checked = checkKnowledgeFile({
      name: asset.name,
      contentType: asset.mimeType ?? '',
      size,
    });
    if (!checked.ok) {
      // A file of another type asks for one of the three.
      setError(checked.code === 'UPLOAD-2' ? 'FILE-REQUIRED' : checked.code);
      playHaptic('warning');
      return;
    }
    touch();
    setPickedFiles((current) => ({
      ...current,
      [language]: { uri: asset.uri, name: asset.name, contentType: checked.contentType, size },
    }));
  };

  const removeFile = (language: SupportedLanguage) => {
    touch();
    setPickedFiles((current) =>
      Object.fromEntries(Object.entries(current).filter(([picked]) => picked !== language)),
    );
    setRemovedLanguages((current) => [...new Set([...current, language])]);
  };

  /** Only the title is translated for a file. */
  const generateTitle = async () => {
    setError(null);
    touch();
    setIsGenerating(true);
    const titleFailure = await generateDrafts(
      [{ source: form.title, start: titleReview.start }],
      source,
    );
    setIsGenerating(false);
    if (titleFailure !== null) setError(titleFailure);
  };

  const generate = async () => {
    if (isFile) {
      await generateTitle();
      return;
    }
    if (completeBlocks === null) return;
    setError(null);
    touch();
    setIsGenerating(true);
    const [titleFailure, body] = await Promise.all([
      generateDrafts([{ source: form.title, start: titleReview.start }], source),
      safeAsync(() => translateKnowledgeBody(completeBlocks, source, translateText), {
        code: 'TRANSLATION-1',
        context: { operation: 'translate-knowledge-body' },
      }),
    ]);
    setIsGenerating(false);
    if (titleFailure !== null) {
      setError(titleFailure);
      return;
    }
    if (!body.ok) {
      setError(body.error.code);
      return;
    }
    update((current) => ({
      ...current,
      body: generatedBody(body.value, sourceBlocks),
      approvedLanguages: [],
    }));
  };

  const finish = async () => {
    clearKnowledgeDraft(privateStorage, userId, articleId);
    // A removed or replaced file leaves storage (RAPP-1076).
    void purgeRemovedKnowledgeFilesQuietly();
    await queryClient.invalidateQueries({ queryKey: contentKnowledgeRoot(userId) });
    playHaptic('success');
    back();
  };

  const save = async () => {
    setError(null);
    if (isFile && !hasShownFile) {
      setError('FILE-REQUIRED');
      playHaptic('warning');
      return;
    }
    if (
      isKnowledgePublishing(form, article, canPublish) &&
      !areKnowledgeTranslationsApproved(form, titleReview.review, source, isFile)
    ) {
      setError('TRANSLATION-4');
      playHaptic('warning');
      return;
    }
    const context = { stored: article, canPublish };
    const placeholderFiles: KnowledgeFiles = !isFile
      ? {}
      : {
          ...keptFiles,
          ...Object.fromEntries(
            Object.entries(pickedFiles).map(([language, picked]) => [
              language,
              {
                objectKey: PENDING_FILE_KEY,
                name: picked.name,
                contentType: picked.contentType,
                size: picked.size,
              } satisfies KnowledgeFile,
            ]),
          ),
        };
    // Checked with stand-ins first, so nothing is uploaded for a form that cannot save.
    const placeholders = Object.fromEntries([...pendingSet].map((index) => [index, PENDING_IMAGE]));
    const checked = safeAsync(
      async () =>
        toKnowledgeInput(form, titleReview.review, {
          ...context,
          stepImageUrls: placeholders,
          files: placeholderFiles,
        }),
      { code: 'VALIDATION-1', context: { operation: 'check-knowledge' } },
    );
    const preview = await checked;
    if (!preview.ok) {
      setError(preview.error.code);
      return;
    }
    if (!knowledgeArticleInputSchema.safeParse(preview.value).success) {
      setError('invalid');
      playHaptic('warning');
      return;
    }
    setIsSaving(true);
    const result = await safeAsync(
      async () => {
        const files: KnowledgeFiles = !isFile
          ? {}
          : {
              ...keptFiles,
              ...Object.fromEntries(
                await Promise.all(
                  Object.entries(pickedFiles).map(
                    async ([language, picked]) =>
                      [language, await uploadPickedFile(picked)] as const,
                  ),
                ),
              ),
            };
        const uploaded = await Promise.all(
          (isFile ? [] : Object.entries(pendingPhotos)).map(
            async ([index, photo]) =>
              [Number(index), await uploadContentImage('knowledge-base', photo)] as const,
          ),
        );
        const input = toKnowledgeInput(form, titleReview.review, {
          ...context,
          stepImageUrls: Object.fromEntries(uploaded),
          files,
        });
        if (!knowledgeArticleInputSchema.safeParse(input).success)
          throw new AppError('VALIDATION-1');
        return article === undefined
          ? createKnowledgeArticle(supabase, input)
          : updateKnowledgeArticle(supabase, article.id, input);
      },
      { code: 'DB-1', context: { operation: article === undefined ? 'create' : 'update' } },
    );
    setIsSaving(false);
    if (!result.ok) {
      setError(result.error.code);
      playHaptic('error');
      return;
    }
    await finish();
  };

  const errorMessage =
    error === null
      ? null
      : error === 'invalid'
        ? t('invalidForm')
        : error === 'TRANSLATION-4'
          ? t('translationRequired')
          : error === 'FILE-REQUIRED'
            ? t('fileRequired')
            : tErrors(getErrorMessageKey(error));

  return (
    <WizardFrame
      title={article === undefined ? t('newAction') : t('editTitle')}
      continueLabel={
        !canPublish || form.mode === 'draft'
          ? article === undefined
            ? t('saveDraft')
            : t('update')
          : t('publish')
      }
      onContinue={() => void save()}
      isContinueBusy={isSaving}
      onBack={back}
    >
      {restored === null ? null : (
        <Text
          testID="knowledge-draft-restored"
          className={`text-start text-sm text-neutral-700 ${fontClass}`}
        >
          {tAnnouncements('draftRestored')}
        </Text>
      )}

      <View className="gap-xs">
        <FieldLabel>{t('fieldCategory')}</FieldLabel>
        <View className="flex-row flex-wrap gap-sm">
          {categories.map((category) => (
            <ChoiceOption
              key={category.id}
              testID={`knowledge-category-${category.slug}`}
              value={category.id}
              label={category.name.ca ?? category.slug}
              selected={category.id === form.categoryId}
              onSelect={(categoryId) => set({ categoryId })}
              languageFontClass={fontClass}
            />
          ))}
        </View>
      </View>
      {offersFile ? (
        <View className="gap-xs">
          <FieldLabel>{t('fieldDocumentKind')}</FieldLabel>
          <View className="flex-row flex-wrap gap-sm">
            {DOCUMENT_KINDS.map((kind) => (
              <ChoiceOption
                key={kind}
                testID={`knowledge-document-kind-${kind}`}
                value={kind}
                label={t(DOCUMENT_KIND_KEYS[kind])}
                selected={kind === (isFile ? 'file' : 'written')}
                onSelect={(documentKind: DocumentKind) => set({ documentKind })}
                languageFontClass={fontClass}
              />
            ))}
          </View>
        </View>
      ) : null}
      {isFile ? null : (
        <View className="gap-xs">
          <FieldLabel>{t('fieldContentType')}</FieldLabel>
          {isStory ? (
            <Text className={`text-start text-md text-neutral-800 ${fontClass}`}>
              {t('typeParticipantStory')}
            </Text>
          ) : (
            <View className="flex-row flex-wrap gap-sm">
              {STAFF_TYPES.map((type) => (
                <ChoiceOption
                  key={type}
                  testID={`knowledge-type-${type}`}
                  value={type}
                  label={t(KNOWLEDGE_TYPE_KEYS[type])}
                  selected={type === form.contentType}
                  onSelect={(contentType) => set({ contentType })}
                  languageFontClass={fontClass}
                />
              ))}
            </View>
          )}
        </View>
      )}

      <MultilingualField
        testIDPrefix="knowledge-title"
        label={
          isStory
            ? t('fieldSourceTitle', { language: LANGUAGE_NATIVE_NAMES[source] })
            : t('fieldTitle')
        }
        value={form.title}
        onChangeText={(title) => {
          set({ title });
          titleReview.reset();
        }}
        maxLength={MAX_KNOWLEDGE_TITLE_LENGTH}
        {...reviewHandlers(titleReview, touch)}
      />
      {isFile ? (
        <KnowledgeFileSlots
          files={shownFiles}
          isDisabled={isPickingFile || isSaving}
          onPick={(language) => void pickFile(language)}
          onRemove={removeFile}
        />
      ) : (
        <KnowledgeSourceBlocks
          blocks={sourceBlocks}
          pendingPhotos={pendingSet}
          onEdit={setEditingIndex}
          onMove={moveSourceBlock}
          onRemove={removeSourceBlock}
          onAdd={addBlock}
        />
      )}
      <RaisedActionButton
        testID="knowledge-generate"
        label={isGenerating ? t('generatingTranslations') : t('generateTranslations')}
        onPress={() => void generate()}
        isDisabled={!canGenerate || isGenerating}
      />
      <Text className={`text-start text-sm text-neutral-600 ${fontClass}`}>
        {t('translationHelp')}
      </Text>
      {isFile ? null : (
        <KnowledgeTranslatedBodies
          body={form.body}
          languages={targets}
          approvedLanguages={form.approvedLanguages}
          onChange={(language, blocks) =>
            update((current) => withTranslatedBlocks(current, language, blocks))
          }
          onApprove={(language) =>
            update((current) => ({
              ...current,
              approvedLanguages: [...new Set([...current.approvedLanguages, language])],
            }))
          }
        />
      )}

      {isFile ? null : (
        <>
          <AuthTextField
            testID="knowledge-video-url"
            label={t('fieldVideo')}
            value={form.videoUrl}
            onChangeText={(videoUrl) => set({ videoUrl })}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <AuthTextField
            testID="knowledge-external-url"
            label={t('fieldExternal')}
            value={form.externalUrl}
            onChangeText={(externalUrl) => set({ externalUrl })}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </>
      )}

      <View className="gap-sm">
        <FieldLabel>{t('modeLabel')}</FieldLabel>
        {canPublish ? (
          <>
            <View className="flex-row flex-wrap gap-sm">
              {PUBLISH_MODES.map((mode) => (
                <ChoiceOption
                  key={mode}
                  testID={`knowledge-mode-${mode}`}
                  value={mode}
                  label={t(MODE_KEYS[mode])}
                  selected={mode === form.mode}
                  onSelect={(value) => set({ mode: value })}
                  languageFontClass={fontClass}
                />
              ))}
            </View>
            {form.mode === 'scheduled' ? (
              <DateTimeField
                testID="knowledge-published-at"
                label={t('publishedAt')}
                value={form.publishedAt}
                onChange={(publishedAt) => set({ publishedAt })}
              />
            ) : null}
            {form.mode === 'draft' ? null : (
              <DateTimeField
                testID="knowledge-expires-at"
                label={t('expiresAt')}
                value={form.expiresAt}
                onChange={(expiresAt) => set({ expiresAt })}
                emptyLabel={tAnnouncements('noExpiry')}
              />
            )}
            {form.mode === 'draft' || isStory ? null : (
              <SwitchCard
                testID="knowledge-notify-players"
                label={t('notifyPlayers')}
                value={form.notifyPlayers ?? false}
                onValueChange={(notifyPlayers) => set({ notifyPlayers })}
              />
            )}
          </>
        ) : (
          <Text className={`text-start text-sm text-neutral-700 ${fontClass}`}>
            {`${t(MODE_KEYS[initialKnowledgeMode(article)])}. ${tAnnouncements('publishLocked')}`}
          </Text>
        )}
      </View>

      <RaisedActionButton
        testID="knowledge-preview"
        label={tCommon('previewAction')}
        onPress={() => setIsPreviewOpen(true)}
        isDisabled={form.title.trim().length === 0}
      />
      <DraftPreviewSheet
        visible={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        isMissing={(language) =>
          (previewTitle[language] ?? '').trim().length === 0 ||
          (!isFile && previewBody[language] === undefined)
        }
      >
        <KnowledgeArticle
          article={{
            title: previewTitle,
            categoryName:
              categories.find((category) => category.id === form.categoryId)?.name ?? {},
            authorFirstName: article?.author_first_name ?? null,
            body: isFile ? {} : previewBody,
            imageUrl: article?.image_url ?? null,
            videoUrl: isFile || form.videoUrl.trim().length === 0 ? null : form.videoUrl.trim(),
            externalUrl:
              isFile || form.externalUrl.trim().length === 0 ? null : form.externalUrl.trim(),
            storyImageUrls: article?.story_image_urls ?? [],
            // A file chosen here opens once it is saved; a stored one opens now.
            file: isFile ? resolveKnowledgeFile(keptFiles, language) : null,
          }}
          accessToken={session?.access_token}
          onOpenExternal={() => undefined}
        />
      </DraftPreviewSheet>

      {error === null || errorMessage === null ? null : (
        <FailureNotice
          code={error === 'invalid' || error === 'FILE-REQUIRED' ? 'VALIDATION-1' : error}
          message={errorMessage}
        />
      )}

      <KnowledgeBlockSheet
        block={editingIndex === null ? null : (sourceBlocks[editingIndex] ?? null)}
        language={source}
        hasPendingPhoto={editingIndex !== null && pendingSet.has(editingIndex)}
        onDone={finishBlock}
        onCancel={() => setEditingIndex(null)}
      />
    </WizardFrame>
  );
}

export default function KnowledgeEditScreen() {
  const { id = 'new' } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const article = useContentKnowledgeArticle(isNew ? '' : id);
  const categories = useContentKnowledgeCategories();
  const { t } = useTranslation('knowledge');
  if ((!isNew && article.data === undefined) || categories.data === undefined) {
    return (
      <SafeAreaView className="flex-1 bg-white">
        {article.isError || categories.isError ? (
          <Text className="p-lg text-start text-md text-error">{t('playerLoadFailed')}</Text>
        ) : (
          <AnnouncementFeedSkeleton accessibilityLabel={t('editTitle')} />
        )}
      </SafeAreaView>
    );
  }
  return (
    <KnowledgeForm
      articleId={id}
      article={isNew ? undefined : article.data}
      categories={categories.data}
    />
  );
}
