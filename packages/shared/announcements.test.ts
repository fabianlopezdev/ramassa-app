import { describe, expect, test } from 'bun:test';
import {
  ANNOUNCEMENT_CATEGORIES,
  announcementCategoryColor,
  announcementInputSchema,
  areAnnouncementTranslationsApproved,
  fetchAnnouncementSeenBy,
  filterAndOrderPlayerAnnouncements,
  getAnnouncementLifecycle,
  isContentVisible,
  isPublishedBeforeSeenRecord,
  raiseUnopenedUrgentAnnouncements,
} from './announcements';
import { SECTION_URGENT_COLOR, sectionWash } from './section-colors';
import {
  approveTranslation,
  createTranslationReview,
  type TranslationReview,
} from './translation/index';

const now = new Date('2026-08-04T12:00:00.000Z');

const completeText = {
  ca: 'Entrenament cancel·lat',
  es: 'Entrenamiento cancelado',
  en: 'Training cancelled',
  fr: 'Training cancelled',
  ar: 'تم إلغاء التدريب',
  fa: 'تمرین لغو شد',
} as const;

function approvedReview(sourceText: string): TranslationReview {
  let review = createTranslationReview({
    sourceLanguage: 'ca',
    sourceText,
    translations: {
      es: completeText.es,
      en: completeText.en,
      fr: completeText.en,
      ar: completeText.ar,
      fa: completeText.fa,
    },
  });
  for (const language of ['es', 'en', 'fr', 'ar', 'fa'] as const) {
    review = approveTranslation(review, language);
  }
  return review;
}

describe('publishable content visibility', () => {
  test('a draft is never visible even when its date window is live', () => {
    expect(
      isContentVisible(
        {
          status: 'draft',
          publishedAt: '2026-08-04T11:00:00.000Z',
          expiresAt: null,
        },
        now,
      ),
    ).toBe(false);
  });

  test('pre-publish, live, expired, and null-expiry windows follow one boundary rule', () => {
    expect(
      isContentVisible(
        {
          status: 'published',
          publishedAt: '2026-08-04T12:00:01.000Z',
          expiresAt: null,
        },
        now,
      ),
    ).toBe(false);
    expect(
      isContentVisible(
        {
          status: 'published',
          publishedAt: '2026-08-04T12:00:00.000Z',
          expiresAt: null,
        },
        now,
      ),
    ).toBe(true);
    expect(
      isContentVisible(
        {
          status: 'published',
          publishedAt: '2026-08-04T11:00:00.000Z',
          expiresAt: '2026-08-04T12:00:00.000Z',
        },
        now,
      ),
    ).toBe(false);
  });

  test('the list lifecycle uses the same visibility boundaries', () => {
    expect(
      getAnnouncementLifecycle({ status: 'draft', publishedAt: null, expiresAt: null }, now),
    ).toBe('draft');
    expect(
      getAnnouncementLifecycle(
        { status: 'published', publishedAt: '2026-08-05T12:00:00.000Z', expiresAt: null },
        now,
      ),
    ).toBe('scheduled');
    expect(
      getAnnouncementLifecycle(
        {
          status: 'published',
          publishedAt: '2026-08-03T12:00:00.000Z',
          expiresAt: '2026-08-04T12:00:00.000Z',
        },
        now,
      ),
    ).toBe('expired');
    expect(
      getAnnouncementLifecycle(
        { status: 'published', publishedAt: '2026-08-03T12:00:00.000Z', expiresAt: null },
        now,
      ),
    ).toBe('published');
  });
});

