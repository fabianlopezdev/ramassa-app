/**
 * The one "choose a staff language" piece (RAPP-994). The staff side speaks
 * Catalan, Spanish and English, and the choice is kept in the language cookie
 * and applies at once (RAPP-238). Three places offer it: the account page row
 * (RAPP-634), the avatar menu's language sub-menu (RAPP-994) and the entity
 * portal's top-bar picker. All three read and set the language through this
 * hook, so the logic lives once.
 */
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu';
import {
  LANGUAGE_NATIVE_NAMES,
  STAFF_LANGUAGES,
  staffLanguageFor,
  useLanguage,
  type SupportedLanguage,
} from '@ramassa/shared/i18n';

export function useStaffLanguageChoice() {
  const { language, setLanguage } = useLanguage();
  const current = staffLanguageFor(language);
  const choose = (code: string) => void setLanguage(code as SupportedLanguage);
  return { current, languages: STAFF_LANGUAGES, choose };
}

/** The three staff languages as radio items, the current one checked. */
export function StaffLanguageRadioItems({ testIdPrefix }: { readonly testIdPrefix: string }) {
  const { current, languages, choose } = useStaffLanguageChoice();

  return (
    <DropdownMenuRadioGroup value={current} onValueChange={choose}>
      {languages.map((code) => (
        <DropdownMenuRadioItem
          key={code}
          value={code}
          lang={code}
          data-testid={`${testIdPrefix}-${code}`}
        >
          {LANGUAGE_NATIVE_NAMES[code]}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}
