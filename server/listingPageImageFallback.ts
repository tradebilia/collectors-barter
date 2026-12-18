import { fetchPublicPage, fetchReaderListingImages, ImageRecoveryFailure, listingPageImageReaderLimits, readBoundedBytes, safePublicHttpsUrl, safeReaderListingUrl } from './listingPageImageReader';

export { listingPageImageReaderLimits } from './listingPageImageReader';

type ListingImageCandidate = {
  imageUrl?: unknown;
  imageUrls?: unknown;
  thumbnailUrl?: unknown;
  url?: unknown;
  itemUrl?: unknown;
  itemWebUrl?: unknown;
  permalink?: unknown;
  link?: unknown;
  [key: string]: unknown;
};

type ImageFallbackResult = {
  imageUrl: string | null;
  method: 'provider_field' | 'listing_page_fallback' | 'listing_reader_fallback' | 'unavailable';
  imageUrls?: string[];
  resolvedListingUrl?: string;
  readerAllowed?: boolean;
  directReason?: string;
  reason?: string;
};

const IMAGE_PAGE_TIMEOUT_MS = 5_000;
const IMAGE_PAGE_MAX_BYTES = 1_000_000;
const IMAGE_PAGE_MAX_CANDIDATES = 32;
const IMAGE_PAGE_CONCURRENCY = 4;

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

const safeHttpsUrl = safePublicHttpsUrl;

function firstProviderImage(record: ListingImageCandidate): string | null {
  const values: unknown[] = [record.imageUrl, record.thumbnailUrl, record.image_url, record.thumbnail_url];
  if (Array.isArray(record.imageUrls)) values.push(...record.imageUrls);
  for (const value of values) {
    const candidate = value && typeof value === 'object' ? (value as Record<string, unknown>).url ?? (value as Record<string, unknown>).src : value;
    const url = safeHttpsUrl(candidate);
    if (url) return url;
  }
  return null;
}

function pageUrl(record: ListingImageCandidate): string | null {
  for (const value of [record.url, record.itemUrl, record.itemWebUrl, record.permalink, record.link]) {
    const url = safeHttpsUrl(value);
    if (url) return url;
  }
  return null;
}

