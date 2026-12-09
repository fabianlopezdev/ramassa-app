/**
 * A full-window viewer for a list of photos (RAPP-1016), shared by every
 * dashboard photo list. The caller owns which photo is open: `index` null
 * means closed. Only the photo on screen loads its full file; its blurhash
 * stand-in shows until the file arrives.
 */
import { useMediaImageSource } from '@/components/content/authenticated-media-image';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { KeyboardEvent, MouseEvent } from 'react';

export interface LightboxItem {
  readonly id: string;
  /** A media object key, or an absolute http(s) link. */
  readonly objectKeyOrUrl: string;
  readonly alt: string;
  readonly caption?: string | null;
  /** One line under the photo, such as who shared it and when. */
  readonly details?: string;
}

interface LightboxLabels {
  readonly previous: string;
  readonly next: string;
  readonly close: string;
  readonly counter: (position: number, total: number) => string;
}

export interface LightboxProps {
  readonly items: readonly LightboxItem[];
  readonly index: number | null;
  readonly onIndexChange: (index: number) => void;
  readonly onClose: () => void;
  readonly labels: LightboxLabels;
  readonly mediaWorkerUrl: string;
  readonly accessToken: string | undefined;
  /** Gets focus back on close; Safari does not focus a clicked button, so Radix alone cannot. */
  readonly returnFocusTo?: HTMLElement | null;
}

const arrowClass =
  'absolute top-1/2 z-10 flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-white';

function LightboxImage({
  item,
  mediaWorkerUrl,
  accessToken,
}: {
  readonly item: LightboxItem;
  readonly mediaWorkerUrl: string;
  readonly accessToken: string | undefined;
}) {
  const source = useMediaImageSource(item.objectKeyOrUrl, mediaWorkerUrl, accessToken);
  return source === null ? null : (
    <img
      src={source}
      alt={item.alt}
      data-testid="lightbox-image"
      className="max-h-full max-w-full object-contain"
    />
  );
}

export function Lightbox({
  items,
  index,
  onIndexChange,
  onClose,
  labels,
  mediaWorkerUrl,
  accessToken,
  returnFocusTo,
}: LightboxProps) {
  const current = index === null ? undefined : items[index];
  const hasPrevious = index !== null && index > 0;
  const hasNext = index !== null && index < items.length - 1;

  function goTo(nextIndex: number) {
    if (nextIndex >= 0 && nextIndex < items.length) onIndexChange(nextIndex);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (index === null) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goTo(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      goTo(index + 1);
    }
  }

  // The content fills the window, so a click on its empty area is the backdrop click.
  function closeOnBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <Dialog
      open={current !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {current === undefined || index === null ? null : (
        <DialogContent
          aria-describedby={undefined}
          data-testid="lightbox"
          onKeyDown={onKeyDown}
          onCloseAutoFocus={(event) => {
            if (returnFocusTo === undefined || returnFocusTo === null) return;
            event.preventDefault();
            returnFocusTo.focus();
          }}
          className="inset-0 top-0 start-0 flex h-svh max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-black/85 p-0 text-white shadow-none rtl:translate-x-0"
        >
          <DialogTitle className="sr-only">{current.alt}</DialogTitle>
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center p-4 sm:px-20"
            onClick={closeOnBackdrop}
          >
            <LightboxImage
              key={current.id}
              item={current}
              mediaWorkerUrl={mediaWorkerUrl}
              accessToken={accessToken}
            />
            {hasPrevious ? (
              <button
                type="button"
                aria-label={labels.previous}
                data-testid="lightbox-previous"
                onClick={() => goTo(index - 1)}
                className={`${arrowClass} start-4`}
              >
                <ChevronLeft aria-hidden className="size-6 rtl:rotate-180" />
              </button>
            ) : null}
            {hasNext ? (
              <button
                type="button"
                aria-label={labels.next}
                data-testid="lightbox-next"
                onClick={() => goTo(index + 1)}
                className={`${arrowClass} end-4`}
              >
                <ChevronRight aria-hidden className="size-6 rtl:rotate-180" />
              </button>
            ) : null}
          </div>
          <div
            className="flex flex-wrap items-start gap-x-6 gap-y-1 px-4 pt-2 pb-4 text-sm sm:px-20"
            onClick={closeOnBackdrop}
          >
            <p data-testid="lightbox-counter" className="font-semibold tabular-nums">
              {labels.counter(index + 1, items.length)}
            </p>
            {current.details === undefined ? null : (
              <p className="text-white/80">{current.details}</p>
            )}
            {current.caption === null || current.caption === undefined ? null : (
              <p className="w-full whitespace-pre-wrap" dir="auto">
                {current.caption}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label={labels.close}
            data-testid="lightbox-close"
            onClick={onClose}
            className="absolute end-4 top-4 z-10 flex size-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-white"
          >
            <X aria-hidden className="size-6" />
          </button>
        </DialogContent>
      )}
    </Dialog>
  );
}
