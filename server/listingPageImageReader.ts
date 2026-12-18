import { isIP } from 'node:net';

// Separate from the native listing-page/visual limits. One reader stage occupies
// its existing worker, including CDN validation; no additional worker pool.
export const listingPageImageReaderLimits = {
  maxAttempts: 8,
  timeoutMs: 12_000,
  admissionDeadlineMs: 30_000,
  maxBytes: 1_000_000,
  maxImages: 3,
  maxImageBytes: 8_000_000,
  maxRedirects: 3,
};

/** Literal-address/local-host protection, without a DNS lookup or proxy. */
export function safePublicHttpsUrl(value: unknown, baseUrl?: string): string | null {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u0020\u007f]/.test(value.trim())) return null;
  try {
    const url = new URL(value.trim(), baseUrl);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const address = host.replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    if (!host.includes('.') && !isIP(address)) return null;
    if (/^(?:localhost|localhost\.localdomain|metadata\.google\.internal)$/.test(host)
      || /\.(?:localhost|local|internal|lan|home|localdomain)$/.test(host)) return null;
    if (isIP(address) === 4) {
      const [a, b] = address.split('.').map(Number);
      if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
        || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19))) return null;
    } else if (isIP(address) === 6) {
      // Only global unicast, excluding mapped/transition and documentation space.
      if (!/^[23][0-9a-f]{3}:/i.test(address) || /^(?:2001:(?:0:|db8:)|2002:)/i.test(address)) return null;
    } else if (host.includes(':') || !/^[a-z0-9.-]+$/.test(host)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Do not disclose credentials, signed queries or token-like path segments to a third party. */
export function safeReaderListingUrl(value: string): string | null {
  const safe = safePublicHttpsUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  if (url.hostname === 'r.jina.ai' || url.hostname.endsWith('.r.jina.ai') || url.hash) return null;
  for (const [key, val] of url.searchParams) {
    if (/(?:token|secret|password|passwd|api.?key|auth|credential|signature|session|jwt|cookie|email|access.?key|x-amz|x-goog)/i.test(key)
      || /^(?:key|sig|policy|code|samlresponse)$/i.test(key)
      || /(?:bearer\s|eyJ[A-Za-z0-9_-]+\.)/i.test(val) || val.length > 128) return null;
    // Even an innocuous key can contain a credential-bearing redirect. Do not
    // forward URL-valued parameters or nested sensitive assignments at all.
    let decoded = val;
    for (let depth = 0; depth < 3; depth++) {
      if (/(?:[a-z][a-z0-9+.-]*:)?\/\/|(?:^|[?&#;\s])(?:token|secret|password|passwd|api.?key|auth(?:orization)?|credential|signature|session|jwt|cookie|access.?key|x-amz[^=\s]*|x-goog[^=\s]*)\s*[=:]/i.test(decoded)) return null;
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        if (depth === 2) return null;
        decoded = next;
      } catch { return null; }
    }
  }
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return null; }
  if (/(?:token|secret|password|api[-_]?key|auth|session|credential)(?:[=/:]|$)/i.test(path)
    || path.split('/').some((part) => /^[A-Za-z0-9_+=.-]{48,}$/.test(part) && !part.includes('-'))
    || /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(path)) return null;
  return safe;
}

export class ImageRecoveryFailure extends Error {
  constructor(public readonly receipt: string) { super(receipt); }
}

export async function readBoundedBytes(response: Response, maxBytes: number, truncate = false): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length'));
  if (!truncate && Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel();
    throw new ImageRecoveryFailure('response exceeded byte limit');
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > maxBytes) {
        if (!truncate) throw new ImageRecoveryFailure('response exceeded byte limit');
        chunks.push(value.subarray(0, maxBytes - size));
        size = maxBytes;
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

export async function fetchPublicPage(
  initialUrl: string,
  init: RequestInit,
  onResolved?: (url: string) => void,
): Promise<{ response: Response; url: string }> {
  const safe = safePublicHttpsUrl(initialUrl);
  if (!safe) throw new ImageRecoveryFailure('unsafe listing URL');
  let url: string = safe;
  for (let redirects = 0; ; redirects++) {
    onResolved?.(url);
    const response: Response = await fetch(url, { ...init, redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer' });
    // A manual fetch must not silently change the destination behind validation.
    if (response.url && response.url !== url) {
      await response.body?.cancel();
      throw new ImageRecoveryFailure('unverified listing redirect');
    }
    if (![301, 302, 303, 307, 308].includes(response.status)) return { response, url };
    const location: string | null = response.headers.get('location');
    await response.body?.cancel();
    const next: string | null = location && safePublicHttpsUrl(location, url);
    if (!next || redirects >= listingPageImageReaderLimits.maxRedirects) throw new ImageRecoveryFailure('unsafe or excessive listing redirect');
    url = next;
  }
}

const FANATICS_CDNS = new Set(['dilxwvfkfup17.cloudfront.net', 'cdn-vault.fanaticscollect.com']);
const excludedImage = /\b(?:logo|icon|avatar|banner|placeholder|catalog|stock\s*(?:photo|image)|navigation|sponsor)\b/i;
const boundary = /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:similar\b|recommended\b|recommendations\b|related\b|you (?:may|might)\b|more .+ listings\b|other (?:items|listings)\b|sidebar\b|navigation\b|marketplace\s*$|services\s*$|images:\s*$)/im;
const normalizeTitle = (value: string) => value.toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9]+/g, ' ').trim();
const ownsTitle = (alt: string, title: string): boolean => {
  const tokens = [...new Set(normalizeTitle(title).split(' ').filter((token) => token.length > 2))];
  const words = new Set(normalizeTitle(alt).split(' '));
  return tokens.length >= 3 && tokens.filter((token) => words.has(token)).length >= Math.max(3, Math.ceil(tokens.length * 0.75));
};

/** Parse only the source-bound main listing gallery, never the appended image summary. */
export function extractReaderListingImages(markdown: string, listingUrl: string): string[] {
  const expected = safeReaderListingUrl(listingUrl);
  if (!expected) return [];
  const marker = markdown.indexOf('Markdown Content:');
  if (marker < 0) return [];
  const sources = [...markdown.matchAll(/^URL Source:\s*(\S+)\s*$/gm)];
  if (sources.length !== 1 || (sources[0].index ?? marker) >= marker || safeReaderListingUrl(sources[0][1]) !== expected) return [];
  let body = markdown.slice(marker + 'Markdown Content:'.length);
  const end = body.search(boundary);
  if (end >= 0) body = body.slice(0, end);
  const titleMatch = body.match(/^#\s+(.+)$/m);
  if (!titleMatch) return [];
  const title = titleMatch[1].trim();
  if (normalizeTitle(title).split(' ').length < 3) return [];
  const source = new URL(expected);
  const fanatics = /^(?:www\.)?fanaticscollect\.com$/.test(source.hostname)
    && /^\/(?:weekly|buy-now|premier)\/[^/]+\//.test(source.pathname);
  if (!fanatics && !/^\/(?:.*\/)?(?:item|itm|listing|listings|lot|lots|product|products|auction|auctions)\/[^/]+/i.test(source.pathname)) return [];
  const gallery: { url: string; thumbnail: boolean }[] = [];
  let explicitGallery = false;
  let beforeTitle = true;
  for (const line of body.split('\n')) {
    if (/^#\s/.test(line)) beforeTitle = false;
    if (/^#{2,6}\s+/.test(line)) explicitGallery = /^#{2,6}\s+(?:listing |product )?(?:photos|images|gallery)\s*$/i.test(line.trim());
    for (const match of line.matchAll(/!\[([^\]\n]*)\]\((https:\/\/[^\s<>]+?)\)(?=\s|\]|$)/g)) {
      const alt = match[1].replace(/^Image\s+[\d,]+:\s*/i, '');
      const url = safePublicHttpsUrl(match[2]);
      if (!url || excludedImage.test(alt) || /(?:^|[/_.-])(?:logo|icon|avatar|placeholder|banner|catalog|stock)(?:[/_.-]|$)/i.test(new URL(url).pathname)) continue;
      // Images that link to another listing are not this listing's gallery.
      const linkedTo = line.slice((match.index ?? 0) + match[0].length).match(/^\]\((https:\/\/[^\s)]+)\)/)?.[1];
      if (linkedTo && safePublicHttpsUrl(linkedTo) !== expected) continue;
      const thumbnail = /^thumbnail\s*\d*$/i.test(alt.trim());
      const titleOwned = ownsTitle(alt, title);
      if (fanatics) {
        if ((!beforeTitle && !explicitGallery) || !FANATICS_CDNS.has(new URL(url).hostname) || (!titleOwned && !(thumbnail && beforeTitle))) continue;
      } else if (!explicitGallery || beforeTitle || (!titleOwned && !/^(?:front|back|side\s*\d+|photo\s*\d+)$/i.test(alt.trim()))) continue;
      if (!gallery.some((entry) => entry.url === url)) gallery.push({ url, thumbnail });
    }
  }
  const primary = gallery.filter((entry) => !entry.thumbnail);
  return (primary.length ? primary : gallery).slice(0, listingPageImageReaderLimits.maxImages).map((entry) => entry.url);
}

function supportedImage(bytes: Uint8Array, contentType: string): boolean {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (/^image\/jpe?g$/.test(contentType)) return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === 'image/png') return bytes.length >= 24 && bytes.subarray(0, 8).every((value, i) => value === [137, 80, 78, 71, 13, 10, 26, 10][i]) && ascii(12, 16) === 'IHDR';
  if (contentType === 'image/webp') return bytes.length >= 16 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' && /^VP8[ LX]$/.test(ascii(12, 16));
  if (contentType === 'image/gif') return bytes.length >= 10 && /^(?:GIF87a|GIF89a)$/.test(ascii(0, 6));
  return false;
}

