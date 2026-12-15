/**
 * The files of a document in Ajuda (RAPP-1039), one per app language
 * (RAPP-1076): for each language, choose a PDF, a Word or an Excel file, see
 * which one it holds, download it to check it, replace it or remove it.
 * The files are uploaded when the document is saved, through the same media
 * upload as the internal documents.
 */

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatFileSize } from '@ramassa/shared/file-size';
import {
  LANGUAGE_NATIVE_NAMES,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@ramassa/shared/i18n';
import {
  KNOWLEDGE_FILE_ACCEPT,
  knowledgeFileDownloadKey,
  type KnowledgeFile,
  type KnowledgeFiles,
} from '@ramassa/shared/knowledge';
import { FilePicker } from './file-picker';

export interface KnowledgeFileFieldProps {
  /** The saved files that stay, per language. */
  readonly storedFiles: KnowledgeFiles;
  /** Files chosen here and not saved yet: each replaces its language's file at save. */
  readonly pickedFiles: Readonly<Partial<Record<SupportedLanguage, File>>>;
  readonly disabled: boolean;
  readonly onSelect: (language: SupportedLanguage, file: File) => void;
  readonly onRemove: (language: SupportedLanguage) => void;
  readonly onDownload: (file: KnowledgeFile) => void;
}

export function KnowledgeFileField({
  storedFiles,
  pickedFiles,
  disabled,
  onSelect,
  onRemove,
  onDownload,
}: KnowledgeFileFieldProps) {
  const { t, i18n } = useTranslation('knowledge');
  const sizes = useMemo(
    () => new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 }),
    [i18n.resolvedLanguage],
  );
  return (
    <Card className="flex flex-col gap-4" data-testid="knowledge-file">
      {SUPPORTED_LANGUAGES.map((language) => {
        const picked = pickedFiles[language];
        const stored = storedFiles[language];
        const shown = picked ?? stored;
        return (
          <div
            key={language}
            className="flex flex-wrap items-center gap-3"
            data-testid={`knowledge-file-${language}`}
          >
            <span className="w-24 shrink-0 text-sm font-medium" lang={language}>
              {LANGUAGE_NATIVE_NAMES[language]}
            </span>
            <FilePicker
              appearance="button"
              label={shown === undefined ? t('chooseFile') : t('replaceFile')}
              accept={KNOWLEDGE_FILE_ACCEPT}
              onSelect={(file) => onSelect(language, file)}
              disabled={disabled}
              testId={`knowledge-file-input-${language}`}
            />
            {shown === undefined ? null : (
              <span
                className="min-w-0 flex-1 truncate text-sm"
                data-testid={`knowledge-file-name-${language}`}
              >
                <span className="font-medium">{shown.name}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {formatFileSize(shown.size, sizes)}
                </span>
              </span>
            )}
            {picked === undefined && stored !== undefined ? (
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                data-testid={`knowledge-file-download-${language}`}
                onClick={() => onDownload(stored)}
              >
                {t(knowledgeFileDownloadKey(stored.contentType))}
              </Button>
            ) : null}
            {shown === undefined ? null : (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={disabled}
                data-testid={`knowledge-file-remove-${language}`}
                onClick={() => onRemove(language)}
              >
                {t('removeFile')}
              </Button>
            )}
          </div>
        );
      })}
    </Card>
  );
}
