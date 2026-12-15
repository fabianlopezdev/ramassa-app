/**
 * The document editor in Ajuda: one file per language (RAPP-1076) and the
 * choice to notify the players on publishing (RAPP-1077). Run isolated from
 * `knowledge-editor.test.tsx`, because it mocks modules.
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import * as auth from '@ramassa/shared/auth';
import type {
  KnowledgeArticleListRow,
  KnowledgeCategoryRow,
  KnowledgeFile,
} from '@ramassa/shared/knowledge';
import { buildKnowledgeArticle, buildKnowledgeCategory } from '@ramassa/shared/testing';

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
  },
  adminClientEnv: {},
}));
mock.module('@ramassa/shared/auth', () => ({ ...auth, useAuth: () => ({ session: null }) }));

const { KnowledgeEditor } = await import('./knowledge-editor');

const category = buildKnowledgeCategory({
  is_base_documents: true,
}) as unknown as KnowledgeCategoryRow;

const file = (name: string): KnowledgeFile => ({
  objectKey:
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
  name,
  contentType: 'application/pdf',
  size: 240_000,
});

function storedDocument(overrides: Partial<KnowledgeArticleListRow> = {}): KnowledgeArticleListRow {
  return {
    ...buildKnowledgeArticle({ category_id: category.id }),
    category,
    body: {},
    files: { ca: file('Normes.pdf'), fr: file('Règles.pdf') },
    is_published: true,
    published_at: '2026-12-01T10:00:00.000Z',
    ...overrides,
  } as unknown as KnowledgeArticleListRow;
}

function withI18n(node: ReactNode) {
  return render(<I18nextProvider i18n={createAdminI18n('en')}>{node}</I18nextProvider>);
}

test('a stored document shows its file in each language it has (RAPP-1076)', () => {
  const view = withI18n(
    <KnowledgeEditor
      article={storedDocument()}
      categories={[category]}
      onSaved={() => undefined}
    />,
  );
  expect(view.getByTestId('knowledge-file-name-ca').textContent).toContain('Normes.pdf');
  expect(view.getByTestId('knowledge-file-name-fr').textContent).toContain('Règles.pdf');
  expect(view.queryByTestId('knowledge-file-name-es')).toBeNull();
  fireEvent.click(view.getByTestId('knowledge-file-remove-fr'));
  expect(view.queryByTestId('knowledge-file-name-fr')).toBeNull();
  expect(view.getByTestId('knowledge-file-name-ca')).not.toBeNull();
});

test('notifying the players is a choice on publishing, off by default (RAPP-1077)', () => {
  const view = withI18n(
    <KnowledgeEditor
      article={storedDocument()}
      categories={[category]}
      onSaved={() => undefined}
    />,
  );
  const notify = view.getByTestId('knowledge-notify-players');
  expect(notify.getAttribute('data-state')).toBe('unchecked');
  expect(view.getByText('Notify the players')).not.toBeNull();
  fireEvent.click(notify);
  expect(notify.getAttribute('data-state')).toBe('checked');
});

test('a draft offers no notification (RAPP-1077)', () => {
  const view = withI18n(
    <KnowledgeEditor
      article={storedDocument({ is_published: false, published_at: null })}
      categories={[category]}
      onSaved={() => undefined}
    />,
  );
  expect(view.queryByTestId('knowledge-notify-players')).toBeNull();
});