export type ReaderImageResult = { imageUrls: string[]; reason?: string };
export async function fetchReaderListingImages(listingUrl: string): Promise<ReaderImageResult> {
  const url = safeReaderListingUrl(listingUrl);
  if (!url) return { imageUrls: [], reason: 'reader skipped: listing URL is not public or contains sensitive fields' };
  const signal = AbortSignal.timeout(listingPageImageReaderLimits.timeoutMs);
  try {
    const readerUrl = `https://r.jina.ai/${url}`;
    const response = await fetch(readerUrl, {
      method: 'GET', headers: { Accept: 'text/plain', 'X-With-Images-Summary': 'true' },
      redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer', signal,
    });
    if (response.url && response.url !== readerUrl) {
      await response.body?.cancel();
      return { imageUrls: [], reason: 'reader returned an unverified redirect' };
    }
    if (!response.ok) { await response.body?.cancel(); return { imageUrls: [], reason: `reader returned HTTP ${response.status}` }; }
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (!/^text\/(?:plain|markdown)(?:;|$)/.test(contentType)) {
      await response.body?.cancel();
      return { imageUrls: [], reason: 'reader did not return supported text' };
    }
    const markdown = new TextDecoder().decode(await readBoundedBytes(response, listingPageImageReaderLimits.maxBytes));
    const candidates = extractReaderListingImages(markdown, url);
    if (!candidates.length) return { imageUrls: [], reason: 'reader contained no source-bound listing gallery' };
    const imageUrls: string[] = [];
    for (const candidate of candidates) {
      try {
        const { response: image } = await fetchPublicPage(candidate, { method: 'GET', headers: { Accept: 'image/jpeg,image/png,image/webp,image/gif' }, signal });
        const type = image.headers.get('content-type')?.toLowerCase().split(';')[0].trim() ?? '';
        if (!image.ok || !/^image\/(?:jpe?g|png|webp|gif)$/.test(type)) { await image.body?.cancel(); continue; }
        const bytes = await readBoundedBytes(image, listingPageImageReaderLimits.maxImageBytes);
        if (supportedImage(bytes, type)) imageUrls.push(candidate);
      } catch {
        // A rejected gallery image cannot authorize a generic substitute.
      }
      if (signal.aborted) break;
    }
    return imageUrls.length ? { imageUrls } : { imageUrls: [], reason: 'reader gallery images could not be validated' };
  } catch (error) {
    return { imageUrls: [], reason: error instanceof ImageRecoveryFailure ? `reader ${error.receipt}` : signal.aborted || (error instanceof Error && /^(?:AbortError|TimeoutError)$/.test(error.name)) ? 'reader request timed out' : 'reader request failed' };
  }
}
