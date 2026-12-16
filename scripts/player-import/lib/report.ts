/**
 * What the loader prints and writes (RAPP-1068). Row numbers, counts, column
 * names and question names only: never a name, an address or an answer, so
 * the output can be pasted into an issue or a chat.
 */

import { textIn, type ProfileLayout } from '@ramassa/shared/intake-builder';
import type { EmailSelection } from './emails';
import type { LoadResult } from './load';
import type { MappingProblem, ResolvedColumn, SkippedColumn } from './mapping';
import type { ImportPlan, RowRefusal } from './plan';

const REFUSAL_TEXT: Readonly<Record<RowRefusal, string>> = {
  'cells-past-last-column':
    'cells filled past the last named column (a separator inside an unquoted cell?)',
  'bad-email': 'no valid email address',
  'missing-name': 'first name or last name missing',
  'duplicate-in-file': 'the same address is on more than one row',
  'unknown-language': 'a language the mapping does not name (add it under "values")',
  'outside-choices': "a value outside the question's choices",
  'invalid-value': 'a value the question does not accept',
  'follow-up-without-its-answer': 'a follow-up answer without the answer that opens it',
};

/** "2-5, 9, 11-12": row numbers as short ranges. */
export function rowRanges(rowNumbers: readonly number[]): string {
  const sorted = [...new Set(rowNumbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start: number | undefined;
  let previous: number | undefined;
  for (const row of sorted) {
    if (start !== undefined && previous !== undefined && row === previous + 1) {
      previous = row;
      continue;
    }
    if (start !== undefined && previous !== undefined) {
      parts.push(start === previous ? `${start}` : `${start}-${previous}`);
    }
    start = row;
    previous = row;
  }
  if (start !== undefined && previous !== undefined) {
    parts.push(start === previous ? `${start}` : `${start}-${previous}`);
  }
  return parts.join(', ');
}

function columnTarget(column: ResolvedColumn, isSeasonal: (fieldId: string) => boolean): string {
  if (column.kind === 'language') {
    return column.emptyLanguage === null
      ? column.target
      : `${column.target} (empty cell: ${column.emptyLanguage})`;
  }
  if (column.kind !== 'field') return column.target;
  const { field } = column;
  const name = field.systemKey ?? field.id;
  const label = textIn(field.label, 'ca');
  const storage = field.storedEncrypted === true ? ', stored encrypted' : '';
  const season = isSeasonal(field.id) ? ', this season' : '';
  return `question ${name} "${label}" (${field.type}, ${field.privacy}${storage}${season})`;
}

/** Whether a field is answered per season (placed on the season form). */
export function seasonalFieldIds(layout: ProfileLayout): ReadonlySet<string> {
  return new Set(
    layout.placements.filter((placement) => placement.surface === 'season').map((p) => p.fieldId),
  );
}

export function mappingLines(
  columns: readonly ResolvedColumn[],
  ignored: readonly string[],
  layout: ProfileLayout,
): string[] {
  const seasonal = seasonalFieldIds(layout);
  return [
    'Columns:',
    ...columns
      // A language column the file lacks is told by `skippedColumnLines`.
      .filter((column) => !(column.kind === 'language' && column.absent))
      .map((column) => `  "${column.header}" -> ${columnTarget(column, (id) => seasonal.has(id))}`),
    ...ignored.map((header) => `  "${header}" -> not loaded`),
  ];
}

/** One line per mapped column the file does not have: left out of this load. */
export function skippedColumnLines(skipped: readonly SkippedColumn[]): string[] {
  return skipped.map(({ header, everyRowGets }) =>
    everyRowGets === undefined
      ? `  column "${header}" is not in this file, not prefilled`
      : `  column "${header}" is not in this file, every row gets language "${everyRowGets}"`,
  );
}

/** What `--emails` kept: counts, and the listed addresses the file lacks, masked. */
export function emailSelectionLines(selection: EmailSelection, rowsInFile: number): string[] {
  const lines = [
    `Only the listed addresses: ${selection.rows.length} of ${rowsInFile} rows match the ${selection.listed} addresses given`,
  ];
  if (selection.notInFileMasked.length > 0) {
    lines.push(
      `  ${selection.notInFileMasked.length} not in the file: ${selection.notInFileMasked.join(', ')}`,
    );
  }
  return lines;
}

export function problemLines(problems: readonly MappingProblem[]): string[] {
  if (problems.length === 0) return [];
  return [
    `Problems that stop the load (${problems.length}):`,
    ...problems.map((problem) => `  ${problem.code}: "${problem.subject}": ${problem.detail}`),
  ];
}

export function planLines(plan: ImportPlan): string[] {
  const lines = [
    `Rows with data: ${plan.rowCount}`,
    `Would invite: ${plan.invites.length}${plan.invites.length > 0 ? ` (rows ${rowRanges(plan.invites.map((each) => each.rowNumber))})` : ''}`,
    `Answers filled in: ${plan.invites.reduce((sum, each) => sum + each.answerCount, 0)}`,
    ...alreadyLoadedLines(plan),
    `Would refuse: ${plan.refused.length}`,
  ];
  const groups = new Map<string, number[]>();
  for (const refusal of plan.refused) {
    const key =
      refusal.column === undefined
        ? REFUSAL_TEXT[refusal.reason]
        : `${REFUSAL_TEXT[refusal.reason]} in "${refusal.column}"`;
    groups.set(key, [...(groups.get(key) ?? []), refusal.rowNumber]);
  }
  for (const [reason, rows] of groups) {
    lines.push(`  ${rows.length} x ${reason}: rows ${rowRanges(rows)}`);
  }
  return lines;
}

/** The rows already in the organization, apart from the refusals. */
function alreadyLoadedLines(plan: ImportPlan): string[] {
  const invited = plan.alreadyLoaded.filter((row) => row.reason === 'already-invited');
  const joined = plan.alreadyLoaded.filter((row) => row.reason === 'already-joined');
  const part = (label: string, rows: readonly { rowNumber: number }[]) =>
    rows.length === 0
      ? []
      : [`  ${rows.length} x ${label}: rows ${rowRanges(rows.map((row) => row.rowNumber))}`];
  return [
    `Already loaded, skipped: ${plan.alreadyLoaded.length}`,
    ...part('invited earlier (her invitation is open)', invited),
    ...part('joined already (her invitation was accepted)', joined),
  ];
}

/** The hourly ceiling of `create_participant_invite` per team member. */
export const INVITES_PER_HOUR = 30;

export function rateLimitLines(inviteCount: number): string[] {
  if (inviteCount <= INVITES_PER_HOUR) return [];
  return [
    `Note: the database allows ${INVITES_PER_HOUR} invitations per team member per hour.`,
    '  The real run stops cleanly when the ceiling is reached; run it again an hour later and it continues.',
  ];
}

/** The result file: counts and the row it stopped at, nothing about any person. */
export interface ResultSummary {
  readonly mode: 'apply';
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly rowsWithData: number;
  readonly created: number;
  /** Rows already in the organization, all kinds together: the three counts below. */
  readonly alreadyLoadedSkipped: number;
  readonly skippedAlreadyInvited: number;
  readonly skippedAlreadyAccount: number;
  readonly refusedByChecks: number;
  readonly notTried: number;
  readonly stoppedAtRow: number | null;
  readonly stopReason: 'rate-limited' | 'failed' | null;
}

export function resultSummary(
  plan: ImportPlan,
  result: LoadResult,
  startedAt: Date,
  finishedAt: Date,
): ResultSummary {
  const invited = plan.alreadyLoaded.filter((row) => row.reason === 'already-invited').length;
  const joined = plan.alreadyLoaded.filter((row) => row.reason === 'already-joined').length;
  return {
    mode: 'apply',
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    rowsWithData: plan.rowCount,
    created: result.created.length,
    alreadyLoadedSkipped: invited + joined + result.alreadyAccount.length,
    skippedAlreadyInvited: invited,
    // Joined already, or an account the database found during the run (23505).
    skippedAlreadyAccount: joined + result.alreadyAccount.length,
    refusedByChecks: plan.refused.length,
    notTried: result.notTried.length,
    stoppedAtRow: result.stopped?.rowNumber ?? null,
    stopReason: result.stopped?.reason ?? null,
  };
}

export function resultLines(summary: ResultSummary, result: LoadResult): string[] {
  const lines = [
    `Invited now: ${summary.created}${result.created.length > 0 ? ` (rows ${rowRanges(result.created)})` : ''}`,
    `Already loaded, skipped: ${summary.alreadyLoadedSkipped}`,
    `  invited earlier: ${summary.skippedAlreadyInvited}`,
    `  already an account: ${summary.skippedAlreadyAccount}${result.alreadyAccount.length > 0 ? ` (found by the database now: rows ${rowRanges(result.alreadyAccount)})` : ''}`,
    `Refused by the checks: ${summary.refusedByChecks}`,
  ];
  if (result.stopped?.reason === 'rate-limited') {
    lines.push(
      `Stopped at row ${result.stopped.rowNumber}: the hourly ceiling of invitations was reached.`,
      `  ${summary.notTried} rows not tried yet. Run the same command again in an hour.`,
    );
  } else if (result.stopped !== null) {
    lines.push(
      `Stopped at row ${result.stopped.rowNumber} on an unexpected error (${result.stopped.code ?? ''}): ${result.stopped.message ?? ''}`,
      result.stopped.code === 'network'
        ? `  The answer was lost on the way, so that row may exist: run the dry run to see. ${summary.notTried} rows not tried.`
        : `  That row was not created. ${summary.notTried} rows not tried. Fix the cause, then run again: rows already invited are skipped.`,
    );
  }
  return lines;
}
