/**
 * Opening a stored file on the phone: an internal document (RAPP-406) or the
 * PDF, Word or Excel file of a document in Ajuda (RAPP-1039). The file is fetched through the
 * media Worker with the person's session and handed to the system share
 * sheet, which shows the file and lets her keep it (Files, Drive, mail). The
 * copy on the phone is deleted when the sheet closes. On the web build the
 * file downloads instead.
 */
import { AppError } from '@ramassa/shared/errors';
import { buildMediaObjectUrl } from '@ramassa/shared/upload-client';
import { documentFileName, documentUti } from './document-file';
import { shareFile } from './share-file';
import { mobileClientEnv, supabase } from './supabase';

export interface StoredDocument {
  readonly objectKey: string;
  readonly name: string;
  readonly contentType: string;
}

export async function sessionAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session === null) throw new AppError('AUTH-2');
  return data.session.access_token;
}

export function mediaWorkerUrl(): string {
  const url = mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL;
  if (url === undefined) throw new AppError('UPLOAD-1');
  return url;
}

export async function openStoredDocument(
  document: StoredDocument,
  dialogTitle: string,
): Promise<void> {
  const response = await fetch(buildMediaObjectUrl(mediaWorkerUrl(), document.objectKey), {
    headers: { authorization: `Bearer ${await sessionAccessToken()}` },
  });
  if (!response.ok) throw new AppError('UPLOAD-1');
  await shareFile({
    name: documentFileName(document.name),
    content: new Uint8Array(await response.arrayBuffer()),
    mimeType: document.contentType,
    uti: documentUti(document.contentType),
    dialogTitle,
  });
}
