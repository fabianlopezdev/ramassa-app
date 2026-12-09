/**
 * The sign-in page waits while the stored session is read (RAPP-1013): the
 * root address `/` opens it, and a signed-in member must see the loading
 * state until her landing page takes over, never the sign-in form. With no
 * stored session, or once her profile is read without a role, the form shows.
 */
export function isSignInPending({
  isLoading,
  hasSession,
  hasRole,
  isResolvingProfile,
}: {
  readonly isLoading: boolean;
  readonly hasSession: boolean;
  readonly hasRole: boolean;
  readonly isResolvingProfile: boolean;
}): boolean {
  return isLoading || (hasSession && !hasRole && isResolvingProfile);
}
