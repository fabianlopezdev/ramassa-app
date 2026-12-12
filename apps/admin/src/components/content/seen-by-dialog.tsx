/**
 * Who has opened an avís (RAPP-1048), a story or a forum post (RAPP-1059).
 * The button says how many of the players it reached have opened it; it opens
 * the list of those who have not, with a button on each row to open the chat
 * with her.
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
import type { AppErrorCode } from '@ramassa/shared/errors';
import {
  hasSeenByAudience,
  isPublishedBeforeSeenRecord,
  SEEN_BY_TEXT_KEYS,
  type SeenBy,
  type SeenByKind,
  type UnseenPlayer,
} from '@ramassa/shared/seen-by';

export function SeenByDialog({
  kind,
  seenBy,
  publishedAt,
  onOpenChat,
}: {
  readonly kind: SeenByKind;
  readonly seenBy: SeenBy;
  readonly publishedAt: string | null;
  /** Null when the team member may not open chats (`messages.inbox`). */
  readonly onOpenChat: ((player: UnseenPlayer) => Promise<AppErrorCode | null>) | null;
}) {
  const { t, i18n } = useTranslation(['announcements', 'messaging', 'errors']);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<AppErrorCode | null>(null);
  const texts = SEEN_BY_TEXT_KEYS[kind];
  const count = t('seenByCount', { seen: seenBy.seenCount, total: seenBy.audienceCount });
  const since = isPublishedBeforeSeenRecord(publishedAt, seenBy.since)
    ? t('seenBySince', {
        date: new Date(seenBy.since).toLocaleDateString(i18n.resolvedLanguage ?? 'ca', {
          dateStyle: 'long',
        }),
      })
    : null;

  async function openChat(player: UnseenPlayer) {
    if (onOpenChat === null) return;
    setBusyId(player.participantId);
    setErrorCode(null);
    const failure = await onOpenChat(player);
    setBusyId(null);
    setErrorCode(failure);
  }

  // Nobody counted it reached: no "0 of 0" button (RAPP-1067).
  if (!hasSeenByAudience(seenBy)) return null;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" data-testid="seen-by">
          {count}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="seen-by-dialog">
        <div className="flex flex-col gap-1">
          <DialogTitle>{count}</DialogTitle>
          <DialogDescription>
            {since === null ? t(texts.meaning) : `${t(texts.meaning)} ${since}`}
          </DialogDescription>
        </div>
        {seenBy.notSeen.length === 0 ? null : (
          <section aria-labelledby="seen-by-not-seen-title" className="flex flex-col gap-2">
            <h3 id="seen-by-not-seen-title" className="text-start text-sm font-semibold">
              {t(texts.notSeenTitle)}
            </h3>
            <Table>
              <TableBody>
                {seenBy.notSeen.map((player) => (
                  <TableRow
                    key={player.participantId}
                    data-testid={`not-seen-${player.participantId}`}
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
                            data-testid={`not-seen-chat-${player.participantId}`}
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
