/** Public offered-lot raster photos only; never normalize away ambiguous URL syntax. */
export function normalizeComicConnectThumbnailSource(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  // Match the original string rather than URL(), which can erase credentials,
  // default ports, traversal, whitespace, backslashes and percent escapes.
  const match = /^https:\/\/www\.comicconnect\.com\/coverimages\/(?:gallery425|gallery800)\/([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(value);
  if (!match || match[0] !== value) return null;
  const filename = match[1];
  if (filename.length > 255 || filename.includes("..") || !/\.(?:jpe?g|png|webp|gif)$/i.test(filename)) return null;
  return value;
}

/** Rewrite rendered src only. Unsupported originals preserve previous behavior. */
export function comicConnectThumbnailUrl(value: string): string {
  const source = normalizeComicConnectThumbnailSource(value);
  return source === null
    ? value
    : `/api/test-ai/comicconnect-thumbnail?src=${encodeURIComponent(source)}`;
}
