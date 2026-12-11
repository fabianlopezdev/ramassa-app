/**
 * Staff pages that only the entities feature fills (RAPP-1041). While the
 * entities wait for production (RAPP-970, RAPP-997) each page is closed and
 * its address forwards to the page it belongs to. The page, its data and its
 * code all stay; turning `ENTITIES_ENABLED` on opens it again.
 *
 * Checked in the staff layout's `beforeLoad`, so the page's loader never asks
 * the database for a queue nobody fills. A pure function, so the table is
 * tested with the switch both ways without a router.
 */

import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';

/** Each closed page and where its address goes meanwhile. */
const ENTITY_ONLY_STAFF_PAGES = [
  // The review queue of services the partner entities propose (RAPP-345).
  { path: '/content/services/reviews', forwardTo: '/content/services' },
] as const;

export type EntityOnlyPageForward = (typeof ENTITY_ONLY_STAFF_PAGES)[number]['forwardTo'];

/** Where a closed entity page forwards, or null when the path is open. */
export function entityOnlyPageForward(
  pathname: string,
  entitiesEnabled: boolean = ENTITIES_ENABLED,
): EntityOnlyPageForward | null {
  if (entitiesEnabled) return null;
  const page = ENTITY_ONLY_STAFF_PAGES.find(
    ({ path }) => pathname === path || pathname.startsWith(`${path}/`),
  );
  return page?.forwardTo ?? null;
}
