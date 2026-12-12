import { AnnouncementFeedError } from '@/components/announcements/feed-states';
import { AttendanceSyncWorker } from '@/components/attendance/attendance-sync-worker';
import { useAppLock } from '@/components/auth/app-lock';
import { SecondFactorScreen } from '@/components/auth/second-factor-screen';
import { useStaffLanguage } from '@/components/auth/staff-language-gate';
import { SigningSyncWorker } from '@/components/authorization/signing-sync-worker';
import { HandoverSyncWorker } from '@/components/equipment/handover-sync-worker';
import { ShellOfflineFrame } from '@/components/layout/shell-offline-banner';
import { NativeModalScope } from '@/components/motion/native-modal-scope';
import { screenEntranceLayout } from '@/components/motion/screen-entrance';
import { PushPermissionRationale } from '@/components/push-permission-rationale';
import { areaHome, awaitsSecondFactor, teamScreens } from '@/lib/account-area';
import { setAreaNavigatorMounted } from '@/lib/area-navigator-mounted';
import { useAuthorizationStatus } from '@/lib/authorization';
import { useMyCustomForms } from '@/lib/custom-forms';
import { useLaunchSplashDone } from '@/lib/launch-splash-state';
import { isWaitingForNetwork, retryAfterNetworkCheck } from '@/lib/network-status';
import { useFinishOnboardingChain, useMyOnboardingChain } from '@/lib/onboarding-chain';
import { canPromptForPush } from '@/lib/push-prompt-eligibility';
import { ScreenEntranceProvider } from '@/lib/screen-entrance';
import { useSigningSession } from '@/lib/tablet-signing';
import { hasTeamAppScreen } from '@/lib/team-shell';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { usePushRegistration } from '@/lib/use-push-registration';
import { Redirect, usePathname, type Href } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, useWindowDimensions, View } from 'react-native';
import { assuranceLevelOf, useAuth } from '@ramassa/shared/auth';
import { needsAuthorization } from '@ramassa/shared/authorization';
import { getErrorMessageKey, isAppError } from '@ramassa/shared/errors';
import { nextChainedForm } from '@ramassa/shared/intake-builder';
import { tokens } from '@ramassa/shared/tokens';

// Zone boundary (RAPP-12): a crash inside the signed-in area shows the
// translated fallback here instead of unmounting the whole app.
export { ErrorFallback as ErrorBoundary } from '@/components/error-fallback';

const hiddenHeaderScreenOptions = { headerShown: false } as const;
// Her signature is a drag across the screen, which iOS would read as swipe back
// and close the handover. The screen has its own Back button (RAPP-249).
const noSwipeBackOptions = { gestureEnabled: false, fullScreenGestureEnabled: false } as const;
// A form staff build may hold a signature (RAPP-1062): only the swipe from the
// screen's edge goes back, so drawing it never closes the form.
const edgeSwipeBackOptions = { fullScreenGestureEnabled: false } as const;
// A gallery photo opens over its item screen on black and fades in and out;
// the lightbox closes itself on a drag or its close button (RAPP-913).
const photoLightboxOptions = { presentation: 'transparentModal', animation: 'fade' } as const;

/**
 * Rendered beside the Stack, so its effect runs after the Stack has mounted in
 * the same commit. A notification tap waits for it, then opens over the start
 * screen instead of becoming the only screen of the area (RAPP-1023).
 */
function AreaNavigatorMountedSignal() {
  useEffect(() => {
    setAreaNavigatorMounted(true);
    return () => setAreaNavigatorMounted(false);
  }, []);
  return null;
}

export default function AppLayout() {
  const { user } = useAuth();
  return (
    <ScreenEntranceProvider key={user?.id}>
      <AppNavigator />
    </ScreenEntranceProvider>
  );
}

