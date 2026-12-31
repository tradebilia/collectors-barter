import fs from 'node:fs';
import path from 'node:path';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { extractDescriptionMetadataWithSources } from './specialistDescriptionMetadata';
import { itemDescriptionForParsing } from '../shared/testAiItemDescription';

export type ComicConnectLookupInput = {
  title: string;
  category: string;
  grade?: string | null;
  certificationCompany?: string | null;
  itemDetails?: string | null;
};

type JsonRecord = Record<string, unknown>;

export const COMICCONNECT_MAX_RESULTS = 20;
export const COMICCONNECT_TIMEOUT_MS = 12_000;
export const COMICCONNECT_IMAGE_RECOVERY_MAX_ATTEMPTS = 8;
export const COMICCONNECT_IMAGE_RECOVERY_WORKERS = 4;
export const COMICCONNECT_IMAGE_RECOVERY_BUDGET_MS = 4_000;
export const COMICCONNECT_IMAGE_REQUEST_TIMEOUT_MS = 2_000;
export const COMICCONNECT_HTML_MAX_BYTES = 1_048_576;
export const COMICCONNECT_MAX_REDIRECTS = 2;
const COMICCONNECT_QUERY_LEARNING_MAX_KEYS = 250;
const COMICCONNECT_QUERY_LEARNING_MAX_VARIANTS = 5;
const COMICCONNECT_BASE_URL = 'https://www.comicconnect.com';
const CURRENT_MARKET_DAYS = 365;
const EXTENDED_MARKET_DAYS = 365 * 3;

type ComicConnectQueryLearningEntry = { query: string; successes: number; lastUsedAt: number };
const comicConnectQueryLearning = new Map<string, ComicConnectQueryLearningEntry[]>();
const comicConnectQueryLearningPath = process.env.TRADEBILIA_COMICCONNECT_QUERY_LEARNING_PATH
  ?? path.join('/tmp', 'tradebilia-comicconnect-query-learning.json');
let comicConnectQueryLearningLoaded = false;

function loadComicConnectQueryLearning(): void {
  if (comicConnectQueryLearningLoaded) return;
  comicConnectQueryLearningLoaded = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(comicConnectQueryLearningPath, 'utf8')) as Record<string, unknown>;
    for (const [key, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) continue;
      const entries = value.filter((entry): entry is ComicConnectQueryLearningEntry => Boolean(entry && typeof entry === 'object' && typeof (entry as ComicConnectQueryLearningEntry).query === 'string' && Number.isFinite((entry as ComicConnectQueryLearningEntry).successes) && Number.isFinite((entry as ComicConnectQueryLearningEntry).lastUsedAt))).slice(0, COMICCONNECT_QUERY_LEARNING_MAX_VARIANTS);
      if (entries.length) comicConnectQueryLearning.set(key, entries);
    }
  } catch {
    // Missing, malformed, or inaccessible learning storage is non-fatal; the
    // bounded in-memory learner remains available for the current process.
  }
}

