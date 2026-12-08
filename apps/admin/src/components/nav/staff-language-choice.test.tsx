import { StaffLanguageRadioItems } from '@/components/nav/staff-language-choice';
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu';
import { createAdminI18n, LANGUAGE_COOKIE_NAME } from '@/lib/i18n';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';

function renderChoice(language: 'ca' | 'es' | 'en') {
  const i18n = createAdminI18n(language);
  const view = render(
    <I18nextProvider i18n={i18n}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <StaffLanguageRadioItems testIdPrefix="t" />
        </DropdownMenuContent>
      </DropdownMenu>
    </I18nextProvider>,
  );
  return { i18n, view };
}

test('the three staff languages show as radio items, the current one checked', () => {
  const { view } = renderChoice('es');
  const items = view.getAllByRole('menuitemradio');
  expect(items.map((item) => item.getAttribute('lang'))).toEqual(['ca', 'es', 'en']);
  expect(items.map((item) => item.textContent)).toEqual(['Català', 'Español', 'English']);
  expect(view.getByTestId('t-es').getAttribute('aria-checked')).toBe('true');
  expect(view.getByTestId('t-ca').getAttribute('aria-checked')).toBe('false');
});

// Checked by its effect (the instance's language and the cookie), the same
// path the account page row takes.
test('picking English switches the language and saves it in the cookie', async () => {
  const { i18n, view } = renderChoice('ca');
  fireEvent.click(view.getByTestId('t-en'));
  await waitFor(() => expect(i18n.language).toBe('en'));
  expect(document.cookie).toContain(`${LANGUAGE_COOKIE_NAME}=en`);
  expect(view.getByTestId('t-en').getAttribute('aria-checked')).toBe('true');
});
