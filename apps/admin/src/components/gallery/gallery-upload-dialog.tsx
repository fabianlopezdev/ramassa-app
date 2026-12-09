/**
 * "Afegeix a la galeria" for staff (RAPP-1009): the fields of the app's own
 * upload, one photo with the part tiles keep (RAPP-932), its text, who may see
 * it and the consent every uploader confirms. Video stays in the app.
 */
import { ImageUploadField } from '@/components/content/image-upload-field';
import { ErrorNotice } from '@/components/layout/error-notice';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { uploadDashboardImage } from '@/lib/upload-image';
import { useRouter } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import { toAppError } from '@ramassa/shared/errors';
import {
  createMediaItem,
  MEDIA_CAPTION_MAX_LENGTH,
  MEDIA_CONSENT_VERSION,
  type MediaPrivacy,
} from '@ramassa/shared/media';
import type { PhotoFocus } from '@ramassa/shared/photo-focus';

/** Gallery tiles are square, as `GALLERY_TILE_ASPECT_RATIO` in the app's `components/gallery/gallery-tile.tsx`. */
const GALLERY_TILE_ASPECT_RATIO = 1;

const PRIVACY_LEVELS: readonly MediaPrivacy[] = ['community', 'staff_only'];

export function GalleryUploadDialog() {
  const { t } = useTranslation(['gallery', 'forum', 'errors']);
  const { session } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [focus, setFocus] = useState<PhotoFocus | null>(null);
  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<MediaPrivacy>('community');
  const [consent, setConsent] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  function reset() {
    setFile(null);
    setFocus(null);
    setCaption('');
    setPrivacy('community');
    setConsent(false);
    setProgress(0);
    setErrorCode(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (file === null) return;
    if (!consent) {
      setErrorCode('VALIDATION-1');
      return;
    }
    if (session === null) {
      setErrorCode('AUTH-2');
      return;
    }
    setErrorCode(null);
    setProgress(0);
    setUploading(true);
    try {
      const uploaded = await uploadDashboardImage({
        file,
        folder: 'gallery',
        accessToken: session.access_token,
        onProgress: setProgress,
      });
      await createMediaItem(supabase, {
        fileObjectKey: uploaded.objectKey,
        // A photo is its own thumbnail, as in the app.
        thumbnailObjectKey: uploaded.objectKey,
        fileType: 'image',
        fileSize: uploaded.byteLength,
        caption,
        privacyLevel: privacy,
        consentAcknowledged: true,
        consentVersion: MEDIA_CONSENT_VERSION,
        focus,
      });
    } catch (error) {
      // The dialog keeps the photo and the fields, so publishing again retries.
      setErrorCode(toAppError(error, 'UPLOAD-1').code);
      setUploading(false);
      return;
    }
    setUploading(false);
    setOpen(false);
    reset();
    await router.invalidate();
  }

  const percent = Math.round(progress * 100);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (uploading) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button type="button">{t('forum:shareGallery')}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>{t('forum:shareGallery')}</DialogTitle>
        <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void submit(event)}>
          <ImageUploadField
            fieldId="gallery-upload"
            state={uploading ? 'uploading' : file === null ? 'empty' : 'ready'}
            onSelect={(picked) => {
              setFile(picked);
              setFocus(null);
              setErrorCode(null);
            }}
            onRemove={() => {
              setFile(null);
              setFocus(null);
            }}
            focus={{
              file,
              objectKey: null,
              value: focus,
              onChange: setFocus,
              frameAspectRatio: GALLERY_TILE_ASPECT_RATIO,
            }}
          />
          <Field>
            <FieldLabel htmlFor="gallery-upload-caption">{t('caption')}</FieldLabel>
            <Textarea
              id="gallery-upload-caption"
              dir="auto"
              rows={3}
              maxLength={MEDIA_CAPTION_MAX_LENGTH}
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="gallery-upload-privacy">{t('privacy')}</FieldLabel>
            <NativeSelect
              id="gallery-upload-privacy"
              value={privacy}
              onChange={(event) => setPrivacy(event.target.value as MediaPrivacy)}
            >
              {PRIVACY_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(`privacyLevels.${level}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex items-start gap-3">
            <Checkbox
              id="gallery-upload-consent"
              className="mt-0.5"
              checked={consent}
              onCheckedChange={(checked) => setConsent(checked === true)}
            />
            <label htmlFor="gallery-upload-consent" className="text-start text-sm">
              {t('consentReminder')}
            </label>
          </div>
          {uploading ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground tabular-nums">
                {t('uploadProgress', { percent })}
              </p>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label={t('uploadProgress', { percent })}
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
              </div>
            </div>
          ) : null}
          {errorCode === null ? null : (
            <ErrorNotice>
              {errorCode === 'VALIDATION-1'
                ? t('consentRequired')
                : `${t('uploadFailed')} ${t(`errors:${errorCode}`)}`}
            </ErrorNotice>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={file === null || uploading || !consent}>
              {t('publish')}
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={uploading}>
                {t('cancel')}
              </Button>
            </DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
