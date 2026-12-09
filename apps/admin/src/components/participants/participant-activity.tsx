/**
 * The participant activity timeline (RAPP-24): what she does in the app, one
 * source at a time or all together. Each source is a branch of
 * `public.participant_activity()` and a kind in the shared list, so the
 * filters here are exactly the things a player can do today, plus the
 * material staff hand her (RAPP-998). Rows link nowhere.
 */

import { DetailSection } from '@/components/detail/detail-section';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  activityDetailKey,
  activityTitleKey,
  filterParticipantActivity,
  SHOWN_PARTICIPANT_ACTIVITY_KINDS,
  type ParticipantActivityEntry,
  type ParticipantActivityFilter,
} from '@ramassa/shared/participants';

export interface ParticipantActivityProps {
  readonly entries: readonly ParticipantActivityEntry[];
  /**
   * The attendance report, for staff allowed to see it. When given it fills the
   * "Assistència" panel in place of the generic attendance rows, so the history
   * shows under its own filter only (RAPP-1018).
   */
  readonly attendancePanel?: ReactNode;
}

/**
 * The tab labels, keyed off the shared kind list so a source added there
 * arrives here as a missing translation key (loud) rather than as a silently
 * dropped tab (quiet).
 */
const ACTIVITY_LABEL_KEYS: Record<ParticipantActivityFilter, string> = {
  all: 'activityAll',
  attendance: 'activityAttendance',
  event_signup: 'activityEventSignup',
  message: 'activityMessage',
  forum_post: 'activityForumPost',
  feedback: 'activityFeedback',
  mentoring: 'activityMentoring',
  incident: 'activityIncident',
  equipment: 'activityEquipment',
  service_interest: 'activityServiceInterest',
  referral_update: 'activityReferralUpdate',
};

/** The tabs drawn: referral updates wait for the entities (RAPP-997). */
const ACTIVITY_FILTERS: readonly ParticipantActivityFilter[] = [
  'all',
  ...SHOWN_PARTICIPANT_ACTIVITY_KINDS,
];

export function ParticipantActivity({ entries, attendancePanel }: ParticipantActivityProps) {
  const { t, i18n } = useTranslation([
    'participants',
    'attendance',
    'mentoring',
    'incidents',
    'forum',
    'equipment',
  ]);
  const locale = i18n.resolvedLanguage ?? 'ca';
  const [filter, setFilter] = useState<ParticipantActivityFilter>('all');
  // The list keeps the tallest height it has had, so a filter with fewer rows never
  // shortens the page under the reader and sends her back to the top (RAPP-1003).
  const panelsRef = useRef<HTMLDivElement>(null);
  const [heldHeight, setHeldHeight] = useState(0);
  function pickFilter(next: ParticipantActivityFilter) {
    const height = panelsRef.current?.offsetHeight ?? 0;
    setHeldHeight((held) => Math.max(held, height));
    setFilter(next);
  }

  const shown = filterParticipantActivity(entries, filter);
  const titleText = (entry: ParticipantActivityEntry) => {
    const key = activityTitleKey(entry);
    return key === null ? entry.title : t(key);
  };
  const detailText = (entry: ParticipantActivityEntry) => {
    const key = activityDetailKey(entry);
    return key === null ? entry.detail : t(key);
  };

  return (
    <DetailSection title={t('sectionActivity')} description={t('activityIntro')}>
      <Tabs
        value={filter}
        onValueChange={(next) => pickFilter(next as ParticipantActivityFilter)}
        className="gap-4"
      >
        <TabsList variant="line" className="flex-wrap">
          {ACTIVITY_FILTERS.map((activityFilter) => (
            <TabsTrigger key={activityFilter} value={activityFilter}>
              {t(ACTIVITY_LABEL_KEYS[activityFilter])}
            </TabsTrigger>
          ))}
        </TabsList>

        <div ref={panelsRef} style={heldHeight > 0 ? { minHeight: heldHeight } : undefined}>
          {ACTIVITY_FILTERS.map((activityFilter) => (
            <TabsContent key={activityFilter} value={activityFilter}>
              {activityFilter === 'attendance' && attendancePanel !== undefined ? (
                attendancePanel
              ) : shown.length === 0 ? (
                <p className="text-start text-sm text-muted-foreground">{t('activityEmpty')}</p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {shown.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-0.5"
                      data-testid={`participant-activity-${entry.kind}-${entry.id}`}
                    >
                      <p className="text-start text-sm font-medium">{titleText(entry)}</p>
                      <p className="text-start text-xs text-muted-foreground">
                        {t(ACTIVITY_LABEL_KEYS[entry.kind])}
                        {' · '}
                        {new Date(entry.occurred_at).toLocaleString(locale)}
                      </p>
                      {entry.detail === null ? null : (
                        <p className="text-start text-sm text-muted-foreground">
                          {/* Most sources store a code the catalogs translate. */}
                          {detailText(entry)}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </TabsContent>
          ))}
        </div>
      </Tabs>
    </DetailSection>
  );
}
