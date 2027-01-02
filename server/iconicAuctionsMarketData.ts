import { JSDOM } from 'jsdom';
import { autographReplicaReasonFromText } from '../shared/testAiAutographEvidence';
import type {
  SpecialistMarketplaceLookupInput,
  SpecialistMarketplaceLookupResult,
  SpecialistMarketplaceRecord,
} from './specialistMarketplaceMarketData';

export const ICONIC_ARCHIVE_URL = 'https://www.iconicauctions.com/auctionresults.aspx';
export const ICONIC_MAX_RECORDS = 12;
const MAX_DETAILS = 4;
const MAX_BYTES = 1024 * 1024;
const REQUEST_MS = 10_000;
const ACQUISITION_MS = 30_000;
const START_INTERVAL_MS = 2_200;
const CACHE_MS = 5 * 60_000;
const CACHE_SIZE = 32;
const QUEUE_SIZE = 3;
const USER_AGENT = 'TradebiliaResearch/1.0 (bounded user-requested historical archive search test)';
const PREFIX = 'ctl00$ContentPlaceHolder$';
const CONTROLS = {
  auction: `${PREFIX}AuctionSelector$AuctionDDL`, search: `${PREFIX}SearchTB`,
  category: `${PREFIX}CategoryDDL`, display: `${PREFIX}DisplayModeRBL`, go: `${PREFIX}GoBtn`,
};

type Input = Omit<SpecialistMarketplaceLookupInput, 'sourceId'> & { sourceId: SpecialistMarketplaceLookupInput['sourceId'] | 'iconic_auctions' };
export type IconicArchiveRow = {
  lotId: string; title: string; url: string; auctionId: string | null;
  auctionName: string; lotNumber: string; archivePrice: number | null; archiveStatus: string;
};
export type IconicArchiveResult = {
  query: string; rows: IconicArchiveRow[]; total: number; returned: number; partial: boolean;
  siteResultCap: 100;
};
export type IconicLotDetail = {
  lotId: string; title: string; lotNumber: string; description: string | null; imageUrl: string | null;
  closed: boolean; completed: boolean; date: string | null; price: number | null;
  numberOfBids: number | null; buyerPremiumIncluded: boolean | null;
  priceBasis: 'realized' | 'unknown'; authenticationCompany: string | null;
  authenticationCompanies: string[]; authenticated: boolean | null; authenticationType: string | null;
  signatureGrade: string | null; grade: null; signedItemType: string | null;
};
export type IconicDetailDiagnostic = {
  lotId: string; url: string; executed: boolean; status: 'success' | 'error' | 'skipped';
  outcome: string; httpStatus: number | null;
};
export type IconicLookupResult = Omit<SpecialistMarketplaceLookupResult, 'source' | 'sales' | 'context'> & {
  source: 'iconic_auctions'; sales: IconicRecord[]; context: IconicRecord[];
  detailDiagnostics: IconicDetailDiagnostic[]; archiveCoverage: IconicArchiveResult[];
};
export type IconicRecord = Omit<SpecialistMarketplaceRecord, 'sourceId'> & {
  sourceId: 'iconic_auctions'; auctionId: string | null; lotNumber: string;
  archivePrice: number | null; archiveStatus: string; numberOfBids: number | null;
  signatureGrade: string | null;
  iconicDetailDiagnostic?: IconicDetailDiagnostic;
};
type Receipt = NonNullable<SpecialistMarketplaceLookupResult['retrievalCoverage']>[number];

const text = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim();
const normal = (value: string): string => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const scalar = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const result = text(value);
  return /^(?:unknown|other|n\/?a|none|null|undefined|not applicable|not specified|unspecified|-)$/i.test(result) || /[\u0000-\u001f]/.test(String(value)) ? '' : result;
};
function targetFields(input: Input): { signer: string; object: string } {
  let details: Record<string, unknown> = {};
  try {
    const parsed: unknown = typeof input.itemDetails === 'string' ? JSON.parse(input.itemDetails) : input.itemDetails;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) details = parsed as Record<string, unknown>;
  } catch { /* Missing structured identity is not replaced by a decorated title. */ }
  const value = (...keys: string[]) => {
    for (const key of keys) {
      const actual = Object.keys(details).find(candidate => normal(candidate).replace(/ /g, '') === normal(key).replace(/ /g, ''));
      const result = scalar(actual ? details[actual] : undefined);
      if (result) return result;
    }
    return '';
  };
  return { signer: value('signer', 'autographSigner'), object: value('signedItemType', 'autographItemType') };
}

/** Discovery uses structured signer/object only, never authentication, grade or decorated target title. */
export function buildIconicSearchQueries(input: Input): string[] {
  if (normal(input.category) !== 'autographs') return [];
  const { signer, object } = targetFields(input);
  if (!signer || signer.length > 180) return [];
  // Generic Paper text misses signed slips in this archive; one signer-only query is the primary.
  if (/\b(?:paper|slips?)\b/.test(normal(object)) && offeredObject(object) === 'Paper') return [signer];
  const objectQuery = object.replace(/[_-]+/g, ' ').replace(/\bphotos?\b/gi, 'photograph').replace(/\bphotographs\b/gi, 'photograph');
  const primary = text([signer, objectQuery].filter(Boolean).join(' '));
  if (primary.length > 240) return [];
  return objectQuery && normal(primary) !== normal(signer) ? [primary, signer] : [signer];
}