function persistComicConnectQueryLearning(): void {
  try {
    const directory = path.dirname(comicConnectQueryLearningPath);
    fs.mkdirSync(directory, { recursive: true });
    const temporaryPath = `${comicConnectQueryLearningPath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(Object.fromEntries(comicConnectQueryLearning), null, 2), 'utf8');
    fs.renameSync(temporaryPath, comicConnectQueryLearningPath);
  } catch {
    // Persistence is best-effort and must never block or alter market lookup.
  }
}

function text(value: unknown): string {
  return value == null ? '' : String(value).replace(/\s+/g, ' ').trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x2F;|&#47;/g, '/')
    .replace(/&#160;|&nbsp;/g, ' ');
}

function stripTags(value: string): string {
  return decodeHtml(value.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function normalize(value: unknown): string {
  return text(value).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseDetails(itemDetails?: string | null): JsonRecord {
  if (!itemDetails?.trim()) return {};
  try {
    const value = JSON.parse(itemDetails) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
  } catch {
    return {};
  }
}

function buildSearchQuery(input: ComicConnectLookupInput): string {
  const details = parseDetails(input.itemDetails);
  const comicTitle = text(details.comicTitle);
  const issueNumber = text(details.issueNumber);
  if (comicTitle) return `${comicTitle}${issueNumber ? ` #${issueNumber.replace(/^#/, '')}` : ''}`.slice(0, 120).trim();

  // When structured CGC/issue details are unavailable, remove grading metadata
  // rather than sending the full analyzer title to ComicConnect's broad search.
  const standardQuery = buildMarketplaceSearchDefinition(input).query;
  const stripped = text(standardQuery || input.title)
    .replace(/\s+(?:CGC|CBCS|PSA|BGS|SGC)\b.*$/i, '')
    .replace(/\s+\d+(?:\.\d+)?\s*$/, '')
    .trim();
  return (stripped || input.title.trim()).slice(0, 120).trim();
}

export function buildComicConnectSearchUrl(input: ComicConnectLookupInput): { query: string; url: string } {
  const query = buildSearchQuery(input);
  return buildComicConnectSearchUrlForQuery(query);
}

function buildComicConnectSearchUrlForQuery(query: string): { query: string; url: string } {
  const params = new URLSearchParams({
    filtertype: 'Sold',
    search: query,
    show_sold_search: '1',
    perpage: String(COMICCONNECT_MAX_RESULTS),
    page: '1',
  });
  return { query, url: `${COMICCONNECT_BASE_URL}/browse/?${params.toString()}` };
}

export function buildComicConnectSearchQueries(input: ComicConnectLookupInput): string[] {
  const primary = buildSearchQuery(input);
  const withoutIssueHash = primary
    .replace(/\s*#(\d+)/g, ' $1')
    .replace(/\s+/g, ' ')
    .trim();
  const withoutLeadingArticle = withoutIssueHash
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const withoutArticlesAndConnectors = withoutLeadingArticle
    .replace(/\b(?:the|a|an|of)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const punctuationNormalized = withoutArticlesAndConnectors.replace(/[\-’']/g, ' ').replace(/\s+/g, ' ').trim();
  const issueMatch = withoutIssueHash.match(/(\d+(?:\.\d+)?)\s*$/);
  const issue = issueMatch?.[1] ?? '';
  const titleOnly = withoutIssueHash.replace(/\s+\d+(?:\.\d+)?\s*$/, '').trim();
  const titleTokens = titleOnly.split(/\s+/).filter(Boolean);
  const distinctiveTail = titleTokens.length && issue
    ? `${titleTokens[titleTokens.length - 1]} ${issue}`
    : '';
  const variants = Array.from(new Set([
    primary,
    withoutLeadingArticle,
    withoutArticlesAndConnectors,
    punctuationNormalized,
    distinctiveTail,
  ].filter(Boolean))).slice(0, COMICCONNECT_QUERY_LEARNING_MAX_VARIANTS);
  return rankComicConnectSearchQueries(input, variants);
}

function comicConnectQueryLearningKey(input: ComicConnectLookupInput): string {
  const details = parseDetails(input.itemDetails);
  return normalize(`${details.comicTitle ?? input.title} ${details.issueNumber ?? ''}`) || normalize(input.title);
}

/** Rank only known bounded variants; learned scores never invent a query. */
export function rankComicConnectSearchQueries(input: ComicConnectLookupInput, queries: string[]): string[] {
  loadComicConnectQueryLearning();
  const learned = comicConnectQueryLearning.get(comicConnectQueryLearningKey(input)) ?? [];
  const score = new Map(learned.map((entry) => [entry.query, entry.successes]));
  return [...queries].sort((left, right) => (score.get(right) ?? 0) - (score.get(left) ?? 0));
}

export function rememberSuccessfulComicConnectQuery(input: ComicConnectLookupInput, query: string): void {
  loadComicConnectQueryLearning();
  const key = comicConnectQueryLearningKey(input);
  const entries = comicConnectQueryLearning.get(key) ?? [];
  const existing = entries.find((entry) => entry.query === query);
  if (existing) {
    existing.successes += 1;
    existing.lastUsedAt = Date.now();
  } else {
    entries.push({ query, successes: 1, lastUsedAt: Date.now() });
  }
  entries.sort((left, right) => right.successes - left.successes || right.lastUsedAt - left.lastUsedAt);
  comicConnectQueryLearning.set(key, entries.slice(0, COMICCONNECT_QUERY_LEARNING_MAX_VARIANTS));
  if (comicConnectQueryLearning.size > COMICCONNECT_QUERY_LEARNING_MAX_KEYS) {
    const oldestKey = [...comicConnectQueryLearning.entries()].sort((left, right) => Math.min(...left[1].map((entry) => entry.lastUsedAt)) - Math.min(...right[1].map((entry) => entry.lastUsedAt)))[0]?.[0];
    if (oldestKey) comicConnectQueryLearning.delete(oldestKey);
  }
  persistComicConnectQueryLearning();
}

export function resetComicConnectQueryLearningForTests(): void {
  comicConnectQueryLearning.clear();
  comicConnectQueryLearningLoaded = true;
  persistComicConnectQueryLearning();
}

function extract(pattern: RegExp, source: string): string | null {
  const match = source.match(pattern);
  return match?.[1] ? stripTags(match[1]) : null;
}

function parsePrice(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value.replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

type HtmlNode = { tag: string; attributes: Record<string, string>; parent?: HtmlNode; children: HtmlNode[]; start: number; end: number };

// This deliberately small inert HTML tree only reads attributes and ancestry.
// No scripts, remote resources, browser, or target-derived photo inference run.
function photoHtmlTree(raw: string): { html: string; root: HtmlNode } {
  const html = raw.slice(0, COMICCONNECT_HTML_MAX_BYTES)
    .replace(/<!--[\s\S]*?-->/g, match => ' '.repeat(match.length))
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, match => ' '.repeat(match.length));
  const root: HtmlNode = { tag: 'root', attributes: {}, children: [], start: 0, end: html.length };
  const stack = [root];
  let count = 0;
  for (const match of html.matchAll(/<\/?([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    if (++count > 20_000) break;
    const tag = match[1].toLowerCase();
    const offset = match.index!;
    if (match[0].startsWith('</')) {
      const position = stack.findLastIndex(node => node.tag === tag);
      if (position > 0) {
        for (const node of stack.splice(position)) node.end = offset + match[0].length;
      }
      continue;
    }
    const attributes: Record<string, string> = {};
    for (const attribute of match[2].matchAll(/([^\s=/'"<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s'"=<>`]+)))?/g)) {
      const key = attribute[1].toLowerCase();
      if (!(key in attributes)) attributes[key] = decodeHtml(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
    }
    const parent = stack[stack.length - 1];
    const node: HtmlNode = { tag, attributes, parent, children: [], start: offset, end: html.length };
    parent.children.push(node);
    if (!/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag) && !/\/\s*>$/.test(match[0]) && stack.length < 256) stack.push(node);
    else node.end = offset + match[0].length;
  }
  return { html, root };
}

