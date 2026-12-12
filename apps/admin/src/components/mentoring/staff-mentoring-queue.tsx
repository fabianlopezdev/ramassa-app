import { FormAnswerList } from '@/components/custom-forms/form-answer-list';
import { ErrorNotice } from '@/components/layout/error-notice';
import { Page } from '@/components/layout/page';
import { PageViewHeader } from '@/components/layout/page-view-tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { useRouter } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import { toAppError } from '@ramassa/shared/errors';
import {
  assignMentoringRequest,
  completeMentoringRequest,
  scheduleMentoringRequest,
  summarizeMentoringTopics,
  type MentoringStaffMember,
  type MentoringStatus,
  type MentoringTopic,
  type StaffMentoringRequest,
} from '@ramassa/shared/mentoring';
import { canAssignMentoring } from '@ramassa/shared/permissions';

const topicKey: Readonly<Record<MentoringTopic, string>> = {
  personal_development: 'topicPersonalDevelopment',
  labor_orientation: 'topicLaborOrientation',
  asylum_rights: 'topicAsylumRights',
  gender_violence: 'topicGenderViolence',
  empowerment: 'topicEmpowerment',
  digital_skills: 'topicDigitalSkills',
  other: 'topicOther',
};

// One colour per state, the word always shown (RAPP-1010): gold while a request still needs a date,
// the brand colour once it is booked, and quiet tones for the two closed states.
const STATUS_BADGE: Readonly<
  Record<
    MentoringStatus,
    { readonly variant: 'secondary' | 'default' | 'outline' | 'muted'; readonly key: string }
  >
> = {
  requested: { variant: 'secondary', key: 'statusRequested' },
  scheduled: { variant: 'default', key: 'statusScheduled' },
  completed: { variant: 'outline', key: 'statusCompleted' },
  cancelled: { variant: 'muted', key: 'statusCancelled' },
};

interface ScheduleDraft {
  readonly scheduledAt: string;
  readonly assignedStaffId: string;
  readonly staffNotes: string;
}

