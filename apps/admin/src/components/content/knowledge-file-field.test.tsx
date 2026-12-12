import { fireEvent, render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { KnowledgeFile } from '@ramassa/shared/knowledge';
import { KnowledgeFileField } from './knowledge-file-field';

const storedFile: KnowledgeFile = {
  objectKey:
    '5eed0000-0000-4000-8000-000000000000/knowledge-base/5eed0000-0000-4000-8000-000000000002/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf',
  name: 'Codi de conducta.pdf',
  contentType: 'application/pdf',
  size: 240_000,
};

test('a new document asks for a PDF, a Word or an Excel file (RAPP-1039)', () => {
  const onSelect = mock((file: File) => void file);
  const view = render(
    <KnowledgeFileField
      storedFile={null}
      pickedFile={null}
      disabled={false}
      onSelect={onSelect}
      onDownload={() => undefined}
    />,
  );
  const input = view.getByTestId('knowledge-file-input') as HTMLInputElement;
  expect(input.accept.split(',')).toEqual([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pdf',
    '.docx',
    '.xlsx',
  ]);
  expect(view.queryByTestId('knowledge-file-download')).toBeNull();
  const pdf = new File(['%PDF'], 'Codi.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [pdf] } });
  expect(onSelect).toHaveBeenCalledWith(pdf);
});

test('a stored file shows its name, downloads, and can be replaced (RAPP-1039)', () => {
  const onDownload = mock((file: KnowledgeFile) => void file);
  const view = render(
    <KnowledgeFileField
      storedFile={storedFile}
      pickedFile={null}
      disabled={false}
      onSelect={() => undefined}
      onDownload={onDownload}
    />,
  );
  expect(view.getByTestId('knowledge-file-name').textContent).toContain('Codi de conducta.pdf');
  expect(view.getByText(/Replace the file|replaceFile/)).not.toBeNull();
  expect(view.getByTestId('knowledge-file-download').textContent).toMatch(
    /Download the PDF|downloadPdf/,
  );
  fireEvent.click(view.getByTestId('knowledge-file-download'));
  expect(onDownload).toHaveBeenCalledWith(storedFile);
});

test('a chosen file replaces the stored one on screen until it is saved (RAPP-1039)', () => {
  const picked = new File(['%PDF'], 'Codi nou.pdf', { type: 'application/pdf' });
  const view = render(
    <KnowledgeFileField
      storedFile={storedFile}
      pickedFile={picked}
      disabled={false}
      onSelect={() => undefined}
      onDownload={() => undefined}
    />,
  );
  expect(view.getByTestId('knowledge-file-name').textContent).toContain('Codi nou.pdf');
  expect(view.queryByTestId('knowledge-file-download')).toBeNull();
});

test('a stored Excel file is downloaded under its own type (RAPP-1039)', () => {
  const excel: KnowledgeFile = {
    ...storedFile,
    objectKey: storedFile.objectKey.replace(/\.pdf$/, '.xlsx'),
    name: 'Calendari.xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  const view = render(
    <KnowledgeFileField
      storedFile={excel}
      pickedFile={null}
      disabled={false}
      onSelect={() => undefined}
      onDownload={() => undefined}
    />,
  );
  expect(view.getByTestId('knowledge-file-download').textContent).toMatch(
    /Download the Excel file|downloadExcel/,
  );
});
