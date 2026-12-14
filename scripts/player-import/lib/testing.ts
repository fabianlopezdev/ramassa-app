/**
 * Made-up questions and rows for the loader's tests (RAPP-1068). Every name and
 * address here is invented.
 */

import type { ProfileField, ProfileLayout, SystemFieldIndex } from '@ramassa/shared/intake-builder';
import type { CallerPermissions } from './mapping';
import type { Cell, SheetRow } from './read-sheet';

export function testField(
  overrides: Partial<ProfileField> & Pick<ProfileField, 'id' | 'type'>,
): ProfileField {
  return {
    sectionId: 'section-1',
    kind: 'builtin',
    systemKey: null,
    builtinKey: null,
    label: { ca: overrides.id },
    help: null,
    privacy: 'normal',
    storedEncrypted: false,
    defaultRequired: false,
    settings: {},
    sortOrder: 0,
    isArchived: false,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: null,
    createdByName: null,
    hasAnswers: null,
    options: [],
    ...overrides,
  };
}

export const CLOTHING = testField({
  id: '11111111-1111-4111-8111-111111111111',
  systemKey: 'clothing_size',
  type: 'single_choice',
  options: [
    { id: 'opt-s', key: 'S', label: { ca: 'S' }, isArchived: false },
    { id: 'opt-m', key: 'M', label: { ca: 'M' }, isArchived: false },
    { id: 'opt-xl', key: 'XL', label: { ca: 'XL' }, isArchived: true },
  ],
});

export const HAS_DEPENDENTS = testField({
  id: '22222222-2222-4222-8222-222222222222',
  systemKey: 'has_dependents',
  type: 'single_choice',
  privacy: 'personal',
  options: [
    { id: 'opt-yes', key: 'yes', label: { ca: 'Sí', es: 'Sí' }, isArchived: false },
    { id: 'opt-no', key: 'no', label: { ca: 'No', es: 'No' }, isArchived: false },
  ],
});

export const NUM_DEPENDENTS = testField({
  id: '33333333-3333-4333-8333-333333333333',
  systemKey: 'num_dependents',
  type: 'number',
  privacy: 'personal',
  settings: { integer: true, min: 1, max: 15 },
  showWhen: { fieldId: HAS_DEPENDENTS.id, optionId: 'opt-yes' },
});

export const PHONE = testField({
  id: '44444444-4444-4444-8444-444444444444',
  systemKey: 'phone',
  type: 'phone',
  privacy: 'sensitive',
  storedEncrypted: true,
});

export const BIRTH = testField({
  id: '55555555-5555-4555-8555-555555555555',
  systemKey: 'date_of_birth',
  type: 'date',
  privacy: 'personal',
});

export const ENTITY = testField({
  id: '66666666-6666-4666-8666-666666666666',
  systemKey: 'reference_entity',
  type: 'short_text',
});

export const FIRST_NAME = testField({
  id: '77777777-7777-4777-8777-777777777777',
  systemKey: 'first_name',
  type: 'short_text',
});

export const PHOTO = testField({
  id: '88888888-8888-4888-8888-888888888888',
  type: 'file_upload',
  kind: 'custom',
  settings: { accept: 'photo' },
});

export const NEEDS = testField({
  id: '99999999-9999-4999-8999-999999999999',
  systemKey: 'specific_needs',
  type: 'multiple_choice',
  privacy: 'sensitive',
  storedEncrypted: true,
  options: [
    { id: 'opt-health', key: 'health', label: { ca: 'Salut' }, isArchived: false },
    { id: 'opt-access', key: 'accessibility', label: { ca: 'Accessibilitat' }, isArchived: false },
  ],
});

export const TEST_LAYOUT: ProfileLayout = {
  sections: [],
  fields: [
    CLOTHING,
    HAS_DEPENDENTS,
    NUM_DEPENDENTS,
    PHONE,
    BIRTH,
    ENTITY,
    FIRST_NAME,
    PHOTO,
    NEEDS,
  ],
  placements: [],
};

export const TEST_SYSTEM_FIELDS: SystemFieldIndex = new Map([
  ['reference_entity', { id: ENTITY.id, type: 'short_text', privacy: 'normal', options: [] }],
]);

export const EVERY_PERMISSION: CallerPermissions = {
  invite: true,
  viewPersonal: true,
  viewSensitive: true,
  extra: new Set(),
};

export function testRow(rowNumber: number, cells: Readonly<Record<string, Cell>>): SheetRow {
  return { rowNumber, cells: new Map(Object.entries(cells)), hasCellsPastLastColumn: false };
}
