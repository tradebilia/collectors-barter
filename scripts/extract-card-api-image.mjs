#!/usr/bin/env node

/**
 * Read-only candidate-image audit for a linked Card API marketplace page.
 *
 * Usage:
 *   node scripts/extract-card-api-image.mjs <http(s)://listing-url>
 *   node scripts/extract-card-api-image.mjs <url> --timeout-ms 20000 --max-bytes 4000000
 *
 * The script intentionally does not use credentials, cookies, browser automation,
 * proxies, or access-control bypasses. It reports fetch failures as JSON rather
 * than treating an unreachable page as an image-less page.
 */

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 4_000_000;
const DEFAULT_MAX_REDIRECTS = 5;
const USER_AGENT = 'TradebiliaCardApiImageAudit/1.0 (read-only; credential-free)';

function usage(message) {
  if (message) console.error(`error: ${message}`);
  console.error('usage: node scripts/extract-card-api-image.mjs <http(s)://listing-url> [--timeout-ms N] [--max-bytes N]');
  process.exitCode = 2;
}

function parseArgs(argv) {
  const positional = [];
  const options = { timeoutMs: DEFAULT_TIMEOUT_MS, maxBytes: DEFAULT_MAX_BYTES };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--timeout-ms' || value === '--max-bytes') {
      const raw = argv[++index];
      const parsed = Number(raw);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) return usage(`${value} must be a positive integer`);
      if (value === '--timeout-ms') options.timeoutMs = parsed;
      else options.maxBytes = parsed;
    } else if (value.startsWith('--')) {
      return usage(`unknown option ${value}`);
    } else {
      positional.push(value);
    }
  }
  if (positional.length !== 1) return usage('exactly one URL is required');
  let url;
  try {
    url = new URL(positional[0]);
  } catch {
    return usage('URL must be absolute');
  }
  if (!['http:', 'https:'].includes(url.protocol)) return usage('URL must use http or https');
  return { url: url.toString(), ...options };
}

function decodeHtml(value) {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x2F;|&#47;/gi, '/');
}

