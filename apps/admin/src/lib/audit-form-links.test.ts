import { describe, expect, test } from 'bun:test';
import { auditFormLink } from './audit-form-links';

const ID = '93900000-0000-4000-8000-000000000101';

describe('auditFormLink (RAPP-1003)', () => {
  test('the suggestions, mentoring and incident forms open their own boards', () => {
    expect(auditFormLink({ id: ID, kind: 'other', systemKey: 'feedback' })).toEqual({
      to: '/forms/feedback',
    });
    expect(auditFormLink({ id: ID, kind: 'other', systemKey: 'mentoring' })).toEqual({
      to: '/forms/mentoring',
    });
    expect(auditFormLink({ id: ID, kind: 'other', systemKey: 'incident' })).toEqual({
      to: '/forms/incidents',
    });
  });

  test('a form the team made, a survey and a legal form open on the form page', () => {
    for (const form of [
      { id: ID, kind: 'other', systemKey: null },
      { id: ID, kind: 'survey', systemKey: null },
      { id: ID, kind: 'legal', systemKey: 'app_terms' },
      { id: ID, kind: 'legal', systemKey: 'season_authorization' },
    ])
      expect(auditFormLink(form)).toEqual({ to: '/forms/custom/$formId', params: { formId: ID } });
  });

  test('a form that is gone, of an unknown kind or for the entities opens nowhere', () => {
    expect(auditFormLink(undefined)).toBeNull();
    expect(auditFormLink({ id: ID, kind: 'quiz', systemKey: null })).toBeNull();
    expect(auditFormLink({ id: ID, kind: 'other', systemKey: 'entity_referral' })).toBeNull();
  });
});