function descendants(node: HtmlNode): HtmlNode[] {
  const nodes: HtmlNode[] = [];
  const pending = [...node.children].reverse();
  while (pending.length) {
    const child = pending.pop()!;
    nodes.push(child);
    pending.push(...[...child.children].reverse());
  }
  return nodes;
}

function hasClass(node: HtmlNode, name: string): boolean {
  return (node.attributes.class ?? '').split(/\s+/).includes(name);
}

function securityDecoded(value: string): string {
  for (let pass = 0; pass < 3; pass++) {
    const decoded = decodeURIComponent(value);
    if (decoded === value) break;
    value = decoded;
  }
  return value;
}

function publicPhotoUrl(value: string, base = COMICCONNECT_BASE_URL): string | null {
  try {
    if (!value.trim() || /[\u0000-\u0020\\]/.test(value) || value.length > 2_048) return null;
    const url = new URL(value, base);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    // Reject all literal addresses, not just known RFC1918 spellings (URL also
    // canonicalizes integer/hex IPv4). This is not a DNS-rebinding defense.
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash || !host.includes('.') || /[\[\]:]/.test(host) || /^\d+(?:\.\d+){3}$/.test(host) || /(?:^|\.)(?:localhost|local|internal|lan|home|invalid)$/.test(host) || url.port && !['80', '443'].includes(url.port)) return null;
    const pathname = securityDecoded(url.pathname);
    if (/[\u0000-\u001f\\]/.test(pathname) || /(?:^|[\/_. =-])(?:auth|login|private|session|token|secret|api[-_]?key|access[-_]?key|credentials?)(?:[\/_. =-]|$)/i.test(pathname)) return null;
    for (const [key, item] of url.searchParams) {
      if (/(?:token|secret|password|credential|authorization|signature|(?:api|access|private|client).?key|session|cookie|auth)/i.test(securityDecoded(key)) || /(?:https?:|\/\/|(?:token|secret|password|(?:api|access|private|client).?key|authorization)\s*=)/i.test(securityDecoded(item))) return null;
    }
    if (/\.(?:svg|html?|js|css)(?:$|[/?])/i.test(pathname) || /(?:loader|loading|placeholder|logo|banner|spacer|icon|catalog|stock[-_]?photo|no[-_]?(?:image|photo|picture)|image[-_]?not[-_]?available|missing[-_]?(?:image|photo)|default[-_]?(?:image|photo))/i.test(pathname)) return null;
    if (!/\.(?:jpe?g|png|webp|avif|gif|tiff?)(?:$)/i.test(pathname) && !/\/coverimages\//i.test(pathname)) return null;
    return url.toString();
  } catch { return null; }
}

function exactLotUrl(value: string, lotId: string): string | null {
  try {
    const url = new URL(value, COMICCONNECT_BASE_URL);
    if (url.origin !== COMICCONNECT_BASE_URL || url.username || url.password || url.search || url.hash || !new RegExp(`^/item/${lotId}(?:/[^/?#]*)?/?$`).test(url.pathname) || /(?:auth|login|private|token|secret|session)/i.test(decodeURIComponent(url.pathname))) return null;
    return url.toString();
  } catch { return null; }
}

function nonOfferPhotoContainer(node: HtmlNode): boolean {
  const labels = `${node.attributes.class ?? ''} ${node.attributes.id ?? ''} ${node.attributes.role ?? ''} ${node.attributes['aria-label'] ?? ''} ${node.attributes.alt ?? ''} ${node.attributes.title ?? ''}`;
  return /^(?:footer|aside|header|nav)$/.test(node.tag)
    || /(?:recommend|related|similar|suggest|catalog|logo|banner|footer|header|navigation|sidebar|complementary|placeholder|loader|loading)/i.test(labels);
}

function offeredCard(node: HtmlNode): boolean {
  if (node.tag !== 'div' || !hasClass(node, 'itempreview')) return false;
  for (let ancestor: HtmlNode | undefined = node; ancestor; ancestor = ancestor.parent) {
    if (nonOfferPhotoContainer(ancestor) || ancestor !== node && hasClass(ancestor, 'itempreview')) return false;
  }
  return true;
}

/** Photo ownership and transaction facts must share the same offered-card scope.
 * Preserve byte positions and original markup only outside excluded subtrees. */
function ownedCardHtml(card: HtmlNode, inertHtml: string): string {
  const excluded: Array<{ start: number; end: number }> = [];
  const pending = [...card.children];
  while (pending.length) {
    const node = pending.pop()!;
    if (hasClass(node, 'itempreview') || nonOfferPhotoContainer(node)) {
      excluded.push({ start: Math.max(card.start, node.start), end: Math.min(card.end, node.end) });
    } else pending.push(...node.children);
  }
  const parts: string[] = [];
  let cursor = card.start;
  for (const interval of excluded.sort((left, right) => left.start - right.start)) {
    if (interval.end <= cursor) continue;
    const start = Math.max(cursor, interval.start);
    parts.push(inertHtml.slice(cursor, start), ' '.repeat(interval.end - start));
    cursor = interval.end;
  }
  parts.push(inertHtml.slice(cursor, card.end));
  return parts.join('');
}

