import { Page } from '@/components/layout/page';
import { ReferralAnswers } from '@/components/referrals/referral-answers';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { IntakeCatalog } from '@ramassa/shared/intake-builder';
import {
  fetchReferralUpdates,
  REFERRAL_UPDATE_TYPES,
  referralUpdateSchema,
  submitReferralUpdate,
  type ReferralRecord,
  type ReferralUpdateEntry,
} from '@ramassa/shared/referrals';
import { ReferralStatus } from './referral-status';

export function ReferralDetail({
  referral,
  initialUpdates,
  catalog,
}: {
  /** The referral with the entity's answers by field (RAPP-664). */
  readonly referral: ReferralRecord;
  readonly initialUpdates: readonly ReferralUpdateEntry[];
  /** The Fitxa layout, to read the answers by field. */
  readonly catalog: IntakeCatalog;
}) {
  const { t, i18n } = useTranslation('referrals');
  const locale = i18n.resolvedLanguage ?? 'ca';
  const [updateType, setUpdateType] = useState<(typeof REFERRAL_UPDATE_TYPES)[number]>('other');
  const [content, setContent] = useState('');
  const [updates, setUpdates] = useState(initialUpdates);
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);

  async function addUpdate() {
    const parsed = referralUpdateSchema.safeParse({ updateType, content });
    if (!parsed.success) return;
    setSubmitting(true);
    setFailed(false);
    const result = await safeAsync(() => submitReferralUpdate(supabase, referral.id, parsed.data), {
      context: { operation: 'entity-referral-update', referralId: referral.id },
    });
    if (!result.ok) setFailed(true);
    else {
      setContent('');
      const refreshed = await safeAsync(() => fetchReferralUpdates(supabase, referral.id));
      if (refreshed.ok) setUpdates(refreshed.value);
    }
    setSubmitting(false);
  }

  return (
    <Page>
      <header>
        <Link
          to="/portal/referrals"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          {t('back')}
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-start text-2xl font-semibold">
            {referral.referredFirstName} {referral.referredLastName}
          </h1>
          <ReferralStatus status={referral.status} />
        </div>
      </header>

      <Card asChild>
        <section aria-labelledby="referral-contact-title">
          <CardTitle asChild>
            <h2 id="referral-contact-title">{t('contactTitle')}</h2>
          </CardTitle>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-start text-sm text-muted-foreground">{t('phone')}</dt>
              <dd className="text-start">{referral.referredPhone ?? '·'}</dd>
            </div>
            <div>
              <dt className="text-start text-sm text-muted-foreground">{t('email')}</dt>
              <dd className="text-start">{referral.referredEmail ?? '·'}</dd>
            </div>
            <div>
              <dt className="text-start text-sm text-muted-foreground">
                {t('documentationLabel')}
              </dt>
              <dd className="text-start">{t(`documentation.${referral.documentationStatus}`)}</dd>
            </div>
            <div>
              <dt className="text-start text-sm text-muted-foreground">{t('createdLabel')}</dt>
              <dd className="text-start">{new Date(referral.createdAt).toLocaleString(locale)}</dd>
            </div>
          </dl>
          {/* What the entity sent, while the referral is pending (RAPP-303). */}
          <div className="mt-4 empty:hidden">
            <ReferralAnswers
              catalog={catalog}
              answers={referral.answers}
              seasonNumber={referral.seasonNumber}
            />
          </div>
          {referral.notes === null ? null : (
            <p className="mt-4 whitespace-pre-wrap text-start text-sm">{referral.notes}</p>
          )}
        </section>
      </Card>

      <Card asChild>
        <section aria-labelledby="referral-updates-title">
          <CardTitle asChild>
            <h2 id="referral-updates-title">{t('updatesTitle')}</h2>
          </CardTitle>
          {referral.status === 'pending' ? (
            // The database takes updates only once she has an account, which a
            // pending referral never has, so the page says when they open.
            <p
              className="mt-4 text-start text-sm text-muted-foreground"
              data-testid="referral-updates-locked"
            >
              {t('updatesAfterOnboarding')}
            </p>
          ) : (
            <div className="mt-4 flex flex-col gap-3">
              <label htmlFor="referral-update-type" className="text-start text-sm font-medium">
                {t('updateType')}
              </label>
              <select
                id="referral-update-type"
                value={updateType}
                onChange={(event) =>
                  setUpdateType(event.target.value as (typeof REFERRAL_UPDATE_TYPES)[number])
                }
                className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
              >
                {REFERRAL_UPDATE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`updateTypes.${type}`)}
                  </option>
                ))}
              </select>
              <label htmlFor="referral-update-content" className="text-start text-sm font-medium">
                {t('updateContent')}
              </label>
              <Textarea
                id="referral-update-content"
                value={content}
                onChange={(event) => setContent(event.target.value)}
                rows={4}
              />
              {failed ? (
                <p role="alert" className="text-start text-sm text-destructive">
                  {t('updateError')}
                </p>
              ) : null}
              <Button
                type="button"
                size="lg"
                disabled={submitting || content.trim().length === 0}
                onClick={() => void addUpdate()}
                data-testid="referral-update-submit"
              >
                {t('updateSubmit')}
              </Button>
            </div>
          )}
          {updates.length === 0 ? (
            <p className="mt-5 text-start text-sm text-muted-foreground">{t('noUpdates')}</p>
          ) : (
            <ol className="mt-5 grid gap-3" data-testid="referral-update-list">
              {updates.map((update) => (
                <li key={update.id} className="rounded-lg bg-muted p-4">
                  <div className="flex flex-wrap justify-between gap-3 text-sm">
                    <strong>{t(`updateTypes.${update.updateType}`)}</strong>
                    <time dateTime={update.createdAt}>
                      {new Date(update.createdAt).toLocaleString(locale)}
                    </time>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-start">{update.content}</p>
                  <p className="mt-2 text-start text-xs text-muted-foreground">
                    {update.authorName}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </Card>
    </Page>
  );
}