export function StaffMentoringQueue({
  requests,
  staff,
}: {
  readonly requests: readonly StaffMentoringRequest[];
  /** Who a request can be given to; a mentor reads only herself (RAPP-1045). */
  readonly staff: readonly MentoringStaffMember[];
}) {
  const { t, i18n } = useTranslation('mentoring');
  const router = useRouter();
  // A coordinator gives an open request to a mentor before it has a date (RAPP-1045).
  const { permissions } = useAuth();
  const mayAssign = canAssignMentoring(permissions);
  const [drafts, setDrafts] = useState<Readonly<Record<string, ScheduleDraft>>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const topicSummary = useMemo(() => summarizeMentoringTopics(requests), [requests]);
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'ca', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [i18n.resolvedLanguage],
  );
  const preferredDateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'ca', {
        dateStyle: 'medium',
        timeZone: 'Europe/Madrid',
      }),
    [i18n.resolvedLanguage],
  );
  const preferredTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'ca', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      }),
    [i18n.resolvedLanguage],
  );

  const draftFor = (request: StaffMentoringRequest): ScheduleDraft =>
    drafts[request.id] ?? {
      scheduledAt:
        request.scheduledAt === null ? '' : localDateTimeValue(new Date(request.scheduledAt)),
      assignedStaffId: request.assignedStaffId ?? staff[0]?.id ?? '',
      staffNotes: request.staffNotes ?? '',
    };

  const updateDraft = (request: StaffMentoringRequest, update: Partial<ScheduleDraft>) => {
    setDrafts((current) => ({ ...current, [request.id]: { ...draftFor(request), ...update } }));
  };

  const schedule = async (request: StaffMentoringRequest) => {
    const draft = draftFor(request);
    setSavingId(request.id);
    setErrorCode(null);
    try {
      await scheduleMentoringRequest(supabase, {
        requestId: request.id,
        scheduledAt: new Date(draft.scheduledAt).toISOString(),
        assignedStaffId: draft.assignedStaffId,
        staffNotes: draft.staffNotes,
      });
      await router.invalidate();
    } catch (error) {
      setErrorCode(toAppError(error).code);
    } finally {
      setSavingId(null);
    }
  };

  const assign = async (request: StaffMentoringRequest) => {
    setSavingId(request.id);
    setErrorCode(null);
    try {
      await assignMentoringRequest(supabase, {
        requestId: request.id,
        assignedStaffId: draftFor(request).assignedStaffId,
      });
      await router.invalidate();
    } catch (error) {
      setErrorCode(toAppError(error).code);
    } finally {
      setSavingId(null);
    }
  };

  const complete = async (request: StaffMentoringRequest) => {
    setSavingId(request.id);
    setErrorCode(null);
    try {
      await completeMentoringRequest(supabase, request.id);
      await router.invalidate();
    } catch (error) {
      setErrorCode(toAppError(error).code);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Page className="gap-8">
      <PageViewHeader title={t('adminTitle')} entry="/mentoring" />
      <p className="text-start text-sm font-medium" data-testid="mentoring-count">
        {t('adminQueueCount', { count: requests.length })}
      </p>

      <section aria-labelledby="mentoring-topic-summary" className="space-y-3">
        <h2 id="mentoring-topic-summary" className="text-lg font-semibold">
          {t('adminTopicBreakdown')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {topicSummary.map((item) => (
            <Card key={item.topic}>
              <p className="text-sm text-muted-foreground">{t(topicKey[item.topic])}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{item.count}</p>
            </Card>
          ))}
        </div>
      </section>

      {errorCode === null ? null : (
        <ErrorNotice>
          {t('submitFailed')} ({errorCode})
        </ErrorNotice>
      )}

      {requests.length === 0 ? (
        <Card asChild className="text-center text-muted-foreground">
          <p>{t('adminEmpty')}</p>
        </Card>
      ) : (
        <ol data-testid="mentoring-queue" className="grid gap-4 lg:grid-cols-2">
          {requests.map((request) => {
            const draft = draftFor(request);
            const isSaving = savingId === request.id;
            return (
              <Card asChild className="space-y-5" key={request.id}>
                <li data-testid={`mentoring-row-${request.id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <CardTitle asChild>
                        <h2>
                          {t('adminPlayer', {
                            name: `${request.playerFirstName} ${request.playerLastName}`,
                          })}
                        </h2>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground">
                        {t('adminRequested', {
                          date: formatter.format(new Date(request.createdAt)),
                        })}
                      </p>
                    </div>
                    <Badge
                      variant={STATUS_BADGE[request.status].variant}
                      data-testid={`mentoring-status-${request.id}`}
                    >
                      {t(STATUS_BADGE[request.status].key)}
                    </Badge>
                  </div>

                  <div className="space-y-2 rounded-lg bg-muted/50 p-4">
                    <p className="font-semibold">{t(topicKey[request.topic])}</p>
                    {request.topicDetail === null ? null : (
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">
                          {t('adminRequestDetail')}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{request.topicDetail}</p>
                      </div>
                    )}
                    {/* Her answers to the questions staff added to the form (RAPP-940). */}
                    <FormAnswerList
                      testId={`mentoring-answers-${request.id}`}
                      answers={request.answers}
                    />
                    <p className="text-sm text-muted-foreground">
                      {t('adminPreferred', {
                        value:
                          request.preferredDate === null
                            ? t('adminNoPreference')
                            : formatPreferredSlot(
                                request.preferredDate,
                                request.preferredTime,
                                preferredDateFormatter,
                                preferredTimeFormatter,
                              ),
                      })}
                    </p>
                  </div>

                  {request.status === 'completed' || request.status === 'cancelled' ? null : (
                    <div className="space-y-4">
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">{t('adminSchedule')}</span>
                        <Input
                          data-testid={`mentoring-schedule-${request.id}`}
                          type="datetime-local"
                          value={draft.scheduledAt}
                          onChange={(event) =>
                            updateDraft(request, { scheduledAt: event.target.value })
                          }
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">{t('adminAssignee')}</span>
                        <NativeSelect
                          data-testid={`mentoring-assignee-${request.id}`}
                          value={draft.assignedStaffId}
                          onChange={(event) =>
                            updateDraft(request, { assignedStaffId: event.target.value })
                          }
                          className="w-full"
                        >
                          {staff.map((member) => (
                            <option key={member.id} value={member.id}>
                              {`${member.firstName} ${member.lastName}`}
                            </option>
                          ))}
                        </NativeSelect>
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">{t('adminStaffNotes')}</span>
                        <Textarea
                          data-testid={`mentoring-notes-${request.id}`}
                          value={draft.staffNotes}
                          maxLength={2000}
                          onChange={(event) =>
                            updateDraft(request, { staffNotes: event.target.value })
                          }
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          data-testid={`mentoring-submit-schedule-${request.id}`}
                          disabled={
                            isSaving ||
                            draft.scheduledAt.length === 0 ||
                            draft.assignedStaffId.length === 0
                          }
                          onClick={() => void schedule(request)}
                        >
                          {isSaving
                            ? t('adminSaving')
                            : t(
                                request.status === 'scheduled'
                                  ? 'adminRescheduleAction'
                                  : 'adminScheduleAction',
                              )}
                        </Button>
                        {mayAssign && request.status === 'requested' ? (
                          <Button
                            data-testid={`mentoring-assign-${request.id}`}
                            variant="outline"
                            disabled={
                              isSaving ||
                              draft.assignedStaffId.length === 0 ||
                              draft.assignedStaffId === request.assignedStaffId
                            }
                            onClick={() => void assign(request)}
                          >
                            {t('adminAssignAction')}
                          </Button>
                        ) : null}
                        {request.status === 'scheduled' ? (
                          <Button
                            data-testid={`mentoring-complete-${request.id}`}
                            variant="outline"
                            disabled={isSaving}
                            onClick={() => void complete(request)}
                          >
                            {t('adminCompleteAction')}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  )}
                </li>
              </Card>
            );
          })}
        </ol>
      )}
    </Page>
  );
}

function localDateTimeValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function formatPreferredSlot(
  date: string,
  time: string | null,
  dateFormatter: Intl.DateTimeFormat,
  timeFormatter: Intl.DateTimeFormat,
): string {
  const formattedDate = dateFormatter.format(new Date(`${date}T12:00:00Z`));
  if (time === null) return formattedDate;
  return `${formattedDate}, ${timeFormatter.format(new Date(`1970-01-01T${time}Z`))}`;
}
