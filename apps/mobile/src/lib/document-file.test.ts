import { expect, test } from 'bun:test';
import { documentFileName, documentUti } from './document-file';

test('each accepted document type gets its iOS type', () => {
  expect(documentUti('application/pdf')).toBe('com.adobe.pdf');
  expect(documentUti('image/png')).toBe('public.png');
  // The Word and Excel files of a document in Ajuda (RAPP-1039).
  expect(
    documentUti('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
  ).toBe('org.openxmlformats.wordprocessingml.document');
  expect(documentUti('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(
    'org.openxmlformats.spreadsheetml.sheet',
  );
  expect(documentUti('text/plain')).toBe('public.data');
});

test('a document name stays inside the cache folder', () => {
  expect(documentFileName('Assegurança 2026.pdf')).toBe('Assegurança 2026.pdf');
  expect(documentFileName('../../secret/inventari.docx')).toBe('inventari.docx');
  expect(documentFileName('a:b*c?.pdf')).toBe('abc.pdf');
  expect(documentFileName('..')).toBe('document');
  expect(documentFileName('')).toBe('document');
});