/** Rank only URLs actually present in source markup; never synthesize a path. */
function boundedPhotoGallery(urls: string[]): string[] {
  const size = (url: string) => Number(new URL(url).pathname.match(/\/coverimages\/gallery(\d+)\//i)?.[1] ?? 0);
  return [...new Set(urls)].slice(0, 24).sort((left, right) => size(right) - size(left)).slice(0, 3);
}

function offeredPhotos(root: HtmlNode, lotId: string | null, detailPage = false, pageUrl = COMICCONNECT_BASE_URL): string[] {
  if (!lotId) return [];
  const photos: string[] = [];
  for (const node of descendants(root)) {
    if (!['img', 'source'].includes(node.tag)) continue;
    let owned = false;
    let rejected = false;
    for (let ancestor: HtmlNode | undefined = node; ancestor; ancestor = ancestor.parent) {
      const labels = `${ancestor.attributes.class ?? ''} ${ancestor.attributes.id ?? ''} ${ancestor.attributes.role ?? ''} ${ancestor.attributes['aria-label'] ?? ''} ${ancestor.attributes.alt ?? ''} ${ancestor.attributes.title ?? ''}`;
      if (nonOfferPhotoContainer(ancestor) || !detailPage && ancestor !== root && hasClass(ancestor, 'itempreview')) rejected = true;
      const declaredLot = ancestor.attributes['data-lot-id'] ?? ancestor.attributes['data-lotid'] ?? ancestor.attributes['data-item-id'];
      if (declaredLot) {
        if (declaredLot !== lotId) rejected = true;
        else owned = true;
      }
      if (ancestor.tag === 'a' && ancestor.attributes.href) {
        const href = ancestor.attributes.href;
        if (/\/item\//i.test(href)) {
          if (!exactLotUrl(href, lotId)) rejected = true;
          else owned = true;
        }
      }
      if (/(?:^|[\s_-])(?:mainimg|mainimage|main-image|itemgallery|item-gallery|imagegallery|image-gallery|lotgallery|lot-gallery|productgallery|product-gallery)(?:$|[\s_-])/i.test(labels)) owned = true;
    }
    if (rejected || detailPage && !owned) continue;
    const width = Number(node.attributes.width);
    const height = Number(node.attributes.height);
    if (width > 0 && width < 80 || height > 0 && height < 80) continue;
    const urls: string[] = [];
    for (const attribute of ['data-src', 'data-original', 'data-lazy-src', 'data-original-src', 'data-url', 'data-srcset', 'data-lazy-srcset', 'srcset', 'src']) {
      const value = node.attributes[attribute];
      if (!value) continue;
      if (attribute.includes('srcset')) {
        const options = value.split(',').map(item => item.trim().split(/\s+/)).filter(item => item[0]);
        options.sort((left, right) => (Number.parseFloat(right[1]) || 1) - (Number.parseFloat(left[1]) || 1));
        urls.push(...options.map(item => item[0]));
      } else urls.push(value);
    }
    for (const value of urls) {
      const url = publicPhotoUrl(value, pageUrl);
      if (url && !photos.includes(url)) photos.push(url);
    }
    if (photos.length >= 24) break;
  }
  return boundedPhotoGallery(photos);
}

function detailPhotos(html: string, lotId: string, pageUrl: string): string[] {
  const tree = photoHtmlTree(html);
  for (const node of descendants(tree.root)) {
    if (node.tag === 'link' && /(?:^|\s)canonical(?:\s|$)/i.test(node.attributes.rel ?? '') && !exactLotUrl(node.attributes.href ?? '', lotId)) return [];
    if (node.tag === 'meta' && node.attributes.property === 'og:url' && !exactLotUrl(node.attributes.content ?? '', lotId)) return [];
  }
  return offeredPhotos(tree.root, lotId, true, pageUrl);
}

async function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new Error('acquisition budget expired');
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => { onAbort = () => reject(new Error('acquisition budget expired')); signal.addEventListener('abort', onAbort, { once: true }); });
  try { return await Promise.race([operation, aborted]); }
  finally { if (onAbort) signal.removeEventListener('abort', onAbort); }
}

async function boundedHtml(response: Response, signal: AbortSignal): Promise<string> {
  if (Number(response.headers.get('content-length')) > COMICCONNECT_HTML_MAX_BYTES) throw new Error('HTML body exceeds limit');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  let bytes = 0;
  try {
    while (true) {
      const chunk = await abortable(reader.read(), signal);
      if (chunk.done) return html + decoder.decode();
      bytes += chunk.value.byteLength;
      if (bytes > COMICCONNECT_HTML_MAX_BYTES) throw new Error('HTML body exceeds limit');
      html += decoder.decode(chunk.value, { stream: true });
    }
  } finally { void reader.cancel().catch(() => {}); }
}

