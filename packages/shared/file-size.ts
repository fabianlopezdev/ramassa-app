/**
 * A file's size as staff and players read it (RAPP-406, RAPP-1039): KB under
 * one megabyte, MB from there, in the reader's number format. The phone's
 * internal documents and the documents in Ajuda share it.
 */
export function formatFileSize(bytes: number, format: Intl.NumberFormat): string {
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) return `${format.format(Math.max(1, Math.round(kilobytes)))} KB`;
  return `${format.format(kilobytes / 1024)} MB`;
}
