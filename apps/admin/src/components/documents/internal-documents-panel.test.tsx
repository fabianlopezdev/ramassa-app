import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { InternalDocumentsPanel } from './internal-documents-panel';

function renderPanel(overrides: Partial<React.ComponentProps<typeof InternalDocumentsPanel>> = {}) {
  const props: React.ComponentProps<typeof InternalDocumentsPanel> = {
    documents: [],
    documentQuery: '',
    accessToken: undefined,
    photoHandoff: null,
    onRegisterDocument: mock(async () => undefined),
    onSearchDocuments: mock(async () => undefined),
    ...overrides,
  };
  return { props, view: render(<InternalDocumentsPanel {...props} />) };
}

test('document search delegates the typed query (RAPP-1004)', async () => {
  const { props, view } = renderPanel({ documentQuery: 'asse' });
  const search = view.getByLabelText(/Search documents|documentSearch/);
  expect((search as HTMLInputElement).value).toBe('asse');
  fireEvent.submit(search.closest('form')!);
  await waitFor(() => expect(props.onSearchDocuments).toHaveBeenCalledWith('asse'));
});

test('the page has its own title and the upload form (RAPP-1004)', () => {
  const { view } = renderPanel();
  expect(view.getByRole('heading', { name: /Internal documents|documentsTitle/ })).not.toBeNull();
  expect(view.getByTestId('document-upload-form')).not.toBeNull();
  expect(view.getByLabelText(/Choose a document|chooseDocument/)).not.toBeNull();
});

test('the upload row holds the file choice, the upload and the phone photo (RAPP-1004)', () => {
  const { view } = renderPanel({ photoHandoff: <button type="button">photo</button> });
  const form = view.getByTestId('document-upload-form');
  const upload = view.getByRole('button', { name: /Upload a document|documentUpload/ });
  expect((upload as HTMLButtonElement).disabled).toBe(true);
  expect(form.contains(view.getByRole('button', { name: 'photo' }))).toBe(true);

  const input = view.getByTestId('internal-document-file') as HTMLInputElement;
  expect(input.type).toBe('file');
  expect(input.className).toContain('sr-only');
  const file = new File(['x'], 'asseguranca.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [file] } });
  expect(view.getByText('asseguranca.pdf')).not.toBeNull();
  expect((upload as HTMLButtonElement).disabled).toBe(false);
});

test('the search field shows its placeholder (RAPP-1004)', () => {
  const { view } = renderPanel();
  const search = view.getByLabelText(/Search documents|documentSearch/) as HTMLInputElement;
  expect(search.placeholder).toMatch(/Search documents|documentSearch/);
});

test('an empty list without a search reads as empty, and a search reads as no match (RAPP-1004)', () => {
  expect(renderPanel().view.getByText(/documentsNone|no documents yet/)).not.toBeNull();
  expect(
    renderPanel({ documentQuery: 'asse' }).view.getByText(/documentsEmpty|No documents match/),
  ).not.toBeNull();
});