function cleanCandidate(value) {
  if (typeof value !== 'string') return null;
  const decoded = decodeHtml(value).trim().replace(/^['"]|['"]$/g, '');
  if (!decoded || /^(?:data:|blob:|javascript:|about:|#)/i.test(decoded)) return null;
  return decoded;
}

function resolveHttpUrl(value, pageUrl) {
  const candidate = cleanCandidate(value);
  if (!candidate) return null;
  try {
    const resolved = new URL(candidate, pageUrl);
    return ['http:', 'https:'].includes(resolved.protocol) ? resolved.toString() : null;
  } catch {
    return null;
  }
}

function add(found, value, source, pageUrl) {
  const url = resolveHttpUrl(value, pageUrl);
  if (!url) return;
  const existing = found.find((entry) => entry.url === url);
  if (existing) {
    if (!existing.sources.includes(source)) existing.sources.push(source);
    return;
  }
  found.push({ url, sources: [source] });
}

function attributes(tag) {
  const result = {};
  const pattern = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let match;
  while ((match = pattern.exec(tag))) result[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  return result;
}

function addSrcset(found, value, source, pageUrl) {
  for (const entry of String(value ?? '').split(',')) {
    const candidate = entry.trim().replace(/\s+[\d.]+(?:w|x)\s*$/i, '').trim();
    add(found, candidate, source, pageUrl);
  }
}

const IMAGE_KEYS = new Set([
  'image', 'images', 'imageurl', 'image_url', 'imageurls', 'image_urls',
  'thumbnail', 'thumbnailurl', 'thumbnail_url', 'thumbnails', 'src', 'srcset',
  'photo', 'photos', 'picture', 'pictures', 'gallery', 'galleryimages',
  'gallery_images', 'media', 'mediaurl', 'media_url', 'ogimage', 'og_image',
]);

function walkJson(value, path, found, pageUrl, depth = 0) {
  if (depth > 12 || value == null) return;
  if (typeof value === 'string') {
    const keyPath = path.split('.').at(-1)?.replace(/\[\d+\]$/, '').toLowerCase() ?? '';
    if (IMAGE_KEYS.has(keyPath)) add(found, value, `json-ld:${path}`, pageUrl);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkJson(item, `${path}[${index}]`, found, pageUrl, depth + 1));
    return;
  }
  if (typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key;
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (typeof child === 'string' && IMAGE_KEYS.has(normalizedKey)) add(found, child, `json-ld:${childPath}`, pageUrl);
    else walkJson(child, childPath, found, pageUrl, depth + 1);
  }
}

function extractImages(html, pageUrl) {
  const found = [];
  const metaPattern = /<meta\b[^>]*>/gi;
  for (const tag of html.match(metaPattern) ?? []) {
    const attrs = attributes(tag);
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop ?? '').toLowerCase();
    if (/^(?:og:image(?::secure_url|:url)?|twitter:image(?::src)?|image|thumbnail)$/i.test(key)) {
      add(found, attrs.content, `meta:${key}`, pageUrl);
    }
  }

  const linkPattern = /<link\b[^>]*>/gi;
  for (const tag of html.match(linkPattern) ?? []) {
    const attrs = attributes(tag);
    const rel = (attrs.rel ?? '').toLowerCase();
    if (/image|preload/.test(rel) && attrs.href) add(found, attrs.href, `link:${rel}`, pageUrl);
  }

  const imagePattern = /<(?:img|source)\b[^>]*>/gi;
  for (const tag of html.match(imagePattern) ?? []) {
    const attrs = attributes(tag);
    if (attrs.src) add(found, attrs.src, `html:${tag.slice(1, tag.indexOf(' ') > 0 ? tag.indexOf(' ') : tag.indexOf('>'))}:src`, pageUrl);
    if (attrs.srcset) addSrcset(found, attrs.srcset, 'html:srcset', pageUrl);
    if (attrs['data-src']) add(found, attrs['data-src'], 'html:data-src', pageUrl);
    if (attrs['data-lazy-src']) add(found, attrs['data-lazy-src'], 'html:data-lazy-src', pageUrl);
    if (attrs['data-image']) add(found, attrs['data-image'], 'html:data-image', pageUrl);
  }

  const jsonLdPattern = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let jsonMatch;
  while ((jsonMatch = jsonLdPattern.exec(html))) {
    try { walkJson(JSON.parse(jsonMatch[1].trim()), '$', found, pageUrl); } catch { /* malformed JSON-LD is ignored */ }
  }

  // Next.js/React/GraphQL pages often serialize image fields outside JSON-LD.
  const fieldPattern = /["']([A-Za-z][\w:-]*(?:image|photo|thumbnail|picture|gallery|media)[\w:-]*)["']\s*:\s*["']([^"']+)["']/gi;
  let fieldMatch;
  while ((fieldMatch = fieldPattern.exec(html))) add(found, fieldMatch[2], `page-data:${fieldMatch[1]}`, pageUrl);

  return found;
}

async function fetchHtml(startUrl, timeoutMs, maxBytes) {
  let current = startUrl;
  const redirects = [];
  for (let hop = 0; hop <= DEFAULT_MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetch(current, {
        redirect: 'manual',
        headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': USER_AGENT },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (hop === DEFAULT_MAX_REDIRECTS) throw new Error(`redirect limit exceeded (${DEFAULT_MAX_REDIRECTS})`);
      const location = response.headers.get('location');
      if (!location) throw new Error(`HTTP ${response.status} redirect without Location`);
      const next = new URL(location, current);
      if (!['http:', 'https:'].includes(next.protocol)) throw new Error(`unsafe redirect protocol: ${next.protocol}`);
      if (new URL(current).protocol === 'https:' && next.protocol !== 'https:') throw new Error('refused HTTPS-to-HTTP downgrade redirect');
      redirects.push({ from: current, to: next.toString(), status: response.status });
      current = next.toString();
      continue;
    }
    const contentType = response.headers.get('content-type') ?? '';
    const reader = response.body?.getReader();
    if (!reader) throw new Error('response body unavailable');
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) throw new Error(`response exceeded max bytes (${maxBytes})`);
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { status: response.status, finalUrl: current, contentType, html: new TextDecoder().decode(bytes), redirects };
  }
  throw new Error('unreachable redirect state');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options) return;
  const result = { requestedUrl: options.url, fetchedAt: new Date().toISOString(), fetch: null, images: [], error: null };
  try {
    const page = await fetchHtml(options.url, options.timeoutMs, options.maxBytes);
    result.fetch = { status: page.status, finalUrl: page.finalUrl, contentType: page.contentType, bytes: Buffer.byteLength(page.html), redirects: page.redirects };
    if (!/html|xhtml/i.test(page.contentType) && page.status >= 200 && page.status < 300) {
      result.error = `response is not HTML (${page.contentType || 'unknown content type'})`;
    } else {
      result.images = extractImages(page.html, page.finalUrl);
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.error || !result.fetch || result.fetch.status < 200 || result.fetch.status >= 400) process.exitCode = 1;
}

main().catch((error) => {
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }, null, 2));
  process.exitCode = 1;
});
