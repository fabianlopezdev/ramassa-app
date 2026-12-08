/**
 * The funder's mark at the foot of her profile (RAPP-1011): "Projecte finançat
 * per" above the official Generalitat identification of the Departament de
 * Drets Socials i Inclusió, a grant obligation (RAPP-64). The colour file, as
 * the foot is always light. Screen readers read the block once, as the full
 * funding sentence. The file keeps its official proportions and colours
 * (contain, no tint) and is never mirrored in Arabic or Farsi.
 *
 * The image is bundled with a static import, so it travels in an update and
 * shows with no connection.
 */
import generalitatLogo from '@/assets/images/generalitat-drets-socials.png';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { tokens } from '@ramassa/shared/tokens';

export function FundingCredit() {
  const { t } = useTranslation('common');
  const languageFontClass = useLanguageFontClass();
  return (
    <View
      testID="generalitat-credit"
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('common:fundingAcknowledgment')}
      className="w-full items-center gap-xs"
    >
      <Text className={`text-center text-xs leading-5 text-neutral-600 ${languageFontClass}`}>
        {t('common:fundedBy')}
      </Text>
      <Image
        testID="generalitat-logo"
        source={generalitatLogo}
        accessible={false}
        contentFit="contain"
        style={{ width: '100%', height: tokens.fundingLogo.profileHeight }}
      />
    </View>
  );
}