async function recoverComicConnectImages(records: ComicConnectSale[], overallDeadline: number): Promise<string> {
  const missing = records.filter(record => !record.imageUrl);
  const deadline = Math.min(overallDeadline, Date.now() + COMICCONNECT_IMAGE_RECOVERY_BUDGET_MS);
  const eligible = missing.filter(record => record.lotId && record.url && exactLotUrl(record.url, record.lotId)).slice(0, COMICCONNECT_IMAGE_RECOVERY_MAX_ATTEMPTS);
  let cursor = 0;
  let attempted = 0;
  let recovered = 0;
  const failures: string[] = [];
  await Promise.all(Array.from({ length: Math.min(COMICCONNECT_IMAGE_RECOVERY_WORKERS, eligible.length) }, async () => {
    while (cursor < eligible.length && Date.now() < deadline) {
      const record = eligible[cursor++];
      attempted++;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(COMICCONNECT_IMAGE_REQUEST_TIMEOUT_MS, deadline - Date.now())));
      try {
        let url = record.url!;
        let images: string[] = [];
        for (let hop = 0; hop <= COMICCONNECT_MAX_REDIRECTS; hop++) {
          const response = await abortable(fetch(url, { headers: { Accept: 'text/html', 'User-Agent': 'Tradebilia Sandbox Read-Only Adapter/1.0' }, credentials: 'omit', redirect: 'manual', signal: controller.signal }), controller.signal);
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            void response.body?.cancel().catch(() => {});
            const location = response.headers.get('location');
            const next = location ? exactLotUrl(new URL(location, url).toString(), record.lotId!) : null;
            if (!next || hop === COMICCONNECT_MAX_REDIRECTS) throw new Error('redirect rejected');
            url = next;
            continue;
          }
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          if (response.url && !exactLotUrl(response.url, record.lotId!)) throw new Error('resolved lot rejected');
          if (!/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) throw new Error('non-HTML detail rejected');
          images = detailPhotos(await boundedHtml(response, controller.signal), record.lotId!, url);
          break;
        }
        if (images.length) { record.imageUrls = images; record.imageUrl = images[0]; recovered++; }
        else failures.push(`lot ${record.lotId}: exact offered-lot photo unavailable`);
      } catch (error) {
        const safeReason = error instanceof Error && /^(?:acquisition budget expired|HTML body exceeds limit|redirect rejected|resolved lot rejected|non-HTML detail rejected|HTTP \d+)$/.test(error.message) ? error.message : 'request failed';
        failures.push(`lot ${record.lotId}: ${safeReason}`);
      } finally { clearTimeout(timer); }
    }
  }));
  return `ComicConnect image recovery: ${attempted} attempted, ${recovered} recovered; ${missing.length - recovered} unavailable (missing or skipped by exact-lot, attempt or acquisition budget bounds).${failures.length ? ` ${failures.join('; ')}.` : ''}`;
}

export type ComicConnectTimeWindow = 'current_12_months' | 'extended_12_to_36_months' | 'historical_over_36_months' | 'undated';

export type ComicConnectPriceMetrics = { count: number; avg: number | null; median: number | null; min: number | null; max: number | null };
export type ComicConnectConfidence = 'high' | 'medium' | 'low' | 'insufficient';
export type ComicConnectPriceTrendPoint = { window: ComicConnectTimeWindow; label: string; metrics: ComicConnectPriceMetrics };

export function classifyComicConnectCurrentConfidence(currentSaleCount: number): { level: ComicConnectConfidence; reason: string } {
  if (currentSaleCount >= 5) return { level: 'high', reason: `${currentSaleCount} identity-matched priced sales in the last 12 months provide a strong current-market sample.` };
  if (currentSaleCount >= 2) return { level: 'medium', reason: `${currentSaleCount} identity-matched priced sales in the last 12 months provide a usable but limited current-market sample.` };
  if (currentSaleCount === 1) return { level: 'low', reason: 'Only 1 identity-matched priced sale is in the last 12 months; older context is not a substitute for current evidence.' };
  return { level: 'insufficient', reason: 'No identity-matched priced sales were found in the last 12 months, so current-market confidence is insufficient.' };
}

export function computeComicConnectPriceTrend(records: Array<{ price: number | null; timeWindow: ComicConnectTimeWindow }>): ComicConnectPriceTrendPoint[] {
  const definitions: Array<[ComicConnectTimeWindow, string]> = [
    ['current_12_months', 'Current · 0–12 months'],
    ['extended_12_to_36_months', 'Extended · 12–36 months'],
    ['historical_over_36_months', 'Historical · 36+ months'],
  ];
  return definitions.map(([window, label]) => ({ window, label, metrics: computeComicConnectPriceMetrics(records.filter((record) => record.timeWindow === window)) }));
}

export function classifyComicConnectTimeWindow(dateText: string | null | undefined, referenceDate = new Date()): ComicConnectTimeWindow {
  if (!dateText) return 'undated';
  const parsed = new Date(dateText);
  if (Number.isNaN(parsed.getTime())) return 'undated';
  const ageDays = Math.max(0, (referenceDate.getTime() - parsed.getTime()) / 86_400_000);
  if (ageDays <= CURRENT_MARKET_DAYS) return 'current_12_months';
  if (ageDays <= EXTENDED_MARKET_DAYS) return 'extended_12_to_36_months';
  return 'historical_over_36_months';
}

export function computeComicConnectPriceMetrics(records: Array<{ price: number | null }>): ComicConnectPriceMetrics {
  const prices = records.map((record) => record.price).filter((price): price is number => typeof price === 'number' && Number.isFinite(price) && price > 0).sort((a, b) => a - b);
  if (!prices.length) return { count: 0, avg: null, median: null, min: null, max: null };
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
  return { count: prices.length, avg: prices.reduce((sum, price) => sum + price, 0) / prices.length, median, min: prices[0], max: prices[prices.length - 1] };
}

function issueTokens(input: ComicConnectLookupInput): string[] {
  const details = parseDetails(input.itemDetails);
  return Array.from(new Set(normalize(`${details.comicTitle ?? ''} ${input.title}`).split(' ').filter((token) => token.length >= 3 && !['the', 'comic', 'comics', 'cgc', 'marvel', 'dc'].includes(token))));
}

