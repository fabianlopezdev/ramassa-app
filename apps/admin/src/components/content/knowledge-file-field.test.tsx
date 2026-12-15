import { fireEvent, render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { SupportedLanguage } from '@ramassa/shared/i18n';
import type { KnowledgeFile } from '@ramassa/shared/knowledge';
import { KnowledgeFileField, type KnowledgeFileFieldProps } from './knowledge-file-field';

const storedFile: KnowledgeFile = {
  objectKey:
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
  name: 'Codi de conducta.pdf',
  contentType: 'application/pdf',
  size: 240_000,
};

function renderField(props: Partial<KnowledgeFileFieldProps> = {}) {
  return render(
    <KnowledgeFileField
      storedFiles={{}}
      pickedFiles={{}}
      disabled={false}
      onSelect={() => undefined}
      onRemove={() => undefined}
      onDownload={() => undefined}
      {...props}
    />,
  );
}

test('a new document has one slot per app language (RAPP-1076)', () => {
  const view = renderField();
  for (const language of ['ca', 'es', 'en', 'fr', 'ar', 'fa']) {
    expect(view.getByTestId(`knowledge-file-${language}`)).not.toBeNull();
    expect(view.queryByTestId(`knowledge-file-remove-${language}`)).toBeNull();
  }
});

test('each slot asks for a PDF, a Word or an Excel file for its language (RAPP-1039)', () => {
  const onSelect = mock((language: SupportedLanguage, file: File) => void [language, file]);
  const view = renderField({ onSelect });
  const input = view.getByTestId('knowledge-file-input-fr') as HTMLInputElement;
  expect(input.accept.split(',')).toEqual([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pdf',
    '.docx',
    '.xlsx',
  ]);
  const pdf = new File(['%PDF'], 'Code.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [pdf] } });
  expect(onSelect).toHaveBeenCalledWith('fr', pdf);
});

test('a stored file shows in its language, downloads, and can be removed (RAPP-1076)', () => {
  const onDownload = mock((file: KnowledgeFile) => void file);
  const onRemove = mock((language: SupportedLanguage) => void language);
  const view = renderField({ storedFiles: { es: storedFile }, onDownload, onRemove });
  expect(view.getByTestId('knowledge-file-name-es').textContent).toContain('Codi de conducta.pdf');
  expect(view.queryByTestId('knowledge-file-name-ca')).toBeNull();
  expect(view.getByTestId('knowledge-file-download-es').textContent).toMatch(
    /Download the PDF|downloadPdf/,
  );
  fireEvent.click(view.getByTestId('knowledge-file-download-es'));
  expect(onDownload).toHaveBeenCalledWith(storedFile);
  fireEvent.click(view.getByTestId('knowledge-file-remove-es'));
  expect(onRemove).toHaveBeenCalledWith('es');
});

test('a chosen file replaces the stored one on screen until it is saved (RAPP-1039)', () => {
  const picked = new File(['%PDF'], 'Codi nou.pdf', { type: 'application/pdf' });
  const view = renderField({ storedFiles: { ca: storedFile }, pickedFiles: { ca: picked } });
  expect(view.getByTestId('knowledge-file-name-ca').textContent).toContain('Codi nou.pdf');
  expect(view.queryByTestId('knowledge-file-download-ca')).toBeNull();
  expect(view.getByTestId('knowledge-file-remove-ca')).not.toBeNull();
});

test('a stored Excel file is downloaded under its own type (RAPP-1039)', () => {
  const excel: KnowledgeFile = {
    ...storedFile,
    objectKey: storedFile.objectKey.replace(/\.pdf$/, '.xlsx'),
    name: 'Calendari.xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  const view = renderField({ storedFiles: { ca: excel } });
  expect(view.getByTestId('knowledge-file-download-ca').textContent).toMatch(
    /Download the Excel file|downloadExcel/,
  );
});
