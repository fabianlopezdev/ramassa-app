import { createAdminI18n } from '@/lib/i18n';
import { render } from '@testing-library/react';
import { expect, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import { AppUseCard } from './app-use-card';

test('the dashboard says how many participants opened the app in 7 and 30 days (RAPP-1059)', () => {
  const view = render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <AppUseCard appUse={{ activePlayers: 20, openedLast7Days: 9, openedLast30Days: 15 }} />
    </I18nextProvider>,
  );
  expect(view.getByRole('heading').textContent).toBe("Participants que han obert l'aplicació");
  expect(view.getByTestId('app-use-week').textContent).toBe('Últims 7 dies9 de 20');
  expect(view.getByTestId('app-use-month').textContent).toBe('Últims 30 dies15 de 20');
  expect(view.getByTestId('app-use').className).toContain('impact-no-print');
});
