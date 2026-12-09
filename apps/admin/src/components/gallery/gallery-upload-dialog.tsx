/**
 * "Afegeix a la galeria" for staff (RAPP-1009): the fields of the app's own
 * upload, one photo with the part tiles keep (RAPP-932), its text, who may see
 * it and the consent every uploader confirms. Video stays in the app.
 *
 * Several photos go in one upload (RAPP-1015): each keeps its own frame, the
 * text, audience and consent apply to all, and they go up one after another.
 */
import { ImageUploadField } from '@/components/content/image-upload-field';
import { useFileObjectUrl } from '@/components/content/photo-focus-field';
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
import { cn } from '@/lib/utils';
import { useRouter } from '@tanstack/react-router';
import { XIcon } from 'lucide-react';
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

/** Photos per upload; the extra files of a bigger choice are left out. */
const MAX_PHOTOS_PER_UPLOAD = 10;

interface PendingPhoto {
  readonly id: string;
  readonly file: File;
  readonly focus: PhotoFocus | null;
}

function PhotoPreview({
  photo,
  number,
  selected,
  disabled,
  onSelect,
  onRemove,
}: {
  readonly photo: PendingPhoto;
  readonly number: number;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useTranslation('gallery');
  const url = useFileObjectUrl(photo.file);
  return (
    <li className="relative size-16 shrink-0">
      <button
        type="button"
        aria-label={t('photoPreview', { number })}
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          'size-full overflow-hidden rounded-md bg-muted ring-offset-2 ring-offset-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          selected && 'ring-2 ring-primary focus-visible:ring-primary',
        )}
      >
        {url === null ? null : <img src={url} alt="" className="size-full object-cover" />}
      </button>
      <button
        type="button"
        aria-label={t('removePhoto', { number })}
        disabled={disabled}
        onClick={onRemove}
        className="absolute -end-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full border bg-background shadow-sm hover:bg-muted disabled:opacity-50"
      >
        <XIcon className="size-3" aria-hidden />
      </button>
    </li>
  );
}

export function GalleryUploadDialog() {
  const { t } = useTranslation(['gallery', 'forum', 'errors']);
  const { session } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<readonly PendingPhoto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overLimit, setOverLimit] = useState(false);
  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<MediaPrivacy>('community');
  const [consent, setConsent] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadStep, setUploadStep] = useState({ current: 0, total: 0 });
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const selectedPhoto = photos.find((photo) => photo.id === selectedId) ?? photos[0] ?? null;

  function addPhotos(files: readonly File[]) {
    const room = MAX_PHOTOS_PER_UPLOAD - photos.length;
    const added = files
      .slice(0, Math.max(room, 0))
      .map((file) => ({ id: crypto.randomUUID(), file, focus: null }));
    setOverLimit(files.length > room);
    setErrorCode(null);
    if (added.length === 0) return;
    setPhotos([...photos, ...added]);
    setSelectedId(added[0]?.id ?? null);
  }

  function removePhoto(id: string) {
    const remaining = photos.filter((photo) => photo.id !== id);
    setPhotos(remaining);
    setOverLimit(false);
    if (selectedPhoto?.id === id) setSelectedId(remaining[0]?.id ?? null);
  }

  function setSelectedFocus(focus: PhotoFocus | null) {
    if (selectedPhoto === null) return;
    setPhotos(photos.map((photo) => (photo.id === selectedPhoto.id ? { ...photo, focus } : photo)));
  }

  function reset() {
    setPhotos([]);
    setSelectedId(null);
    setOverLimit(false);
    setCaption('');
    setPrivacy('community');
    setConsent(false);
    setProgress(0);
    setErrorCode(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (photos.length === 0) return;
    if (!consent) {
      setErrorCode('VALIDATION-1');
      return;
    }
    if (session === null) {
      setErrorCode('AUTH-2');
      return;
    }
    setErrorCode(null);
    setOverLimit(false);
    setUploading(true);
    const queue = photos;
    for (const [index, photo] of queue.entries()) {
      setUploadStep({ current: index + 1, total: queue.length });
      setProgress(0);
      try {
        const uploaded = await uploadDashboardImage({
          file: photo.file,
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
          focus: photo.focus,
        });
      } catch (error) {
        // Published photos leave the dialog; the failed one and the rest stay
        // with the fields, so publishing again tries only those.
        const unpublished = queue.slice(index);
        setPhotos(unpublished);
        if (!unpublished.some((pending) => pending.id === selectedId)) {
          setSelectedId(unpublished[0]?.id ?? null);
        }
        setErrorCode(toAppError(error, 'UPLOAD-1').code);
        setUploading(false);
        if (index > 0) await router.invalidate();
        return;
      }
    }
    setUploading(false);
    setOpen(false);
    reset();
    await router.invalidate();
  }

  const percent = Math.round(progress * 100);
  const progressText =
    uploadStep.total > 1
      ? t('uploadProgressCount', { current: uploadStep.current, total: uploadStep.total, percent })
      : t('uploadProgress', { percent });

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
            state={uploading ? 'uploading' : photos.length === 0 ? 'empty' : 'ready'}
            onSelect={(picked) => addPhotos([picked])}
            onSelectMany={addPhotos}
            onRemove={
              photos.length === 1 && selectedPhoto !== null
                ? () => removePhoto(selectedPhoto.id)
                : undefined
            }
            selection={
              photos.length > 1 ? (
                <ul className="flex flex-wrap gap-3 pt-1.5 pe-1.5">
                  {photos.map((photo, index) => (
                    <PhotoPreview
                      key={photo.id}
                      photo={photo}
                      number={index + 1}
                      selected={photo.id === selectedPhoto?.id}
                      disabled={uploading}
                      onSelect={() => setSelectedId(photo.id)}
                      onRemove={() => removePhoto(photo.id)}
                    />
                  ))}
                </ul>
              ) : undefined
            }
            focus={{
              file: selectedPhoto?.file ?? null,
              objectKey: null,
              value: selectedPhoto?.focus ?? null,
              onChange: setSelectedFocus,
              frameAspectRatio: GALLERY_TILE_ASPECT_RATIO,
            }}
          />
          {overLimit ? (
            <p className="text-sm text-muted-foreground">
              {t('photoLimit', { count: MAX_PHOTOS_PER_UPLOAD })}
            </p>
          ) : null}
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
              <p className="text-sm text-muted-foreground tabular-nums">{progressText}</p>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label={progressText}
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
            <Button type="submit" disabled={photos.length === 0 || uploading || !consent}>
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
