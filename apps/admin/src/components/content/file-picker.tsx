/**
 * The one way the dashboard lets staff choose a file (RAPP-1004): a translated
 * label that wraps a hidden file input, so the browser's own English "Choose
 * File / No file chosen" never shows. The image field (photos, the club logo)
 * draws it as a dashed drop area; a row of controls draws it as a button.
 */

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ChangeEvent } from 'react';

export interface FilePickerProps {
  readonly label: string;
  readonly accept: string;
  readonly onSelect: (file: File) => void;
  readonly appearance?: 'dropzone' | 'button';
  readonly disabled?: boolean;
  readonly testId?: string;
}

export function FilePicker({
  label,
  accept,
  onSelect,
  appearance = 'dropzone',
  disabled = false,
  testId,
}: FilePickerProps) {
  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file !== undefined) onSelect(file);
  }

  return (
    <label
      aria-disabled={disabled ? true : undefined}
      className={cn(
        'cursor-pointer focus-within:ring-3 focus-within:ring-ring/50',
        appearance === 'dropzone'
          ? 'flex min-h-12 items-center justify-center rounded-lg border border-dashed px-4 text-sm font-medium hover:bg-muted'
          : buttonVariants({ variant: 'outline' }),
        disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent',
      )}
    >
      {label}
      <input
        className="sr-only"
        type="file"
        data-testid={testId}
        accept={accept}
        disabled={disabled}
        onChange={selectFile}
      />
    </label>
  );
}
