/**
 * One cell of the club's list as the answer her record stores (RAPP-1068), in
 * the shape `customAnswerSchema` checks and the database saves: a choice as
 * its option id, a date as YYYY-MM-DD, a phone in E.164, a country or a
 * municipality as its canonical (Catalan) name, a list as a list of strings.
 *
 * The result never carries the cell's text in a refusal, so a report built
 * from it holds no personal data.
 */

import { getCountryOptions } from '@ramassa/shared/i18n/countries';
import { SUPPORTED_LANGUAGES } from '@ramassa/shared/i18n/languages';
import { getMunicipalityOptions } from '@ramassa/shared/i18n/municipalities';
import {
  customAnswerSchema,
  internationalPhone,
  parseQuestionSettings,
  type CustomAnswerValue,
  type ProfileField,
} from '@ramassa/shared/intake-builder';
import type { DateOrder } from './mapping';
import type { Cell } from './read-sheet';

export type CellRefusal = 'outside-choices' | 'invalid-value';

export type CellAnswer =
  | { readonly ok: true; readonly value: CustomAnswerValue | null }
  | { readonly ok: false; readonly reason: CellRefusal };

export interface FieldCellRules {
  readonly field: ProfileField;
  /** The club's words to the app's ({"Talla M": "M"}), keys lowercased. */
  readonly values: ReadonlyMap<string, string>;
  readonly separator: string;
  readonly dateOrder: DateOrder;
}

const COMBINING_MARKS = /[̀-ͯ]/g;

/** Trimmed, lowercased and without accents, so "Sí", "si" and " SI " compare equal. */
export function comparable(text: string): string {
  return text.trim().toLocaleLowerCase('ca').normalize('NFD').replace(COMBINING_MARKS, '');
}

function cellText(cell: Cell): string {
  if (cell === null) return '';
  if (cell instanceof Date) return isoDateOf(cell);
  return String(cell).trim();
}

function isoDateOf(date: Date): string {
  // ExcelJS reads a date cell as midnight UTC of that day.
  return date.toISOString().slice(0, 10);
}

/** The club's word replaced by the mapping's, when the mapping names it. */
function translated(text: string, values: ReadonlyMap<string, string>): string {
  return values.get(text.trim().toLocaleLowerCase('ca')) ?? text;
}

const YES_WORDS = ['yes', 'si', 's', 'y', 'true', 'x', '1'];
const NO_WORDS = ['no', 'n', 'false', '0'];
const MAYBE_WORDS = ['maybe', 'potser', 'quizas', 'tal vegada', 'tal vez', 'a vegades', 'a veces'];

function yesNoMaybe(text: string, allowMaybe: boolean): string | null {
  const word = comparable(text);
  if (YES_WORDS.includes(word)) return 'yes';
  if (NO_WORDS.includes(word)) return 'no';
  if (allowMaybe && MAYBE_WORDS.includes(word)) return 'maybe';
  return null;
}

/** The one live option the text names by its id, its key or its label in any language. */
function optionId(field: ProfileField, text: string): string | null | 'ambiguous' {
  const wanted = comparable(text);
  const matches = field.options.filter(
    (option) =>
      !option.isArchived &&
      (option.id === text.trim() ||
        (option.key != null && comparable(option.key) === wanted) ||
        Object.values(option.label).some(
          (label) => label !== undefined && comparable(label) === wanted,
        )),
  );
  if (matches.length === 0) return null;
  const ids = new Set(matches.map((option) => option.id));
  return ids.size === 1 ? (matches[0]?.id ?? null) : 'ambiguous';
}