describe('player announcement feed', () => {
  const row = (
    id: string,
    overrides: Partial<{
      category: 'info' | 'training' | 'social' | 'urgent';
      is_pinned: boolean;
      status: 'draft' | 'published';
      published_at: string | null;
      expires_at: string | null;
    }> = {},
  ) => ({
    id,
    category: overrides.category ?? 'info',
    title: completeText,
    body: completeText,
    image_url: null,
    image_alt: null,
    image_focus_x: null,
    image_focus_y: null,
    is_pinned: overrides.is_pinned ?? false,
    status: overrides.status ?? ('published' as const),
    published_at: overrides.published_at ?? '2026-08-04T10:00:00.000Z',
    expires_at: overrides.expires_at ?? null,
    created_by: null,
    created_at: '2026-08-04T10:00:00.000Z',
    updated_at: '2026-08-04T10:00:00.000Z',
  });

  test('filters with the shared visibility rule and puts pinned items first', () => {
    const input = [
      row('ordinary-new', { published_at: '2026-08-04T11:30:00.000Z' }),
      row('pinned-old', { is_pinned: true, published_at: '2026-08-03T10:00:00.000Z' }),
      row('draft', { status: 'draft' }),
      row('scheduled', { published_at: '2026-08-05T10:00:00.000Z' }),
      row('expired', { expires_at: '2026-08-04T11:59:59.000Z' }),
    ];
    const visible = filterAndOrderPlayerAnnouncements(input, 'all', now);

    expect(visible.map(({ id }) => id)).toEqual(['pinned-old', 'ordinary-new']);
    expect(input.map(({ id }) => id)).toEqual([
      'ordinary-new',
      'pinned-old',
      'draft',
      'scheduled',
      'expired',
    ]);
  });

  test('raises urgent items she has not opened to just after the pinned ones', () => {
    const ordered = filterAndOrderPlayerAnnouncements(
      [
        row('info-newest', { category: 'info', published_at: '2026-08-04T11:00:00.000Z' }),
        row('urgent-opened', { category: 'urgent', published_at: '2026-08-03T11:00:00.000Z' }),
        row('urgent-unopened', { category: 'urgent', published_at: '2026-08-02T10:00:00.000Z' }),
        row('info-older', { category: 'info', published_at: '2026-08-03T10:00:00.000Z' }),
        row('pinned-info', {
          category: 'info',
          is_pinned: true,
          published_at: '2026-08-01T10:00:00.000Z',
        }),
      ],
      'all',
      now,
    );

    const raised = raiseUnopenedUrgentAnnouncements(
      ordered,
      new Set(['urgent-unopened', 'info-newest']),
    );

    expect(raised.map(({ id }) => id)).toEqual([
      'pinned-info',
      'urgent-unopened',
      'info-newest',
      'urgent-opened',
      'info-older',
    ]);
  });

  test('applies a category without changing pinned-first ordering', () => {
    const filtered = filterAndOrderPlayerAnnouncements(
      [
        row('training-new', {
          category: 'training',
          published_at: '2026-08-04T11:30:00.000Z',
        }),
        row('training-pinned', { category: 'training', is_pinned: true }),
        row('social-pinned', { category: 'social', is_pinned: true }),
      ],
      'training',
      now,
    );

    expect(filtered.map(({ id }) => id)).toEqual(['training-pinned', 'training-new']);
  });
});

describe('announcement publication validation', () => {
  test('a Catalan-only draft can be saved before translation', () => {
    expect(
      announcementInputSchema.safeParse({
        category: 'training',
        title: { ca: completeText.ca },
        body: { ca: 'Ens veiem dijous.' },
        imageUrl: null,
        imageAlt: null,
        imageFocus: null,
        isPinned: false,
        status: 'draft',
        publishedAt: null,
        expiresAt: null,
      }).success,
    ).toBe(true);
  });

  test('a live announcement keeps its stored time, which the database returns with an offset', () => {
    expect(
      announcementInputSchema.safeParse({
        category: 'info',
        title: completeText,
        body: completeText,
        imageUrl: null,
        imageAlt: null,
        imageFocus: null,
        isPinned: false,
        status: 'published',
        publishedAt: '2026-10-14T12:42:12.183+00:00',
        expiresAt: '2026-11-14T12:00:00+00:00',
      }).success,
    ).toBe(true);
  });

  test('publishing refuses a missing language and an invalid schedule', () => {
    const incomplete = { ...completeText, fa: undefined };
    expect(
      announcementInputSchema.safeParse({
        category: 'info',
        title: incomplete,
        body: completeText,
        imageUrl: null,
        imageAlt: null,
        imageFocus: null,
        isPinned: false,
        status: 'published',
        publishedAt: now.toISOString(),
        expiresAt: null,
      }).success,
    ).toBe(false);
    expect(
      announcementInputSchema.safeParse({
        category: 'info',
        title: completeText,
        body: completeText,
        imageUrl: null,
        imageAlt: null,
        imageFocus: null,
        isPinned: false,
        status: 'published',
        publishedAt: '2026-08-05T12:00:00.000Z',
        expiresAt: '2026-08-05T11:59:59.000Z',
      }).success,
    ).toBe(false);
  });

  test('an attached image requires alt text in every published language', () => {
    expect(
      announcementInputSchema.safeParse({
        category: 'social',
        title: completeText,
        body: completeText,
        imageUrl: 'org/announcements/staff/photo.jpg',
        imageAlt: { ca: 'Jugadores al camp' },
        imageFocus: null,
        isPinned: true,
        status: 'published',
        publishedAt: now.toISOString(),
        expiresAt: null,
      }).success,
    ).toBe(false);
    expect(
      announcementInputSchema.safeParse({
        category: 'social',
        title: completeText,
        body: completeText,
        imageUrl: 'org/announcements/staff/photo.jpg',
        imageAlt: completeText,
        imageFocus: { x: 0.5, y: 0.2 },
        isPinned: true,
        status: 'published',
        publishedAt: now.toISOString(),
        expiresAt: null,
      }).success,
    ).toBe(true);
  });
});

