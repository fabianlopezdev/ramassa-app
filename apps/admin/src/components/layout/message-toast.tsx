import { Button } from '@/components/ui/button';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type ToastMessage = { readonly kind: 'success' | 'error'; readonly text: string };

/**
 * The floating result of a save at the top of the page, as Equip and the
 * organisation settings show it. One live region per kind stays mounted, so a
 * screen reader announces the message the moment it appears. A floating
 * notice with a shadow, so it is drawn here and stays off the page Card
 * (RAPP-984).
 */
export function MessageToast({
  message,
  onClose,
}: {
  readonly message: ToastMessage | null;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation('common');
  return (
    <div className="pointer-events-none fixed inset-x-4 top-4 z-50 sm:start-auto sm:end-6 sm:w-96">
      {(['success', 'error'] as const).map((kind) => (
        <div key={kind} role={kind === 'success' ? 'status' : 'alert'} aria-atomic="true">
          {message?.kind === kind ? (
            <div className="pointer-events-auto flex items-start gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-lg">
              {kind === 'success' ? (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              ) : (
                <CircleAlert
                  className="mt-0.5 size-5 shrink-0 text-destructive"
                  aria-hidden="true"
                />
              )}
              <p className="min-w-0 flex-1 break-words text-sm font-medium">{message.text}</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-my-1 shrink-0"
                aria-label={t('close')}
                onClick={onClose}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
