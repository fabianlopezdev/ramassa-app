/**
 * The file of a document in Ajuda (RAPP-1039): choose a PDF, a Word or an
 * Excel file, see which one the document holds, download it to check it, and
 * choose another to replace it.
 * The file is uploaded when the document is saved, through the same media
 * upload as the internal documents.
 */

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatFileSize } from '@ramassa/shared/file-size';
import {
  KNOWLEDGE_FILE_ACCEPT,
  knowledgeFileDownloadKey,
  type KnowledgeFile,
} from '@ramassa/shared/knowledge';
import { FilePicker } from './file-picker';

export interface KnowledgeFileFieldProps {
  /** The file the saved document holds, if any. */
  readonly storedFile: KnowledgeFile | null;
  /** A file chosen here and not saved yet: it replaces the stored one at save. */
  readonly pickedFile: File | null;
  readonly disabled: boolean;
  readonly onSelect: (file: File) => void;
  readonly onDownload: (file: KnowledgeFile) => void;
}

export function KnowledgeFileField({
  storedFile,
  pickedFile,
  disabled,
  onSelect,
  onDownload,
}: KnowledgeFileFieldProps) {
  const { t, i18n } = useTranslation('knowledge');
  const sizes = useMemo(
    () => new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 }),
    [i18n.resolvedLanguage],
  );
  const shown =
    pickedFile === null
      ? storedFile === null
        ? null
        : { name: storedFile.name, size: storedFile.size }
      : { name: pickedFile.name, size: pickedFile.size };
  return (
    <Card className="flex flex-wrap items-center gap-3" data-testid="knowledge-file">
      <FilePicker
        appearance="button"
        label={shown === null ? t('chooseFile') : t('replaceFile')}
        accept={KNOWLEDGE_FILE_ACCEPT}
        onSelect={onSelect}
        disabled={disabled}
        testId="knowledge-file-input"
      />
      {shown === null ? null : (
        <span className="min-w-0 flex-1 truncate text-sm" data-testid="knowledge-file-name">
          <span className="font-medium">{shown.name}</span>
          <span className="text-muted-foreground"> · {formatFileSize(shown.size, sizes)}</span>
        </span>
      )}
      {pickedFile === null && storedFile !== null ? (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          data-testid="knowledge-file-download"
          onClick={() => onDownload(storedFile)}
        >
          {t(knowledgeFileDownloadKey(storedFile.contentType))}
        </Button>
      ) : null}
    </Card>
  );
}
