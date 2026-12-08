import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render } from '@testing-library/react';
import { expect, test } from 'bun:test';
import React from 'react';
import { I18nextProvider } from 'react-i18next';
import { AuditChanges } from './audit-changes';

function withI18n(node: React.ReactNode, language: 'ca' | 'es' | 'en' = 'ca') {
  return <I18nextProvider i18n={createAdminI18n(language)}>{node}</I18nextProvider>;
}

const FIELD_ID = '10030000-0000-4000-8300-000000000001';

test('a test account change reads as a labelled line', () => {
  const view = render(
    withI18n(
      <AuditChanges changes={{ is_test_account: { old: true, new: false } }} fieldLabels={{}} />,
    ),
  );
  expect(view.container.textContent).toBe('Compte de prova:Sí → No');
});

test('a profile field reads by its label and a protected one hides its value', () => {
  const view = render(
    withI18n(
      <AuditChanges
        changes={{ [FIELD_ID]: { changed: true } }}
        fieldLabels={{ [FIELD_ID]: { ca: 'Document', en: 'Document' } }}
      />,
    ),
  );
  expect(view.container.textContent).toBe('Document:Canviat (dada protegida)');
});

test('empty changes render nothing', () => {
  const view = render(withI18n(<AuditChanges changes={{}} fieldLabels={{}} />));
  expect(view.container.textContent).toBe('');
});

test('keys no line shows open as full data on request', () => {
  const view = render(
    withI18n(<AuditChanges changes={{ screens: ['a', 'b'] }} fieldLabels={null} />, 'en'),
  );
  expect(view.container.textContent).toBe('Full data');
  fireEvent.click(view.getByRole('button', { name: 'Full data' }));
  expect(view.container.textContent).toContain('"screens"');
});
