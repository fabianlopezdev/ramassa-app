import { describe, expect, it } from 'bun:test';
import type { ProfileField } from '@ramassa/shared/intake-builder';
import { cellAnswer, isoDate, seasonNumber, type FieldCellRules } from './cell-values';
import {
  BIRTH,
  CLOTHING,
  HAS_DEPENDENTS,
  NEEDS,
  NUM_DEPENDENTS,
  PHONE,
  PHOTO,
  testField,
} from './testing';

function rules(field: ProfileField, values: Record<string, string> = {}): FieldCellRules {
  return {
    field,
    values: new Map(Object.entries(values).map(([from, to]) => [from.toLowerCase(), to])),
    separator: ';',
    dateOrder: 'DMY',
  };
}

describe('cellAnswer', () => {
  it('gives no answer for an empty cell', () => {
    expect(cellAnswer(null, rules(CLOTHING))).toEqual({ ok: true, value: null });
    expect(cellAnswer('  ', rules(CLOTHING))).toEqual({ ok: true, value: null });
  });

  it('stores a choice as its option id, matched by key or label in any case', () => {
    expect(cellAnswer('m', rules(CLOTHING))).toEqual({ ok: true, value: 'opt-m' });
    expect(cellAnswer(' S ', rules(CLOTHING))).toEqual({ ok: true, value: 'opt-s' });
    expect(cellAnswer('si', rules(HAS_DEPENDENTS))).toEqual({ ok: true, value: 'opt-yes' });
  });

  it('refuses a value outside the choices, an archived choice included', () => {
    expect(cellAnswer('XXXL', rules(CLOTHING))).toEqual({ ok: false, reason: 'outside-choices' });
    expect(cellAnswer('XL', rules(CLOTHING))).toEqual({ ok: false, reason: 'outside-choices' });
  });

  it("turns the club's words into a choice through the mapping's values", () => {
    expect(cellAnswer('Talla mitjana', rules(CLOTHING, { 'Talla mitjana': 'M' }))).toEqual({
      ok: true,
      value: 'opt-m',
    });
  });

  it('splits several choices on the separator', () => {
    expect(cellAnswer('salut; Accessibilitat', rules(NEEDS))).toEqual({
      ok: true,
      value: ['opt-health', 'opt-access'],
    });
    expect(cellAnswer('salut; un altre', rules(NEEDS))).toEqual({
      ok: false,
      reason: 'outside-choices',
    });
  });

  it("checks a number against the question's settings", () => {
    expect(cellAnswer(3, rules(NUM_DEPENDENTS))).toEqual({ ok: true, value: 3 });
    expect(cellAnswer('2', rules(NUM_DEPENDENTS))).toEqual({ ok: true, value: 2 });
    expect(cellAnswer('0', rules(NUM_DEPENDENTS))).toEqual({ ok: false, reason: 'invalid-value' });
    expect(cellAnswer('1,5', rules(NUM_DEPENDENTS))).toEqual({
      ok: false,
      reason: 'invalid-value',
    });
    expect(cellAnswer('dos', rules(NUM_DEPENDENTS))).toEqual({
      ok: false,
      reason: 'invalid-value',
    });
  });

  it('stores a date as YYYY-MM-DD and refuses a day that does not exist', () => {
    expect(cellAnswer('14/03/1995', rules(BIRTH))).toEqual({ ok: true, value: '1995-03-14' });
    expect(cellAnswer(new Date(Date.UTC(2001, 6, 1)), rules(BIRTH))).toEqual({
      ok: true,
      value: '2001-07-01',
    });
    expect(cellAnswer('31/02/1990', rules(BIRTH))).toEqual({ ok: false, reason: 'invalid-value' });
    expect(cellAnswer('14/03/95', rules(BIRTH))).toEqual({ ok: false, reason: 'invalid-value' });
  });

  it('stores a Spanish phone in E.164 and refuses a short one', () => {
    expect(cellAnswer('612 345 678', rules(PHONE))).toEqual({ ok: true, value: '+34612345678' });
    expect(cellAnswer(612345678, rules(PHONE))).toEqual({ ok: true, value: '+34612345678' });
    expect(cellAnswer('1234', rules(PHONE))).toEqual({ ok: false, reason: 'invalid-value' });
  });

  it('stores a country as its canonical name from any language', () => {
    const country = testField({ id: 'country', type: 'country' });
    expect(cellAnswer('syria', rules(country))).toEqual({ ok: true, value: 'Síria' });
    expect(cellAnswer('Síria', rules(country))).toEqual({ ok: true, value: 'Síria' });
    expect(cellAnswer('Atlantis', rules(country))).toEqual({
      ok: false,
      reason: 'outside-choices',
    });
  });

  it('reads yes and no words, and true/false cells', () => {
    const yesNo = testField({ id: 'yes-no', type: 'yes_no' });
    expect(cellAnswer('Sí', rules(yesNo))).toEqual({ ok: true, value: 'yes' });
    expect(cellAnswer(false, rules(yesNo))).toEqual({ ok: true, value: 'no' });
    expect(cellAnswer('potser', rules(yesNo))).toEqual({ ok: false, reason: 'outside-choices' });
    const maybe = testField({ id: 'maybe', type: 'yes_no_maybe' });
    expect(cellAnswer('potser', rules(maybe))).toEqual({ ok: true, value: 'maybe' });
  });

  it('never answers a file question', () => {
    expect(cellAnswer('foto.jpg', rules(PHOTO))).toEqual({ ok: false, reason: 'invalid-value' });
  });
});

describe('isoDate', () => {
  it('reads the order the mapping names', () => {
    expect(isoDate('03/14/1995', 'MDY')).toBe('1995-03-14');
    expect(isoDate('1995/03/14', 'YMD')).toBe('1995-03-14');
    expect(isoDate('1995-03-14', 'DMY')).toBe('1995-03-14');
  });
});

describe('seasonNumber', () => {
  it('takes 1 to 5 only', () => {
    expect(seasonNumber(3)).toEqual({ ok: true, value: '3' });
    expect(seasonNumber('6')).toEqual({ ok: false, reason: 'outside-choices' });
    expect(seasonNumber(null)).toEqual({ ok: true, value: null });
  });
});
