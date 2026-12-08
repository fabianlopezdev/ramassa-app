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
  expect(view.getByLabelText(/Upload a document|documentUpload/)).not.toBeNull();
});
