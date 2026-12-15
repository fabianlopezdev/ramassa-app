/**
 * A document in Ajuda holds one file per language (RAPP-1076), publishing it
 * can notify every player (RAPP-1077), and deleting it removes its files from
 * storage, through the real admin, local database and media Worker.
 */

import { expect, test, type Page } from '@playwright/test';
import { MEDIA_WORKER_URL, queryDatabase, signIn, STAFF_EMAIL } from './session';

const BASE_DOCUMENTS_ID = '5eed0000-0000-4000-8004-000000000076';
const TITLE = `Normes del club ${Date.now().toString(36)}`;
const LANGUAGES = ['ca', 'es', 'fr'] as const;

function dummyPdf(language: string) {
  return {
    name: `normes-${language}.pdf`,
    mimeType: 'application/pdf',
    buffer: Buffer.from(
      `%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%% ${language}\n%%EOF\n`,
      'utf8',
    ),
  };
}

test.beforeAll(() => {
  // The seed has no base documents; documents with files live there.
  queryDatabase(
    `insert into public.knowledge_categories (id, org_id, name, slug, icon, sort_order, is_base_documents)
     values ('${BASE_DOCUMENTS_ID}', '5eed0000-0000-4000-8000-000000000000',
       '{"ca":"Documents base","es":"Documentos base","en":"Base documents","fr":"Documents de base","ar":"الوثائق الأساسية","fa":"اسناد پایه"}',
       'base-documents-qa', 'file-text', 90, true)
     on conflict (id) do nothing`,
  );
});

test.afterAll(() => {
  queryDatabase(
    `delete from public.knowledge_articles where title->>'ca' = '${TITLE}';
     delete from public.knowledge_categories where id = '${BASE_DOCUMENTS_ID}' and slug = 'base-documents-qa'`,
  );
});

/** The media Worker's answer for one stored object, asked as the signed-in staff member. */
async function objectStatus(page: Page, objectKey: string): Promise<number> {
  return page.evaluate(
    async ({ workerUrl, key }) => {
      const stored = Object.keys(localStorage).find(
        (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
      );
      const session = JSON.parse(localStorage.getItem(stored ?? '') ?? '{}') as {
        access_token?: string;
      };
      const path = key.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(`${workerUrl}/objects/${path}`, {
        headers: { authorization: `Bearer ${session.access_token ?? ''}` },
        // The Worker lets the browser keep an object for an hour.
        cache: 'no-store',
      });
      return response.status;
    },
    { workerUrl: MEDIA_WORKER_URL, key: objectKey },
  );
}

test('a document with a file per language notifies the players and leaves no file behind', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page, STAFF_EMAIL);
  await page.goto('/content/knowledge/new?scope=documents');
  await expect(page.getByTestId('knowledge-editor')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('knowledge-category').selectOption(BASE_DOCUMENTS_ID);
  await page.getByTestId('knowledge-document-kind-file').click();
  await page.getByTestId('knowledge-title-source').fill(TITLE);
  for (const language of LANGUAGES) {
    await page.getByTestId(`knowledge-file-input-${language}`).setInputFiles(dummyPdf(language));
    await expect(page.getByTestId(`knowledge-file-name-${language}`)).toContainText(
      `normes-${language}.pdf`,
    );
  }
  await page.getByTestId('knowledge-generate').click();
  await expect(page.getByTestId('knowledge-title-draft-es')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('knowledge-title-approve-all').click();
  await page.getByTestId('knowledge-mode').selectOption('now');
  await page.getByTestId('knowledge-notify-players').click();
  await page.getByTestId('knowledge-save').click();
  await expect(page.getByTestId('knowledge-editor')).toHaveCount(0, { timeout: 30_000 });

  const id = queryDatabase(
    `select id from public.knowledge_articles where title->>'ca' = '${TITLE}'`,
  );
  expect(id).not.toBe('');
  expect(
    queryDatabase(
      `select string_agg(language, ',' order by language) from public.knowledge_articles,
         jsonb_object_keys(files) as language where id = '${id}'`,
    ),
  ).toBe('ca,es,fr');
  expect(
    queryDatabase(
      `select notify_players and is_published from public.knowledge_articles where id = '${id}'`,
    ),
  ).toBe('t');
  expect(
    queryDatabase(
      `select count(*) from public.push_publications
       where content_type = 'knowledge_article' and content_id = '${id}'`,
    ),
  ).toBe('1');

  const objectKeys = queryDatabase(
    `select string_agg(value->>'objectKey', ' ') from public.knowledge_articles,
       jsonb_each(files) where id = '${id}'`,
  ).split(' ');
  expect(objectKeys).toHaveLength(3);
  for (const key of objectKeys) expect(await objectStatus(page, key)).toBe(200);

  await page.goto('/content/documents');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId(`knowledge-delete-${id}`).click();
  await expect(page.getByTestId(`knowledge-delete-${id}`)).toHaveCount(0, { timeout: 20_000 });
  expect(queryDatabase(`select count(*) from public.knowledge_articles where id = '${id}'`)).toBe(
    '0',
  );
  await expect
    .poll(() => queryDatabase('select count(*) from public.knowledge_file_deletions'))
    .toBe('0');
  for (const key of objectKeys) expect(await objectStatus(page, key)).toBe(404);
});
