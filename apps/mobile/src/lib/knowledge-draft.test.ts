import { describe, expect, test } from 'bun:test';
import {
  knowledgeArticleInputSchema,
  type KnowledgeArticleListRow,
} from '@ramassa/shared/knowledge';
import { createTranslationReview, type TranslationReview } from '@ramassa/shared/translation';
import {
  areKnowledgeTranslationsApproved,
  completeSourceBlocks,
  draftKnowledgeBody,
  emptyBlock,
  generatedBody,
  moveBlock,
  movePendingImages,
  PENDING_IMAGE,
  readKnowledgeDraft,
  removeBlock,
  removePendingImage,
  startingKnowledgeDraft,
  storyPublicationInput,
  toKnowledgeInput,
  withSourceBlocks,
  withTranslatedBlocks,
  writeKnowledgeDraft,
  type KnowledgeDraft,
} from './knowledge-draft';

const NOW = new Date('2026-10-14T10:00:00.000Z');
const CATEGORY = '11111111-1111-4111-8111-111111111111';
const AUTHOR = '33333333-3333-4333-8333-333333333333';
const TARGETS = ['es', 'en', 'fr', 'ar', 'fa'] as const;

function approvedTitle(text: string, from = 'ca' as const): TranslationReview {
  const review = createTranslationReview({
    sourceLanguage: from,
    sourceText: text,
    translations: Object.fromEntries(
      TARGETS.map((language) => [language, `[${language}] ${text}`]),
    ),
  });
  return {
    ...review,
    suggestions: review.suggestions.map((s) => ({ ...s, status: 'approved' as const })),
  };
}

function translatedForm(): KnowledgeDraft {
  const source = [
    { type: 'paragraph' as const, text: ' Hola ' },
    { type: 'step' as const, title: 'Pas', text: 'Fes-ho', imageUrl: null, imageAlt: '' },
  ];
  let form = withSourceBlocks(
    { ...startingKnowledgeDraft(undefined, CATEGORY, NOW), title: 'Guia' },
    'ca',
    source,
  );
  for (const language of TARGETS) {
    form = withTranslatedBlocks(
      form,
      language,
      source.map((block) =>
        block.type === 'paragraph'
          ? { ...block, text: `[${language}] Hola` }
          : { ...block, title: `[${language}] Pas`, text: `[${language}] Fes-ho` },
      ),
    );
  }
  return { ...form, approvedLanguages: [...TARGETS] };
}