function comicIdentity(input: ComicConnectLookupInput): { series: string; year: string | null } {
  const details = parseDetails(input.itemDetails);
  const series = text(details.comicTitle ?? details.series ?? input.title)
    .replace(/\s*#\s*[0-9A-Za-z-]+.*$/i, '')
    .replace(/\s+(?:CGC|CBCS|PSA|BGS|SGC)\b.*$/i, '')
    .trim();
  const year = text(details.year ?? details.publicationYear ?? details.originalReleaseYear).match(/\b(19|20)\d{2}\b/)?.[0] ?? null;
  return { series: normalize(series).replace(/\b(19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim(), year };
}

function candidateComicIdentity(title: string): { series: string } {
  const raw = normalize(title);
  const series = raw
    .replace(/\b(?:(?:19|20)\d{2}|\d{2})\b/g, '')
    .replace(/\s+\d+(?:\.\d+)?\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { series };
}

function comicSeriesMatches(target: string, candidate: string): boolean {
  if (target === candidate) return true;
  // Some catalogs shorten a canonical series name, e.g. “Uncanny X-Men” to
  // “X-Men”. Accept that suffix alias, but never accept a longer subtitle such
  // as “Star Wars: Knights of the Old Republic” for “Star Wars”.
  return target.endsWith(` ${candidate}`) && candidate.split(' ').length >= 2;
}

function explicitGrade(value: string): string | null {
  const match = value.match(/(?:CGC|CBCS|PSA|BGS|SGC)?\s*(\d+(?:\.\d+)?)/i);
  if (!match?.[1]) return null;
  const numericGrade = Number(match[1]);
  return Number.isFinite(numericGrade) ? String(numericGrade) : null;
}

function matchesIdentity(input: ComicConnectLookupInput, title: string, grade: string, candidateYear: string | null = null): { matched: boolean; matchedTokens: string[]; reason?: string } {
  const details = parseDetails(input.itemDetails);
  const targetFacsimile = text(details.facsimile || details.Facsimile).toLowerCase();
  const candidateText = normalize(`${title} ${grade}`);
  if (targetFacsimile === 'no' && /\bfacsimile\b/.test(candidateText)) return { matched: false, matchedTokens: [], reason: 'Facsimile conflict: target is not a facsimile.' };
  if (targetFacsimile === 'yes' && !/\bfacsimile\b/.test(candidateText)) return { matched: false, matchedTokens: [], reason: 'Facsimile conflict: target is a facsimile.' };
  const targetDistribution = text(details.distributionType || details.distribution || details.DistributionType).toLowerCase();
  if (targetDistribution === 'direct' && /\bnewsstand\b/.test(candidateText)) return { matched: false, matchedTokens: [], reason: 'Distribution conflict: target is Direct, candidate is Newsstand.' };
  if (targetDistribution === 'newsstand' && /\bdirect(?: market)?\b/.test(candidateText)) return { matched: false, matchedTokens: [], reason: 'Distribution conflict: target is Newsstand, candidate is Direct.' };
  const targetIdentity = comicIdentity(input);
  const candidateIdentity = candidateComicIdentity(title);
  if (targetIdentity.series && !comicSeriesMatches(targetIdentity.series, candidateIdentity.series)) {
    return { matched: false, matchedTokens: [], reason: `Series conflict: target “${targetIdentity.series}”, candidate “${candidateIdentity.series}”.` };
  }
  if (candidateYear && targetIdentity.year && candidateYear !== targetIdentity.year) {
    return { matched: false, matchedTokens: [], reason: `Publication-year conflict: target ${targetIdentity.year}, candidate ${candidateYear}.` };
  }
  const candidate = normalize(`${title} ${grade}`);
  const tokens = issueTokens(input);
  const matchedTokens = tokens.filter((token) => candidate.includes(token));
  const enoughTitle = matchedTokens.length >= Math.min(2, tokens.length) || matchedTokens.some((token) => token.length >= 7);
  if (!enoughTitle) return { matched: false, matchedTokens, reason: 'Comic title/issue identity was not sufficiently represented.' };

  const targetGrade = input.grade ? explicitGrade(input.grade) : null;
  const candidateGrade = explicitGrade(grade);
  if (targetGrade && candidateGrade && targetGrade !== candidateGrade) {
    return { matched: false, matchedTokens, reason: `Grade conflict: target ${targetGrade}, candidate ${candidateGrade}.` };
  }
  return { matched: true, matchedTokens };
}

export type ComicConnectSale = {
  sourceId: 'comicconnect';
  provider: 'ComicConnect Sold Archive';
  title: string;
  grade: string | null;
  lotId: string | null;
  url: string | null;
  imageUrl: string | null;
  imageUrls?: string[];
  description: string | null;
  itemDetails?: Record<string, string>;
  rawMetadata?: JsonRecord;
  saleStatus: 'completed' | 'unknown';
  completed: boolean;
  price: number | null;
  currency: 'USD' | null;
  date: string | null;
  timeWindow: ComicConnectTimeWindow;
  publicationYears: string[];
  targetPublicationYear: string | null;
  priceBasis: 'sold';
  buyerPremiumIncluded: boolean | null;
  identityMatched: boolean;
  matchedTokens: string[];
  exclusionReason?: string;
  valuationEligible: boolean;
};

export type ComicConnectLookupResult = {
  source: 'comicconnect';
  status: 'success' | 'not_applicable' | 'error';
  query: string;
  sales: ComicConnectSale[];
  context: ComicConnectSale[];
  priceMetrics: ComicConnectPriceMetrics;
  currentPriceMetrics: ComicConnectPriceMetrics;
  currentConfidence: { level: ComicConnectConfidence; reason: string };
  priceTrend: ComicConnectPriceTrendPoint[];
  winningQuery: string | null;
  messages: string[];
  raw?: { resultCount: number; url: string };
};

export function parseComicConnectSoldHtml(html: string, input: ComicConnectLookupInput, requestOverride?: { query: string; url: string }): ComicConnectLookupResult {
  const request = requestOverride ?? buildComicConnectSearchUrl(input);
  if (normalize(input.category) !== 'comics') {
    const emptyMetrics = computeComicConnectPriceMetrics([]);
    return { source: 'comicconnect', status: 'not_applicable', query: request.query, sales: [], context: [], priceMetrics: emptyMetrics, currentPriceMetrics: emptyMetrics, currentConfidence: classifyComicConnectCurrentConfidence(0), priceTrend: computeComicConnectPriceTrend([]), winningQuery: null, messages: ['ComicConnect is only mapped to Comics.'], raw: { resultCount: 0, url: request.url } };
  }

  const tree = photoHtmlTree(html);
  const cards = descendants(tree.root).filter(offeredCard).slice(0, COMICCONNECT_MAX_RESULTS);
  const records: ComicConnectSale[] = cards.map((card) => {
    const block = ownedCardHtml(card, tree.html);
    const href = extract(/<a\s+href=["'](\/item\/[^"']+)["']/i, block);
    const title = extract(/class=["']titleline[^"']*["'][^>]*>([\s\S]*?)<\/div>/i, block) ?? '';
    const grade = extract(/class=["']grade[^"']*["'][^>]*>([\s\S]*?)<\/div>/i, block);
    const description = extract(/class=["']comments\s+wrap[^"']*["'][^>]*>([\s\S]*?)<\/div>/i, block);
    const originalDescription = block.match(/class=["']comments\s+wrap[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? '';
    const parsingDescription = stripTags(itemDescriptionForParsing(originalDescription));
    const ended = extract(/class=["']endednotice["'][^>]*>([\s\S]*?)<\/div>/i, block);
    const priceText = extract(/class=["']val\s+prc["'][^>]*>([\s\S]*?)<\/span>/i, block);
    const lotId = href?.match(/\/item\/(\d+)/i)?.[1] ?? null;
    const completed = Boolean(ended && /\bsold\s+on\b/i.test(ended) && parsePrice(priceText));
    const date = ended?.match(/Sold on\s+(.+)/i)?.[1] ?? null;
    // ComicConnect title years are never issue-year evidence, but the rest of
    // the title remains candidate-owned evidence (publisher/issue/etc.).
    const titleWithoutYears = title.replace(/\b(?:17|18|19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
    const descriptionMetadata = extractDescriptionMetadataWithSources({ title: titleWithoutYears, description: parsingDescription, allowedFields: ['year', 'publisher', 'issueNumber', 'condition'] });
    const labeledDescriptionYear = parsingDescription.match(/\b(?:publication|issue|release)\s*year\s*[:=-]\s*((?:17|18|19|20)\d{2})\b/i)?.[1] ?? null;
    const explicitYear = text(descriptionMetadata.metadata.year || labeledDescriptionYear).match(/\b(?:17|18|19|20)\d{2}\b/)?.[0] ?? null;
    if (explicitYear && !descriptionMetadata.metadata.year) {
      descriptionMetadata.metadata.year = explicitYear;
      if (!descriptionMetadata.descriptionMetadataFields.includes('year')) descriptionMetadata.descriptionMetadataFields.push('year');
    }
    const identity = matchesIdentity(input, title, grade ?? '', explicitYear);
    const targetPublicationYear = comicIdentity(input).year;
    const publicationYears = explicitYear ? [explicitYear] : [];
    const itemDetails = descriptionMetadata.metadata;
    const imageUrls = offeredPhotos(card, lotId);
    return {
      sourceId: 'comicconnect', provider: 'ComicConnect Sold Archive', title,
      grade: grade ?? null, lotId, url: href ? new URL(href, COMICCONNECT_BASE_URL).toString() : null,
      imageUrl: imageUrls[0] ?? null, ...(imageUrls.length ? { imageUrls } : {}),
      description: description ?? null, saleStatus: completed ? 'completed' : 'unknown', completed,
      rawMetadata: { description: originalDescription },
      ...(Object.keys(itemDetails).length ? { itemDetails } : {}),
      descriptionMetadataFields: descriptionMetadata.descriptionMetadataFields,
      price: completed ? parsePrice(priceText) : null, currency: completed ? 'USD' : null,
      date, timeWindow: classifyComicConnectTimeWindow(date), publicationYears, targetPublicationYear, priceBasis: 'sold',
      buyerPremiumIncluded: null, identityMatched: identity.matched, matchedTokens: identity.matchedTokens,
      exclusionReason: !identity.matched ? identity.reason : (!completed ? 'No explicit completed-sale amount and date were found.' : undefined),
      valuationEligible: completed && identity.matched,
    };
  });

  const sales = records.filter((record) => record.completed && record.identityMatched);
  const context = records.filter((record) => !record.completed || !record.identityMatched);
  const priceMetrics = computeComicConnectPriceMetrics(sales);
  const currentPriceMetrics = computeComicConnectPriceMetrics(sales.filter((record) => record.timeWindow === 'current_12_months'));
  const currentConfidence = classifyComicConnectCurrentConfidence(currentPriceMetrics.count);
  const windows = records.reduce<Record<string, number>>((counts, record) => { counts[record.timeWindow] = (counts[record.timeWindow] ?? 0) + 1; return counts; }, {});
  return {
    source: 'comicconnect', status: 'success', query: request.query, sales, context, priceMetrics, currentPriceMetrics, currentConfidence, priceTrend: computeComicConnectPriceTrend(sales), winningQuery: null,
    messages: [`ComicConnect returned ${records.length} bounded sold-archive candidates. Source identity matches are provisional and require native visual review and signed final approval. Current pricing use ends at 365 days; older otherwise eligible sales remain historic-only, regardless of the archive diagnostic window. Buyer-premium treatment is reported as unknown and is not silently normalized. Time windows: ${windows.current_12_months ?? 0} current (12 months), ${windows.extended_12_to_36_months ?? 0} extended (12–36 months), ${windows.historical_over_36_months ?? 0} historical (over 36 months), ${windows.undated ?? 0} undated.`, `ComicConnect photos: ${records.filter(record => record.imageUrl).length} card-owned images; ${records.filter(record => !record.imageUrl).length} missing or rejected images require review (not an identity decision).`],
    raw: { resultCount: records.length, url: request.url },
  };
}

export async function lookupComicConnectSold(input: ComicConnectLookupInput): Promise<ComicConnectLookupResult> {
  const queries = buildComicConnectSearchQueries(input);
  if (normalize(input.category) !== 'comics') {
    return parseComicConnectSoldHtml('', input);
  }
  const records = new Map<string, ComicConnectSale>();
  const errors: string[] = [];
  let winningQuery: string | null = null;
  let lastRequest = buildComicConnectSearchUrlForQuery(queries[0]);
  const deadline = Date.now() + COMICCONNECT_TIMEOUT_MS;
  const overallController = new AbortController();
  const overallTimer = setTimeout(() => overallController.abort(), COMICCONNECT_TIMEOUT_MS);
  let checkedQueries = 0;
  try {
  for (const query of queries) {
    if (Date.now() >= deadline || overallController.signal.aborted) { errors.push('ComicConnect acquisition deadline reached.'); break; }
    const request = buildComicConnectSearchUrlForQuery(query);
    lastRequest = request;
    checkedQueries++;
    try {
      const response = await abortable(fetch(request.url, {
        headers: { Accept: 'text/html', 'User-Agent': 'Tradebilia Sandbox Read-Only Adapter/1.0' },
        signal: overallController.signal,
      }), overallController.signal);
      if (!response.ok) {
        errors.push(`${query}: HTTP ${response.status}`);
        void response.body?.cancel().catch(() => {});
        continue;
      }
      const parsed = parseComicConnectSoldHtml(await boundedHtml(response, overallController.signal), input, request);
      if (parsed.sales.length > 0) {
        winningQuery ??= query;
        rememberSuccessfulComicConnectQuery(input, query);
      }
      for (const record of [...parsed.sales, ...parsed.context]) {
        const key = record.lotId ?? `${normalize(record.title)}|${record.price ?? ''}|${record.date ?? ''}`;
        const original = records.get(key);
        if (!original) records.set(key, record);
        else if (original.lotId && original.lotId === record.lotId && original.url === record.url) {
          const images = boundedPhotoGallery([...(original.imageUrls ?? []), ...(original.imageUrl ? [original.imageUrl] : []),
            ...(record.imageUrls ?? []), ...(record.imageUrl ? [record.imageUrl] : [])]);
          if (images.length) { original.imageUrls = images; original.imageUrl = images[0]; }
        }
      }
      if (records.size >= COMICCONNECT_MAX_RESULTS) break;
    } catch (error) {
      errors.push(`${query}: ${error instanceof Error ? error.message : 'request failed'}`);
    }
  }
  } finally { clearTimeout(overallTimer); }
  const all = [...records.values()].slice(0, COMICCONNECT_MAX_RESULTS);
  const imageRecoveryMessage = await recoverComicConnectImages(all, deadline);
  const sales = all.filter((record) => record.completed && record.identityMatched);
  const priceMetrics = computeComicConnectPriceMetrics(sales);
  const currentPriceMetrics = computeComicConnectPriceMetrics(sales.filter((record) => record.timeWindow === 'current_12_months'));
  const currentConfidence = classifyComicConnectCurrentConfidence(currentPriceMetrics.count);
  const windows = all.reduce<Record<string, number>>((counts, record) => { counts[record.timeWindow] = (counts[record.timeWindow] ?? 0) + 1; return counts; }, {});
  return {
    source: 'comicconnect', status: !all.length && errors.length >= checkedQueries ? 'error' : 'success',
    query: queries.join(' → '),
    sales,
    context: all.filter((record) => !record.completed || !record.identityMatched),
    priceMetrics,
    currentPriceMetrics,
    currentConfidence,
    priceTrend: computeComicConnectPriceTrend(sales),
    winningQuery,
    messages: [`ComicConnect checked ${checkedQueries} bounded query variants and returned ${all.length} deduplicated candidates. Source identity matches are provisional and require native visual review and signed final approval. Current pricing use ends at 365 days; older otherwise eligible sales remain historic-only, regardless of the archive diagnostic window. Buyer-premium treatment is reported as unknown and is not silently normalized. Time windows: ${windows.current_12_months ?? 0} current (12 months), ${windows.extended_12_to_36_months ?? 0} extended (12–36 months), ${windows.historical_over_36_months ?? 0} historical (over 36 months), ${windows.undated ?? 0} undated.`, imageRecoveryMessage, ...errors],
    raw: { resultCount: all.length, url: lastRequest.url },
  };
}
