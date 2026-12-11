/**
 * The shared join link page (RAPP-1056), on a phone-sized screen: a player
 * gives her address, gets one answer whatever it was, and downloads the
 * Android app. The database is read directly to prove what was created.
 */

import { expect, test } from '@playwright/test';
import { queryDatabase, STAFF_EMAIL, waitForHydration } from './session';

const PHONE = { width: 360, height: 740 };
const ANDROID_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPHONE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const INSTALL_URL = 'https://example.com/builds/ramassa.apk';

let token = '';
let linkId = '';

test.beforeAll(() => {
  token = queryDatabase(`select private.create_join_link('${STAFF_EMAIL}', 'Web QA')`);
  linkId = queryDatabase(
    `select id from private.join_links where label = 'Web QA' order by created_at desc limit 1`,
  );
});

test.afterAll(() => {
  queryDatabase(
    `delete from auth.users where email like 'join.webqa.%@example.com';
     delete from public.invites where join_link_id = '${linkId}';
     delete from public.audit_log where changes ->> 'join_link_id' = '${linkId}';
     delete from private.join_links where id = '${linkId}';`,
  );
});

test.describe('join link page', () => {
  test.use({ viewport: PHONE, userAgent: ANDROID_USER_AGENT, locale: 'ca-ES' });

  test('sends no referrer and is never cached', async ({ page }) => {
    const response = await page.goto('/join');
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    expect(response?.headers()['cache-control']).toBe('no-store');
    expect(response?.headers()['x-frame-options']).toBe('DENY');
  });

  test('a new address joins; the same address again gets the same answer', async ({ page }) => {
    queryDatabase(`update private.join_links set install_url = null where id = '${linkId}'`);
    await page.goto(`/join#${token}`);
    await waitForHydration(page);
    await expect(page.getByRole('heading', { name: "Uneix-te a l'app" })).toBeVisible();
    await expect(page.getByRole('link', { name: "Descarrega l'app" })).toHaveCount(0);

    await page.getByLabel('Correu electrònic').fill('Join.WebQA.One@example.com');
    await page.getByRole('button', { name: 'Envia' }).click();
    await expect(page.getByRole('status')).toHaveText("Obre l'app i entra amb aquest correu.");
    expect(
      queryDatabase(
        `select count(*) from public.invites where email = 'join.webqa.one@example.com' and join_link_id = '${linkId}'`,
      ),
    ).toBe('1');

    await page.goto('/login');
    await page.goto(`/join#${token}`);
    await waitForHydration(page);
    await page.getByLabel('Correu electrònic').fill('join.webqa.one@example.com');
    await page.getByRole('button', { name: 'Envia' }).click();
    await expect(page.getByRole('status')).toHaveText("Obre l'app i entra amb aquest correu.");
    expect(
      queryDatabase(
        `select count(*) from public.invites where email = 'join.webqa.one@example.com'`,
      ),
    ).toBe('1');
  });

  test('a wrong token gets the same answer and creates nothing', async ({ page }) => {
    await page.goto('/join#not-a-real-token');
    await waitForHydration(page);
    await page.getByLabel('Correu electrònic').fill('join.webqa.wrong@example.com');
    await page.getByRole('button', { name: 'Envia' }).click();
    await expect(page.getByRole('status')).toHaveText("Obre l'app i entra amb aquest correu.");
    expect(
      queryDatabase(`select count(*) from auth.users where email = 'join.webqa.wrong@example.com'`),
    ).toBe('0');
  });

  test('with an install address the download button opens it', async ({ page }) => {
    queryDatabase(
      `update private.join_links set install_url = '${INSTALL_URL}' where id = '${linkId}'`,
    );
    await page.goto(`/join#${token}`);
    await waitForHydration(page);
    await expect(page.getByRole('link', { name: "Descarrega l'app" })).toHaveAttribute(
      'href',
      INSTALL_URL,
    );
  });
});

test.describe('join link page on an iPhone', () => {
  test.use({ viewport: PHONE, userAgent: IPHONE_USER_AGENT, locale: 'ca-ES' });

  test('hides the download and says the iPhone app comes later', async ({ page }) => {
    queryDatabase(
      `update private.join_links set install_url = '${INSTALL_URL}' where id = '${linkId}'`,
    );
    await page.goto(`/join#${token}`);
    await waitForHydration(page);
    await expect(page.getByText("L'app per a iPhone arribarà més endavant.")).toBeVisible();
    await expect(page.getByRole('link', { name: "Descarrega l'app" })).toHaveCount(0);
  });
});

test.describe('join link page in Farsi', () => {
  test.use({ viewport: PHONE, userAgent: ANDROID_USER_AGENT, locale: 'fa-IR' });

  test('follows the browser language, right to left', async ({ page }) => {
    await page.goto(`/join#${token}`);
    await waitForHydration(page);
    await expect(page.getByRole('heading', { name: 'به اپ بپیوندید' })).toBeVisible();
    await expect(page.locator('div[dir="rtl"][lang="fa"]')).toHaveCount(1);
  });
});