describe('the knowledge form (RAPP-343)', () => {
  test('a new resource starts with one empty paragraph in Catalan', () => {
    const form = startingKnowledgeDraft(undefined, CATEGORY, NOW);
    expect(form.body).toEqual({ ca: [{ type: 'paragraph', text: '' }] });
    expect([form.contentType, form.mode, form.approvedLanguages]).toEqual(['article', 'draft', []]);
  });

  test('blocks move and are removed, and picked photos follow their block', () => {
    const blocks = ['a', 'b', 'c'];
    expect(moveBlock(blocks, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveBlock(blocks, 0, -1)).toEqual(blocks);
    expect(removeBlock(blocks, 1)).toEqual(['a', 'c']);
    expect(movePendingImages({ 2: 'photo' }, 3, 2, -1)).toEqual({ 1: 'photo' });
    expect(movePendingImages({ 0: 'x', 1: 'y' }, 3, 0, 1)).toEqual({ 0: 'y', 1: 'x' });
    expect(removePendingImage({ 0: 'x', 2: 'z' }, 1)).toEqual({ 0: 'x', 1: 'z' });
    expect(emptyBlock('step')).toEqual({
      type: 'step',
      title: '',
      text: '',
      imageUrl: null,
      imageAlt: '',
    });
  });

  test('a change to the source drops the translations; a corrected one needs approving', () => {
    const form = translatedForm();
    expect(Object.keys(withSourceBlocks(form, 'ca', form.body.ca ?? []).body)).toEqual(['ca']);
    const corrected = withTranslatedBlocks(form, 'ar', form.body.ar ?? []);
    expect(corrected.approvedLanguages).toEqual(['es', 'en', 'fr', 'fa']);
    expect(areKnowledgeTranslationsApproved(corrected, approvedTitle('Guia'), 'ca')).toBe(false);
    expect(areKnowledgeTranslationsApproved(form, approvedTitle('Guia'), 'ca')).toBe(true);
  });

  test('a published resource stores five aligned languages and the uploaded step image', () => {
    const input = toKnowledgeInput({ ...translatedForm(), mode: 'now' }, approvedTitle('Guia'), {
      stored: undefined,
      canPublish: true,
      stepImageUrls: { 1: 'k/step.webp' },
      now: NOW,
    });
    expect(input.body.ca?.[0]).toEqual({ type: 'paragraph', text: 'Hola' });
    expect(input.body.fa?.[1]).toMatchObject({ imageUrl: 'k/step.webp', imageAlt: null });
    // A step image needs its description, so this one is refused until she writes it.
    expect(knowledgeArticleInputSchema.safeParse(input).success).toBe(false);
    const described = toKnowledgeInput(
      {
        ...translatedForm(),
        mode: 'now',
        body: Object.fromEntries(
          Object.entries(translatedForm().body).map(([language, blocks]) => [
            language,
            (blocks ?? []).map((block) =>
              block.type === 'step' ? { ...block, imageAlt: `${language} foto` } : block,
            ),
          ]),
        ),
      },
      approvedTitle('Guia'),
      { stored: undefined, canPublish: true, stepImageUrls: { 1: 'k/step.webp' }, now: NOW },
    );
    expect(knowledgeArticleInputSchema.safeParse(described).success).toBe(true);
    expect([described.isPublished, described.publishedAt]).toEqual([true, NOW.toISOString()]);
  });

  test('unapproved translations are not stored with a draft', () => {
    const form = { ...translatedForm(), approvedLanguages: ['es' as const] };
    const input = toKnowledgeInput(form, undefined, {
      stored: undefined,
      canPublish: true,
      now: NOW,
    });
    expect(Object.keys(input.body).sort()).toEqual(['ca', 'es']);
    expect([input.isPublished, input.publishedAt]).toEqual([false, null]);
  });

  test('a story in review is published from its own language and keeps its evidence', () => {
    const story = {
      id: '22222222-2222-4222-8222-222222222222',
      category_id: CATEGORY,
      title: { fa: 'داستان من' },
      body: { fa: [{ type: 'paragraph', text: 'سلام' }] },
      image_url: null,
      video_url: null,
      external_url: null,
      content_type: 'participant_story',
      story_status: 'in_review',
      submission_language: 'fa',
      story_image_urls: ['stories/a.webp'],
      publication_consent: true,
      publication_consent_at: '2026-10-01T08:00:00+00:00',
      publication_consent_version: 'v1',
      author_id: AUTHOR,
      reviewer_note: null,
      is_published: false,
      published_at: null,
      expires_at: null,
    } as unknown as KnowledgeArticleListRow;
    const form = startingKnowledgeDraft(story, 'other', NOW);
    expect([form.title, form.approvedLanguages]).toEqual(['داستان من', []]);
    const input = toKnowledgeInput({ ...form, mode: 'now', reviewerNote: ' Gràcies ' }, undefined, {
      stored: story,
      canPublish: true,
      now: NOW,
    });
    expect(input).toMatchObject({
      contentType: 'participant_story',
      storyStatus: 'published',
      authorId: AUTHOR,
      submissionLanguage: 'fa',
      storyImageUrls: ['stories/a.webp'],
      reviewerNote: 'Gràcies',
      title: { fa: 'داستان من' },
    });
  });

  test('without the publish permission the publication stays as stored', () => {
    const live = {
      ...({} as KnowledgeArticleListRow),
      content_type: 'article',
      story_status: null,
      is_published: true,
      published_at: '2026-10-01T08:00:00+00:00',
      expires_at: null,
      body: { ca: [{ type: 'paragraph', text: 'A' }] },
      title: { ca: 'A' },
      submission_language: null,
      story_image_urls: [],
    } as unknown as KnowledgeArticleListRow;
    const input = toKnowledgeInput(
      { ...startingKnowledgeDraft(live, CATEGORY, NOW), mode: 'draft' },
      undefined,
      { stored: live, canPublish: false, now: NOW },
    );
    expect([input.isPublished, input.publishedAt]).toEqual([true, '2026-10-01T08:00:00+00:00']);
  });

  test('a chosen photo counts as a step image for the check, and never reaches the body', () => {
    const blocks = [
      { type: 'step' as const, title: 'Pas', text: 'Fes-ho', imageUrl: null, imageAlt: 'Foto' },
    ];
    expect(completeSourceBlocks(blocks, new Set())).toBeNull();
    const complete = completeSourceBlocks(blocks, new Set([0]));
    expect(complete?.[0]).toMatchObject({ imageUrl: PENDING_IMAGE, imageAlt: 'Foto' });
    expect(completeSourceBlocks([{ type: 'paragraph', text: ' ' }], new Set())).toBeNull();
    const body = generatedBody(
      { ca: [...(complete ?? [])], es: [{ ...complete![0]!, title: '[es] Pas' } as never] },
      blocks,
    );
    expect(body.es?.[0]).toMatchObject({ title: '[es] Pas', imageUrl: null, imageAlt: 'Foto' });
  });

  test('the form is kept per person and per resource, and a broken draft is ignored', () => {
    const values = new Map<string, string>();
    const storage = {
      getString: (key: string) => values.get(key),
      set: (key: string, value: string) => void values.set(key, value),
      remove: (key: string) => values.delete(key),
    };
    writeKnowledgeDraft(storage, 'u1', 'new', translatedForm());
    expect(readKnowledgeDraft(storage, 'u1', 'new')?.body.ar?.[0]).toEqual({
      type: 'paragraph',
      text: '[ar] Hola',
    });
    values.set(
      'content.knowledge-draft.u1.new',
      JSON.stringify({ ...translatedForm(), mode: 'x' }),
    );
    expect(readKnowledgeDraft(storage, 'u1', 'new')).toBeNull();
  });
});

describe('a document as an uploaded PDF (RAPP-1039)', () => {
  const file = {
    objectKey:
      '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
    name: 'Codi de conducta.pdf',
    contentType: 'application/pdf' as const,
    size: 240_000,
  };

  test('a stored document with a file starts as a file', () => {
    expect(startingKnowledgeDraft(undefined, CATEGORY, NOW).documentKind).toBe('written');
    const row = {
      id: '44444444-4444-4444-8444-444444444444',
      category_id: CATEGORY,
      title: { ca: 'Codi de conducta' },
      body: {},
      content_type: 'article',
      files: { ca: file },
      notify_players: true,
      is_published: false,
      published_at: null,
      expires_at: null,
    } as unknown as KnowledgeArticleListRow;
    expect(startingKnowledgeDraft(row, CATEGORY, NOW).documentKind).toBe('file');
    // The choice to notify starts as stored (RAPP-1077).
    expect(startingKnowledgeDraft(row, CATEGORY, NOW).notifyPlayers).toBe(true);
    expect(startingKnowledgeDraft(undefined, CATEGORY, NOW).notifyPlayers).toBe(false);
  });

  test('publishing needs only the title translated, and stores the file without a body', () => {
    const form = { ...translatedForm(), mode: 'now' as const, videoUrl: 'https://youtu.be/x' };
    const unapprovedBodies = { ...form, approvedLanguages: [] };
    expect(areKnowledgeTranslationsApproved(unapprovedBodies, approvedTitle('Guia'), 'ca')).toBe(
      false,
    );
    expect(
      areKnowledgeTranslationsApproved(unapprovedBodies, approvedTitle('Guia'), 'ca', true),
    ).toBe(true);
    const input = toKnowledgeInput(form, approvedTitle('Guia'), {
      stored: undefined,
      canPublish: true,
      files: { ca: file, fr: { ...file, name: 'Code de conduite.pdf' } },
      now: NOW,
    });
    expect([input.body, input.files, input.videoUrl, input.contentType]).toEqual([
      {},
      { ca: file, fr: { ...file, name: 'Code de conduite.pdf' } },
      null,
      'article',
    ]);
    expect(knowledgeArticleInputSchema.safeParse(input).success).toBe(true);
  });

  test('only someone who may publish chooses to notify the players (RAPP-1077)', () => {
    const form = { ...translatedForm(), mode: 'now' as const, notifyPlayers: true };
    const context = { stored: undefined, files: { ca: file }, now: NOW };
    expect(
      toKnowledgeInput(form, approvedTitle('Guia'), { ...context, canPublish: true }).notifyPlayers,
    ).toBe(true);
    expect(
      toKnowledgeInput(form, approvedTitle('Guia'), { ...context, canPublish: false })
        .notifyPlayers,
    ).toBe(false);
  });
});

describe('draftKnowledgeBody (RAPP-373)', () => {
  test('every language with text, approved or not, with device photos in their steps', () => {
    const form = {
      ...startingKnowledgeDraft(undefined, 'category'),
      body: {
        ca: [
          { type: 'paragraph' as const, text: ' Hola ' },
          { type: 'step' as const, title: 'Pas', text: 'Fes-ho', imageUrl: null, imageAlt: '' },
        ],
        es: [
          { type: 'paragraph' as const, text: 'Hola' },
          { type: 'step' as const, title: 'Paso', text: 'Hazlo', imageUrl: null, imageAlt: '' },
        ],
        ar: [{ type: 'paragraph' as const, text: '  ' }],
      },
    };
    expect(draftKnowledgeBody(form, { 1: 'file:///photo.jpg' })).toEqual({
      ca: [
        { type: 'paragraph', text: 'Hola' },
        {
          type: 'step',
          title: 'Pas',
          text: 'Fes-ho',
          imageUrl: 'file:///photo.jpg',
          imageAlt: null,
        },
      ],
      es: [
        { type: 'paragraph', text: 'Hola' },
        {
          type: 'step',
          title: 'Paso',
          text: 'Hazlo',
          imageUrl: 'file:///photo.jpg',
          imageAlt: null,
        },
      ],
    });
  });
});

describe('storyPublicationInput (RAPP-801)', () => {
  const reviewed = {
    id: '22222222-2222-4222-8222-222222222222',
    category_id: CATEGORY,
    title: Object.fromEntries(
      (['ca', ...TARGETS] as const).map((language) => [language, `${language} títol`]),
    ),
    body: Object.fromEntries(
      (['ca', ...TARGETS] as const).map((language) => [
        language,
        [{ type: 'paragraph', text: `${language} text` }],
      ]),
    ),
    image_url: null,
    video_url: null,
    external_url: null,
    content_type: 'participant_story',
    story_status: 'in_review',
    submission_language: 'ca',
    story_image_urls: ['stories/a.webp'],
    publication_consent: true,
    publication_consent_at: '2026-10-01T08:00:00+00:00',
    publication_consent_version: 'v1',
    author_id: AUTHOR,
    reviewer_note: 'Antiga',
    is_published: false,
    published_at: null,
    expires_at: null,
  } as unknown as KnowledgeArticleListRow;

  test('publishes a story in review now, with every stored language and the new note', () => {
    const input = storyPublicationInput(reviewed, ' Gràcies ', NOW);
    expect(input).toMatchObject({
      storyStatus: 'published',
      isPublished: true,
      publishedAt: NOW.toISOString(),
      reviewerNote: 'Gràcies',
      authorId: AUTHOR,
      storyImageUrls: ['stories/a.webp'],
    });
    expect(Object.keys(input?.title ?? {}).sort()).toEqual(['ar', 'ca', 'en', 'es', 'fa', 'fr']);
    expect(Object.keys(input?.body ?? {}).sort()).toEqual(['ar', 'ca', 'en', 'es', 'fa', 'fr']);
    expect(knowledgeArticleInputSchema.safeParse(input).success).toBe(true);
  });

  test('a story missing a translation cannot publish from the detail', () => {
    const title = Object.fromEntries(
      Object.entries(reviewed.title).filter(([language]) => language !== 'fr'),
    );
    expect(storyPublicationInput({ ...reviewed, title }, '', NOW)).toBeNull();
    const body = Object.fromEntries(
      Object.entries(reviewed.body).filter(([language]) => language !== 'ar'),
    );
    expect(
      storyPublicationInput({ ...reviewed, body } as unknown as KnowledgeArticleListRow, '', NOW),
    ).toBeNull();
  });

  test('only a story in review publishes', () => {
    expect(storyPublicationInput({ ...reviewed, story_status: 'submitted' }, '', NOW)).toBeNull();
    expect(
      storyPublicationInput({ ...reviewed, content_type: 'article', story_status: null }, '', NOW),
    ).toBeNull();
  });
});