function AppNavigator() {
  const { t } = useTranslation(['common', 'onboarding']);
  const languageFontClass = useLanguageFontClass();
  const { user, session, role, needsSecondFactor, permissionsAreCurrent, needsTermsAcceptance } =
    useAuth();
  const userId = user?.id ?? null;
  // The area comes from the account type, never from its absence (RAPP-232):
  // an entity contact or an unknown account never lands in the player tabs.
  const { area, permissions, secondFactorWaived } = useAccountAccess();
  const team = teamScreens(permissions);
  const isTeam = area === 'team';
  const hasAppScreen = hasTeamAppScreen(permissions);
  // Before any early return, so the authenticator screen is covered (RAPP-238).
  useStaffLanguage(isTeam || area === 'entity');

  const pathname = usePathname();
  const { isCovered } = useAppLock();
  const { width } = useWindowDimensions();
  const home = areaHome(area, permissions, width);
  // The season authorization gate (RAPP-304): a player who has not signed the
  // current version sees only the authorization screen. A failed lookup asks
  // her to try again and never lets her past it, as the legal forms (RAPP-773).
  const authorization = useAuthorizationStatus(area === 'player');
  const isAuthorizationUnreadable = area === 'player' && authorization.isError;
  // A new app terms version (RAPP-613) comes first: she accepts it on the terms
  // screen alone, then the season authorization if it is due.
  const mustAcceptTerms = area === 'player' && needsTermsAcceptance;
  // A form the team created that keeps her from the app (RAPP-700): required to
  // use it, or required since its date. It opens after the gates below. A
  // failed lookup lets her in, unless it was a legal form this build cannot
  // read: then she tries again and is never let past it (RAPP-772).
  const forms = useMyCustomForms(area === 'player');
  const isLegalFormUnreadable =
    area === 'player' &&
    forms.isError &&
    isAppError(forms.error) &&
    forms.error.code === 'VALIDATION-1';
  // The forms chained after Onboarding (RAPP-703): while the chain is ahead of
  // a new player, its next form that applies to her opens first, in the order
  // the team set. The gates stay the same; only their order changes. Older
  // builds never read the chain.
  const chain = useMyOnboardingChain(area === 'player');
  const finishChain = useFinishOnboardingChain();
  const isChainAhead =
    area === 'player' &&
    !mustAcceptTerms &&
    (chain.data?.length ?? 0) > 0 &&
    !authorization.isPending &&
    !authorization.isError &&
    !forms.isPending &&
    !forms.isError;
  const chainStep = isChainAhead
    ? nextChainedForm(chain.data ?? [], {
        mustSignAuthorization: needsAuthorization(authorization.data ?? null),
        pending: forms.data ?? [],
      })
    : null;
  const isChainDone = isChainAhead && chainStep === null;
  const hasFinishedChain = useRef(false);
  useEffect(() => {
    if (!isChainDone || hasFinishedChain.current) return;
    hasFinishedChain.current = true;
    void finishChain();
  }, [finishChain, isChainDone]);
  const mustSign =
    area === 'player' &&
    !mustAcceptTerms &&
    (chainStep === null
      ? needsAuthorization(authorization.data ?? null)
      : chainStep.kind === 'authorization');
  const chainFormPath = chainStep?.kind === 'custom' ? `/form/${chainStep.responseId}` : null;
  const blockingForm =
    area === 'player' && !mustAcceptTerms && !mustSign
      ? (forms.data?.find((form) => form.isBlocking) ?? null)
      : null;
  const blockingFormPath =
    chainFormPath ?? (blockingForm === null ? null : `/form/${blockingForm.responseId}`);
  const mustAnswerForm = blockingFormPath !== null;
  // Her app past every gate: the tabs and the screens pushed over them.
  const isPlayerAppOpen = area === 'player' && !mustSign && !mustAcceptTerms && !mustAnswerForm;
  // Signing mode on a staff tablet (RAPP-305): while a player signs, every
  // other screen is off, so no link, notification or gesture opens one.
  const { session: signingSession } = useSigningSession();
  const isSigning = isTeam && signingSession !== null;
  const requiresSecondFactor = awaitsSecondFactor({
    area,
    role,
    needsSecondFactor,
    assurance: assuranceLevelOf(session),
    secondFactorWaived,
  });
  const canPrompt = canPromptForPush({
    area,
    pathname,
    home,
    isBlocked:
      isCovered ||
      mustAcceptTerms ||
      mustSign ||
      mustAnswerForm ||
      isSigning ||
      requiresSecondFactor ||
      (area === 'player' && authorization.isPending) ||
      (isTeam && !permissionsAreCurrent),
  });
  // The question is a Modal, which would draw over the launch splash (RAPP-955).
  const launchSplashDone = useLaunchSplashDone();
  const { shouldShowRationale, acceptRationale, declineRationale } = usePushRegistration(
    canPrompt && launchSplashDone,
  );

  // Just after signing in, the account type is not known yet. The screens wait
  // for it, so the stack mounts once with the right area and opens its first
  // screen, instead of passing through a wrong one (RAPP-232).
  if (area === 'resolving' || (isTeam && !needsSecondFactor && !permissionsAreCurrent)) {
    return (
      <View className="flex-1 items-center justify-center bg-neutral-50" testID="account-resolving">
        <ActivityIndicator
          accessibilityLabel={t('loading')}
          color={tokens.colors.primary.DEFAULT}
        />
      </View>
    );
  }
  // A team member verifies her authenticator before any team screen (RAPP-233),
  // and so does an entity contact before her portal (RAPP-410): until then the
  // database lets the session reach nothing. That includes the moment after the
  // email code when only the remembered area is known (RAPP-430).
  if (requiresSecondFactor) {
    return <SecondFactorScreen />;
  }
  if (isSigning && pathname !== '/signing-mode') {
    return <Redirect href={'/signing-mode' as Href} />;
  }
  // The gates wait for the network the same way her Onboarding does: offline
  // she sees why and can try again, instead of a spinner that never ends, and
  // she is still never let past them (RAPP-775).
  if (area === 'player' && isWaitingForNetwork([authorization, forms, chain])) {
    return (
      <AnnouncementFeedError
        message={t(getErrorMessageKey('NETWORK-1'))}
        retryLabel={t('onboarding:retryAction')}
        code="NETWORK-1"
        languageFontClass={languageFontClass}
        onRetry={() =>
          void retryAfterNetworkCheck(() =>
            Promise.all([authorization.refetch(), forms.refetch(), chain.refetch()]),
          )
        }
      />
    );
  }
  if (area === 'player' && (authorization.isPending || forms.isPending || chain.isPending)) {
    return (
      <View
        className="flex-1 items-center justify-center bg-neutral-50"
        testID="authorization-resolving"
      >
        <ActivityIndicator
          accessibilityLabel={t('loading')}
          color={tokens.colors.primary.DEFAULT}
        />
      </View>
    );
  }
  if (isAuthorizationUnreadable) {
    return (
      <AnnouncementFeedError
        message={t('onboarding:authorizationLoadFailed')}
        retryLabel={t('onboarding:retryAction')}
        code={isAppError(authorization.error) ? authorization.error.code : 'DB-1'}
        languageFontClass={languageFontClass}
        isLoading={authorization.isFetching}
        onRetry={() => void retryAfterNetworkCheck(authorization.refetch)}
      />
    );
  }
  if (isLegalFormUnreadable) {
    return (
      <AnnouncementFeedError
        message={t('onboarding:legalFormLoadFailed')}
        retryLabel={t('onboarding:retryAction')}
        code="VALIDATION-1"
        languageFontClass={languageFontClass}
        isLoading={forms.isFetching}
        onRetry={() => void retryAfterNetworkCheck(forms.refetch)}
      />
    );
  }
  if (mustAcceptTerms && pathname !== '/terms-update') {
    return <Redirect href={'/terms-update' as Href} />;
  }
  if (mustSign && pathname !== '/authorization' && pathname !== '/profile-edit') {
    return <Redirect href={'/authorization' as Href} />;
  }
  if (blockingFormPath !== null && pathname !== blockingFormPath) {
    return <Redirect href={blockingFormPath as Href} />;
  }
  if (
    !mustAcceptTerms &&
    !mustSign &&
    !mustAnswerForm &&
    home !== null &&
    (pathname === '/' ||
      pathname === '/authorization' ||
      pathname === '/terms-update' ||
      // Her first Onboarding just finished.
      (area === 'player' && pathname.startsWith('/onboarding')))
  ) {
    return <Redirect href={home as Href} />;
  }

  return (
    <>
      {/* The onboarding gate (RAPP-21), in the same Protected idiom as the
          root's session guard: an authenticated player without a completed
          profile can reach ONLY the wizard, and completing it flips the guard
          so the tabs mount with no manual navigation. `needsOnboarding` is
          deliberately false while a profile LOOKUP fails (shared/auth): a
          network flake must never route an onboarded player back into the
          wizard. */}
      {/* One offline banner for every role, above the navigator (RAPP-807). */}
      <ShellOfflineFrame>
        {/* Every screen arrives with the shared entrance, once per use of the app (RAPP-875). */}
        <Stack screenOptions={hiddenHeaderScreenOptions} screenLayout={screenEntranceLayout}>
          {/* Signing mode (RAPP-305): the only screen while a player signs on a
            staff tablet. Her signature is a drag, which iOS would read as
            swipe back. */}
          <Stack.Protected guard={isSigning}>
            <Stack.Screen name="signing-mode" options={noSwipeBackOptions} />
          </Stack.Protected>
          {/* signing-mode-off:start Every other screen. */}
          <Stack.Protected guard={!isSigning}>
            {/* Her profile edit, also while she must sign: re-registration lets
            her correct her details before she signs (RAPP-306). */}
            <Stack.Protected guard={area === 'player'}>
              <Stack.Screen name="profile-edit" />
            </Stack.Protected>
            {/* A new app terms version (RAPP-613): the only screen until she accepts. */}
            <Stack.Protected guard={mustAcceptTerms}>
              <Stack.Screen name="terms-update" options={noSwipeBackOptions} />
            </Stack.Protected>
            <Stack.Protected guard={mustSign}>
              {/* Her signature is a drag, which iOS would read as swipe back. */}
              <Stack.Screen name="authorization" options={noSwipeBackOptions} />
            </Stack.Protected>
            {/* A form the team created (RAPP-700): from Home, its notification, or
            alone while it keeps her from the app. */}
            <Stack.Protected guard={area === 'player' && !mustSign && !mustAcceptTerms}>
              <Stack.Screen name="form/[responseId]" options={noSwipeBackOptions} />
            </Stack.Protected>
            <Stack.Protected guard={isPlayerAppOpen}>
              <Stack.Screen name="(tabs)" />
              {/* Pushed OVER the tabs, not inside them: the edit form and the
              erasure request are full-screen tasks, and the floating tab bar
              would sit on top of their primary action.

              Flat route names, NOT a `profile/` directory: the menu itself is
              `/profile`, and a directory of the same name makes two routes
              claim one path. The push then resolves to the menu and the
              screen silently never opens. Her profile opens from her photo
              on every tab, as a menu of screens (RAPP-794). */}
              <Stack.Screen name="profile" />
              <Stack.Screen name="profile-data" />
              <Stack.Screen name="profile-attendance" />
              <Stack.Screen name="forms-later" />
              <Stack.Screen name="guides/[categoryId]" />
              <Stack.Screen name="service-category/[categoryId]" />
              <Stack.Screen name="profile-language" />
              <Stack.Screen name="profile-notifications" />
              <Stack.Screen name="profile-privacy" />
              <Stack.Screen name="profile-delete-data" />
              <Stack.Screen name="announcement/[id]" />
              <Stack.Screen name="event/[id]" />
              <Stack.Screen name="knowledge/[id]" />
              <Stack.Screen name="service/[id]" />
              <Stack.Screen name="story/submit" />
              <Stack.Screen name="forum/create" />
              <Stack.Screen name="gallery/index" />
              <Stack.Screen name="gallery/upload" />
              <Stack.Screen name="gallery/[id]" />
              <Stack.Screen name="gallery/photo/[id]" options={photoLightboxOptions} />
              <Stack.Screen name="team-chat" />
              <Stack.Screen name="mentoring/index" />
              <Stack.Screen name="mentoring/[id]" />
              <Stack.Screen name="feedback/index" />
              {/* Reportar un incident (RAPP-973): her reports, and the form walked to send one. */}
              <Stack.Screen name="incident/index" />
              <Stack.Screen name="incident/new" options={edgeSwipeBackOptions} />
              <Stack.Screen name="survey/[id]" />
              {/* A survey on the form engine (RAPP-929): a signature-free walk, so swipe back stays. */}
              <Stack.Screen name="survey-form/[responseId]" />
            </Stack.Protected>
            {/* The team shell (RAPP-245): tabs, large buttons or a tablet sidebar,
            holding the areas the person's permissions open. A session sheet or
            a conversation opens over it. With no area, team-home points to the
            web. */}
            <Stack.Protected guard={isTeam && hasAppScreen}>
              <Stack.Screen name="(team)" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.participants}>
              <Stack.Screen name="participant/[id]" />
            </Stack.Protected>
            {/* Editing a record needs the Personal level, as the database does (RAPP-281). */}
            <Stack.Protected
              guard={isTeam && team.participants && permissions.has('participants.view_personal')}
            >
              <Stack.Screen name="participant-edit/[id]" />
            </Stack.Protected>
            <Stack.Protected
              guard={isTeam && team.participants && permissions.has('participants.invite')}
            >
              <Stack.Screen name="participant-invites" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.participants && permissions.has('rgpd.erase')}>
              <Stack.Screen name="deletion-requests" />
            </Stack.Protected>
            <Stack.Protected
              guard={isTeam && team.participants && permissions.has('equipment.handover')}
            >
              <Stack.Screen name="handover/[participantId]" options={noSwipeBackOptions} />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.announcements}>
              <Stack.Screen name="content-announcement/[id]" />
              <Stack.Screen name="content-announcement-edit/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.events}>
              <Stack.Screen name="content-event/[id]" />
              <Stack.Screen name="content-event-edit/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.eventCategories}>
              <Stack.Screen name="content-event-categories" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.knowledge}>
              <Stack.Screen name="content-knowledge/[id]" />
              <Stack.Screen name="content-knowledge-edit/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.services}>
              <Stack.Screen name="content-service/[id]" />
              <Stack.Screen name="content-service-edit/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.serviceCategories}>
              <Stack.Screen name="content-service-categories" />
              <Stack.Screen name="content-service-category/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.serviceReviews}>
              <Stack.Screen name="content-service-review/[id]" />
              <Stack.Screen name="content-service-approve/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.mentoring}>
              <Stack.Screen name="team-mentoring" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.incidents}>
              <Stack.Screen name="team-incidents" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.notifications}>
              <Stack.Screen name="team-notifications" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.surveys}>
              <Stack.Screen name="team-surveys" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.surveyEditor}>
              <Stack.Screen name="team-survey-new" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.surveyResults}>
              <Stack.Screen name="team-survey-results/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && (team.dataExports || team.auditLog)}>
              <Stack.Screen name="team-data" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.impact}>
              <Stack.Screen name="team-impact" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.staff}>
              <Stack.Screen name="team-staff" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.entities}>
              <Stack.Screen name="team-entities" />
              <Stack.Screen name="team-entity/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.documents}>
              <Stack.Screen name="team-documents" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.organization}>
              <Stack.Screen name="team-organization" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.feedback}>
              <Stack.Screen name="team-feedback" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.galleryModeration}>
              <Stack.Screen name="team-gallery" />
            </Stack.Protected>
            {/* One Moderació for either permission (RAPP-796, decision D4). */}
            <Stack.Protected guard={isTeam && (team.forumModeration || team.galleryModeration)}>
              <Stack.Screen name="forum-moderation" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.forumModeration}>
              <Stack.Screen name="forum-categories" />
            </Stack.Protected>
            {/* A forum post: hers to read and answer, and for a forum moderator
            to read with its replies, from a player's card (RAPP-1067). A
            screen name is listed once, so both areas share this guard. */}
            <Stack.Protected guard={isPlayerAppOpen || (isTeam && team.forumModeration)}>
              <Stack.Screen name="forum/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.attendance}>
              <Stack.Screen name="attendance/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.messages}>
              <Stack.Screen name="messages/[conversationId]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.stock}>
              <Stack.Screen name="stock" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.arrivals}>
              <Stack.Screen name="arrival/new" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.counts}>
              <Stack.Screen name="count/[itemTypeId]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.checkouts}>
              <Stack.Screen name="checkout/new" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && team.items}>
              <Stack.Screen name="items" />
              <Stack.Screen name="item-type/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && !hasAppScreen}>
              <Stack.Screen name="team-home" />
            </Stack.Protected>
            {/* A photo the desk asked for (RAPP-254); the database checks who. */}
            <Stack.Protected guard={isTeam}>
              <Stack.Screen name="photo-handoff/[id]" />
            </Stack.Protected>
            {/* The partner entity's tabs (RAPP-410), as the web portal. */}
            <Stack.Protected guard={area === 'entity'}>
              <Stack.Screen name="(entity)" />
              <Stack.Screen name="entity-referral-new" />
              <Stack.Screen name="entity-referral/[id]" />
              <Stack.Screen name="entity-service-new" />
              <Stack.Screen name="entity-service/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={area === 'player' || area === 'team' || area === 'entity'}>
              <Stack.Screen name="app-lock" />
            </Stack.Protected>
            <Stack.Protected guard={area === 'unresolved'}>
              <Stack.Screen name="account-unresolved" />
            </Stack.Protected>
            {/* Her first Onboarding: only a player who has not joined yet (RAPP-705). */}
            <Stack.Protected guard={area === 'onboarding'}>
              <Stack.Screen name="onboarding" />
            </Stack.Protected>
            <Stack.Protected guard={isTeam && permissions.has('consents.collect')}>
              <Stack.Screen name="collect-signatures" />
            </Stack.Protected>
          </Stack.Protected>
          {/* signing-mode-off:end */}
        </Stack>
      </ShellOfflineFrame>
      <AreaNavigatorMountedSignal />
      {isTeam && permissions.has('attendance.mark') && userId !== null ? (
        <AttendanceSyncWorker userId={userId} />
      ) : null}
      {isTeam && permissions.has('equipment.handover') && userId !== null ? (
        <HandoverSyncWorker userId={userId} />
      ) : null}
      {/* Whatever her permissions are now: signings she collected still go out. */}
      {isTeam && userId !== null ? <SigningSyncWorker userId={userId} /> : null}

      {/* Shown BEFORE the system dialog, never instead of it (SPEC UX rule).
          Dismissing counts as "not now": the OS is never asked, so iOS's single
          allotted prompt stays unspent for a later, better moment. */}
      <Modal
        // Never over the authorization she must sign (RAPP-304), nor in signing
        // mode on a staff tablet (RAPP-305): it waits, then asks.
        visible={shouldShowRationale && !isCovered}
        transparent
        animationType="fade"
        onRequestClose={declineRationale}
      >
        <View
          accessibilityViewIsModal
          className="flex-1 items-center justify-center bg-black/50 px-lg"
        >
          <NativeModalScope>
            <PushPermissionRationale onAccept={acceptRationale} onDecline={declineRationale} />
          </NativeModalScope>
        </View>
      </Modal>
    </>
  );
}
