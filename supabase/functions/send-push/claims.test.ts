import { describe, expect, test } from 'bun:test';
import {
  parseDeliveryClaims,
  prepareDeliveryBatch,
  unreadableDeliveryResults,
  type PushDeliveryClaim,
} from './claims';

const targetedSendId = '30000000-0000-4000-8000-000000000003';

const targetedCopy = {
  title: {
    ca: 'Prova demo: avís',
    es: 'Prueba demo: aviso',
    en: 'Demo test: notice',
    ar: 'اختبار تجريبي: إشعار',
    fa: 'آزمایش نمایشی: اطلاعیه',
  },
  body: {
    ca: 'Dimecres hi ha sortida.',
    es: 'El miércoles hay salida.',
    en: 'There is an outing on Wednesday.',
    ar: 'هناك نزهة يوم الأربعاء.',
    fa: 'چهارشنبه گردش داریم.',
  },
};

function claimRow(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    delivery_id: '10000000-0000-4000-8000-000000000001',
    publication_id: '20000000-0000-4000-8000-000000000002',
    push_token_id: '40000000-0000-4000-8000-000000000004',
    recipient_id: '50000000-0000-4000-8000-000000000005',
    token: 'ExponentPushToken[test-device]',
    language: 'es',
    content_type: 'targeted_notification',
    content_id: targetedSendId,
    title: targetedCopy.title,
    body: targetedCopy.body,
    expires_at: null,
    attempt_count: 1,
    ...overrides,
  };
}

describe('a notification sent from the dashboard page', () => {
  test('is a readable claim', () => {
    const parsed = parseDeliveryClaims([claimRow({})]);

    expect(parsed?.readable).toHaveLength(1);
    expect(parsed?.unreadableDeliveryIds).toEqual([]);
    expect(parsed?.unrecordableCount).toBe(0);
  });

  test('builds an Expo message in her language with the send as its content', () => {
    const parsed = parseDeliveryClaims([claimRow({})]);
    const batch = prepareDeliveryBatch(parsed?.readable ?? []);

    expect(batch.invalidResults).toEqual([]);
    expect(batch.messages).toEqual([
      {
        to: 'ExponentPushToken[test-device]',
        title: 'Prueba demo: aviso',
        body: 'El miércoles hay salida.',
        sound: 'default',
        channelId: 'default',
        collapseId: `targeted_notification:${targetedSendId}`,
        tag: `targeted_notification:${targetedSendId}`,
        data: { contentType: 'targeted_notification', contentId: targetedSendId },
      },
    ]);
  });

  test('falls back to Catalan when her language has no words', () => {
    const parsed = parseDeliveryClaims([claimRow({ language: 'fr' })]);
    const [message] = prepareDeliveryBatch(parsed?.readable ?? []).messages;

    expect(message?.title).toBe('Prova demo: avís');
    expect(message?.body).toBe('Dimecres hi ha sortida.');
  });

  test('without a title it is not readable', () => {
    const parsed = parseDeliveryClaims([claimRow({ title: null })]);

    expect(parsed?.readable).toEqual([]);
    expect(parsed?.unreadableDeliveryIds).toEqual(['10000000-0000-4000-8000-000000000001']);
  });
});

describe('a batch with one row the function cannot read', () => {
  const announcementRow = claimRow({
    delivery_id: '10000000-0000-4000-8000-000000000011',
    content_type: 'announcement',
    content_id: '60000000-0000-4000-8000-000000000006',
    language: 'ca',
  });
  const messageRow = claimRow({
    delivery_id: '10000000-0000-4000-8000-000000000012',
    content_type: 'message',
    content_id: '70000000-0000-4000-8000-000000000007',
    title: null,
    body: null,
  });
  const unknownTypeRow = claimRow({
    delivery_id: '10000000-0000-4000-8000-000000000013',
    content_type: 'a_type_this_function_does_not_know',
  });

  test('keeps the other rows and fails only that one', () => {
    const parsed = parseDeliveryClaims([announcementRow, unknownTypeRow, messageRow]);

    expect(parsed?.readable.map((claim) => claim.delivery_id)).toEqual([
      '10000000-0000-4000-8000-000000000011',
      '10000000-0000-4000-8000-000000000012',
    ]);
    expect(parsed?.unreadableDeliveryIds).toEqual(['10000000-0000-4000-8000-000000000013']);
    expect(unreadableDeliveryResults(parsed?.unreadableDeliveryIds ?? [])).toEqual([
      {
        delivery_id: '10000000-0000-4000-8000-000000000013',
        state: 'failed',
        error_code: 'PUSH-3',
      },
    ]);

    const batch = prepareDeliveryBatch(parsed?.readable ?? []);
    expect(batch.messages.map((message) => message.data.contentType)).toEqual([
      'announcement',
      'message',
    ]);
    expect(batch.invalidResults).toEqual([]);
  });

  test('a row without a usable delivery id is counted and never throws', () => {
    const parsed = parseDeliveryClaims([
      announcementRow,
      null,
      claimRow({ delivery_id: 'not-a-uuid', content_type: 'unknown' }),
    ]);

    expect(parsed?.readable).toHaveLength(1);
    expect(parsed?.unreadableDeliveryIds).toEqual([]);
    expect(parsed?.unrecordableCount).toBe(2);
  });

  test('a fixed-copy row that carries words is not readable', () => {
    const parsed = parseDeliveryClaims([claimRow({ content_type: 'forum_flag', body: null })]);

    expect(parsed?.readable).toEqual([]);
    expect(parsed?.unreadableDeliveryIds).toHaveLength(1);
  });

  test('a claim whose words cannot be resolved fails alone with PUSH-3', () => {
    const emptyTitle = { ca: ' ', es: '', en: '', ar: '', fa: '' };
    const claims = [
      claimRow({ delivery_id: '10000000-0000-4000-8000-000000000021', title: emptyTitle }),
      claimRow({ delivery_id: '10000000-0000-4000-8000-000000000022' }),
    ] as unknown as PushDeliveryClaim[];
    const batch = prepareDeliveryBatch(claims);

    expect(batch.sendableClaims.map((claim) => claim.delivery_id)).toEqual([
      '10000000-0000-4000-8000-000000000022',
    ]);
    expect(batch.invalidResults).toEqual([
      {
        delivery_id: '10000000-0000-4000-8000-000000000021',
        state: 'failed',
        error_code: 'PUSH-3',
      },
    ]);
  });

  test('an answer that is not a list is refused as a whole', () => {
    expect(parseDeliveryClaims({ rows: [] })).toBeNull();
  });
});

describe('a help item published with the choice to notify (RAPP-1077)', () => {
  test('is a readable claim with its title and no body', () => {
    const parsed = parseDeliveryClaims([
      claimRow({
        content_type: 'knowledge_article',
        content_id: '5eed0000-0000-4000-8005-000000000001',
        title: { ca: 'Guia de la jugadora', es: 'Guía de la jugadora' },
        body: null,
      }),
    ]);
    const [message] = prepareDeliveryBatch(parsed?.readable ?? []).messages;

    expect(parsed?.unreadableDeliveryIds).toEqual([]);
    expect(message?.title).toBe('Guía de la jugadora');
    expect(message?.body).toBe('Toca para abrirlo.');
    expect(message?.data).toEqual({
      contentType: 'knowledge_article',
      contentId: '5eed0000-0000-4000-8005-000000000001',
    });
  });
});