describe('announcement review state', () => {
  test('generated drafts cannot publish until title and body are approved', () => {
    const titleReview = createTranslationReview({
      sourceLanguage: 'ca',
      sourceText: completeText.ca,
      translations: completeText,
    });
    const bodyReview = approvedReview('Ens veiem dijous.');

    expect(
      areAnnouncementTranslationsApproved({ titleReview, bodyReview, imageAltReview: undefined }),
    ).toBe(false);
    expect(
      areAnnouncementTranslationsApproved({
        titleReview: approvedReview(completeText.ca),
        bodyReview,
        imageAltReview: undefined,
      }),
    ).toBe(true);
  });

  test('adding an image adds alt text review to the publication gate', () => {
    const titleReview = approvedReview(completeText.ca);
    const bodyReview = approvedReview('Ens veiem dijous.');
    const imageAltReview = createTranslationReview({
      sourceLanguage: 'ca',
      sourceText: 'Jugadores al camp',
      translations: completeText,
    });

    expect(areAnnouncementTranslationsApproved({ titleReview, bodyReview, imageAltReview })).toBe(
      false,
    );
    expect(
      areAnnouncementTranslationsApproved({
        titleReview,
        bodyReview,
        imageAltReview: approvedReview('Jugadores al camp'),
      }),
    ).toBe(true);
  });
});

describe('announcement kind colours', () => {
  test('each kind keeps one colour of the shared section palette', () => {
    expect(announcementCategoryColor('urgent')).toBe(SECTION_URGENT_COLOR);
    expect(announcementCategoryColor('training')).toBe('primary');
    expect(announcementCategoryColor('info')).toBe('teal');
    expect(announcementCategoryColor('social')).toBe('amber');
  });

  test('every kind has a wash, and no two kinds share one', () => {
    const washes = ANNOUNCEMENT_CATEGORIES.map((category) =>
      sectionWash(announcementCategoryColor(category)),
    );
    for (const wash of washes) expect(wash).toBeDefined();
    expect(new Set(washes).size).toBe(ANNOUNCEMENT_CATEGORIES.length);
  });
});

describe('who has opened an avís (RAPP-1048)', () => {
  const ANNOUNCEMENT = '10480000-0000-4000-8048-000000000002';
  const PLAYER = '10480000-0000-4000-8000-000000000013';

  test('the team reads the count and the players who have not opened it', async () => {
    let asked: unknown = null;
    const seenBy = await fetchAnnouncementSeenBy(
      {
        rpc: async (name: string, args: unknown) => {
          asked = { name, args };
          return {
            data: {
              since: '2026-11-18T12:00:00+00:00',
              audience_count: 20,
              seen_count: 14,
              not_seen: [{ participant_id: PLAYER, full_name: 'Carla Nova' }],
            },
            error: null,
          };
        },
      } as never,
      ANNOUNCEMENT,
    );
    expect(asked).toEqual({
      name: 'announcement_seen_by',
      args: { p_announcement_id: ANNOUNCEMENT },
    });
    expect(seenBy).toEqual({
      since: '2026-11-18T12:00:00+00:00',
      audienceCount: 20,
      seenCount: 14,
      notSeen: [{ participantId: PLAYER, fullName: 'Carla Nova' }],
    });
  });

  test('a refusal is a permission error and an odd answer is a database error', async () => {
    await expect(
      fetchAnnouncementSeenBy(
        {
          rpc: async () => ({
            data: null,
            error: { message: 'ANNOUNCEMENTS/SEEN_BY_STAFF_ONLY', code: '42501' },
          }),
        } as never,
        ANNOUNCEMENT,
      ),
    ).rejects.toMatchObject({ code: 'AUTH-3' });
    await expect(
      fetchAnnouncementSeenBy(
        { rpc: async () => ({ data: { audience_count: 'many' }, error: null }) } as never,
        ANNOUNCEMENT,
      ),
    ).rejects.toMatchObject({ code: 'DB-1' });
  });

  test('an avís published before the record started is told apart', () => {
    const since = '2026-11-18T12:00:00+00:00';
    expect(isPublishedBeforeSeenRecord('2026-11-01T09:00:00+00:00', since)).toBe(true);
    expect(isPublishedBeforeSeenRecord('2026-12-01T09:00:00+00:00', since)).toBe(false);
    expect(isPublishedBeforeSeenRecord(null, since)).toBe(false);
  });
});
