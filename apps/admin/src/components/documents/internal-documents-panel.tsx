/**
 * Documents interns (RAPP-64): the club's private files, insurance forms and
 * material inventory. A tab of Configuració until RAPP-1004 gave it its own
 * page under Organització.
 */

import { loadAuthenticatedMediaObjectUrl } from '@/components/content/authenticated-media-image';
import { FilePicker } from '@/components/content/file-picker';
import { MessageToast } from '@/components/layout/message-toast';
import { Page, PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, TableCard } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { fileContentType } from '@/lib/file-content-type';
import { mediaWorkerUrl } from '@/lib/media-worker';
import { Search } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AppError } from '@ramassa/shared/errors';
import type { InternalDocument } from '@ramassa/shared/organization-settings';
import { uploadFile } from '@ramassa/shared/upload-client';

interface InternalDocumentsPanelProps {
  readonly documents: readonly InternalDocument[];
  readonly documentQuery: string;
  readonly accessToken: string | undefined;
  /** "Take photo with phone" for a document (RAPP-254). */
  readonly photoHandoff: ReactNode;
  readonly onRegisterDocument: (input: {
    readonly objectKey: string;
    readonly name: string;
    readonly contentType: string;
    readonly fileSize: number;
  }) => Promise<void>;
  readonly onSearchDocuments: (query: string) => Promise<void>;
}

type PendingAction = 'document' | 'download';

const SEARCH_DEBOUNCE_MS = 300;

const DOCUMENT_TYPES =
  'application/pdf,image/jpeg,image/png,image/webp,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function InternalDocumentsPanel({
  documents,
  documentQuery,
  accessToken,
  photoHandoff,
  onRegisterDocument,
  onSearchDocuments,
}: InternalDocumentsPanelProps) {
  const { t } = useTranslation('settings');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [query, setQuery] = useState(documentQuery);
  const [file, setFile] = useState<File | null>(null);
  const searchId = useId();

  useEffect(() => setQuery(documentQuery), [documentQuery]);

  // The list follows the typing, as the participants search does.
  useEffect(() => {
    if (query.trim() === documentQuery.trim()) return;
    const timer = setTimeout(() => void onSearchDocuments(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, documentQuery, onSearchDocuments]);

  async function run(action: PendingAction, operation: () => Promise<void>, success?: string) {
    setPending(action);
    setMessage(null);
    try {
      await operation();
      setMessage(success ? { kind: 'success', text: success } : null);
    } catch (error) {
      setMessage({
        kind: 'error',
        text: error instanceof Error && error.message.length > 0 ? error.message : t('actionError'),
      });
    } finally {
      setPending(null);
    }
  }

  function submitDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file === null || file.size === 0) return;
    void run(
      'document',
      async () => {
        if (accessToken === undefined || mediaWorkerUrl.length === 0) throw new AppError('AUTH-2');
        const contentType = fileContentType(file);
        const uploaded = await uploadFile({
          mediaWorkerUrl,
          accessToken,
          folder: 'documents',
          file: { data: file, contentType, byteLength: file.size },
        });
        if (!uploaded.ok) throw uploaded.error;
        await onRegisterDocument({
          objectKey: uploaded.value.objectKey,
          name: file.name,
          contentType,
          fileSize: file.size,
        });
        setFile(null);
      },
      t('documentUploaded'),
    );
  }

  function downloadDocument(document: InternalDocument) {
    void run('download', async () => {
      if (accessToken === undefined || mediaWorkerUrl.length === 0) throw new AppError('AUTH-2');
      const objectUrl = await loadAuthenticatedMediaObjectUrl({
        objectKey: document.object_key,
        mediaWorkerUrl,
        accessToken,
      });
      const anchor = window.document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = document.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    });
  }

  return (
    <Page data-testid="internal-documents">
      <PageHeader title={t('documentsTitle')} />

      <MessageToast message={message} onClose={() => setMessage(null)} />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSearchDocuments(query);
        }}
      >
        <Field>
          <FieldLabel htmlFor={searchId} className="sr-only">
            {t('documentSearch')}
          </FieldLabel>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={searchId}
              type="search"
              value={query}
              placeholder={t('documentSearch')}
              className="ps-9"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </Field>
      </form>
      <Card asChild className="grid gap-3">
        <form onSubmit={submitDocument} data-testid="document-upload-form">
          <Field>
            <div className="flex flex-wrap items-center gap-2">
              <FilePicker
                appearance="button"
                label={t('chooseDocument')}
                accept={DOCUMENT_TYPES}
                onSelect={setFile}
                disabled={pending !== null}
                testId="internal-document-file"
              />
              <Button type="submit" disabled={pending !== null || file === null}>
                {pending === 'document' ? t('working') : t('documentUpload')}
              </Button>
              {photoHandoff}
              {file === null ? null : (
                <span className="min-w-0 truncate text-sm text-muted-foreground">{file.name}</span>
              )}
            </div>
            <FieldDescription>{t('documentHelp')}</FieldDescription>
          </Field>
        </form>
      </Card>
      {documents.length === 0 ? (
        <Card asChild className="text-sm text-muted-foreground">
          <p>{documentQuery.trim().length === 0 ? t('documentsNone') : t('documentsEmpty')}</p>
        </Card>
      ) : (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('documentUpload')}</TableHead>
                <TableHead>{t('email')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((document) => (
                <TableRow key={document.id}>
                  <TableCell>
                    <span className="font-medium">{document.name}</span>
                    <br />
                    <span className="text-xs text-muted-foreground">
                      {document.content_type} · {Math.ceil(document.file_size / 1024)} KB
                    </span>
                  </TableCell>
                  <TableCell>{document.uploader_name}</TableCell>
                  <TableCell>
                    <TableActions>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => downloadDocument(document)}
                        disabled={pending !== null}
                      >
                        {t('download')}
                      </Button>
                    </TableActions>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      )}
    </Page>
  );
}
