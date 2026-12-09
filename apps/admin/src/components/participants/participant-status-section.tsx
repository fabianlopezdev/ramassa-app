/**
 * Estat (RAPP-995): her status and her forum posting, the two reversible
 * actions on her record, at the bottom of the Fitxa tab.
 *
 * They sit on the Fitxa tab for the reason RAPP-26 gave: the irreversible
 * RGPD block (Anonimitza, Elimina) is on the Inscripció tab, so the ordinary
 * actions stay behind a different door from the two that cannot be undone.
 * The staff phone asks before deactivating her (RAPP-281), so this asks too,
 * with the same words. Reactivating and the forum toggle act at once, as on
 * the phone. A refusal is said where she is looking: inside the dialog while
 * it is open, in the card otherwise.
 */

import { ConfirmDialog } from '@/components/onboarding/confirm-dialog';
import { FitxaSection } from '@/components/participants/fitxa-section';
import { ProfileAnswerRow } from '@/components/participants/profile-answer-row';
import { Button } from '@/components/ui/button';
import { safeAsync } from '@/lib/observability';
import { UserCog } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ParticipantRecord } from '@ramassa/shared/participants';

export interface ParticipantStatusSectionProps {
  readonly participant: ParticipantRecord;
  readonly canChangeStatus: boolean;
  readonly canChangeForum: boolean;
  /** Sets her active state; throws when the database refuses. */
  readonly onSetActive: (active: boolean) => Promise<void>;
  /** Turns her forum posting off (true) or on (false); throws when refused. */
  readonly onSetForumPostingDisabled: (disabled: boolean) => Promise<void>;
}

// The rows show a value and an action; nothing in them opens an editor.
const statusRow = {
  lockedLevel: null,
  choice: null,
  hasChoiceColumn: false,
  source: null,
  onToggleEdit: () => undefined,
  isEditing: false,
  canEdit: false,
  inset: true,
} as const;

export function ParticipantStatusSection({
  participant,
  canChangeStatus,
  canChangeForum,
  onSetActive,
  onSetForumPostingDisabled,
}: ParticipantStatusSectionProps) {
  const { t } = useTranslation('participants');
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [isChangingForum, setIsChangingForum] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [forumError, setForumError] = useState(false);

  if (!canChangeStatus && !canChangeForum) return null;

  const name = `${participant.first_name} ${participant.last_name}`.trim();

  /** Sets her active state; true when the database accepted it. */
  async function setActive(active: boolean): Promise<boolean> {
    setStatusError(false);
    setIsChangingStatus(true);
    try {
      const result = await safeAsync(() => onSetActive(active));
      if (!result.ok) setStatusError(true);
      return result.ok;
    } finally {
      setIsChangingStatus(false);
    }
  }

  async function toggleForum() {
    setForumError(false);
    setIsChangingForum(true);
    try {
      const result = await safeAsync(() => onSetForumPostingDisabled(!participant.is_forum_banned));
      if (!result.ok) setForumError(true);
    } finally {
      setIsChangingForum(false);
    }
  }

  return (
    <FitxaSection
      title={t('statusSection.title')}
      icon={UserCog}
      testId="participant-status-section"
      after={
        <>
          {statusError && !isConfirmOpen ? (
            <p role="alert" className="px-5 py-3 text-start text-sm text-destructive">
              {t('statusChangeFailed')}
            </p>
          ) : null}
          {forumError ? (
            <p role="alert" className="px-5 py-3 text-start text-sm text-destructive">
              {t('forumPostingStatusChangeFailed')}
            </p>
          ) : null}
          <ConfirmDialog
            isOpen={isConfirmOpen}
            onOpenChange={(open) => (isChangingStatus ? undefined : setIsConfirmOpen(open))}
            title={t('profile.deactivateTitle', { name })}
            description={t('profile.deactivateBody')}
            action={t('statusActionDeactivate')}
            isBusy={isChangingStatus}
            onConfirm={() => {
              void setActive(false).then((isDone) => {
                if (isDone) setIsConfirmOpen(false);
              });
            }}
          >
            {/* The dialog hides the page behind it, so a refusal is said inside it. */}
            {statusError ? (
              <p role="alert" className="text-start text-sm text-destructive">
                {t('statusChangeFailed')}
              </p>
            ) : null}
          </ConfirmDialog>
        </>
      }
    >
      {canChangeStatus ? (
        <ProfileAnswerRow
          {...statusRow}
          name={t('statusSection.profile')}
          value={participant.is_active ? t('rowActive') : t('rowInactive')}
          testId="participant-status-active"
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isChangingStatus}
              onClick={() => {
                if (participant.is_active) setIsConfirmOpen(true);
                else void setActive(true);
              }}
              data-testid="participant-status-active-action"
            >
              {participant.is_active ? t('statusActionDeactivate') : t('statusActionActivate')}
            </Button>
          }
        />
      ) : null}
      {canChangeForum ? (
        <ProfileAnswerRow
          {...statusRow}
          name={t('statusSection.forum')}
          value={participant.is_forum_banned ? t('forumBanned') : t('statusSection.forumAllowed')}
          testId="participant-status-forum"
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isChangingForum}
              onClick={() => void toggleForum()}
              data-testid="participant-status-forum-action"
            >
              {participant.is_forum_banned
                ? t('forumPostingEnableAction')
                : t('forumPostingDisableAction')}
            </Button>
          }
        />
      ) : null}
    </FitxaSection>
  );
}
