import { expect, test } from 'bun:test';
import {
  KNOWLEDGE_STAFF_SCOPES,
  knowledgeScopeOf,
  type KnowledgeArticleListRow,
} from '@ramassa/shared/knowledge';
import {
  KNOWLEDGE_SCOPE_BACK,
  KNOWLEDGE_SCOPE_PATHS,
  KNOWLEDGE_SCOPE_TITLE,
  knowledgeScopePath,
} from './knowledge-scope';

function article(
  contentType: KnowledgeArticleListRow['content_type'],
  isBaseDocuments: boolean,
): Pick<KnowledgeArticleListRow, 'content_type' | 'category'> {
  return {
    content_type: contentType,
    category: { is_base_documents: isBaseDocuments } as KnowledgeArticleListRow['category'],
  };
}

test('each article belongs to the list of its own kind (RAPP-999)', () => {
  expect(knowledgeScopeOf(article('participant_story', true))).toBe('stories');
  expect(knowledgeScopeOf(article('participant_story', false))).toBe('stories');
  expect(knowledgeScopeOf(article('article', true))).toBe('documents');
  expect(knowledgeScopeOf(article('article', false))).toBe('guides');
});

test('each list has its own page, title and back link (RAPP-999)', () => {
  expect(knowledgeScopePath('guides')).toBe('/content/knowledge');
  expect(knowledgeScopePath('stories')).toBe('/content/stories');
  expect(knowledgeScopePath('documents')).toBe('/content/documents');
  for (const scope of KNOWLEDGE_STAFF_SCOPES) {
    expect(KNOWLEDGE_SCOPE_PATHS[scope].startsWith('/content/')).toBe(true);
    expect(KNOWLEDGE_SCOPE_TITLE[scope].length).toBeGreaterThan(0);
    expect(KNOWLEDGE_SCOPE_BACK[scope].startsWith('knowledge:')).toBe(true);
  }
});
