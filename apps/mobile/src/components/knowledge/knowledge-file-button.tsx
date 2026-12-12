/**
 * The file of a document in Ajuda (RAPP-1039), a PDF, a Word or an Excel file,
 * as one button named after its type: it opens the file in the phone's share
 * sheet, where she reads it and keeps it. The player screen and the team's
 * detail share it.
 */
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { playHaptic } from '@/lib/haptics/haptics';
import { openStoredDocument } from '@/lib/open-stored-document';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { getErrorMessageKey, toAppError, type AppErrorCode } from '@ramassa/shared/errors';
import { knowledgeFileDownloadKey, type KnowledgeFile } from '@ramassa/shared/knowledge';

export function KnowledgeFileButton({
  file,
  title,
}: {
  readonly file: KnowledgeFile;
  /** The document's title in her language, for the share sheet. */
  readonly title: string;
}) {
  const { t } = useTranslation('knowledge');
  const { t: tErrors } = useTranslation('errors');
  const fontClass = useLanguageFontClass();
  const [isOpening, setIsOpening] = useState(false);
  const [failure, setFailure] = useState<AppErrorCode | null>(null);

  const open = () => {
    setFailure(null);
    setIsOpening(true);
    openStoredDocument(file, title)
      .catch((error: unknown) => {
        playHaptic('error');
        setFailure(toAppError(error).code);
      })
      .finally(() => setIsOpening(false));
  };

  return (
    <View className="gap-sm">
      <AuthSubmitButton
        testID="knowledge-file-open"
        label={t(knowledgeFileDownloadKey(file.contentType))}
        icon="document"
        onPress={open}
        isLoading={isOpening}
        disabled={isOpening}
      />
      {failure === null ? null : (
        <Text
          accessibilityLiveRegion="polite"
          className={`text-start text-md text-error ${fontClass}`}
        >
          {tErrors(getErrorMessageKey(failure))}
        </Text>
      )}
    </View>
  );
}
