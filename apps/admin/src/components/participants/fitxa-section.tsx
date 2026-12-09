/**
 * One card of the Fitxa on her page (RAPP-995): the icon before the title,
 * the header and the row dividers inset from the card's edges. Every Fitxa
 * card draws through it, so their titles and dividers line up. Its rows are
 * `ProfileAnswerRow`s with `inset`.
 */

import { EditorSection } from '@/components/layout/editor-section';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function FitxaSection({
  title,
  icon: Icon,
  actions,
  after,
  testId,
  children,
}: {
  readonly title: string;
  readonly icon: LucideIcon;
  readonly actions?: ReactNode;
  /** Below the rows, such as a refusal. */
  readonly after?: ReactNode;
  readonly testId: string;
  /** The rows. */
  readonly children: ReactNode;
}) {
  return (
    <EditorSection
      title={title}
      leading={<Icon aria-hidden className="size-5 text-primary" />}
      actions={actions}
      isFlush
      className="[&>header]:mx-5 [&>header]:px-0"
      testId={testId}
    >
      <ul className="flex flex-col divide-y px-5 py-2">{children}</ul>
      {after}
    </EditorSection>
  );
}
