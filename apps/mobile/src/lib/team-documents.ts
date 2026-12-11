/**
 * Internal documents on the phone (RAPP-406), for `settings.documents`
 * holders, as the documents tab of the web admin's Settings: a search over
 * the organization's private documents, opening one, and adding one. A
 * document is fetched through the media Worker with the person's session and
 * handed to the share sheet, which deletes it from the phone afterwards; one
 * is added from the phone's files, uploaded to the documents folder and then
 * registered. The database checks `settings.documents` on both.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { useAuth } from '@ramassa/shared/auth';
import {
  registerInternalDocument,
  searchInternalDocuments,
  type InternalDocument,
} from '@ramassa/shared/organization-settings';
import { UPLOAD_CONTENT_TYPES, uploadContentTypeSchema } from '@ramassa/shared/schemas';
import { mediaWorkerUrl, openStoredDocument, sessionAccessToken } from './open-stored-document';
import { readFileBytes } from './read-file-bytes';
import { supabase } from './supabase';
import { uploadFile } from './uploads';

const documentsRoot = (userId: string) => ['team', userId, 'documents'] as const;

export function useInternalDocuments(query: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...documentsRoot(user?.id ?? 'signed-out'), query],
    queryFn: () => searchInternalDocuments(supabase, query),
    enabled: user !== null,
    placeholderData: keepPreviousData,
  });
}

export function useDocumentActions(dialogTitle: string) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const open = useMutation({
    mutationFn: (document: InternalDocument) =>
      openStoredDocument(
        { objectKey: document.object_key, name: document.name, contentType: document.content_type },
        dialogTitle,
      ),
  });

  /** Resolves false when the person closes the picker without a file. */
  const add = useMutation({
    mutationFn: async (): Promise<boolean> => {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [...UPLOAD_CONTENT_TYPES].filter((type) => !type.startsWith('video/')),
        copyToCacheDirectory: true,
      });
      const asset = picked.canceled ? undefined : picked.assets[0];
      if (asset === undefined) return false;
      const contentType = uploadContentTypeSchema.parse(asset.mimeType);
      const bytes = await readFileBytes(asset.uri);
      const uploaded = await uploadFile({
        mediaWorkerUrl: mediaWorkerUrl(),
        accessToken: await sessionAccessToken(),
        folder: 'documents',
        file: { data: bytes, contentType, byteLength: bytes.byteLength },
      });
      if (!uploaded.ok) throw uploaded.error;
      await registerInternalDocument(supabase, {
        objectKey: uploaded.value.objectKey,
        name: asset.name,
        contentType,
        fileSize: bytes.byteLength,
      });
      return true;
    },
    onSuccess: (added) => {
      if (!added) return undefined;
      return queryClient.invalidateQueries({ queryKey: documentsRoot(user?.id ?? 'signed-out') });
    },
  });

  return { open, add };
}