function extractMetaImages(html: string, baseUrl: string): string[] {
  const candidates: string[] = [];
  const metaPattern = /<meta\b[^>]*\b(?:property|name)\s*=\s*["']([^"']+)["'][^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*>/gi;
  const reversedMetaPattern = /<meta\b[^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*\b(?:property|name)\s*=\s*["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(metaPattern)) {
    if (/^(?:og:image(?::secure_url)?|twitter:image(?::src)?)$/i.test(match[1])) candidates.push(match[2]);
  }
  for (const match of html.matchAll(reversedMetaPattern)) {
    if (/^(?:og:image(?::secure_url)?|twitter:image(?::src)?)$/i.test(match[2])) candidates.push(match[1]);
  }
  return candidates.map((value) => safeHttpsUrl(decodeHtml(value), baseUrl)).filter((value): value is string => Boolean(value));
}

function extractJsonLdImages(html: string, baseUrl: string): string[] {
  const images: string[] = [];
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const value: unknown = JSON.parse(match[1].trim());
      const visit = (node: unknown) => {
        if (typeof node === 'string') {
          const url = safeHttpsUrl(node, baseUrl);
          if (url && /\.(?:jpe?g|png|webp)(?:[?#]|$)/i.test(url)) images.push(url);
        } else if (Array.isArray(node)) node.forEach(visit);
        else if (node && typeof node === 'object') {
          const record = node as Record<string, unknown>;
          for (const key of ['image', 'contentUrl', 'thumbnailUrl']) if (key in record) visit(record[key]);
        }
      };
      visit(value);
    } catch {
      // Invalid JSON-LD is not a retrieval failure; continue to meta/img parsing.
    }
  }
  return images;
}

function extractHtmlImages(html: string, baseUrl: string): string[] {
  const images: string[] = [];
  const imagePattern = /<(?:img|source)\b[^>]*\b(?:src|data-src|data-original|srcset)\s*=\s*["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(imagePattern)) {
    const first = match[1].split(',')[0]?.trim().split(/\s+/)[0];
    const url = safeHttpsUrl(decodeHtml(first ?? ''), baseUrl);
    if (url) images.push(url);
  }
  return images;
}

export function extractListingPageImageUrl(html: string, listingUrl: string): string | null {
  const candidates = [
    ...extractMetaImages(html, listingUrl),
    ...extractJsonLdImages(html, listingUrl),
    ...extractHtmlImages(html, listingUrl),
  ];
  return Array.from(new Set(candidates))[0] ?? null;
}

async function fetchListingPageImage(url: string): Promise<ImageFallbackResult> {
  let resolvedListingUrl = url;
  const unavailable = (reason: string, readerAllowed = true): ImageFallbackResult => ({ imageUrl: null, method: 'unavailable', reason, resolvedListingUrl, readerAllowed });
  try {
    const { response } = await fetchPublicPage(url, {
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Tradebilia Test AI image fallback/1.0' },
      signal: AbortSignal.timeout(IMAGE_PAGE_TIMEOUT_MS),
    }, (resolved) => { resolvedListingUrl = resolved; });
    if (!response.ok) {
      await response.body?.cancel();
      return unavailable(`listing page returned HTTP ${response.status}`);
    }
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      await response.body?.cancel();
      return unavailable('listing URL did not return HTML');
    }
    const html = new TextDecoder().decode(await readBoundedBytes(response, IMAGE_PAGE_MAX_BYTES, true));
    const imageUrl = extractListingPageImageUrl(html, resolvedListingUrl);
    return imageUrl
      ? { imageUrl, method: 'listing_page_fallback', resolvedListingUrl }
      : unavailable('listing page contained no supported image metadata');
  } catch (error) {
    return error instanceof ImageRecoveryFailure
      ? unavailable(error.receipt, false)
      : unavailable(error instanceof Error && /^(?:AbortError|TimeoutError)$/.test(error.name) ? 'listing page request timed out' : 'listing page request failed');
  }
}

export async function enrichListingPageImages<T extends ListingImageCandidate>(
  listings: T[],
): Promise<T[]> {
  const readerAdmissionDeadline = Date.now() + listingPageImageReaderLimits.admissionDeadlineMs;
  let readerAttempts = 0;
  const output = listings.map((listing) => ({ ...listing }));
  const pending = output
    .map((listing, index) => ({ listing, index, providerImage: firstProviderImage(listing), url: pageUrl(listing) }))
    .filter((entry) => !entry.providerImage && entry.url)
    .slice(0, IMAGE_PAGE_MAX_CANDIDATES);
  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      const entry = pending[cursor++];
      if (!entry?.url) continue;
      let result = await fetchListingPageImage(entry.url);
      if (!result.imageUrl) {
        const readerUrl = result.resolvedListingUrl ?? entry.url;
        const directReason = result.reason;
        let readerReason: string;
        if (result.readerAllowed === false) readerReason = 'reader skipped: unverified redirect';
        else if (!safeReaderListingUrl(entry.url) || !safeReaderListingUrl(readerUrl)) readerReason = 'reader skipped: listing URL is not public or contains sensitive fields';
        else if (/^(?:www\.)?showme\.cards$/.test(new URL(readerUrl).hostname)) readerReason = 'reader skipped: shortlink final URL unresolved';
        else if (readerAttempts >= listingPageImageReaderLimits.maxAttempts) readerReason = 'reader attempt budget exhausted';
        else if (Date.now() >= readerAdmissionDeadline) readerReason = 'reader admission deadline reached';
        else {
          readerAttempts++;
          const reader = await fetchReaderListingImages(readerUrl);
          if (reader.imageUrls.length) {
            result = { ...result, method: 'listing_reader_fallback', imageUrl: reader.imageUrls[0], imageUrls: reader.imageUrls, directReason };
          }
          readerReason = reader.reason ?? 'reader unavailable';
        }
        if (!result.imageUrl) result = { ...result, directReason, reason: `${directReason}; ${readerReason}` };
      }
      const resolved = result.resolvedListingUrl && result.resolvedListingUrl !== entry.url ? { resolvedListingUrl: result.resolvedListingUrl } : {};
      if (result.imageUrl) {
        const imageUrls = result.imageUrls ?? [result.imageUrl];
        output[entry.index] = {
          ...output[entry.index],
          imageUrl: result.imageUrl,
          imageUrls,
          imageAvailability: 'available',
          imageRetrieval: { method: result.method, listingUrl: entry.url, imageUrl: result.imageUrl, ...(result.method === 'listing_reader_fallback' ? { imageUrls, directReason: result.directReason } : {}), ...resolved },
        };
      } else {
        output[entry.index] = {
          ...output[entry.index],
          imageRetrieval: { method: result.method, listingUrl: entry.url, reason: result.reason, directReason: result.directReason, ...resolved },
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(IMAGE_PAGE_CONCURRENCY, pending.length) }, worker));
  return output;
}

export const listingPageImageFallbackLimits = {
  timeoutMs: IMAGE_PAGE_TIMEOUT_MS,
  maxBytes: IMAGE_PAGE_MAX_BYTES,
  maxCandidates: IMAGE_PAGE_MAX_CANDIDATES,
  concurrency: IMAGE_PAGE_CONCURRENCY,
};
