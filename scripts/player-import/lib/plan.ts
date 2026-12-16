/**
 * What the loader will do with each row (RAPP-1068), decided before anything
 * is written: the invitation it creates, or why it refuses the row. The dry
 * run prints this plan; the real run creates exactly its invitations.
 *
 * Each invitation is the dashboard's own (`new-participant.tsx`): her address,
 * her names and her entity as the "Convida una participant" form sends them,
 * her entity also as her answer to the entity question, no question choices
 * (the preset "Només el que falta" leaves every question on Auto, so she is
 * asked only what has no answer), and what the team already knows of her as
 * answers by field, saved by the database with the invitation.
 */

import { isSupportedLanguage } from '@ramassa/shared/i18n/languages';
import type { CustomAnswerValue, SystemFieldIndex } from '@ramassa/shared/intake-builder';
import { appFormField } from '@ramassa/shared/intake-builder';
import {
  buildCreateParticipantInvitePayload,
  createParticipantInviteSchema,
} from '@ramassa/shared/schemas';
import { cellAnswer, seasonNumber, textOf, type CellRefusal } from './cell-values';
import { normalizedEmail, withoutInvisibleCharacters } from './emails';
import type { ResolvedColumn } from './mapping';
import type { Cell, SheetRow } from './read-sheet';

export type RowRefusal =
  | 'cells-past-last-column'
  | 'bad-email'
  | 'missing-name'
  | 'duplicate-in-file'
  | 'unknown-language'
  | CellRefusal
  | 'follow-up-without-its-answer';

/** The payload `create_participant_invite` takes, as the dashboard builds it plus her answers. */
export interface InvitePayload {
  readonly email: string;
  readonly first_name: string;
  readonly last_name: string;
  readonly reference_entity: string | null;
  readonly referral_id: null;
  readonly is_test_account: false;
  readonly season_number?: string;
  /** Her app language, which her download email follows too. Absent: the organization's default. */
  readonly preferred_language?: string;
  readonly answers: Readonly<Record<string, CustomAnswerValue>>;
}

export interface PlannedInvite {
  readonly rowNumber: number;
  readonly payload: InvitePayload;
  /** How many of her answers it fills, for the counts only. */
  readonly answerCount: number;
}

export interface RefusedRow {
  readonly rowNumber: number;
  readonly reason: RowRefusal;
  /** The column at fault, for a value refusal; a column name, never its value. */
  readonly column?: string;
}

/**
 * A row whose address the organization already has: an open invitation, or
 * one she accepted. Skipped without a call, so a rerun of a file that mixes
 * players already loaded with new ones creates only the new ones.
 */
export interface AlreadyLoadedRow {
  readonly rowNumber: number;
  readonly reason: 'already-invited' | 'already-joined';
}

export interface ImportPlan {
  readonly rowCount: number;
  readonly invites: readonly PlannedInvite[];
  /** Already in the organization: skipped, kept apart from the refusals. */
  readonly alreadyLoaded: readonly AlreadyLoadedRow[];
  readonly refused: readonly RefusedRow[];
}

/** The invitations already in the database, by lowercased address. */
export interface ExistingInvites {
  readonly open: ReadonlySet<string>;
  readonly accepted: ReadonlySet<string>;
}

type RowResult =
  | { readonly ok: true; readonly invite: PlannedInvite }
  | { readonly ok: false; readonly refusal: RefusedRow };

function cellOf(row: SheetRow, header: string) {
  return row.cells.get(header) ?? null;
}

type LanguageColumn = Extract<ResolvedColumn, { kind: 'language' }>;

/**
 * Her language as the file says it: the mapping's word for it, or a code the
 * app has. An empty cell (or no column) gets the mapping's `empty`. Anything
 * else is refused: the loader never guesses a language.
 */
export function languageOf(
  cell: Cell,
  column: LanguageColumn,
): { readonly ok: true; readonly code: string | null } | { readonly ok: false } {
  const text = withoutInvisibleCharacters(textOf(cell)).trim().toLocaleLowerCase('ca');
  if (text === '') return { ok: true, code: column.emptyLanguage };
  const code = column.values.get(text) ?? text;
  return isSupportedLanguage(code) ? { ok: true, code } : { ok: false };
}

