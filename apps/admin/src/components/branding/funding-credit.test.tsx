import { FUNDING_LOGO_SRC, FundingCredit } from '@/components/branding/funding-credit';
import { createAdminI18n } from '@/lib/i18n';
import { render } from '@testing-library/react';
import { expect, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import { tokens } from '@ramassa/shared/tokens';

test('the funder mark reads the full acknowledgement once, through the image (RAPP-1011)', () => {
  const view = render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <FundingCredit />
    </I18nextProvider>,
  );
  const image = view.getByRole('img');
  expect(image.getAttribute('alt')).toBe(
    'Projecte finançat per la Generalitat de Catalunya, Departament de Drets Socials i Inclusió.',
  );
  expect(image.getAttribute('src')).toBe('/images/generalitat-drets-socials-blanc.png');
  expect(FUNDING_LOGO_SRC).toBe('/images/generalitat-drets-socials-blanc.png');
  expect(image.style.height).toBe(`${tokens.fundingLogo.sidebarHeight}px`);
  const line = view.getByText('Projecte finançat per');
  expect(line.getAttribute('aria-hidden')).toBe('true');
});