function canonicalIndex(
  optionsOf: (
    language: (typeof SUPPORTED_LANGUAGES)[number],
  ) => readonly { readonly code: string; readonly label: string; readonly canonical: string }[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const index = new Map<string, Set<string>>();
  const add = (name: string, canonical: string) => {
    const key = comparable(name);
    const set = index.get(key) ?? new Set<string>();
    set.add(canonical);
    index.set(key, set);
  };
  for (const language of SUPPORTED_LANGUAGES) {
    for (const option of optionsOf(language)) {
      add(option.label, option.canonical);
      add(option.code, option.canonical);
    }
  }
  return index;
}

let countryIndex: ReadonlyMap<string, ReadonlySet<string>> | null = null;
let municipalityIndex: ReadonlyMap<string, ReadonlySet<string>> | null = null;

/** The canonical name a country or municipality is written as in any of the app's languages. */
function canonicalName(type: 'country' | 'municipality', text: string): string | null {
  const index =
    type === 'country'
      ? (countryIndex ??= canonicalIndex(getCountryOptions))
      : (municipalityIndex ??= canonicalIndex(getMunicipalityOptions));
  const found = index.get(comparable(text));
  return found !== undefined && found.size === 1 ? ([...found][0] ?? null) : null;
}

const SLASHED_DATE = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/;

/** A date as YYYY-MM-DD: an Excel date, an ISO date, or day, month and year in the mapping's order. */
export function isoDate(cell: Cell, order: DateOrder): string | null {
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? null : isoDateOf(cell);
  const text = cellText(cell);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parts = SLASHED_DATE.exec(text);
  if (parts === null) return null;
  const [first, second, third] = [parts[1], parts[2], parts[3]] as [string, string, string];
  const [year, month, day] =
    order === 'YMD'
      ? [first, second, third]
      : order === 'MDY'
        ? [third, first, second]
        : [third, second, first];
  // A two-digit year could be either century: the club writes all four.
  if (year.length !== 4) return null;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function numberOf(cell: Cell): number | null {
  if (typeof cell === 'number') return cell;
  const text = cellText(cell).replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

function splitCell(text: string, separator: string): string[] {
  return text
    .split(separator)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

/** The value before the shared answer check, or a refusal. */
function rawAnswer(cell: Cell, rules: FieldCellRules): CellAnswer {
  const { field } = rules;
  const text = translated(cellText(cell), rules.values);
  switch (field.type) {
    case 'short_text':
    case 'long_text':
      return { ok: true, value: text };
    case 'yes_no':
    case 'yes_no_maybe': {
      const value =
        typeof cell === 'boolean'
          ? cell
            ? 'yes'
            : 'no'
          : yesNoMaybe(text, field.type === 'yes_no_maybe');
      return value === null ? { ok: false, reason: 'outside-choices' } : { ok: true, value };
    }
    case 'single_choice':
    case 'search_choice': {
      const id = optionId(field, text);
      return id === null || id === 'ambiguous'
        ? { ok: false, reason: 'outside-choices' }
        : { ok: true, value: id };
    }
    case 'multiple_choice': {
      const ids: string[] = [];
      for (const part of splitCell(cellText(cell), rules.separator)) {
        const id = optionId(field, translated(part, rules.values));
        if (id === null || id === 'ambiguous') return { ok: false, reason: 'outside-choices' };
        ids.push(id);
      }
      return { ok: true, value: ids };
    }
    case 'item_list':
      return { ok: true, value: splitCell(cellText(cell), rules.separator) };
    case 'number': {
      const value = numberOf(cell);
      return value === null ? { ok: false, reason: 'invalid-value' } : { ok: true, value };
    }
    case 'date': {
      const value = isoDate(cell, rules.dateOrder);
      return value === null ? { ok: false, reason: 'invalid-value' } : { ok: true, value };
    }
    case 'phone':
      return { ok: true, value: internationalPhone(text) };
    case 'email':
      return { ok: true, value: text.toLowerCase() };
    case 'country':
    case 'municipality': {
      const value = canonicalName(field.type, text);
      return value === null ? { ok: false, reason: 'outside-choices' } : { ok: true, value };
    }
    default:
      return { ok: false, reason: 'invalid-value' };
  }
}

/** An empty cell gives no answer; a filled one an answer the shared check accepts, or a refusal. */
export function cellAnswer(cell: Cell, rules: FieldCellRules): CellAnswer {
  if (cellText(cell) === '') return { ok: true, value: null };
  const answer = rawAnswer(cell, rules);
  if (!answer.ok || answer.value === null) return answer;
  const check = customAnswerSchema({
    type: rules.field.type,
    settings: parseQuestionSettings(rules.field.type, rules.field.settings),
    options: rules.field.options,
  }).safeParse(answer.value);
  if (check.success) return { ok: true, value: check.data };
  return {
    ok: false,
    reason: rules.field.options.length > 0 ? 'outside-choices' : 'invalid-value',
  };
}

/** A season count (1 to 5) as the invitation takes it. */
export function seasonNumber(cell: Cell): CellAnswer {
  const text = cellText(cell);
  if (text === '') return { ok: true, value: null };
  return /^[1-5]$/.test(text)
    ? { ok: true, value: text }
    : { ok: false, reason: 'outside-choices' };
}

/** Text of a cell for her names, her address and her entity. */
export function textOf(cell: Cell): string {
  return cellText(cell);
}
