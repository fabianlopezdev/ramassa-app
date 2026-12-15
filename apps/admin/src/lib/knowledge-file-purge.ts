/**
 * Asks the media Worker to delete the files help documents no longer use
 * (RAPP-1076): after a save that removed or replaced a file, and after a
 * document is deleted. The database keeps the list, so a failure here is
 * retried by the next call.
 */

import { purgeRemovedKnowledgeFiles } from '@ramassa/shared/upload-client';
import { mediaWorkerUrl } from './media-worker';
import { supabase } from './supabase';

export async function purgeRemovedKnowledgeFilesQuietly(): Promise<void> {
  if (mediaWorkerUrl.length === 0) return;
  const { data } = await supabase.auth.getSession();
  if (data.session === null) return;
  await purgeRemovedKnowledgeFiles({ mediaWorkerUrl, accessToken: data.session.access_token });
}
