/**
 * The words of the app version line at the foot of the profile and of the
 * staff "Més" tab (RAPP-1020), such as "Versió 1.0.0 (11) · 9 des 2026 01:36".
 * Staff compare the date of the loaded update across phones, so they can tell
 * at a glance whether a phone runs the newest one.
 *
 * Pure, so every case is testable without a phone: the component reads the
 * live values and passes them in. A missing piece is left out together with
 * its brackets or separator, so the line never reads "undefined", "null" or
 * "Invalid Date".
 */
export type AppVersionTextInput = {
  /** The translated word "Versió". */
  readonly label: string;
  readonly version: string | null | undefined;
  /** The native build number, when the phone can read it. */
  readonly build: string | null | undefined;
  /** When the update running now was published; absent on the embedded bundle. */
  readonly updateCreatedAt: Date | null | undefined;
  readonly formatDate: (date: Date) => string;
};

const SEPARATOR = ' · ';

function hasText(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && value.trim() !== '';
}

export function buildAppVersionText({
  label,
  version,
  build,
  updateCreatedAt,
  formatDate,
}: AppVersionTextInput): string | null {
  if (!hasText(version)) return null;
  const versionPart = hasText(build) ? `${label} ${version} (${build})` : `${label} ${version}`;
  const hasValidDate = updateCreatedAt instanceof Date && !Number.isNaN(updateCreatedAt.getTime());
  if (!hasValidDate) return versionPart;
  return `${versionPart}${SEPARATOR}${formatDate(updateCreatedAt)}`;
}