function planRow(
  row: SheetRow,
  columns: readonly ResolvedColumn[],
  systemFields: SystemFieldIndex,
): RowResult {
  const refuse = (reason: RowRefusal, column?: string): RowResult => ({
    ok: false,
    refusal:
      column === undefined
        ? { rowNumber: row.rowNumber, reason }
        : { rowNumber: row.rowNumber, reason, column },
  });
  if (row.hasCellsPastLastColumn) return refuse('cells-past-last-column');
  const identity = (target: 'email' | 'first_name' | 'last_name') => {
    const column = columns.find((each) => each.kind === 'identity' && each.target === target);
    return column === undefined ? '' : textOf(cellOf(row, column.header));
  };
  // Her address without the invisible characters a copied cell can carry.
  const email = normalizedEmail(identity('email'));
  const invitation = (target: 'reference_entity' | 'season_number') =>
    columns.find((each) => each.kind === 'invitation' && each.target === target);

  // The form's own check: the address as login normalizes it, both names.
  const details = createParticipantInviteSchema.safeParse({
    email,
    firstName: identity('first_name'),
    lastName: identity('last_name'),
    referenceEntity: (() => {
      const column = invitation('reference_entity');
      return column === undefined ? undefined : textOf(cellOf(row, column.header));
    })(),
    isTestAccount: false,
  });
  if (!details.success) {
    const emailFailed = details.error.issues.some((issue) => issue.path[0] === 'email');
    return refuse(emailFailed ? 'bad-email' : 'missing-name');
  }

  const answers: Record<string, CustomAnswerValue> = {};
  for (const column of columns) {
    if (column.kind !== 'field') continue;
    const answer = cellAnswer(cellOf(row, column.header), column);
    if (!answer.ok) return refuse(answer.reason, column.header);
    if (answer.value !== null) answers[column.field.id] = answer.value;
  }
  // A follow-up question is saved only with the answer that opens it, or the
  // database clears it again (`private.clear_hidden_answers`).
  for (const column of columns) {
    if (column.kind !== 'field' || answers[column.field.id] === undefined) continue;
    const opening = column.field.showWhen;
    if (opening === undefined) continue;
    const given = answers[opening.fieldId];
    const opens = Array.isArray(given)
      ? given.includes(opening.optionId)
      : given === opening.optionId;
    if (!opens) return refuse('follow-up-without-its-answer', column.header);
  }

  let language: string | null = null;
  const languageColumn = columns.find((each): each is LanguageColumn => each.kind === 'language');
  if (languageColumn !== undefined) {
    const answer = languageOf(
      languageColumn.absent ? null : cellOf(row, languageColumn.header),
      languageColumn,
    );
    if (!answer.ok) return refuse('unknown-language', languageColumn.header);
    language = answer.code;
  }

  let season: string | undefined;
  const seasonColumn = invitation('season_number');
  if (seasonColumn !== undefined) {
    const answer = seasonNumber(cellOf(row, seasonColumn.header));
    if (!answer.ok) return refuse(answer.reason, seasonColumn.header);
    if (answer.value !== null) season = String(answer.value);
  }

  const base = buildCreateParticipantInvitePayload(details.data, null);
  // Her entity is her answer by field too (RAPP-664), as `inviteParticipant` sends it.
  const entityField = appFormField(systemFields, 'referenceEntity');
  const entityAnswer =
    entityField !== undefined && base.reference_entity !== null
      ? { [entityField.id]: base.reference_entity }
      : {};
  const allAnswers = { ...entityAnswer, ...answers };
  return {
    ok: true,
    invite: {
      rowNumber: row.rowNumber,
      payload: {
        email: base.email,
        first_name: base.first_name,
        last_name: base.last_name,
        reference_entity: base.reference_entity,
        referral_id: null,
        is_test_account: false,
        ...(season === undefined ? {} : { season_number: season }),
        ...(language === null ? {} : { preferred_language: language }),
        answers: allAnswers,
      },
      answerCount: Object.keys(allAnswers).length,
    },
  };
}

/** The plan for every row: one invitation each, already loaded, or the reason it is refused. */
export function planImport(
  rows: readonly SheetRow[],
  columns: readonly ResolvedColumn[],
  systemFields: SystemFieldIndex,
  existing: ExistingInvites,
): ImportPlan {
  // An address on two rows: which row is right is the club's call, so both
  // wait, even when the other row is refused for another reason.
  const emailColumn = columns.find(
    (column) => column.kind === 'identity' && column.target === 'email',
  );
  const emailOf = (row: SheetRow) =>
    emailColumn === undefined ? '' : normalizedEmail(textOf(cellOf(row, emailColumn.header)));
  const rowsByEmail = new Map<string, number>();
  for (const row of rows) {
    const email = emailOf(row);
    if (email !== '') rowsByEmail.set(email, (rowsByEmail.get(email) ?? 0) + 1);
  }
  const isDuplicate = (email: string) => (rowsByEmail.get(email) ?? 0) > 1;

  const invites: PlannedInvite[] = [];
  const alreadyLoaded: AlreadyLoadedRow[] = [];
  const refused: RefusedRow[] = [];
  for (const row of rows) {
    const { rowNumber } = row;
    // Her address is already in the organization: nothing would be created
    // whatever the rest of the row says, so a rerun reports her as loaded.
    const address = emailOf(row);
    if (address !== '' && !isDuplicate(address)) {
      if (existing.accepted.has(address)) {
        alreadyLoaded.push({ rowNumber, reason: 'already-joined' });
        continue;
      }
      if (existing.open.has(address)) {
        alreadyLoaded.push({ rowNumber, reason: 'already-invited' });
        continue;
      }
    }
    const result = planRow(row, columns, systemFields);
    if (!result.ok) refused.push(result.refusal);
    else if (isDuplicate(result.invite.payload.email)) {
      refused.push({ rowNumber, reason: 'duplicate-in-file' });
    } else invites.push(result.invite);
  }
  return { rowCount: rows.length, invites, alreadyLoaded, refused };
}
