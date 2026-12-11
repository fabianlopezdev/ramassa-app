import { describe, expect, test } from 'bun:test';
import { buildParticipant, buildParticipants } from '../testing';
import { redactBreadcrumb, REDACTED, REDACTED_ID, redactPii } from './redact';

const uuidFixtures = [
  '9c8d1e20-1234-4567-8901-234567890123',
  '00000000-0000-0000-0000-000000000000',
  'f47ac10b-58cc-4372-a567-0e02b2c3d479',
] as const;

describe('redactPii — key-based redaction', () => {
  test('scrubs her names and her answers, nested in a log payload', () => {
    // The factory row is the same shape the app actually logs (RAPP-18), so this
    // asserts against the real column names rather than a hand-picked subset.
    const participant = buildParticipant();
    const fixture = {
      userId: participant.id,
      profile: participant,
      // Her answers travel by field id (ADR-031), so no key names the answer.
      answers: { '5eed0000-0000-4000-8045-000000000001': 'Síria' },
      attendees: buildParticipants(2).map((attendee) => ({
        name: `${attendee.first_name} ${attendee.last_name}`,
        present: true,
      })),
    };

    const redacted = redactPii(fixture) as typeof fixture;

    expect(redacted.profile.first_name).toBe(REDACTED);
    expect(redacted.profile.last_name).toBe(REDACTED);
    expect(redacted.answers as unknown).toBe(REDACTED);
    expect(redacted.attendees[0]?.name).toBe(REDACTED);
    expect(redacted.attendees[1]?.name).toBe(REDACTED);

    // Opaque IDs and technical facts survive.
    expect(redacted.userId).toBe(participant.id);
    expect(redacted.profile.org_id).toBe(participant.org_id);
    expect(redacted.profile.role).toBe('player');
    expect(redacted.profile.preferred_language).toBe(participant.preferred_language);
    expect(redacted.attendees[0]?.present).toBe(true);
  });

  test('matches PII keys case-insensitively across naming styles', () => {
    const redacted = redactPii({
      firstName: 'a',
      last_name: 'b',
      phoneNumber: 'c',
      Email: 'd',
      ADDRESS: 'e',
      documentNumber: 'f',
      dateOfBirth: 'g',
    }) as Record<string, unknown>;

    for (const value of Object.values(redacted)) {
      expect(value).toBe(REDACTED);
    }
  });

  test('does not touch the original object (pure)', () => {
    const original = { name: 'Amina' };
    redactPii(original);
    expect(original.name).toBe('Amina');
  });
});

describe('redactPii — pattern-based redaction inside string values', () => {
  test('scrubs emails, phone numbers, and DNI/NIE embedded in free text under safe keys', () => {
    const redacted = redactPii({
      note: 'Contact amina@example.org or +34612345678, document X1234567L, DNI 12345678Z',
    }) as { note: string };

    expect(redacted.note).not.toContain('amina@example.org');
    expect(redacted.note).not.toContain('612345678');
    expect(redacted.note).not.toContain('X1234567L');
    expect(redacted.note).not.toContain('12345678Z');
  });

  test('leaves ordinary technical strings alone', () => {
    const redacted = redactPii({
      route: '/events/42/attendance',
      status: 'HTTP 503 from supabase',
    }) as Record<string, string>;

    expect(redacted.route).toBe('/events/42/attendance');
    expect(redacted.status).toBe('HTTP 503 from supabase');
  });
});

describe('redactPii — resilience', () => {
  test('survives circular references without throwing', () => {
    const node: Record<string, unknown> = { userId: 'user-1' };
    node.self = node;
    expect(() => redactPii(node)).not.toThrow();
  });

  test('passes primitives through', () => {
    expect(redactPii('plain')).toBe('plain');
    expect(redactPii(7)).toBe(7);
    expect(redactPii(null)).toBe(null);
  });
});

/**
 * Credentials. A password or code is a secret wherever it appears; the one way
 * it could reach a log is a failure carrying it into an error context, so the
 * key is redacted like any other secret.
 */
test('a password never survives redaction', () => {
  const redacted = redactPii({
    profileId: '5eed0000-0000-4000-8000-000000000030',
    email: 'blanca.ribes@example.test',
    password: 'xkm4-9rtp-w2n7',
  }) as Record<string, unknown>;

  expect(redacted.password).toBe(REDACTED);
  expect(redacted.email).toBe(REDACTED);
  // Opaque IDs are the one thing that may be logged, and must be: without them
  // an incident cannot be traced to a record at all.
  expect(redacted.profileId).toBe('5eed0000-0000-4000-8000-000000000030');
});

