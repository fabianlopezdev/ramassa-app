/**
 * Entities (partner organisations, their referrals and their form) roll out
 * after the app runs in production (Fabián, 2026-11-25: RAPP-970; RAPP-997).
 * While this is false the dashboard and the staff phone hide what only the
 * entities feature fills. No data, route or permission changes with it.
 * Rolling entities out is setting this to true.
 */
export const ENTITIES_ENABLED: boolean = false;
