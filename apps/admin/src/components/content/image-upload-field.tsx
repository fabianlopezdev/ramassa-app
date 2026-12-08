import { PhotoFocusField } from '@/components/content/photo-focus-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { ChangeEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PhotoFocus } from '@ramassa/shared/photo-focus';

export type ImageUploadState = 'empty' | 'ready' | 'stored' | 'uploading';

type ImageUploadLabel = 'legend' | 'choose' | 'uploading' | 'ready' | 'stored' | 'remove';

const DEFAULT_LABEL_KEYS: Readonly<Record<ImageUploadLabel, string>> = {
  legend: 'fieldImage',
  choose: 'imageChoose',
  uploading: 'uploading',
  ready: 'imageReady',
  stored: 'imageStored',
  remove: 'imageRemove',
};

export interface ImageUploadFieldProps {
  readonly state: ImageUploadState;
  readonly onSelect: (file: File) => void;
  /** Left out, the field offers no remove button (RAPP-1005). */
  readonly onRemove?: () => void;
  readonly fieldId?: string;
  readonly translationNamespace?: 'announcements' | 'knowledge' | 'services' | 'settings';
  /** Key names to read in the namespace instead of the image defaults (RAPP-1005). */
  readonly labelKeys?: Partial<Record<ImageUploadLabel, string>>;
  /** Shown above the status line while a file is stored, for example the stored logo. */
  readonly preview?: ReactNode;
  /** Locks the picker, for a person who may see the field but not change it. */
  readonly disabled?: boolean;
  /**
   * The part of the photo cards keep (RAPP-932): the photo picked or stored,
   * the chosen point and its change. Left out, the field shows no picker.
   */
  readonly focus?: {
    readonly file: File | null;
    readonly objectKey: string | null;
    readonly value: PhotoFocus | null;
    readonly onChange: (focus: PhotoFocus | null) => void;
    /** Width over height of the frame; left out, the card's shape (RAPP-1009). */
    readonly frameAspectRatio?: number;
  };
}

export function ImageUploadField({
  state,
  onSelect,
  onRemove,
  fieldId = 'announcement',
  translationNamespace = 'announcements',
  labelKeys,
  preview,
  disabled = false,
  focus,
}: ImageUploadFieldProps) {
  const { t } = useTranslation(translationNamespace);
  const keys = { ...DEFAULT_LABEL_KEYS, ...labelKeys };
  const locked = disabled || state === 'uploading';

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file !== undefined) onSelect(file);
  }

  return (
    <Card asChild className="flex flex-col gap-3">
      <fieldset>
        <legend className="px-1 text-sm font-medium">{t(keys.legend)}</legend>
        <label
          aria-disabled={disabled ? true : undefined}
          className={cn(
            'flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-dashed px-4 text-sm font-medium hover:bg-muted',
            disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent',
          )}
        >
          {t(keys.choose)}
          <input
            className="sr-only"
            type="file"
            data-testid={`${fieldId}-image`}
            accept="image/jpeg,image/png,image/webp"
            disabled={locked}
            onChange={selectImage}
          />
        </label>
        {state === 'uploading' ? (
          <p className="text-sm text-muted-foreground">{t(keys.uploading)}</p>
        ) : null}
        {state === 'ready' ? (
          <p className="text-sm text-muted-foreground">{t(keys.ready)}</p>
        ) : null}
        {state === 'stored' && preview !== undefined ? preview : null}
        {state === 'stored' ? (
          <p className="text-sm text-muted-foreground">{t(keys.stored)}</p>
        ) : null}
        {focus !== undefined && (state === 'ready' || state === 'stored') ? (
          <PhotoFocusField
            file={focus.file}
            objectKey={focus.objectKey}
            focus={focus.value}
            onChange={focus.onChange}
            fieldId={fieldId}
            frameAspectRatio={focus.frameAspectRatio}
          />
        ) : null}
        {onRemove !== undefined && (state === 'ready' || state === 'stored') ? (
          <Button type="button" variant="outline" onClick={onRemove}>
            {t(keys.remove)}
          </Button>
        ) : null}
      </fieldset>
    </Card>
  );
}