test('the other credential-shaped keys go too', () => {
  const redacted = redactPii({
    accessCode: 'abcd-efgh-jkmp',
    token: 'eyJhbGciOi',
    refreshToken: 'r-123',
    apiKey: 'sk-live-abc',
  }) as Record<string, unknown>;

  expect(Object.values(redacted)).toEqual([REDACTED, REDACTED, REDACTED, REDACTED]);
});

test('mentoring topics and notes never survive redaction', () => {
  const redacted = redactPii({
    requestId: '5eed0000-0000-4000-8000-000000000099',
    topic: 'gender_violence',
    mentoringTopic: 'asylum_rights',
    topicDetail: 'Sensitive request detail',
    staffNotes: 'Sensitive preparation note',
  }) as Record<string, unknown>;

  expect(redacted).toEqual({
    requestId: '5eed0000-0000-4000-8000-000000000099',
    topic: REDACTED,
    mentoringTopic: REDACTED,
    topicDetail: REDACTED,
    staffNotes: REDACTED,
  });
});

/**
 * The promise in this module's docstring: opaque IDs are loggable, and must be,
 * or an incident cannot be traced to a record. The seeded identifiers are the
 * hard case because they are almost all digits, which is indistinguishable from
 * a phone number to a pattern that only counts them.
 */
test('digit-heavy, all-zero, and letter-heavy UUID values survive intact', () => {
  for (const uuid of uuidFixtures) {
    expect(redactPii({ id: uuid })).toEqual({ id: uuid });
  }
});

test('UUIDs survive inside text while a phone number beside them is redacted', () => {
  for (const uuid of uuidFixtures) {
    const redacted = redactPii({
      note: `called ${uuid} on +34 612 345 678`,
    }) as { note: string };

    expect(redacted.note).toBe(`called ${uuid} on ${REDACTED}`);
  }
});

describe('redactBreadcrumb', () => {
  const playerId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

  test('drops the query string of a request address and replaces IDs in its path', () => {
    const breadcrumb = {
      category: 'xhr',
      type: 'http',
      data: {
        method: 'GET',
        status_code: 200,
        url: `https://project.supabase.co/rest/v1/profiles/${playerId}?select=*&email=eq.someone%40example.com#top`,
      },
    };

    const redacted = redactBreadcrumb(breadcrumb);

    expect(redacted.data.url).toBe(`https://project.supabase.co/rest/v1/profiles/${REDACTED_ID}`);
    expect(redacted.data.method).toBe('GET');
    expect(redacted.data.status_code).toBe(200);
    expect(redacted.category).toBe('xhr');
  });

  test('scrubs IDs, emails and query strings out of the message', () => {
    const redacted = redactBreadcrumb({
      message: `GET /rest/v1/answers?player_id=eq.${playerId} failed for someone@example.com, player ${playerId}`,
    });

    expect(redacted.message).toBe(
      `GET /rest/v1/answers failed for ${REDACTED}, player ${REDACTED_ID}`,
    );
  });

  test('keeps ordinary sentences with a question mark or a hash intact', () => {
    const redacted = redactBreadcrumb({ message: 'Retry upload? attempt #2' });

    expect(redacted.message).toBe('Retry upload? attempt #2');
  });

  test('redacts nested navigation params, PII keys and percent-encoded emails', () => {
    const redacted = redactBreadcrumb({
      category: 'navigation',
      data: {
        to: `/players/${playerId}/documents`,
        params: { participantId: playerId, name: 'Amina', note: 'mail someone%40example.com' },
      },
    });

    expect(redacted.data).toEqual({
      to: `/players/${REDACTED_ID}/documents`,
      params: { participantId: REDACTED_ID, name: REDACTED, note: `mail ${REDACTED}` },
    });
  });

  test('returns a copy and leaves the input untouched', () => {
    const breadcrumb = { message: `player ${playerId}`, data: { url: '/x?y=1' } };

    redactBreadcrumb(breadcrumb);

    expect(breadcrumb).toEqual({ message: `player ${playerId}`, data: { url: '/x?y=1' } });
  });

  test('leaves the log redactor unchanged: log entries still keep opaque IDs', () => {
    expect(redactPii(`player ${playerId}`)).toBe(`player ${playerId}`);
  });
});