/** Check the raw path too: URL() silently removes dot traversal and default ports. */
export function isAllowedIconicUrl(value: string, mode: 'archive' | 'lot' = 'archive'): boolean {
  if (typeof value !== 'string' || /[\s\\#]/.test(value)) return false;
  const raw = value.match(/^https:\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?$/i);
  if (!raw || !/^(?:www\.)?iconicauctions\.com$/i.test(raw[1])) return false;
  const path = raw[2] ?? '/';
  if (/%|(?:^|\/)\.{1,2}(?:\/|$)/.test(path)) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return false;
    if (mode === 'archive') return /^\/auctionresults\.aspx$/i.test(path) && !value.includes('?');
    return /^\/[a-z0-9_$'(),.:-]+-LOT\d+\.aspx$/i.test(path)
      && (raw[3] === undefined || /^auctionid=\d+$/i.test(raw[3]));
  } catch { return false; }
}
const lotIdFromUrl = (value: string): string | null => {
  try { return new URL(value).pathname.match(/-LOT(\d+)\.aspx$/i)?.[1] ?? null; } catch { return null; }
};
function resolveLink(href: string, base: string, mode: 'archive' | 'lot'): string | null {
  // Reject unsafe relatives before resolution normalizes them.
  if (!href || /[\\#\s%]/.test(href) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(href.replace(/^\.\//, ''))) return null;
  try { const url = new URL(href, base).href; return isAllowedIconicUrl(url, mode) ? url : null; } catch { return null; }
}
function amount(value: string): number | null {
  const match = text(value).match(/^\$\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)$/);
  if (!match) return null;
  const result = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(result) && result >= 0 ? result : null;
}
function documentFor(html: string, url: string): JSDOM {
  if (Buffer.byteLength(html, 'utf8') > MAX_BYTES) throw new IconicError('html_too_large');
  // No runScripts/resources option: JSDOM does not execute or load remote assets.
  const dom = new JSDOM(html, { url });
  dom.window.document.querySelectorAll('script,style,noscript').forEach(node => node.remove());
  return dom;
}
function assertNotBlocked(document: Document): void {
  const title = text(document.title);
  const body = text(document.body?.textContent);
  if (/just a moment|access denied|verify (?:you are|you're) human|attention required/i.test(title)
    || /(?:access denied|request blocked|verify you are human|checking your browser|captcha challenge)/i.test(body)
    || document.querySelector('iframe[src*="captcha"], .g-recaptcha, #challenge-form')) throw new IconicError('upstream_blocked', null, true);
}

/** Parse all returned rows before relevance sorting/capping. OVER is only an archive observation. */
export function parseIconicArchiveHtml(html: string, query: string): IconicArchiveResult {
  const dom = documentFor(html, ICONIC_ARCHIVE_URL);
  try {
    const doc = dom.window.document;
    assertNotBlocked(doc);
    const grid = doc.querySelector('table#SearchGrid');
    const label = text(doc.querySelector('#ResultsInfoLabel')?.textContent);
    const counts = label.match(/^Showing\s+top\s+(\d+)\s+of\s+(\d+)\s+results$/i);
    const noResults = /\bNo Results Found\b/i.test(text(doc.body?.textContent));
    if (!grid && noResults && (!counts || (Number(counts[1]) === 0 && Number(counts[2]) === 0))) {
      return { query, rows: [], total: 0, returned: 0, partial: false, siteResultCap: 100 };
    }
    if (!grid || !counts) throw new IconicError('archive_shape_invalid');
    const returned = Number(counts[1]), total = Number(counts[2]);
    if (returned > 100 || returned > total || !Number.isSafeInteger(total)) throw new IconicError('archive_counts_invalid');
    const trs = [...grid.querySelectorAll('tr')];
    const headings = [...(trs[0]?.querySelectorAll('td,th') ?? [])].map(td => normal(text(td.textContent)).replace(/ /g, ''));
    if (headings.join('|') !== 'auctionname|lotnumber|title|minbid|finalprice|status') throw new IconicError('archive_header_invalid');
    const rows: IconicArchiveRow[] = [];
    const seen = new Set<string>();
    let rawCount = 0;
    for (const tr of trs.slice(1)) {
      const cells = [...tr.children].filter(el => /^(?:TD|TH)$/.test(el.tagName));
      if (cells.length === 1 && /No Results Found/i.test(text(cells[0].textContent)) && !returned) continue;
      if (cells.length !== 6) throw new IconicError('archive_row_invalid');
      const anchor = cells[2].querySelector('a[href]');
      const url = resolveLink(anchor?.getAttribute('href') ?? '', ICONIC_ARCHIVE_URL, 'lot');
      const title = text(anchor?.textContent);
      if (!url || !title) throw new IconicError('archive_lot_invalid');
      const lotId = lotIdFromUrl(url)!;
      rawCount++;
      if (seen.has(lotId)) continue;
      seen.add(lotId);
      let auctionId: string | null = null;
      const auctionHref = cells[0].querySelector('a')?.getAttribute('href');
      if (auctionHref) {
        try {
          const auctionUrl = new URL(auctionHref, ICONIC_ARCHIVE_URL);
          if (isAllowedIconicUrl(`${auctionUrl.origin}${auctionUrl.pathname}`, 'archive') && /^\?auctionid=\d+$/i.test(auctionUrl.search)) auctionId = auctionUrl.search.split('=')[1];
        } catch { /* Auction link is an observation, not a request destination. */ }
      }
      rows.push({ lotId, title, url, auctionId, auctionName: text(cells[0].textContent), lotNumber: text(cells[1].textContent), archivePrice: amount(text(cells[4].textContent)), archiveStatus: text(cells[5].textContent) });
    }
    if (rawCount !== returned || (total > 0 && !rows.length)) throw new IconicError('archive_count_mismatch');
    return { query, rows, total, returned, partial: returned < total, siteResultCap: 100 };
  } finally { dom.window.close(); }
}
function explicitDate(value: string): string | null {
  const match = value.match(/\bBidding ended on\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\b/i);
  if (!match) return null;
  const month = Number(match[1]), day = Number(match[2]), year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1900 && year <= 2100 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString() : null;
}
function offeredObject(title: string): string | null {
  if (title.length > 1_000) return null;
  const value = normal(title);
  // Strong offered nouns precede paper/slip wording (e.g. paper loss on a photo or a slipcase book).
  if (/\b(?:photographs?|photos?|pictures?)\b|\b8 x 10\b/.test(value)) return 'Photo';
  if (/\b(?:checks?|cheques?|documents?)\b/.test(value)) return 'Document';
  if (/\b(?:playbills?|programs?)\b/.test(value)) return 'Program';
  if (/\b(?:books?|novels?)\b/.test(value)) return 'Book';
  if (/\b(?:baseball|softball) bat\b/.test(value)) return 'Baseball Bat';
  if (/\b(?:baseball|softball) (?:jersey|uniform)\b/.test(value)) return 'Baseball Jersey';
  if (/\bcards?\b/.test(value)) return 'Card';
  if (/\bposter\b/.test(value)) return 'Poster';
  if (/\bbaseball\b/.test(value)) return 'Baseball';
  if (/\bfootball\b/.test(value)) return 'Football';
  if (/\bbasketball\b/.test(value)) return 'Basketball';
  if (/\benvelopes?\b|\bcut(?: signature| autograph)?\b|\bpaper\b|\bslips?\b/.test(value)) return 'Paper';
  return null;
}

export function parseIconicLotHtml(html: string, url: string, expectedLotId: string): IconicLotDetail {
  if (!isAllowedIconicUrl(url, 'lot') || lotIdFromUrl(url) !== expectedLotId) throw new IconicError('lot_identity_mismatch');
  const dom = documentFor(html, url);
  try {
    const doc = dom.window.document;
    assertNotBlocked(doc);
    const main = doc.querySelector('#MainPanel');
    const title = text(main?.querySelector('#LotInfo h1')?.textContent);
    const lotNumber = text(main?.querySelector('#LotNumber')?.textContent);
    // Actual site form action contains inventoryid/seo; inspect its identity but never request it.
    const action = doc.querySelector('form#form1')?.getAttribute('action') ?? '';
    const actionId = action.split('?')[0].match(/-LOT(\d+)\.aspx$/i)?.[1];
    const actionUrl = resolveLink(action.split('?')[0], url, 'lot');
    let inventoryId: string | null = null;
    try { inventoryId = new URL(action, url).searchParams.get('inventoryid'); } catch { /* invalid below */ }
    if (!main || !title || !/^\d+$/.test(lotNumber) || !actionUrl || !actionId || actionId !== expectedLotId || (inventoryId !== null && inventoryId !== expectedLotId)) throw new IconicError('lot_identity_mismatch');
    const descriptionNode = main.querySelector('#Description');
    if (descriptionNode) {
      descriptionNode.querySelectorAll('script,style,nav,footer,form').forEach(node => node.remove());
    }
    const description = text(descriptionNode?.textContent).split(/\bAbout Us\b|\bRecommended Lots\b|\bRelated Lots\b/i)[0].trim() || null;
    const closedText = text(main.querySelector('#ClosedItem')?.textContent);
    const closed = /\bThis lot is closed for bidding\./i.test(closedText);
    const date = explicitDate(closedText);
    const price = amount(text(main.querySelector('#BiddingSummaryTable #FinalBid')?.textContent));
    const bidText = text(main.querySelector('#BiddingSummaryTable #NumberOfBids')?.textContent);
    const numberOfBids = /^\d+$/.test(bidText) && Number.isSafeInteger(Number(bidText)) ? Number(bidText) : null;
    const premiumLabel = text(main.querySelector('#BiddingSummaryTable #FinalBidTag')?.textContent);
    const buyerPremiumIncluded = /^Final prices include buyers?['’]? premium\.?\s*:?$/i.test(premiumLabel) ? true : null;
    const completed = Boolean(closed && date && price !== null && price > 0 && numberOfBids !== null && numberOfBids > 0 && buyerPremiumIncluded);
    let imageUrl: string | null = null;
    const src = main.querySelector('img#fullimage')?.getAttribute('src');
    if (src) {
      try {
        const image = new URL(src, url);
        if (/^https:\/\/(?:www\.)?iconicauctions\.com\/ItemImages\/\d+\//i.test(image.href) && !image.search && !image.hash && new RegExp(`^/ItemImages/\\d+/${expectedLotId}[a-z0-9_]*\\.(?:jpe?g|png|webp)$`, 'i').test(image.pathname)) imageUrl = image.href;
      } catch { /* Unknown photo is not replaced with target/recommended images. */ }
    }
    const evidence = `${title} ${description ?? ''}`;
    const companies: string[] = [];
    if (/\bJSA\b|James Spence Authentication/i.test(evidence)) companies.push('JSA');
    if (/\bBAS\b|Beckett Authentication Services|Beckett\s*\/\s*BAS/i.test(evidence)) companies.push('BAS');
    if (/\bPSA\s*[/ -]\s*DNA\b/i.test(evidence) || /PSA has encapsulated and authenticated/i.test(evidence)) companies.push('PSA/DNA');
    const absentAuthentication = /\b(?:no|without|missing)\s+(?:an?\s+)?(?:COA|LOA|authentication|certificate of authenticity)\b/i.test(evidence);
    const authenticated = absentAuthentication ? null : companies.length ? true : /\b(?:authenticated|letter of authenticity|certificate of authenticity)\b/i.test(evidence) ? true : null;
    const signatureGrade = evidence.match(/\b(?:MINT\s+(\d+(?:\.\d+)?)\s+(?:Autograph|signature)|(?:Autograph|signature)\s+(?:a\s+)?(?:PSA\s+)?(?:grade[ds]?\s+)?(?:MINT\s+)?(\d+(?:\.\d+)?))/i);
    const explicitSignatureGrade = signatureGrade?.[1] ?? signatureGrade?.[2]
      ?? (/(?:signature|autograph)/i.test(evidence) ? evidence.match(/\bPSA(?:\s*\/\s*DNA)?\s+MINT\s+(\d+(?:\.\d+)?)/i)?.[1] : null) ?? null;
    return { lotId: expectedLotId, title, lotNumber, description, imageUrl, closed, completed, date, price,
      numberOfBids, buyerPremiumIncluded, priceBasis: completed ? 'realized' : 'unknown',
      authenticationCompany: !absentAuthentication && companies.length === 1 ? companies[0] : null,
      authenticationCompanies: companies, authenticated, authenticationType: !absentAuthentication && /\bLOA\b|letter of authenticity/i.test(evidence) ? 'LOA (Letter)' : null,
      signatureGrade: explicitSignatureGrade, grade: null, signedItemType: offeredObject(title) };
  } finally { dom.window.close(); }
}

class IconicError extends Error {
  constructor(readonly outcome: string, readonly httpStatus: number | null = null, readonly blocked = false) { super(outcome); this.name = 'IconicError'; }
}
const errorOf = (error: unknown): IconicError => error instanceof IconicError ? error : new IconicError('network_or_timeout');
type PublicHtml = { html: string; url: string; httpStatus: number };
const htmlCache = new Map<string, PublicHtml & { expires: number }>();
function cached(key: string): PublicHtml | null {
  const entry = htmlCache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) { htmlCache.delete(key); return null; }
  htmlCache.delete(key); htmlCache.set(key, entry);
  return { html: entry.html, url: entry.url, httpStatus: entry.httpStatus };
}
function cache(key: string, value: PublicHtml): void {
  htmlCache.delete(key);
  while (htmlCache.size >= CACHE_SIZE) htmlCache.delete(htmlCache.keys().next().value!);
  htmlCache.set(key, { ...value, expires: Date.now() + CACHE_MS });
}
let active = false;
let lastStart = -Infinity;
type Waiter = { resolve: () => void; reject: (error: IconicError) => void; timer: ReturnType<typeof setTimeout> };
const waiting: Waiter[] = [];
async function acquire(deadline: number): Promise<void> {
  if (!active) { active = true; return; }
  if (waiting.length >= QUEUE_SIZE) throw new IconicError('acquisition_queue_full');
  await new Promise<void>((resolve, reject) => {
    const waiter: Waiter = { resolve, reject, timer: setTimeout(() => {
      const index = waiting.indexOf(waiter); if (index >= 0) waiting.splice(index, 1);
      reject(new IconicError('acquisition_queue_timeout'));
    }, Math.max(1, Math.min(REQUEST_MS, deadline - Date.now()))) };
    waiting.push(waiter);
  });
}
function release(): void {
  const next = waiting.shift();
  if (next) { clearTimeout(next.timer); next.resolve(); } else active = false;
}
async function waitForStart(deadline: number): Promise<void> {
  const wait = Math.max(0, lastStart + START_INTERVAL_MS - Date.now());
  if (Date.now() + wait >= deadline) throw new IconicError('acquisition_timeout');
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  if (Date.now() >= deadline) throw new IconicError('acquisition_timeout');
  lastStart = Date.now();
}
type Session = Map<string, string>;
function acceptCookies(response: Response, session: Session): void {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = headers.getSetCookie?.() ?? (headers.get('set-cookie')?.split(/,(?=\s*[^;,=\s]+=)/) ?? []);
  for (const cookie of cookies.slice(0, 16)) {
    const pair = cookie.split(';')[0].trim();
    const equals = pair.indexOf('=');
    const name = pair.slice(0, equals), value = pair.slice(equals + 1);
    if (equals > 0 && /^[a-z0-9_.-]{1,80}$/i.test(name) && /^[\x21-\x3a\x3c-\x7e]{0,1024}$/.test(value) && session.size < 16) session.set(name, value);
  }
}
async function publicHtml(url: string, mode: 'archive' | 'lot', deadline: number, session: Session, init: { method?: 'GET' | 'POST'; body?: string; referer?: string } = {}, expectedId?: string): Promise<PublicHtml> {
  let current = url;
  for (let redirects = 0; redirects <= 2; redirects++) {
    if (!isAllowedIconicUrl(current, mode) || (expectedId && lotIdFromUrl(current) !== expectedId)) throw new IconicError('unsafe_url_or_lot_redirect');
    await waitForStart(deadline);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => {
      controller.abort(); reject(new IconicError('request_timeout'));
    }, Math.max(1, Math.min(REQUEST_MS, deadline - Date.now()))); });
    try {
      const task = async (): Promise<PublicHtml | { redirect: string; status: number }> => {
        const headers: Record<string, string> = { Accept: 'text/html,application/xhtml+xml', 'User-Agent': USER_AGENT };
        if (session.size) headers.Cookie = [...session].map(([key, value]) => `${key}=${value}`).join('; ');
        if (init.body !== undefined) headers['Content-Type'] = 'application/x-www-form-urlencoded';
        if (init.referer) headers.Referer = init.referer;
        const response = await fetch(current, { method: init.method ?? 'GET', body: init.body, headers, redirect: 'manual', credentials: 'omit', signal: controller.signal });
        if (controller.signal.aborted) { void response.body?.cancel().catch(() => {}); throw new IconicError('request_timeout'); }
        if (response.redirected || (response.url && response.url !== current)) { controller.abort(); throw new IconicError('unexpected_automatic_redirect'); }
        acceptCookies(response, session);
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get('location') ?? '';
          const redirect = resolveLink(location, current, mode);
          void response.body?.cancel().catch(() => {});
          if (!redirect || (expectedId && lotIdFromUrl(redirect) !== expectedId) || redirects === 2) throw new IconicError('unsafe_url_or_lot_redirect', response.status);
          return { redirect, status: response.status };
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          throw new IconicError(`http_${response.status}`, response.status, response.status === 403 || response.status === 429);
        }
        const contentType = response.headers.get('content-type');
        if (contentType && !/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType)) { controller.abort(); throw new IconicError('non_html_response', response.status); }
        if (Number(response.headers.get('content-length')) > MAX_BYTES) { controller.abort(); throw new IconicError('html_too_large', response.status); }
        if (!response.body) throw new IconicError('empty_response_body', response.status);
        const reader = response.body.getReader();
        const cancelReader = () => { void reader.cancel().catch(() => {}); };
        controller.signal.addEventListener('abort', cancelReader, { once: true });
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            if (bytes > MAX_BYTES) { controller.abort(); void reader.cancel().catch(() => {}); throw new IconicError('html_too_large', response.status); }
            chunks.push(chunk.value);
          }
        } finally { controller.signal.removeEventListener('abort', cancelReader); reader.releaseLock(); }
        if (controller.signal.aborted) throw new IconicError('request_timeout', response.status);
        const html = Buffer.concat(chunks).toString('utf8');
        return { html, url: current, httpStatus: response.status };
      };
      const result = await Promise.race([task(), timeout]);
      if ('redirect' in result) {
        // An ordinary search POST must remain a POST; do not turn a redirect into an empty GET search.
        if (init.method === 'POST' && ![307, 308].includes(result.status)) throw new IconicError('search_post_redirect', result.status);
        current = result.redirect;
      } else return result;
    } finally { if (timer) clearTimeout(timer); }
  }
  throw new IconicError('redirect_limit');
}
function searchForm(html: string, url: string, query: string): { url: string; body: string } {
  const dom = documentFor(html, url);
  try {
    const doc = dom.window.document;
    assertNotBlocked(doc);
    const form = doc.querySelector('form#form1');
    const destination = resolveLink(form?.getAttribute('action') ?? '', url, 'archive');
    if (!form || form.getAttribute('method')?.toLowerCase() !== 'post' || !destination) throw new IconicError('archive_form_invalid');
    const fields = new URLSearchParams();
    for (const hidden of form.querySelectorAll('input[type="hidden"][name]:not([disabled])')) {
      const name = hidden.getAttribute('name')!;
      const value = hidden.getAttribute('value') ?? '';
      if (/^__(?:VIEWSTATE(?:\d+|FIELDCOUNT|GENERATOR)?|EVENTVALIDATION|EVENTTARGET|EVENTARGUMENT|LASTFOCUS)$/.test(name) || (!value && !/device|fcm|bid/i.test(name))) fields.set(name, value);
    }
    for (const name of ['__VIEWSTATE', '__VIEWSTATEGENERATOR', '__EVENTVALIDATION']) if (!fields.get(name)) throw new IconicError('archive_form_state_missing');
    const named = (name: string) => [...form.querySelectorAll('[name]:not([disabled])')].filter(el => el.getAttribute('name') === name);
    if (!named(CONTROLS.auction).some(el => el.querySelector('option[value="-1"]'))
      || !named(CONTROLS.category).some(el => el.querySelector('option[value="1"]'))
      || !named(CONTROLS.search).some(el => el.tagName === 'INPUT')
      || !named(CONTROLS.display).some(el => el.getAttribute('value') === 'grid')
      || !named(CONTROLS.go).some(el => el.getAttribute('type') === 'submit' && el.getAttribute('value') === 'Search')) throw new IconicError('archive_search_controls_missing');
    fields.set(CONTROLS.auction, '-1'); fields.set(CONTROLS.search, query); fields.set(CONTROLS.category, '1');
    fields.set(CONTROLS.display, 'grid'); fields.set(CONTROLS.go, 'Search');
    return { url: destination, body: fields.toString() };
  } finally { dom.window.close(); }
}
function titleHasSigner(title: string, signer: string): boolean {
  return Boolean(signer && (` ${normal(title)} `).includes(` ${normal(signer)} `));
}
function relevance(row: IconicArchiveRow, fields: ReturnType<typeof targetFields>): number {
  const signer = titleHasSigner(row.title, fields.signer);
  const object = offeredObject(row.title);
  const targetObject = offeredObject(fields.object);
  const signed = /\bsigned\b|\bautograph\b/i.test(row.title) && !/\bunsigned\b/i.test(row.title);
  // Unknown object targets keep the original stable signer/signed ranking.
  if (!targetObject) return (signer ? 4 : 0) + (signer && signed ? 2 : 0);
  const genuine = signer && !autographReplicaReasonFromText(row.title) && !/\bunsigned\b/i.test(row.title);
  const title = ` ${normal(row.title)} `;
  const signerPosition = title.indexOf(` ${normal(fields.signer)} `);
  const signedPosition = title.search(/\b(?:signed|autograph)\b/);
  // "Other Signer Signed Photo w/ Target Signer" is still a discovery hit, not matching-object priority.
  const explicitSlipBySigner = new RegExp(`(?:^| )(?:signed|autographed) slips? by ${normal(fields.signer)}(?! (?:jr|sr|ii|iii|iv)(?: |$))(?= |$)`).test(title);
  const offeredBySigner = genuine && signed && ((signerPosition >= 0 && signerPosition < signedPosition) || explicitSlipBySigner);
  return (signer ? 4 : 0) + (genuine && signed ? 2 : 0)
    + (offeredBySigner && object === targetObject ? 4 : 0);
}
type Acquisition = {
  archives: IconicArchiveResult[]; receipts: Receipt[]; details: Map<string, IconicLotDetail>;
  diagnostics: IconicDetailDiagnostic[]; rows: IconicArchiveRow[]; error: IconicError | null;
};
const inflight = new Map<string, Promise<Acquisition>>();
async function acquisition(queries: string[], fields: ReturnType<typeof targetFields>, deadline: number): Promise<Acquisition> {
  const result: Acquisition = { archives: [], receipts: [], details: new Map(), diagnostics: [], rows: [], error: null };
  let slot = false;
  let currentQuery = queries[0];
  let dispatched = false;
  let archiveHttpStatus: number | null = null;
  const session: Session = new Map();
  let formPage: PublicHtml | null = null;
  try {
    await acquire(deadline); slot = true;
    for (const query of queries) {
      currentQuery = query; dispatched = false; archiveHttpStatus = null;
      let page = cached(`search:${query}`);
      const cacheHit = Boolean(page);
      if (!page) {
        dispatched = true;
        if (!formPage) formPage = await publicHtml(ICONIC_ARCHIVE_URL, 'archive', deadline, session);
        archiveHttpStatus = formPage.httpStatus;
        const form = searchForm(formPage.html, formPage.url, query);
        page = await publicHtml(form.url, 'archive', deadline, session, { method: 'POST', body: form.body, referer: formPage.url });
        // Cache only result-table/count markup, not hidden state, scripts, cookies or session-bound HTML.
      }
      archiveHttpStatus = page.httpStatus;
      const archive = parseIconicArchiveHtml(page.html, query);
      const dom = documentFor(page.html, page.url);
      try {
        const doc = dom.window.document;
        for (const root of doc.querySelectorAll('#ResultsInfoLabel, #SearchGrid')) {
          root.querySelectorAll('input,script,style,form,iframe').forEach(node => node.remove());
          for (const element of [root, ...root.querySelectorAll('*')]) {
            for (const attribute of [...element.attributes]) {
              if (!['id', 'href'].includes(attribute.name)) element.removeAttribute(attribute.name);
            }
          }
        }
        const minimal = `${doc.querySelector('#ResultsInfoLabel')?.outerHTML ?? ''}${doc.querySelector('#SearchGrid')?.outerHTML ?? ''}${archive.total === 0 ? '<p>No Results Found</p>' : ''}`;
        if (!cacheHit) cache(`search:${query}`, { ...page, html: minimal });
      } finally { dom.window.close(); }
      result.archives.push(archive);
      const outcome = archive.total === 0 ? 'successful_empty' : archive.partial ? 'partial_site_results' : 'results_received';
      result.receipts.push({ query, executed: true, status: 'success', outcome: cacheHit ? `cached_${outcome}` : outcome, received: archive.returned, httpStatus: page.httpStatus });
      // Only a verified successful zero permits the signer-only fallback.
      if (archive.total > 0) { result.rows = archive.rows; break; }
      formPage = dispatched ? page : null;
    }
    result.rows = result.rows.map((row, index) => ({ row, index, score: relevance(row, fields) }))
      .sort((a, b) => b.score - a.score || a.index - b.index).slice(0, ICONIC_MAX_RECORDS).map(value => value.row);
    let attempts = 0;
    let blocked = false;
    for (const row of result.rows) {
      const relevant = titleHasSigner(row.title, fields.signer) && !autographReplicaReasonFromText(row.title) && !/\bunsigned\b/i.test(row.title);
      if (blocked || attempts >= MAX_DETAILS || !relevant || Date.now() >= deadline) {
        result.diagnostics.push({ lotId: row.lotId, url: row.url, executed: false, status: 'skipped', outcome: blocked ? 'upstream_blocked_stop' : attempts >= MAX_DETAILS ? 'detail_cap' : !relevant ? 'not_signer_relevant' : 'acquisition_timeout', httpStatus: null });
        continue;
      }
      attempts++;
      let httpStatus: number | null = null;
      try {
        const key = `lot:${row.url}`;
        const cachedPage = cached(key);
        const page = cachedPage ?? await publicHtml(row.url, 'lot', deadline, session, {}, row.lotId);
        httpStatus = page.httpStatus;
        const detail = parseIconicLotHtml(page.html, page.url, row.lotId);
        if (normal(detail.title) !== normal(row.title) || detail.lotNumber !== row.lotNumber) throw new IconicError('lot_title_or_number_mismatch', httpStatus);
        result.details.set(row.lotId, detail);
        const dom = documentFor(page.html, page.url);
        try {
          const doc = dom.window.document;
          const identityAction = doc.querySelector('form#form1')?.getAttribute('action') ?? '';
          const form = doc.createElement('form'); form.id = 'form1'; form.setAttribute('action', identityAction);
          const main = doc.createElement('main'); main.id = 'MainPanel';
          for (const selector of ['#LotInfo', '#ClosedItem', '#Description', '#BiddingSummaryTable', 'img#fullimage']) {
            const node = doc.querySelector(selector)?.cloneNode(true) as Element | undefined;
            if (node) {
              node.querySelectorAll('input,script,style,form,nav,footer,iframe').forEach(el => el.remove());
              for (const element of [node, ...node.querySelectorAll('*')]) {
                for (const attribute of [...element.attributes]) {
                  if (!['id', 'src', 'alt'].includes(attribute.name)) element.removeAttribute(attribute.name);
                }
              }
              main.append(node);
            }
          }
          form.append(main);
          if (!cachedPage) cache(key, { ...page, html: form.outerHTML });
        } finally { dom.window.close(); }
        const outcome = detail.completed ? 'completed_detail' : 'incomplete_sale_facts';
        result.diagnostics.push({ lotId: row.lotId, url: row.url, executed: !cachedPage, status: 'success', outcome: cachedPage ? `cached_${outcome}` : outcome, httpStatus });
      } catch (error) {
        const failure = errorOf(error);
        blocked = failure.blocked;
        result.diagnostics.push({ lotId: row.lotId, url: row.url, executed: true, status: 'error', outcome: failure.outcome, httpStatus: failure.httpStatus ?? httpStatus });
      }
    }
  } catch (error) {
    result.error = errorOf(error);
    result.receipts.push({ query: currentQuery, executed: dispatched, status: 'error', outcome: result.error.outcome, received: null, httpStatus: result.error.httpStatus ?? archiveHttpStatus });
  } finally { session.clear(); if (slot) release(); }
  return result;
}
function record(row: IconicArchiveRow, detail?: IconicLotDetail, diagnostic?: IconicDetailDiagnostic): IconicRecord {
  const completed = detail?.completed ?? false;
  const details: Record<string, string> = {};
  if (detail?.signedItemType) details.signedItemType = detail.signedItemType;
  if (detail?.authenticationCompany) details.authenticationCompany = detail.authenticationCompany;
  if (detail?.authenticated) { details.authenticated = 'Yes'; details.authenticationIncluded = 'Yes'; }
  if (detail?.authenticationType) details.authenticationType = detail.authenticationType;
  if (detail?.signatureGrade) details.signatureGrade = detail.signatureGrade;
  const replica = autographReplicaReasonFromText(`${row.title} ${detail?.description ?? ''}`);
  const unsigned = /\bunsigned\b/i.test(row.title) ? 'The offered lot explicitly declares unsigned.' : null;
  return {
    sourceId: 'iconic_auctions', provider: 'Iconic Auctions', title: row.title, lotId: row.lotId,
    auctionId: row.auctionId, auctionName: row.auctionName, lotNumber: row.lotNumber, url: row.url,
    description: detail?.description ?? null, imageUrl: detail?.imageUrl ?? null,
    itemDetails: details, descriptionMetadataFields: [],
    ...(diagnostic ? { iconicDetailDiagnostic: { ...diagnostic } } : {}),
    rawMetadata: { archive: { ...row }, ...(detail ? { detail: structuredClone(detail) } : {}),
      ...(diagnostic ? { iconicDetailDiagnostic: { ...diagnostic } } : {}) },
    archivePrice: row.archivePrice, archiveStatus: row.archiveStatus,
    saleStatus: completed ? 'completed' : 'unknown', completed,
    // Failed details never borrow rounded archive amounts or an auction marketing date.
    price: detail?.price ?? null, currency: detail?.price != null ? 'USD' : null,
    date: detail?.date ?? null, priceBasis: completed ? 'realized' : 'unknown',
    buyerPremiumIncluded: detail?.buyerPremiumIncluded ?? null, winningBid: null, buyerPremiumPercentage: null,
    numberOfBids: detail?.numberOfBids ?? null, signatureGrade: detail?.signatureGrade ?? null,
    grade: null, certificationCompany: detail?.authenticationCompany ?? null,
    // Retrieval/title hits are not native signer/object/70-point decisions.
    identityMatched: false, matchedTokens: [], valuationEligible: false,
    exclusionReason: replica ?? unsigned,
    marketUseHoldReasons: completed ? [] : ['Exact-lot completed-sale facts are missing or incomplete.'],
  };
}

