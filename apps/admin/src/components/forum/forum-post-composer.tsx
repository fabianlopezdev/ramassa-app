import { ImageUploadField } from '@/components/content/image-upload-field';
import { forumCategoryName } from '@/components/forum/forum-post-list';
import { ErrorNotice } from '@/components/layout/error-notice';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { uploadDashboardImage } from '@/lib/upload-image';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import { AppError, toAppError } from '@ramassa/shared/errors';
import { createForumPost, type ForumCategoryRow } from '@ramassa/shared/forum';
import { useLanguage } from '@ramassa/shared/i18n';
import type { PhotoFocus } from '@ramassa/shared/photo-focus';
import { FORUM_POST_MAX_LENGTH, forumPostInputSchema } from '@ramassa/shared/schemas';

type FieldProblem = 'categoryRequired' | 'contentRequired' | null;

/**
 * "Nova publicació" for staff (RAPP-1008): the fields of the app's composer,
 * a category, the text and one optional photo with its focus (RAPP-932).
 * Posts have no title; the app reads the first sentence as one.
 */
export function ForumPostComposer({
  categories,
}: {
  readonly categories: readonly ForumCategoryRow[];
}) {
  const { t, i18n } = useTranslation(['forum', 'errors']);
  const { language } = useLanguage();
  const { session } = useAuth();
  const router = useRouter();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [content, setContent] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [focus, setFocus] = useState<PhotoFocus | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FieldProblem>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  function reset() {
    setCategoryId('');
    setContent('');
    setFile(null);
    setFocus(null);
    setProblem(null);
    setErrorCode(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setErrorCode(null);
    const parsed = forumPostInputSchema.safeParse({ categoryId, content, imageObjectKey: null });
    if (!parsed.success) {
      setProblem(categoryId === '' ? 'categoryRequired' : 'contentRequired');
      return;
    }
    setProblem(null);
    setBusy(true);
    const result = await safeAsync(async () => {
      let imageObjectKey: string | null = null;
      if (file !== null) {
        if (session === null) throw new AppError('AUTH-2');
        const uploaded = await uploadDashboardImage({
          file,
          folder: 'forum',
          accessToken: session.access_token,
        });
        imageObjectKey = uploaded.objectKey;
      }
      return createForumPost(supabase, {
        categoryId,
        content,
        imageObjectKey,
        imageFocus: imageObjectKey === null ? null : focus,
        contentLanguage: language,
      });
    });
    setBusy(false);
    if (!result.ok) {
      setErrorCode(toAppError(result.error, 'DB-1').code);
      return;
    }
    setOpen(false);
    reset();
    await navigate({ to: '/forum', search: { view: 'posts', post: result.value } });
    await router.invalidate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && !busy) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button type="button">{t('composerTitle')}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>{t('composerTitle')}</DialogTitle>
        <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void submit(event)}>
          <Field>
            <FieldLabel htmlFor="forum-post-category">{t('moderationCategory')}</FieldLabel>
            <NativeSelect
              id="forum-post-category"
              value={categoryId}
              aria-invalid={problem === 'categoryRequired'}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="" disabled>
                {t('categoryRequired')}
              </option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {forumCategoryName(categories, category.id, i18n.resolvedLanguage)}
                </option>
              ))}
            </NativeSelect>
            {problem === 'categoryRequired' ? (
              <FieldError>{t('categoryRequired')}</FieldError>
            ) : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="forum-post-text">{t('staffPostText')}</FieldLabel>
            <Textarea
              id="forum-post-text"
              dir="auto"
              rows={7}
              maxLength={FORUM_POST_MAX_LENGTH}
              value={content}
              aria-invalid={problem === 'contentRequired'}
              onChange={(event) => setContent(event.target.value)}
            />
            <p className="text-end text-sm text-muted-foreground tabular-nums">
              {t('charactersRemaining', { count: FORUM_POST_MAX_LENGTH - content.length })}
            </p>
            {problem === 'contentRequired' ? <FieldError>{t('contentRequired')}</FieldError> : null}
          </Field>
          <ImageUploadField
            fieldId="forum-post"
            state={busy && file !== null ? 'uploading' : file === null ? 'empty' : 'ready'}
            onSelect={(picked) => {
              setFile(picked);
              setFocus(null);
            }}
            onRemove={() => {
              setFile(null);
              setFocus(null);
            }}
            focus={{ file, objectKey: null, value: focus, onChange: setFocus }}
          />
          {errorCode === null ? null : <ErrorNotice>{t(`errors:${errorCode}`)}</ErrorNotice>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? t('publishing') : t('publish')}
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                {t('cancel')}
              </Button>
            </DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
