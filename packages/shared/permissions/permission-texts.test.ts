import { describe, expect, test } from 'bun:test';
import { createI18n } from '../i18n/create-i18n';
import { createInMemoryLanguageStorage } from '../i18n/language-storage';
import { permissionsByArea, permissionTextKey } from './team-access';

const i18n = createI18n({ languageStorage: createInMemoryLanguageStorage() });

// The languages the dashboard offers (RAPP-1001).
const DASHBOARD_LANGUAGES = ['ca', 'es', 'en'] as const;

// Every permission of the catalog, the entities area included, because the
// access editor lists it as soon as the entities roll out.
const EVERY_PERMISSION = permissionsByArea().flatMap(({ codes }) => codes);

describe('permission texts', () => {
  test.each(DASHBOARD_LANGUAGES.map((language) => [language] as const))(
    'every permission the access editor can list has a label and a description in %s',
    (language) => {
      const missing = EVERY_PERMISSION.flatMap((code) =>
        (['label', 'description'] as const)
          .map((part) => `permissions.${permissionTextKey(code)}.${part}`)
          .filter((key) => !i18n.exists(key, { lng: language, ns: 'settings', fallbackLng: [] })),
      );
      expect(missing).toEqual([]);
    },
  );
});
