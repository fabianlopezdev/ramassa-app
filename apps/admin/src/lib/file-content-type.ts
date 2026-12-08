import { uploadContentTypeSchema, type UploadContentType } from '@ramassa/shared/schemas';

/**
 * The upload type of a picked file, refused when the media worker does not
 * take it. Shared by the logo in Configuració and the internal documents
 * (RAPP-1004).
 */
export function fileContentType(file: File): UploadContentType {
  return uploadContentTypeSchema.parse(file.type);
}