export async function lookupIconicAuctions(input: Input): Promise<IconicLookupResult> {
  const queries = buildIconicSearchQueries(input);
  const base: IconicLookupResult = {
    source: 'iconic_auctions', label: 'Iconic Auctions', searchContract: 'automatic_title_search',
    status: 'success', query: queries[0] ?? '', plannedFallbackQueries: queries.slice(1), executedQueries: [], retrievalCoverage: [],
    sales: [], context: [], messages: [], requestUrl: ICONIC_ARCHIVE_URL, recordCap: ICONIC_MAX_RECORDS,
    historyWindow: input.historyWindow, archiveCoverage: [], detailDiagnostics: [],
  };
  if (normal(input.category) !== 'autographs') return { ...base, status: 'not_applicable', requestUrl: null, messages: ['Iconic Auctions is available only for experimental Autographs requests.'] };
  if (!queries.length) return { ...base, status: 'setup_required', messages: ['Iconic discovery requires a usable structured signer; the decorated target title is not a substitute.'] };
  const fields = targetFields(input);
  // Coalesce public acquisition, not target-derived matching/admission results. Projection below is invocation-owned.
  const key = JSON.stringify({ queries, signer: fields.signer, object: fields.object });
  let pending = inflight.get(key);
  if (!pending) {
    pending = acquisition(queries, fields, Date.now() + ACQUISITION_MS);
    inflight.set(key, pending);
  }
  let acquired: Acquisition;
  try { acquired = await pending; } finally { if (inflight.get(key) === pending) inflight.delete(key); }
  const diagnostics = new Map(acquired.diagnostics.map(diagnostic => [diagnostic.lotId, diagnostic]));
  const records = acquired.rows.map(row => record(row, acquired.details.get(row.lotId), diagnostics.get(row.lotId)));
  return {
    ...base, status: acquired.error ? 'error' : 'success',
    query: acquired.archives.at(-1)?.query ?? queries[0],
    executedQueries: acquired.receipts.filter(receipt => receipt.executed).map(receipt => receipt.query), retrievalCoverage: acquired.receipts.map(receipt => ({ ...receipt })),
    // Completed source facts are candidates, not valuation approvals; parent owns native admission.
    sales: records.filter(row => row.completed), context: records.filter(row => !row.completed),
    archiveCoverage: acquired.archives.map(({ rows: _rows, ...coverage }) => ({ ...coverage, rows: [] })), detailDiagnostics: acquired.diagnostics.map(receipt => ({ ...receipt })),
    messages: [
      'Experimental Autographs-only source, Pending owner confirmation; no native Match or valuation approval is supplied by retrieval.',
      'Archive results select All auctions and ALL categories. The site returns at most 100 rows, without invented pagination; at most 12 candidates and 4 relevant exact-lot details are retained.',
      'Cached query outcomes are local executions against public HTML, not new upstream searches. Cached detail receipts are marked executed=false; the five-minute cache expiry is not extended on hits.',
      ...acquired.archives.map(archive => `${archive.query}: site returned ${archive.returned} of ${archive.total}${archive.partial ? ' (partial coverage)' : ''}.`),
      ...(acquired.error ? [`Acquisition failed: ${acquired.error.outcome}; this is not a successful empty search.`] : []),
      ...(acquired.diagnostics.some(value => value.status === 'error') ? ['Some exact-lot details failed; their retained archive rows remain unknown, not successful-empty or completed sales.'] : []),
      'Exact-lot final prices already include buyer premium. Archive amounts, OVER status, item years and marketing auction dates are not completed-sale authority.',
      'Production-access permission is unresolved: the general crawler robots policy excludes the archive. Broad commercial rollout requires appropriate access and multi-instance rate/cache coordination.',
    ],
  };
}

/** External-only tests must call this only after their acquisitions settle. */
export function resetIconicAuctionsCacheForTests(): void {
  if (active || waiting.length || inflight.size) throw new Error('Cannot reset Iconic state during active acquisition');
  htmlCache.clear(); lastStart = -Infinity;
}
