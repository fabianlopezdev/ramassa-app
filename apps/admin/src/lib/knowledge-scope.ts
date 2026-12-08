/**
 * The three dashboard lists of knowledge articles (RAPP-999): Guies and
 * Documents in Ajuda, Històries in Comunitat. Each has its page, its title,
 * the words of the editor's back link and, where staff write them, its "new"
 * button. One editor serves all three.
 */
import type { KnowledgeStaffScope } from '@ramassa/shared/knowledge';

export const KNOWLEDGE_SCOPE_PATHS = {
  guides: '/content/knowledge',
  stories: '/content/stories',
  documents: '/content/documents',
} as const satisfies Record<KnowledgeStaffScope, string>;

/** The list's title: the name the player app gives the same segment. */
export const KNOWLEDGE_SCOPE_TITLE = {
  guides: 'playerServices:segmentGuides',
  stories: 'forum:segmentStories',
  documents: 'playerServices:segmentDocuments',
} as const satisfies Record<KnowledgeStaffScope, string>;

/** The editor's back link to the list it came from. */
export const KNOWLEDGE_SCOPE_BACK = {
  guides: 'knowledge:backToList',
  stories: 'knowledge:backToStories',
  documents: 'knowledge:backToDocuments',
} as const satisfies Record<KnowledgeStaffScope, string>;

/** The list's "new" button; stories have none, players send them. */
export const KNOWLEDGE_SCOPE_NEW = {
  guides: 'knowledge:newGuide',
  stories: null,
  documents: 'knowledge:newDocument',
} as const satisfies Record<KnowledgeStaffScope, string | null>;

export function knowledgeScopePath(scope: KnowledgeStaffScope): string {
  return KNOWLEDGE_SCOPE_PATHS[scope];
}
