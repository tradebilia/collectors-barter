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
  method: 'provider_field' | 'listing_page_fallback' | 'unavailable';
  reason?: string;
};

const IMAGE_PAGE_TIMEOUT_MS = 5_000;
const IMAGE_PAGE_MAX_BYTES = 1_000_000;
const IMAGE_PAGE_MAX_CANDIDATES = 32;
const IMAGE_PAGE_CONCURRENCY = 4;
const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', '0.0.0.0']);

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function safeHttpsUrl(value: unknown, baseUrl?: string): string | null {
  const raw = text(value);
  if (!raw || /^data:|^javascript:/i.test(raw)) return null;
  try {
    const parsed = new URL(raw, baseUrl);
    const hostname = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || BLOCKED_HOSTNAMES.has(hostname)
      || hostname.endsWith('.localhost') || hostname.endsWith('.local')) return null;
    if (/^(?:127\.|10\.|192\.168\.|169\.254\.)/.test(hostname) || hostname === '::1' || hostname.startsWith('fc') || hostname.startsWith('fd')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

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
  try {
    const response = await fetch(url, {
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Tradebilia Test AI image fallback/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(IMAGE_PAGE_TIMEOUT_MS),
    });
    if (!response.ok) return { imageUrl: null, method: 'unavailable', reason: `listing page returned HTTP ${response.status}` };
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      return { imageUrl: null, method: 'unavailable', reason: 'listing URL did not return HTML' };
    }
    const html = (await response.text()).slice(0, IMAGE_PAGE_MAX_BYTES);
    const imageUrl = extractListingPageImageUrl(html, response.url || url);
    return imageUrl
      ? { imageUrl, method: 'listing_page_fallback' }
      : { imageUrl: null, method: 'unavailable', reason: 'listing page contained no supported image metadata' };
  } catch (error) {
    return { imageUrl: null, method: 'unavailable', reason: error instanceof Error ? error.name : 'listing page fetch failed' };
  }
}

export async function enrichListingPageImages<T extends ListingImageCandidate>(
  listings: T[],
  options: { recoverAllCandidates?: boolean } = {},
): Promise<T[]> {
  const output = listings.map((listing) => ({ ...listing }));
  const missingImages = output
    .map((listing, index) => ({ listing, index, providerImage: firstProviderImage(listing), url: pageUrl(listing) }))
    .filter((entry) => !entry.providerImage && entry.url);
  // Mandatory exact-comparable review must attempt recovery for every captured
  // occurrence, independent of metadata score or position. This does not acquire
  // more candidates or alter the per-request timeout, byte bound or concurrency.
  // Other callers retain their existing bounded recovery behavior.
  const pending = options.recoverAllCandidates ? missingImages : missingImages.slice(0, IMAGE_PAGE_MAX_CANDIDATES);
  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      const entry = pending[cursor++];
      if (!entry?.url) continue;
      const result = await fetchListingPageImage(entry.url);
      if (result.imageUrl) {
        output[entry.index] = {
          ...output[entry.index],
          imageUrl: result.imageUrl,
          imageUrls: [result.imageUrl],
          imageAvailability: 'available',
          imageRetrieval: { method: result.method, listingUrl: entry.url, imageUrl: result.imageUrl },
        };
      } else {
        output[entry.index] = {
          ...output[entry.index],
          imageRetrieval: { method: result.method, listingUrl: entry.url, reason: result.reason },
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
