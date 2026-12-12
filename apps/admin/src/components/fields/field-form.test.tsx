/**
 * The field form (RAPP-650): a new field sends its name, type and privacy
 * with no places; a saved field changes type and privacy, her names included
 * (RAPP-665, RAPP-693); each type asks for its own settings (RAPP-610).
 * Who sees it and whether it is stored encrypted are two controls (RAPP-1028).
 */
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { FieldForm } from './field-form';

function inputOf(view: ReturnType<typeof render>, name: string): HTMLInputElement {
  return view.container.querySelector(`[name="${name}"]`) as HTMLInputElement;
}

test('a new field is sent with its Catalan name and the privacy chosen', async () => {
  const onSave = mock(async () => undefined);
  const view = render(
    <FieldForm
      value={null}
      title="New field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles
      onSave={onSave}
      onCancel={() => undefined}
    />,
  );
  inputOf(view, 'question-label.ca').value = 'Talla de guants';
  fireEvent.submit(view.getByTestId('field-form'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  const [draft] = onSave.mock.calls[0] as unknown as [Record<string, unknown>];
  expect(draft).toMatchObject({
    type: 'short_text',
    label: { ca: 'Talla de guants' },
    privacy: 'personal',
    help: null,
    options: [],
  });
});

test('a field without a Catalan name is not sent', async () => {
  const onSave = mock(async () => undefined);
  const view = render(
    <FieldForm
      value={null}
      title="New field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles
      onSave={onSave}
      onCancel={() => undefined}
    />,
  );
  fireEvent.submit(view.getByTestId('field-form'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(onSave).not.toHaveBeenCalled();
});

const SAVED = {
  type: 'long_text',
  label: { ca: 'Al·lèrgies' },
  help: null,
  privacy: 'sensitive',
  settings: {},
  options: [],
} as const;

test('every saved field changes type and privacy, her names included (RAPP-665, RAPP-693)', async () => {
  const onSave = mock(async () => undefined);
  const view = render(
    <FieldForm
      value={SAVED}
      title="Edit field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles
      onSave={onSave}
      onCancel={() => undefined}
    />,
  );
  fireEvent.click(view.getByTestId('question-type-change'));
  fireEvent.click(view.getByTestId('question-type-option-single_choice'));
  // A field that becomes a choice offers two empty options to fill.
  inputOf(view, 'option-new-0.ca').value = 'Cap';
  inputOf(view, 'option-new-1.ca').value = 'Fruits secs';
  fireEvent.submit(view.getByTestId('field-form'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  const [draft] = onSave.mock.calls[0] as unknown as [Record<string, unknown>];
  expect(draft).toMatchObject({
    type: 'single_choice',
    privacy: 'sensitive',
    options: [
      { id: null, label: { ca: 'Cap' } },
      { id: null, label: { ca: 'Fruits secs' } },
    ],
  });
});

function renderField(
  value: Parameters<typeof FieldForm>[0]['value'],
  onSave = mock(async () => undefined),
) {
  const view = render(
    <FieldForm
      value={value}
      title="Edit field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles
      onSave={onSave}
      onCancel={() => undefined}
    />,
  );
  return { view, onSave };
}

test('the storage is its own switch, sent with the level (RAPP-1028)', async () => {
  const { view, onSave } = renderField({ ...SAVED, privacy: 'normal', storedEncrypted: false });
  const storage = view.getByTestId('question-encrypted');
  expect(storage.getAttribute('aria-checked')).toBe('false');
  expect(storage.hasAttribute('disabled')).toBe(false);
  fireEvent.click(storage);
  expect(await savedDraft(view, onSave)).toMatchObject({ privacy: 'normal', encrypted: true });
});

test('a Sensitive field is always stored encrypted, and the switch says so (RAPP-1028)', async () => {
  const { view, onSave } = renderField(SAVED);
  const storage = view.getByTestId('question-encrypted');
  expect(storage.getAttribute('aria-checked')).toBe('true');
  expect(storage.hasAttribute('disabled')).toBe(true);
  expect(await savedDraft(view, onSave)).toMatchObject({ privacy: 'sensitive', encrypted: true });
});

test('picking Sensitive switches the storage on, and leaving it keeps it on (RAPP-1028)', async () => {
  const { view, onSave } = renderField({ ...SAVED, privacy: 'personal', storedEncrypted: false });
  fireEvent.click(view.getByTestId('question-privacy-change'));
  fireEvent.click(view.getByTestId('question-privacy-option-sensitive'));
  expect(view.getByTestId('question-encrypted').getAttribute('aria-checked')).toBe('true');
  fireEvent.click(view.getByTestId('question-privacy-change'));
  fireEvent.click(view.getByTestId('question-privacy-option-normal'));
  expect(await savedDraft(view, onSave)).toMatchObject({ privacy: 'normal', encrypted: true });
});

test('a save the caller holds back keeps the form open', async () => {
  const onCancel = mock(() => undefined);
  const view = render(
    <FieldForm
      value={SAVED}
      title="Edit field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles
      onSave={async () => false}
      onCancel={onCancel}
    />,
  );
  fireEvent.submit(view.getByTestId('field-form'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(onCancel).not.toHaveBeenCalled();
});

// Every field kind the app uses (RAPP-610).

function newField(
  type: string,
  props: { readonly canStoreFiles?: boolean; readonly withPreview?: boolean } = {},
) {
  const onSave = mock(async () => undefined);
  const view = render(
    <FieldForm
      value={null}
      title="New field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles={props.canStoreFiles ?? false}
      withPreview={props.withPreview ?? false}
      onSave={onSave}
      onCancel={() => undefined}
    />,
  );
  fireEvent.click(view.getByTestId('question-type-change'));
  fireEvent.click(view.getByTestId(`question-type-option-${type}`));
  return { view, onSave };
}

async function savedDraft(
  view: ReturnType<typeof render>,
  onSave: ReturnType<typeof mock>,
): Promise<Record<string, unknown>> {
  fireEvent.submit(view.getByTestId('field-form'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  return (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
}

test('each type says in a line what it asks', () => {
  const { view } = newField('item_list');
  expect(view.getByTestId('type-description').textContent).toMatch(
    /questions\.typeHelp\.item_list|adds items one by one/,
  );
});

test('a number field sends its range and that it is whole', async () => {
  const { view, onSave } = newField('number');
  inputOf(view, 'question-label.ca').value = 'Quants fills tens?';
  inputOf(view, 'setting-integer').checked = true;
  inputOf(view, 'setting-min').value = '0';
  inputOf(view, 'setting-max').value = '15';
  const draft = await savedDraft(view, onSave);
  expect(draft.settings).toEqual({ integer: true, min: 0, max: 15 });
  expect(draft.options).toEqual([]);
});

test('a range upside down is refused before it is sent', async () => {
  const { view, onSave } = newField('number');
  inputOf(view, 'question-label.ca').value = 'Edat';
  inputOf(view, 'setting-min').value = '9';
  inputOf(view, 'setting-max').value = '1';
  fireEvent.submit(view.getByTestId('field-form'));
  await waitFor(() =>
    expect(view.getByText(/questions\.settingsInvalid|Check the settings/)).toBeTruthy(),
  );
  expect(onSave).not.toHaveBeenCalled();
});

test('a long searchable list takes options pasted one per line', async () => {
  const { view, onSave } = newField('search_choice');
  inputOf(view, 'question-label.ca').value = 'Barri';
  view.container.querySelector<HTMLTextAreaElement>('[name="options-paste"]')!.value =
    'Gràcia\nSants\n\nHorta\nSants';
  const draft = await savedDraft(view, onSave);
  expect(draft.options).toEqual([
    { id: null, label: { ca: 'Gràcia' } },
    { id: null, label: { ca: 'Sants' } },
    { id: null, label: { ca: 'Horta' } },
  ]);
});

test('a file field warns staff when this server cannot store files', () => {
  const offline = newField('file_upload');
  expect(offline.view.getByTestId('uploads-unavailable')).toBeTruthy();
  offline.view.unmount();
  const online = newField('file_upload', { canStoreFiles: true });
  expect(online.view.queryByTestId('uploads-unavailable')).toBeNull();
});

test('the preview shows her phone in each language, right to left in Arabic and Farsi', () => {
  const { view } = newField('date', { withPreview: true });
  inputOf(view, 'question-label.ca').value = 'Data d’arribada';
  fireEvent.input(inputOf(view, 'question-label.ca'));
  expect(view.getByTestId('question-preview').getAttribute('dir')).toBe('ltr');
  expect(view.getByTestId('question-preview-label').textContent).toBe('Data d’arribada');
  fireEvent.change(view.getByTestId('question-preview-language'), { target: { value: 'ar' } });
  expect(view.getByTestId('question-preview').getAttribute('dir')).toBe('rtl');
  expect(view.getByTestId('question-preview').getAttribute('lang')).toBe('ar');
  // No Arabic name written: her phone shows the Catalan, and the preview says so.
  expect(view.getByTestId('question-preview-fallback')).toBeTruthy();
  fireEvent.change(view.getByTestId('question-preview-language'), { target: { value: 'fa' } });
  expect(view.getByTestId('question-preview').getAttribute('dir')).toBe('rtl');
});

test('her health field says only people with the health permission read it (RAPP-698)', () => {
  const health = {
    type: 'long_text' as const,
    label: { ca: 'Salut' },
    help: null,
    privacy: 'sensitive' as const,
    settings: {},
    options: [],
  };
  const form = (readPermission: string | null) => (
    <FieldForm
      value={{ ...health, readPermission }}
      title="Field"
      nameLegend="Name"
      submitLabel="Save field"
      canStoreFiles
      onSave={async () => undefined}
      onCancel={() => undefined}
    />
  );
  const view = render(form('participants.view_health'));
  expect(view.getByTestId('field-read-permission').textContent).toBe('questions.healthReadersOnly');
  view.unmount();
  expect(render(form(null)).queryByTestId('field-read-permission')).toBeNull();
});
