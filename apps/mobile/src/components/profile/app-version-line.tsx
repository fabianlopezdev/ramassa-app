/**
 * The app version line, the last thing on the player's profile and on the
 * staff "Més" tab (RAPP-1020): "Versió 1.0.0 (11) · 9 des 2026 01:36". The
 * date is when the update running now was published, in the phone's own time
 * and the app's language, so staff can see whether a phone has the newest one.
 *
 * Read with JavaScript only, so the line travels in an over-the-air update.
 * The build number comes from the native Info.plist on iOS; expo-constants
 * exposes none on Android, so the brackets are left out there.
 */
import { buildAppVersionText } from '@/lib/app-version-text';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';

// The embedded bundle of a fresh install and the development app have no
// downloaded update, so they show no date.
const loadedUpdateCreatedAt =
  Updates.isEnabled && !Updates.isEmbeddedLaunch ? Updates.createdAt : null;

export function AppVersionLine() {
  const { t, i18n } = useTranslation('profile');
  const languageFontClass = useLanguageFontClass();
  const language = i18n.resolvedLanguage ?? DEFAULT_LANGUAGE;

  const text = useMemo(() => {
    // No time zone given, so the time is the phone's local time.
    const dateFormat = new Intl.DateTimeFormat(language, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    return buildAppVersionText({
      label: t('appVersion'),
      version: Constants.expoConfig?.version,
      build: Constants.platform?.ios?.buildNumber,
      updateCreatedAt: loadedUpdateCreatedAt,
      formatDate: (date) => dateFormat.format(date),
    });
  }, [language, t]);

  if (text === null) return null;
  return (
    <Text
      testID="app-version-line"
      className={`text-center text-xs leading-5 text-neutral-600 ${languageFontClass}`}
    >
      {text}
    </Text>
  );
}
