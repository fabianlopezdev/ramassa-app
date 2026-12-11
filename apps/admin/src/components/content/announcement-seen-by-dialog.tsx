/**
 * Who has opened an avís (RAPP-1048). The button says how many of the players
 * the avís was sent to have opened it; it opens the list of those who have
 * not, with a button on each row to open the chat with her.
 */
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Table, TableActions, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  isPublishedBeforeSeenRecord,
  type AnnouncementSeenBy,
  type AnnouncementUnseenPlayer,
} from '@ramassa/shared/announcements';
import type { AppErrorCode } from '@ramassa/shared/errors';

export function AnnouncementSeenByDialog({
  seenBy,
  publishedAt,
  onOpenChat,
}: {
  readonly seenBy: AnnouncementSeenBy;
  readonly publishedAt: string | null;
  /** Null when the team member may not open chats (`messages.inbox`). */
  readonly onOpenChat: ((player: AnnouncementUnseenPlayer) => Promise<AppErrorCode | null>) | null;
}) {
  const { t, i18n } = useTranslation(['announcements', 'messaging', 'errors']);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<AppErrorCode | null>(null);
  const count = t('seenByCount', { seen: seenBy.seenCount, total: seenBy.audienceCount });
  const since = isPublishedBeforeSeenRecord(publishedAt, seenBy.since)
    ? t('seenBySince', {
        date: new Date(seenBy.since).toLocaleDateString(i18n.resolvedLanguage ?? 'ca', {
          dateStyle: 'long',
        }),
      })
    : null;

  async function openChat(player: AnnouncementUnseenPlayer) {
    if (onOpenChat === null) return;
    setBusyId(player.participantId);
    setErrorCode(null);
    const failure = await onOpenChat(player);
    setBusyId(null);
    setErrorCode(failure);
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" data-testid="announcement-seen-by">
          {count}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="announcement-seen-by-dialog">
        <div className="flex flex-col gap-1">
          <DialogTitle>{count}</DialogTitle>
          <DialogDescription>
            {since === null ? t('seenByMeaning') : `${t('seenByMeaning')} ${since}`}
          </DialogDescription>
        </div>
        {seenBy.notSeen.length === 0 ? null : (
          <section aria-labelledby="announcement-not-seen-title" className="flex flex-col gap-2">
            <h3 id="announcement-not-seen-title" className="text-start text-sm font-semibold">
              {t('notSeenTitle')}
            </h3>
            <Table>
              <TableBody>
                {seenBy.notSeen.map((player) => (
                  <TableRow
                    key={player.participantId}
                    data-testid={`announcement-not-seen-${player.participantId}`}
                  >
                    <TableCell className="font-medium">{player.fullName}</TableCell>
                    {onOpenChat === null ? null : (
                      <TableCell>
                        <TableActions>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={t('messaging:conversationWith', { name: player.fullName })}
                            disabled={busyId !== null}
                            data-testid={`announcement-not-seen-chat-${player.participantId}`}
                            onClick={() => void openChat(player)}
                          >
                            {t('openChat')}
                          </Button>
                        </TableActions>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
        {errorCode === null ? null : (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors:${errorCode}`)}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
