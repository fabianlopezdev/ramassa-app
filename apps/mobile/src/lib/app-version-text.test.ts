import { expect, test } from 'bun:test';
import { buildAppVersionText } from './app-version-text';

const formatDate = (date: Date) => `date:${date.toISOString()}`;
const publishedAt = new Date('2026-12-09T00:36:00Z');

test('version, build and the date of the loaded update', () => {
  expect(
    buildAppVersionText({
      label: 'Versió',
      version: '1.0.0',
      build: '11',
      updateCreatedAt: publishedAt,
      formatDate,
    }),
  ).toBe('Versió 1.0.0 (11) · date:2026-12-09T00:36:00.000Z');
});

test('a phone that cannot read the build leaves the brackets out', () => {
  expect(
    buildAppVersionText({
      label: 'Versió',
      version: '1.0.0',
      build: null,
      updateCreatedAt: publishedAt,
      formatDate,
    }),
  ).toBe('Versió 1.0.0 · date:2026-12-09T00:36:00.000Z');
});

test('with no loaded update the line ends at the build', () => {
  expect(
    buildAppVersionText({
      label: 'Versió',
      version: '1.0.0',
      build: '11',
      updateCreatedAt: null,
      formatDate,
    }),
  ).toBe('Versió 1.0.0 (11)');
});

test('only the version when nothing else is known', () => {
  expect(
    buildAppVersionText({
      label: 'Version',
      version: '1.0.0',
      build: undefined,
      updateCreatedAt: undefined,
      formatDate,
    }),
  ).toBe('Version 1.0.0');
});

test('an invalid date or an empty build never reaches the line', () => {
  expect(
    buildAppVersionText({
      label: 'Versió',
      version: '1.0.0',
      build: ' ',
      updateCreatedAt: new Date('not a date'),
      formatDate,
    }),
  ).toBe('Versió 1.0.0');
});

test('no version means no line', () => {
  expect(
    buildAppVersionText({
      label: 'Versió',
      version: null,
      build: '11',
      updateCreatedAt: publishedAt,
      formatDate,
    }),
  ).toBeNull();
});
