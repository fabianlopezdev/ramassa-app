/**
 * Where an audit row about a form opens (RAPP-1003): the page where that form
 * is really edited, by the rule the menu and the forms lists use.
 *
 * - The forms she sends when she wants (suggestions, mentoring, incidents)
 *   have their own boards, `boardPath` of their definitions.
 * - Every other form, legal ones and surveys included, opens on its own page
 *   under Formularis, as Condicions legals, Formularis and Enquestes open it.
 * - The entity referral form waits for the entities (RAPP-997), and a form
 *   that no longer exists or whose kind this build does not know opens
 *   nowhere: the row shows its title without a link.
 */

import { FEEDBACK_FORM } from '@/lib/feedback-form';
import { INCIDENT_FORM } from '@/lib/incident-form';
import { MENTORING_FORM } from '@/lib/mentoring-form';
import type { OnDemandFormDefinition } from '@/lib/on-demand-form';
import {
  CUSTOM_FORM_KINDS,
  ON_DEMAND_FORM_KEYS,
  type OnDemandFormKey,
} from '@ramassa/shared/intake-builder';

/** The facts of a form the link needs, as `custom_forms` stores them. */
export interface AuditFormFacts {
  readonly id: string;
  readonly kind: string;
  readonly systemKey: string | null;
}

export type AuditFormLink =
  | { readonly to: '/forms/custom/$formId'; readonly params: { readonly formId: string } }
  | { readonly to: OnDemandFormDefinition['boardPath'] };

const ON_DEMAND_BOARDS: Readonly<Record<OnDemandFormKey, OnDemandFormDefinition['boardPath']>> = {
  feedback: FEEDBACK_FORM.boardPath,
  mentoring: MENTORING_FORM.boardPath,
  incident: INCIDENT_FORM.boardPath,
};

const isOnDemandKey = (key: string): key is OnDemandFormKey =>
  (ON_DEMAND_FORM_KEYS as readonly string[]).includes(key);

const isKnownKind = (kind: string) => (CUSTOM_FORM_KINDS as readonly string[]).includes(kind);

export function auditFormLink(form: AuditFormFacts | undefined): AuditFormLink | null {
  if (form === undefined) return null;
  if (form.systemKey !== null) {
    if (isOnDemandKey(form.systemKey)) return { to: ON_DEMAND_BOARDS[form.systemKey] };
    if (form.systemKey === 'entity_referral') return null;
  }
  if (!isKnownKind(form.kind)) return null;
  return { to: '/forms/custom/$formId', params: { formId: form.id } };
}
