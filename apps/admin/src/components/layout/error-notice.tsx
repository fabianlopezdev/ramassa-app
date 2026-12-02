import type { ReactNode } from 'react';

/**
 * A failed save or load, said once above the list it belongs to. Tinted and
 * announced as an alert, so it stays off the white Card (RAPP-984).
 */
export function ErrorNotice({ children }: { readonly children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      {children}
    </p>
  );
}
