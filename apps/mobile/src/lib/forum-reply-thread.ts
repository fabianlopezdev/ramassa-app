import type { ForumReplyRow } from '@ramassa/shared/forum';
import type { ForumReplyThreadEntry } from '@ramassa/shared/forum-thread';

export { buildReplyThread, type ForumReplyThreadEntry } from '@ramassa/shared/forum-thread';

/**
 * How the line of a message above passes beside a row (RAPP-884):
 * - `branch`: the line of the message it answers runs on down, and a rounded
 *   branch leaves it for this row's avatar (an answer with more after it);
 * - `corner`: that line ends here, turning with a rounded corner into this
 *   row's avatar (the last answer);
 * - `through`: the line of a message further up passes straight beside it;
 * - `none`: nothing passes beside it.
 */
export type ForumThreadRail = 'branch' | 'corner' | 'through' | 'none';

/** One answer as one row of the post screen's list (RAPP-884). */
export interface ForumThreadRow {
  readonly reply: ForumReplyRow;
  readonly level: 1 | 2;
  /** The lines of the messages above it that pass beside it, the post's first. */
  readonly rails: readonly ForumThreadRail[];
  /** Whether a line runs down from under its own avatar to its answers. */
  readonly hasAnswersBelow: boolean;
  /** For an answer to an answer, the name of the person it answers. */
  readonly answersTo: string | null;
}

/**
 * The thread as rows, one per message, so the list recycles small rows and can
 * scroll to any one answer. Each row carries the pieces of the lines above it,
 * so the lines join from row to row into one continuous line.
 */
export function threadRows(thread: readonly ForumReplyThreadEntry[]): readonly ForumThreadRow[] {
  return thread.flatMap(({ reply, children }, index) => {
    const isLastAnswer = index === thread.length - 1;
    const answerRow: ForumThreadRow = {
      reply,
      level: 1,
      rails: [isLastAnswer ? 'corner' : 'branch'],
      hasAnswersBelow: children.length > 0,
      answersTo: null,
    };
    const childRows = children.map((child, childIndex): ForumThreadRow => ({
      reply: child,
      level: 2,
      rails: [
        isLastAnswer ? 'none' : 'through',
        childIndex === children.length - 1 ? 'corner' : 'branch',
      ],
      hasAnswersBelow: false,
      answersTo: reply.author_first_name,
    }));
    return [answerRow, ...childRows];
  });
}
