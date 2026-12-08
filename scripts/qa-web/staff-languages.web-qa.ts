/**
 * The staff side's languages in the web admin (RAPP-238): Catalan, Spanish and
 * English. Her account page (RAPP-634) changes the language at once and keeps
 * it after a reload. The avatar menu's language sub-menu (RAPP-994) does the
 * same.
 */
import { expect, test } from '@playwright/test';
import { signIn } from './session';

const ADMIN_EMAIL = 'laia.ferrer@example.test';

test('the account page offers the three staff languages and the choice sticks', async ({
  page,
}) => {
  await signIn(page, ADMIN_EMAIL);
  // The user menu in the top bar opens her account page (RAPP-634).
  const menu = page.getByTestId('user-menu-trigger');
  await expect(menu).toBeVisible({ timeout: 30_000 });
  await menu.click();
  await page.getByTestId('user-menu-account').click();
  // A shadcn Select that applies at once (RAPP-634).
  const select = page.getByTestId('account-language-select');
  await select.click();
  await expect(page.getByRole('option')).toHaveText(['Català', 'Español', 'English']);

  await page.getByTestId('language-choice-en').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('navigation').first().getByRole('link', { name: 'Participants' }),
  ).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(select).toHaveText('English');
  await select.click();
  await page.getByTestId('language-choice-ca').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ca');
});

test('the avatar menu offers the language too', async ({ page }) => {
  await signIn(page, ADMIN_EMAIL);
  const menu = page.getByTestId('user-menu-trigger');
  await expect(menu).toBeVisible({ timeout: 30_000 });
  await menu.click();
  await page.getByTestId('user-menu-language').click();
  await page.getByTestId('user-menu-language-en').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await menu.click();
  await expect(page.getByTestId('user-menu-account')).toHaveText('My account');
  // Back to Catalan, so the next case starts where it expects.
  await page.getByTestId('user-menu-language').click();
  await page.getByTestId('user-menu-language-ca').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ca');
});

test('the login page offers the same three', async ({ page }) => {
  await page
    .context()
    .addCookies([{ name: 'ramassa.language', value: 'fa', url: test.info().project.use.baseURL! }]);
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ca');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByTestId('language-choice').getByRole('radio')).toHaveCount(3);
  await expect(page.getByRole('radio', { name: 'Català' })).toHaveAttribute('aria-checked', 'true');
});
