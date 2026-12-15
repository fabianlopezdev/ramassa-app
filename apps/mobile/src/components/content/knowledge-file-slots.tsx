/**
 * The files of a document in Ajuda on the staff phone, one per app language
 * (RAPP-1076): each language shows its file, a button to choose or replace it,
 * and a compact one to remove it. The dashboard's editor shows the same slots.
 */
import { FieldLabel } from '@/components/forms/field-label';
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { formatFileSize } from '@ramassa/shared/file-size';
import {
  LANGUAGE_NATIVE_NAMES,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@ramassa/shared/i18n';

export interface ShownKnowledgeFile {
  readonly name: string;
  readonly size: number;
}

export function KnowledgeFileSlots({
  files,
  isDisabled,
  onPick,
  onRemove,
}: {
  /** The file each language holds now, saved or chosen here. */
  readonly files: Readonly<Partial<Record<SupportedLanguage, ShownKnowledgeFile>>>;
  readonly isDisabled: boolean;
  readonly onPick: (language: SupportedLanguage) => void;
  readonly onRemove: (language: SupportedLanguage) => void;
}) {
  const { t, i18n } = useTranslation('knowledge');
  const fontClass = useLanguageFontClass();
  const sizes = useMemo(
    () => new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 }),
    [i18n.resolvedLanguage],
  );
  return (
    <View className="gap-lg" testID="knowledge-file">
      {SUPPORTED_LANGUAGES.map((language) => {
        const file = files[language];
        return (
          <View key={language} className="gap-sm" testID={`knowledge-file-${language}`}>
            <FieldLabel>{LANGUAGE_NATIVE_NAMES[language]}</FieldLabel>
            {file === undefined ? null : (
              <Text
                testID={`knowledge-file-name-${language}`}
                className={`text-start text-md text-neutral-900 ${fontClass}`}
                numberOfLines={2}
              >
                {`${file.name} · ${formatFileSize(file.size, sizes)}`}
              </Text>
            )}
            <RaisedActionButton
              testID={`knowledge-file-choose-${language}`}
              label={file === undefined ? t('chooseFile') : t('replaceFile')}
              icon="document"
              onPress={() => onPick(language)}
              isDisabled={isDisabled}
            />
            {file === undefined ? null : (
              <View className="items-end">
                <RaisedActionButton
                  testID={`knowledge-file-remove-${language}`}
                  size="compact"
                  tone="danger"
                  icon="trash"
                  label={t('removeFile')}
                  onPress={() => onRemove(language)}
                  isDisabled={isDisabled}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
