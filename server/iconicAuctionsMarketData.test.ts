import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ICONIC_ARCHIVE_URL, ICONIC_MAX_RECORDS, buildIconicSearchQueries, isAllowedIconicUrl,
  parseIconicArchiveHtml, parseIconicLotHtml, lookupIconicAuctions, resetIconicAuctionsCacheForTests,
} from './iconicAuctionsMarketData';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/iconic-auctions/${name}`, import.meta.url), 'utf8');
const landing = fixture('archive-landing.html');
const brando = fixture('marlon-brando-search.html');
const einstein = fixture('albert-einstein-search.html');
const input = (signer = 'Marlon Brando', object = 'Photo', category = 'autographs') => ({
  sourceId: 'iconic_auctions' as const, title: 'Target title must never supply candidate facts', category,
  itemType: 'signed_item', itemDetails: JSON.stringify({ signer, signedItemType: object }),
});
const row = (id: string, title: string, lotNumber = '7') => `<tr><td><a href="AuctionResults.aspx?auctionid=42">Auction closes 1/1/2000</a></td><td>${lotNumber}</td><td><a href="Offered_Lot-LOT${id}.aspx">${title}</a></td><td>$100.00</td><td>$6,378.00</td><td>OVER</td></tr>`;
const archive = (rows: string[], total = rows.length) => `<span id="ResultsInfoLabel">Showing top ${rows.length} of ${total} results</span><table id="SearchGrid"><tr><td><b>AuctionName</b></td><td><b>LotNumber</b></td><td><b>Title</b></td><td><b>MinBid</b></td><td><b>FinalPrice</b></td><td><b>Status</b></td></tr>${rows.join('')}</table>`;
const empty = '<p>No Results Found</p>';
const lotUrl = (id: string) => `https://www.iconicauctions.com/Offered_Lot-LOT${id}.aspx`;
const response = (html: string, status = 200, extra: Record<string, string> = {}) => new Response(html, { status, headers: { 'Content-Type': 'text/html', ...extra } });
const brandoRow = parseIconicArchiveHtml(brando, 'Marlon Brando').rows.find(row => row.lotId === '69672')!;
const exactArchive = archive([row('69672', brandoRow.title)]);
const exactLot = fixture('lot-1.html');

beforeEach(() => {
  resetIconicAuctionsCacheForTests();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
  // No accidental live network, including parser tests.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected external fetch'); }));
});
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  void promise.finally(() => { done = true; });
  for (let index = 0; index < 160 && !done; index++) {
    await vi.advanceTimersByTimeAsync(250);
  }
  if (!done) throw new Error('Mock acquisition did not settle');
  return promise;
}
function mockSequence(...values: Response[]) {
  const fetcher = vi.fn(async () => {
    const result = values.shift();
    if (!result) throw new Error('Unexpected request after bounded sequence');
    return result;
  });
  vi.stubGlobal('fetch', fetcher); return fetcher;
}

describe('Iconic structured discovery and URL allowlist', () => {
  it('uses only structured signer/object, normalizes photo and offers one signer fallback', () => {
    expect(buildIconicSearchQueries(input())).toEqual(['Marlon Brando photograph', 'Marlon Brando']);
    expect(buildIconicSearchQueries(input('Babe Ruth', 'signed photograph'))).toEqual(['Babe Ruth signed photograph', 'Babe Ruth']);
    expect(buildIconicSearchQueries(input('Albert Einstein', ''))).toEqual(['Albert Einstein']);
    expect(buildIconicSearchQueries({ ...input(), itemDetails: '{invalid' })).toEqual([]);
    expect(buildIconicSearchQueries(input('', 'Photo'))).toEqual([]);
    expect(buildIconicSearchQueries(input('x'.repeat(241)))).toEqual([]);
  });
  it.each(['Paper', 'paper', 'Slip', 'Signed Slip', 'slips', 'signed_slips'])('uses signer-only primary with no fallback for general %s targets', object => {
    expect(buildIconicSearchQueries(input('Marlon Brando', object))).toEqual(['Marlon Brando']);
    expect(buildIconicSearchQueries(input('Albert Einstein', object))).toEqual(['Albert Einstein']);
  });
  it.each(['Book', 'Document', 'Card', 'Envelope', 'Cut Signature', 'Signed Slipcase Book', 'Unknown Object'])('preserves the original primary/fallback policy for %s', object => {
    expect(buildIconicSearchQueries(input('Babe Ruth', object))).toEqual([`Babe Ruth ${object}`, 'Babe Ruth']);
  });
  it('never fetches for another category or missing structured identity', async () => {
    expect((await lookupIconicAuctions(input('Babe Ruth', 'Photo', 'movies'))).status).toBe('not_applicable');
    expect((await lookupIconicAuctions(input('', 'Photo'))).status).toBe('setup_required');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('permits only the canonical archive and exact lot paths with optional numeric auctionId', () => {
    expect(isAllowedIconicUrl(ICONIC_ARCHIVE_URL)).toBe(true);
    expect(isAllowedIconicUrl('https://iconicauctions.com/AuctionResults.aspx')).toBe(true);
    expect(isAllowedIconicUrl(lotUrl('69672'), 'lot')).toBe(true);
    expect(isAllowedIconicUrl(`${lotUrl('69672')}?auctionId=42`, 'lot')).toBe(true);
    for (const url of [
      'http://www.iconicauctions.com/auctionresults.aspx', 'https://iconicautions.com/auctionresults.aspx',
      'https://www.iconicauctions.com.evil.test/auctionresults.aspx', 'https://user:pass@www.iconicauctions.com/auctionresults.aspx',
      'https://www.iconicauctions.com:443/auctionresults.aspx', `${ICONIC_ARCHIVE_URL}?SearchTB=Babe`, `${ICONIC_ARCHIVE_URL}#x`,
      'https://www.iconicauctions.com/a/../auctionresults.aspx', 'https://www.iconicauctions.com/%2e%2e/auctionresults.aspx',
      'https://www.iconicauctions.com\\evil/auctionresults.aspx',
    ]) expect(isAllowedIconicUrl(url), url).toBe(false);
    for (const url of [`${lotUrl('1')}?inventoryid=1`, `${lotUrl('1')}?auctionId=x`, `${lotUrl('1')}?auctionid=1&auctionid=2`, `${lotUrl('1')}?`, `${lotUrl('1')}#x`, 'https://www.iconicauctions.com/lotdetail.aspx?lot=1', 'https://www.iconicauctions.com/a/../Offered-LOT1.aspx']) expect(isAllowedIconicUrl(url, 'lot'), url).toBe(false);
  });
});

describe('sanitized real archive and lot parsers', () => {
  it('persists no live tokens, scripts, tracking, cookies, footer or remote assets', () => {
    for (const name of readdirSync(new URL('./fixtures/iconic-auctions/', import.meta.url))) {
      const html = fixture(name);
      expect(html).not.toMatch(/<script|onclick=|<footer|facebook|akam\/|set-cookie|__VIEWSTATE[^>]*value="(?!SYNTHETIC_)/i);
    }
  });
  it('parses the actual six columns, stable LOT ids and rounded archive observations', () => {
    const parsed = parseIconicArchiveHtml(brando, 'Marlon Brando');
    expect(parsed).toMatchObject({ returned: 38, total: 38, partial: false, siteResultCap: 100 });
    expect(parsed.rows.find(row => row.lotId === '69672')).toMatchObject({ lotNumber: '7', archivePrice: 6378, archiveStatus: 'OVER', title: brandoRow.title });
    expect(parsed.rows.find(row => row.lotId === '209232')).toBeDefined();
    expect(parsed.rows.every(row => row.auctionId && isAllowedIconicUrl(row.url, 'lot'))).toBe(true);
    expect(parseIconicArchiveHtml(einstein, 'Albert Einstein').returned).toBe(29);
  });
  it('discloses the top-100 of 473 ceiling without guessed pagination', () => {
    expect(parseIconicArchiveHtml(fixture('babe-ruth-search.html'), 'Babe Ruth')).toMatchObject({ returned: 100, total: 473, partial: true });
    expect(parseIconicArchiveHtml(fixture('babe-ruth-signed-photograph-search.html'), 'Babe Ruth signed photograph')).toMatchObject({ returned: 62, total: 62, partial: false });
  });
  it('deduplicates only stable ids and keeps equal-title distinct lots', () => {
    const parsed = parseIconicArchiveHtml(archive([row('1', 'Same title'), row('1', 'Duplicate stable ID'), row('2', 'Same title')]), 'q');
    expect(parsed.returned).toBe(3); expect(parsed.rows.map(row => row.lotId)).toEqual(['1', '2']);
  });
  it('distinguishes genuine zero results from malformed HTML or inconsistent counts', () => {
    expect(parseIconicArchiveHtml(empty, 'q').total).toBe(0);
    expect(parseIconicArchiveHtml(archive([]), 'q').total).toBe(0);
    for (const html of [landing, '<html>Sorry</html>', '<p>Showing top 0 of 0 results</p>', archive([row('1', 'Name')]).replace('top 1', 'top 0'), archive([row('1', 'Name')]).replace('FinalPrice', 'AskingPrice'), archive([row('1', 'Name')]).replace('Offered_Lot-LOT1.aspx', 'https://evil.test/Offered-LOT1.aspx')]) expect(() => parseIconicArchiveHtml(html, 'q')).toThrow();
    expect(() => parseIconicArchiveHtml('<title>Access Denied</title>', 'q')).toThrow('upstream_blocked');
  });
  it.each([
    ['lot-1.html', '69672', 6377.55, '2017-12-17T00:00:00.000Z', 9, 'JSA'],
    ['lot-2.html', '209232', 2577.60, '2025-12-07T00:00:00.000Z', 9, 'BAS'],
    ['new-detail-203997.html', '203997', 13028.40, '2025-10-12T00:00:00.000Z', 9, 'BAS'],
    ['new-detail-204664.html', '204664', 22039.20, '2025-10-12T00:00:00.000Z', 15, 'PSA/DNA'],
  ])('preserves exact price/date/bids/premium and authenticator for %s', (name, id, price, date, bids, company) => {
    const parsed = parseIconicLotHtml(fixture(String(name)), lotUrl(String(id)), String(id));
    expect(parsed).toMatchObject({ completed: true, price, date, numberOfBids: bids, buyerPremiumIncluded: true, priceBasis: 'realized', authenticationCompany: company, grade: null });
    expect(parsed.imageUrl).toContain(`/` + id); expect(parsed.description).not.toMatch(/Current Bidding|Number Bids|About Us/);
  });
  it.each([
    ['Marlon Brando Signed Slip (PSA/DNA Encapsulated)', 'Paper'],
    ['Albert Einstein Signed Slip', 'Paper'],
    ['Babe Ruth Signed Slips', 'Paper'],
    ['Other Signer Signed 1 x 2-inch SLIP', 'Paper'],
    ['Other Signer Signed Slippage', null],
    ['Other Signer Signed Slipcase', null],
    ['Other Signer Signed Slipcase Book', 'Book'],
    ['Other Signer Signed Novel with Paper Slip', 'Book'],
    ['Other Signer Signed Photograph with Slip', 'Photo'],
    ['Other Signer Signed Photo with Paper Loss', 'Photo'],
    ['Other Signer Signed Trading Card with Slip', 'Card'],
    ['Other Signer Signed Card with Slip', 'Card'],
    ['Other Signer Signed Document with Slip', 'Document'],
    ['Other Signer Signed Check with Slip', 'Document'],
    ['Other Signer Signed Program with Slip', 'Program'],
    ['Other Signer Signed Poster with Slip', 'Poster'],
    ['Other Signer Signed Baseball Bat with Slip', 'Baseball Bat'],
    ['Other Signer Signed Baseball Jersey with Slip', 'Baseball Jersey'],
    ['Other Signer Signed Baseball with Slip', 'Baseball'],
    ['Other Signer Signed Football with Slip', 'Football'],
    ['Other Signer Signed Basketball with Slip', 'Basketball'],
    [`${'x'.repeat(1_001)} Signed Slip`, null],
  ])('interprets bounded whole-word offered nouns in %s without signer exceptions', (title, object) => {
    const html = exactLot.replace(/<h1>.*?<\/h1>/, `<h1>${title}</h1>`);
    expect(parseIconicLotHtml(html, lotUrl('69672'), '69672').signedItemType).toBe(object);
  });
  it.each([
    ['31525', '114', 711.73, '2013-10-27T00:00:00.000Z', 11],
    ['32601', '406', 584.33, '2013-12-15T00:00:00.000Z', 6],
  ])('keeps verified exact Slip lot %s independently identified and precisely priced', (id, lotNumber, price, date, bids) => {
    const archiveRow = parseIconicArchiveHtml(brando, 'Marlon Brando').rows.find(row => row.lotId === id)!;
    const parsed = parseIconicLotHtml(fixture(`lot-${id}-slip.html`), archiveRow.url, String(id));
    expect(parsed).toMatchObject({ lotId: id, lotNumber, completed: true, signedItemType: 'Paper', price, date,
      numberOfBids: bids, buyerPremiumIncluded: true, authenticationCompany: 'PSA/DNA', grade: null });
    expect(parsed.price).not.toBe(archiveRow.archivePrice);
    expect(parsed.description).toContain('1 x 2 inch slip');
  });
  it('keeps Einstein Mint 9 as signature grade, never physical grade or the 1949 sale date', () => {
    const parsed = parseIconicLotHtml(fixture('new-detail-204664.html'), lotUrl('204664'), '204664');
    expect(parsed.signatureGrade).toBe('9'); expect(parsed.grade).toBeNull(); expect(parsed.date).toContain('2025-10-12');
  });
  it('requires explicit closure, valid exact date, positive precise final price and positive bids', () => {
    for (const html of [
      exactLot.replace('This lot is closed for bidding.', 'Bidding is open.'), exactLot.replace('12/17/2017', '2/30/2017'),
      exactLot.replace('$6,377.55', '$0.00'), exactLot.replace('id="NumberOfBids">9', 'id="NumberOfBids">0'),
      exactLot.replace('Final prices include buyers premium.', 'Current bid'), exactLot.replace('Bidding ended on 12/17/2017', 'Auction closes on 12/17/2017'),
    ]) expect(parseIconicLotHtml(html, lotUrl('69672'), '69672').completed).toBe(false);
  });
  it('validates exact lot identity, missing/mismatched title and excludes outside item description/image', () => {
    expect(() => parseIconicLotHtml(exactLot, lotUrl('69673'), '69672')).toThrow('lot_identity_mismatch');
    expect(() => parseIconicLotHtml(exactLot.replace('inventoryid=69672', 'inventoryid=69673'), lotUrl('69672'), '69672')).toThrow();
    expect(() => parseIconicLotHtml(exactLot.replace('<h1>', '<h2>').replace('</h1>', '</h2>'), lotUrl('69672'), '69672')).toThrow();
    const modified = exactLot.replace('</body>', '<footer>Signed by Other Name PSA/DNA Final prices include buyers premium.: $99,999.99</footer></body>');
    const parsed = parseIconicLotHtml(modified, lotUrl('69672'), '69672');
    expect(parsed.price).toBe(6377.55); expect(parsed.authenticationCompany).toBe('JSA'); expect(parsed.description).not.toContain('Other Name');
    expect(parseIconicLotHtml(exactLot.replace('/ItemImages/000069/69672a_med.jpeg', '/ItemImages/000069/69673a_med.jpeg'), lotUrl('69672'), '69672').imageUrl).toBeNull();
  });
});

describe('ordinary anonymous archive acquisition and bounded exact-lot enrichment', () => {
  it('GETs then POSTs All with session state, no Clear/device/bid controls; keeps precise source facts without Match', async () => {
    const fetcher = mockSequence(response(landing, 200, { 'set-cookie': 'ASP.NET_SessionId=synthetic-session; Path=/; HttpOnly' }), response(exactArchive), response(exactLot));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3);
    const calls = fetcher.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls.map(call => call[0])).toEqual([ICONIC_ARCHIVE_URL, ICONIC_ARCHIVE_URL, lotUrl('69672')]);
    expect(calls[0][1]).toMatchObject({ method: 'GET', redirect: 'manual', credentials: 'omit' });
    expect(calls[1][1]).toMatchObject({ method: 'POST', redirect: 'manual', credentials: 'omit' });
    const fields = new URLSearchParams(calls[1][1].body as string);
    expect(fields.get('__VIEWSTATE')).toBe('SYNTHETIC___VIEWSTATE');
    expect(fields.get('__VIEWSTATEGENERATOR')).toBe('SYNTHETIC___VIEWSTATEGENERATOR');
    expect(fields.get('__EVENTVALIDATION')).toBe('SYNTHETIC___EVENTVALIDATION');
    expect(fields.get('ctl00$ContentPlaceHolder$AuctionSelector$AuctionDDL')).toBe('-1');
    expect(fields.get('ctl00$ContentPlaceHolder$CategoryDDL')).toBe('1');
    expect(fields.get('ctl00$ContentPlaceHolder$SearchTB')).toBe('Marlon Brando photograph');
    expect(fields.get('ctl00$ContentPlaceHolder$DisplayModeRBL')).toBe('grid');
    expect(fields.get('ctl00$ContentPlaceHolder$GoBtn')).toBe('Search');
    expect([...fields.keys()].join('|')).not.toMatch(/ClearBtn|Device|FCM|bid/i);
    expect(calls[1][1].headers).toMatchObject({ Cookie: 'ASP.NET_SessionId=synthetic-session', 'User-Agent': expect.stringContaining('Tradebilia') });
    expect(result).toMatchObject({ status: 'success', executedQueries: ['Marlon Brando photograph'] });
    expect(result.sales[0]).toMatchObject({ completed: true, price: 6377.55, archivePrice: 6378, priceBasis: 'realized', buyerPremiumIncluded: true, winningBid: null, buyerPremiumPercentage: null, identityMatched: false, valuationEligible: false, grade: null });
    expect(result.sales[0].itemDetails).not.toHaveProperty('signer');
    expect(result.messages.join(' ')).not.toContain('SYNTHETIC___VIEWSTATE');
    expect(result.detailDiagnostics).toMatchObject([{ lotId: '69672', executed: true, status: 'success', outcome: 'completed_detail' }]);
  });
  it('attempts signer-only fallback only after genuine successful zero, using fresh result form state', async () => {
    const fetcher = mockSequence(response(landing), response(landing + empty), response(empty));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.status).toBe('success'); expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.executedQueries).toEqual(['Marlon Brando photograph', 'Marlon Brando']);
    expect(result.retrievalCoverage?.map(row => row.outcome)).toEqual(['successful_empty', 'successful_empty']);
  });
  it.each([403, 429, 500])('does not retry or fallback on archive HTTP %i', async status => {
    const fetcher = mockSequence(response(landing), response('Denied', status));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.status).toBe('error'); expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.retrievalCoverage).toMatchObject([{ status: 'error', received: null, httpStatus: status }]);
  });
  it('does not classify malformed or captcha pages as empty/fallback', async () => {
    const fetcher = mockSequence(response(landing), response('<title>Just a moment...</title><div id="challenge-form"></div>'));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.status).toBe('error'); expect(fetcher).toHaveBeenCalledTimes(2); expect(result.retrievalCoverage?.[0].outcome).toBe('upstream_blocked');
  });
  it('refuses a malicious form action without submitting state', async () => {
    const fetcher = mockSequence(response(landing.replace('./auctionresults.aspx', 'https://evil.test/auctionresults.aspx')));
    expect((await settle(lookupIconicAuctions(input()))).status).toBe('error'); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('retains detail failures as unknown facts and never borrows archive OVER/date/price', async () => {
    const fetcher = mockSequence(response(landing), response(exactArchive), response('server error', 500));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3); expect(result.status).toBe('success'); expect(result.sales).toEqual([]);
    expect(result.context[0]).toMatchObject({ completed: false, saleStatus: 'unknown', price: null, date: null, priceBasis: 'unknown', buyerPremiumIncluded: null, archivePrice: 6378, archiveStatus: 'OVER' });
    expect(result.detailDiagnostics[0]).toMatchObject({ status: 'error', outcome: 'http_500' });
  });
  it('carries an incomplete-detail success receipt without inventing missing exact price/date or a sale', async () => {
    const incomplete = exactLot.replace('Bidding ended on 12/17/2017', '').replace('$6,377.55', 'Unavailable');
    mockSequence(response(landing), response(exactArchive), response(incomplete));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.sales).toEqual([]);
    expect(result.context[0]).toMatchObject({ lotId: '69672', completed: false, price: null, date: null, priceBasis: 'unknown',
      iconicDetailDiagnostic: { lotId: '69672', executed: true, status: 'success', outcome: 'incomplete_sale_facts', httpStatus: 200 } });
  });
  it('rejects a detail title mismatch without accepting its economics', async () => {
    mockSequence(response(landing), response(exactArchive), response(exactLot.replaceAll(brandoRow.title.replaceAll('&', '&amp;'), 'Other Signer Signed Photo')));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.context[0].price).toBeNull(); expect(result.detailDiagnostics[0].status).toBe('error');
  });
  it('sorts signer/object relevant candidates before the cap and makes at most four detail attempts', async () => {
    const rows = [...Array.from({ length: 12 }, (_, i) => row(String(i + 1), 'Other Signer Signed Baseball')), ...Array.from({ length: 8 }, (_, i) => row(String(i + 30), 'Marlon Brando Signed Photograph'))];
    const fetcher = mockSequence(response(landing), response(archive(rows)), ...Array.from({ length: 4 }, () => response('failure', 500)));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.context).toHaveLength(ICONIC_MAX_RECORDS); expect(result.context.slice(0, 8).every(row => row.title.includes('Marlon Brando'))).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(6); expect(result.detailDiagnostics.filter(row => row.executed)).toHaveLength(4);
    expect(result.detailDiagnostics.filter(row => !row.executed).length).toBe(8);
  });
  it('discovers Paper with one signer query and prioritizes both real Slip lots before the unchanged 12/4 caps', async () => {
    const parsed = parseIconicArchiveHtml(brando, 'Marlon Brando');
    const selectedIds = ['31525', '32601', '69672', '209232'];
    const fetcher = mockSequence(response(landing), response(brando), response(fixture('lot-31525-slip.html')),
      response(fixture('lot-32601-slip.html')), response(exactLot), response(fixture('lot-2.html')));
    const result = await settle(lookupIconicAuctions(input('Marlon Brando', 'Paper')));
    expect(result).toMatchObject({ status: 'success', query: 'Marlon Brando', plannedFallbackQueries: [], executedQueries: ['Marlon Brando'] });
    expect(result.archiveCoverage).toMatchObject([{ returned: 38, total: 38, partial: false, rows: [] }]);
    expect(result.sales.length + result.context.length).toBe(ICONIC_MAX_RECORDS);
    expect(fetcher).toHaveBeenCalledTimes(6);
    const calls = fetcher.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(new URLSearchParams(calls[1][1].body as string).get('ctl00$ContentPlaceHolder$SearchTB')).toBe('Marlon Brando');
    expect(calls.slice(2).map(call => call[0])).toEqual(selectedIds.map(id => parsed.rows.find(row => row.lotId === id)!.url));
    expect(result.detailDiagnostics.filter(row => row.executed).map(row => row.lotId)).toEqual(selectedIds);
    expect(result.sales.map(row => row.lotId)).toEqual(selectedIds);
    expect(result.sales[0]).toMatchObject({ lotId: '31525', lotNumber: '114', price: 711.73, archivePrice: 712,
      date: '2013-10-27T00:00:00.000Z', numberOfBids: 11, buyerPremiumIncluded: true, itemDetails: { signedItemType: 'Paper' },
      identityMatched: false, valuationEligible: false, iconicDetailDiagnostic: { lotId: '31525', executed: true, status: 'success', outcome: 'completed_detail' } });
    expect(result.sales[1]).toMatchObject({ lotId: '32601', lotNumber: '406', price: 584.33, archivePrice: 584,
      date: '2013-12-15T00:00:00.000Z', numberOfBids: 6, itemDetails: { signedItemType: 'Paper' } });
    expect(result.sales[0].title).toBe(result.sales[1].title);
    expect(new Set([...result.sales, ...result.context].map(row => row.lotId)).size).toBe(ICONIC_MAX_RECORDS);
    expect(result.context).toHaveLength(8);
    for (const record of [...result.sales, ...result.context]) {
      const diagnostic = result.detailDiagnostics.find(value => value.lotId === record.lotId)!;
      expect(record.iconicDetailDiagnostic).toEqual(diagnostic);
      expect(record.iconicDetailDiagnostic).not.toBe(diagnostic);
      expect(record.iconicDetailDiagnostic?.url).toBe(record.url);
      expect(record.rawMetadata?.iconicDetailDiagnostic).toEqual(diagnostic);
      expect(record.rawMetadata?.iconicDetailDiagnostic).not.toBe(record.iconicDetailDiagnostic);
    }
    for (const record of result.context) {
      expect(record).toMatchObject({ completed: false, saleStatus: 'unknown', price: null, date: null, priceBasis: 'unknown',
        identityMatched: false, valuationEligible: false,
        iconicDetailDiagnostic: { lotId: record.lotId, executed: false, status: 'skipped', outcome: 'detail_cap', httpStatus: null } });
    }
  });
  it('does not borrow exact economics between same-title Slip lots when one detail fails', async () => {
    const fetcher = mockSequence(response(landing), response(brando), response(fixture('lot-31525-slip.html')),
      response('server error', 500), response('server error', 500), response('server error', 500));
    const result = await settle(lookupIconicAuctions(input('Marlon Brando', 'Slip')));
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ lotId: '31525', price: 711.73, date: '2013-10-27T00:00:00.000Z' });
    const failed = result.context.find(row => row.lotId === '32601')!;
    expect(failed.title).toBe(result.sales[0].title);
    expect(failed).toMatchObject({ price: null, date: null, archivePrice: 584, completed: false, priceBasis: 'unknown',
      iconicDetailDiagnostic: { lotId: '32601', url: failed.url, executed: true, status: 'error', outcome: 'http_500', httpStatus: 500 } });
    expect(result.context.filter(row => row.iconicDetailDiagnostic?.outcome === 'detail_cap')).toHaveLength(8);
  });
  it('never adds a fallback for successful-empty Paper primary discovery', async () => {
    const fetcher = mockSequence(response(landing), response(landing + empty));
    const result = await settle(lookupIconicAuctions(input('Albert Einstein', 'Paper')));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: 'success', plannedFallbackQueries: [], executedQueries: ['Albert Einstein'] });
    expect(result.retrievalCoverage).toMatchObject([{ status: 'success', outcome: 'successful_empty', received: 0 }]);
  });
  it('does not add fallback on a nonempty recognized-object mismatch', async () => {
    const fetcher = mockSequence(response(landing), response(archive([row('1', 'Marlon Brando Signed Baseball')])), response('failure', 500));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.executedQueries).toEqual(['Marlon Brando photograph']);
    expect(result.context[0]).toMatchObject({ price: null, identityMatched: false, valuationEligible: false });
  });
  it('ranks genuine offered signer/object titles ahead of unsigned, replicas and incidental signer mentions', async () => {
    const rows = [row('1', 'Marlon Brando Facsimile Signed Slip'), row('2', 'Marlon Brando Unsigned Slip'),
      row('3', 'Al Pacino Signed Slip w/ Marlon Brando'), row('4', 'Marlon Brando Signed Photo'),
      ...Array.from({ length: 4 }, (_, i) => row(String(i + 10), 'Marlon Brando Signed Slip'))];
    const fetcher = mockSequence(response(landing), response(archive(rows)), ...Array.from({ length: 4 }, () => response('failure', 500)));
    const result = await settle(lookupIconicAuctions(input('Marlon Brando', 'Paper')));
    expect(result.context.slice(0, 4).map(row => row.lotId)).toEqual(['10', '11', '12', '13']);
    expect(result.detailDiagnostics.filter(row => row.executed).map(row => row.lotId)).toEqual(['10', '11', '12', '13']);
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(result.context.filter(row => row.lotId === '1' || row.lotId === '2').every(row => row.exclusionReason)).toBe(true);
  });
  it.each([4, 12])('prioritizes explicit Signed Slip by signer ahead of %i earlier wrong-object hits before both caps', async count => {
    const rows = [...Array.from({ length: count }, (_, i) => row(String(i + 1), 'Jane Doe Signed Photograph')),
      row('99', 'Signed Slip by Jane Doe (PSA/DNA)')];
    const fetcher = mockSequence(response(landing), response(archive(rows)), ...Array.from({ length: 4 }, () => response('failure', 500)));
    const result = await settle(lookupIconicAuctions(input('Jane Doe', 'Paper')));
    expect(result.context[0].lotId).toBe('99');
    expect(result.detailDiagnostics.filter(d => d.executed).map(d => d.lotId)).toEqual(['99', '1', '2', '3']);
    expect(result.sales.length + result.context.length).toBe(Math.min(count + 1, ICONIC_MAX_RECORDS));
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(result.context[0]).toMatchObject({ price: null, completed: false, identityMatched: false, valuationEligible: false });
  });
  it.each(['Signed Slip by John Roe w/ Jane Doe', 'Signed Slip by Jane Doe Jr (PSA/DNA)', 'Signed Slip by Jane Doe Facsimile'])('does not grant explicit-by object priority to incidental, different-signer or replica evidence: %s', title => {
    const rows = [...Array.from({ length: 4 }, (_, i) => row(String(i + 1), 'Jane Doe Signed Photograph')), row('99', title)];
    const fetcher = mockSequence(response(landing), response(archive(rows)), ...Array.from({ length: 4 }, () => response('failure', 500)));
    return settle(lookupIconicAuctions(input('Jane Doe', 'Paper'))).then(result => {
      expect(result.detailDiagnostics.filter(d => d.executed).map(d => d.lotId)).toEqual(['1', '2', '3', '4']);
      expect(fetcher).toHaveBeenCalledTimes(6);
    });
  });
  it('preserves original stable ranking and query behavior for an unknown object target', async () => {
    const rows = [row('1', 'Marlon Brando Signed Photograph'), row('2', 'Marlon Brando Facsimile Signed Slip'),
      row('3', 'Marlon Brando Signed Slip'), row('4', 'Marlon Brando Signed Book')];
    const fetcher = mockSequence(response(landing), response(archive(rows)), ...Array.from({ length: 3 }, () => response('failure', 500)));
    const result = await settle(lookupIconicAuctions(input('Marlon Brando', 'Unknown Object')));
    expect(result.context.map(row => row.lotId)).toEqual(['1', '2', '3', '4']);
    expect(result.executedQueries).toEqual(['Marlon Brando Unknown Object']);
    expect(result.plannedFallbackQueries).toEqual(['Marlon Brando']);
    expect(result.detailDiagnostics.filter(row => row.executed).map(row => row.lotId)).toEqual(['1', '3', '4']);
    expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it('does not enrich broad description-only search hits or manufacture signer matching', async () => {
    const fetcher = mockSequence(response(landing), response(archive([row('1', 'Al Pacino Signed Photograph')])));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(2); expect(result.executedQueries).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ identityMatched: false, valuationEligible: false, description: null });
    expect(result.context[0].itemDetails).not.toHaveProperty('signer');
  });
  it('retains real replicas/unsigned candidates with independent exclusions but no detail requests', async () => {
    const fetcher = mockSequence(response(landing), response(archive([row('1', 'Marlon Brando Facsimile Signed Photograph'), row('2', 'Marlon Brando Unsigned Photograph')])));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(2); expect(result.context.every(row => row.exclusionReason && !row.valuationEligible)).toBe(true);
  });
  it.each([403, 429])('stops new detail requests on upstream block %i and retains remaining unknown rows', async status => {
    const fetcher = mockSequence(response(landing), response(archive([row('1', 'Marlon Brando Signed Photograph'), row('2', 'Marlon Brando Signed Photograph')])), response('blocked', status));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3); expect(result.context).toHaveLength(2);
    expect(result.detailDiagnostics[1]).toMatchObject({ executed: false, outcome: 'upstream_blocked_stop' });
    expect(result.context[0]).toMatchObject({ lotId: '1', price: null, completed: false,
      iconicDetailDiagnostic: { lotId: '1', executed: true, status: 'error', outcome: `http_${status}`, httpStatus: status } });
    expect(result.context[1]).toMatchObject({ lotId: '2', price: null, completed: false,
      iconicDetailDiagnostic: { lotId: '2', executed: false, status: 'skipped', outcome: 'upstream_blocked_stop', httpStatus: null } });
  });
  it('rejects offhost redirects before any request and preserves LOT identity across detail redirects', async () => {
    const fetcher = mockSequence(response(landing), response(exactArchive), response('', 302, { location: 'https://evil.test/Offered-LOT69672.aspx' }));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3); expect(result.context[0].price).toBeNull(); expect(result.detailDiagnostics[0].outcome).toBe('unsafe_url_or_lot_redirect');
  });
  it('rejects changed LOT ids before following same-host redirects', async () => {
    const fetcher = mockSequence(response(landing), response(exactArchive), response('', 302, { location: '/Other-LOT69673.aspx' }));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3); expect(result.context[0].price).toBeNull();
  });
  it('follows at most two manually validated same-ID redirects', async () => {
    const fetcher = mockSequence(response(landing), response(exactArchive), response('', 302, { location: '/Other-LOT69672.aspx' }), response('', 302, { location: '/Third-LOT69672.aspx' }), response('', 302, { location: '/Fourth-LOT69672.aspx' }));
    const result = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(5); expect(result.detailDiagnostics[0].status).toBe('error');
  });
  it('bounds streamed HTML even without Content-Length and rejects oversized declarations', async () => {
    const fetcher = mockSequence(response('x'.repeat(1024 * 1024 + 1)));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.status).toBe('error'); expect(result.retrievalCoverage?.[0].outcome).toBe('html_too_large'); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('bounds a never-resolving upstream fetch to ten seconds without retry', async () => {
    const fetcher = vi.fn(() => new Promise<Response>(() => {})); vi.stubGlobal('fetch', fetcher);
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.status).toBe('error'); expect(result.retrievalCoverage?.[0].outcome).toBe('request_timeout'); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('bounds a stalled stream, not just receipt of HTTP headers', async () => {
    const stalled = new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('<html>')); } }), { headers: { 'Content-Type': 'text/html' } });
    mockSequence(stalled);
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.status).toBe('error'); expect(result.retrievalCoverage?.[0].outcome).toBe('request_timeout');
  });
  it('paces every upstream request start by at least 2.2 seconds', async () => {
    const starts: number[] = [];
    const values = [response(landing), response(exactArchive), response(exactLot)];
    vi.stubGlobal('fetch', vi.fn(async () => { starts.push(Date.now()); return values.shift()!; }));
    await settle(lookupIconicAuctions(input()));
    expect(starts).toHaveLength(3); expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(2200); expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(2200);
  });
  it('coalesces identical acquisitions and caches only public HTML; returns separate record objects', async () => {
    const fetcher = mockSequence(response(landing), response(exactArchive), response(exactLot));
    const [a, b] = await settle(Promise.all([lookupIconicAuctions(input()), lookupIconicAuctions({ ...input(), grade: '9' })]));
    expect(fetcher).toHaveBeenCalledTimes(3); expect(a.sales[0]).not.toBe(b.sales[0]);
    a.sales[0].itemDetails!.signer = 'Target contamination';
    expect(b.sales[0].itemDetails).not.toHaveProperty('signer');
    const c = await settle(lookupIconicAuctions(input())); expect(fetcher).toHaveBeenCalledTimes(3); expect(c.sales[0].price).toBe(6377.55); expect(c.sales[0].itemDetails).not.toHaveProperty('signer');
  });
  it('clones raw observations and diagnostics rather than sharing target-derived results', async () => {
    mockSequence(response(landing), response(exactArchive), response(exactLot));
    const [a, b] = await settle(Promise.all([lookupIconicAuctions(input()), lookupIconicAuctions(input())]));
    (a.sales[0].rawMetadata!.archive as Record<string, unknown>).title = 'Contaminated';
    (a.sales[0].rawMetadata!.detail as Record<string, unknown>).price = 1;
    a.detailDiagnostics[0].outcome = 'Contaminated';
    a.sales[0].iconicDetailDiagnostic!.outcome = 'Record contamination';
    (a.sales[0].rawMetadata!.iconicDetailDiagnostic as Record<string, unknown>).outcome = 'Raw contamination';
    expect((b.sales[0].rawMetadata!.archive as Record<string, unknown>).title).toBe(brandoRow.title);
    expect((b.sales[0].rawMetadata!.detail as Record<string, unknown>).price).toBe(6377.55);
    expect(b.detailDiagnostics[0].outcome).toBe('completed_detail');
    expect(b.sales[0].iconicDetailDiagnostic?.outcome).toBe('completed_detail');
    expect((b.sales[0].rawMetadata!.iconicDetailDiagnostic as Record<string, unknown>).outcome).toBe('completed_detail');
  });
  it('keeps HTTP 200 on parser-error receipts and never advances to fallback', async () => {
    const fetcher = mockSequence(response(landing), response('<p>Malformed response</p>'));
    const result = await settle(lookupIconicAuctions(input()));
    expect(result.retrievalCoverage).toMatchObject([{ status: 'error', httpStatus: 200, received: null }]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('bounds the entire acquisition to thirty seconds despite several slow detail failures', async () => {
    const started = Date.now();
    const values = [response(landing), response(archive(Array.from({ length: 4 }, (_, i) => row(String(i + 1), 'Marlon Brando Signed Photograph'))))];
    const fetcher = vi.fn(() => values.length ? Promise.resolve(values.shift()!) : new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetcher);
    const result = await settle(lookupIconicAuctions(input()));
    expect(Date.now() - started).toBeLessThanOrEqual(30_250);
    expect(result.context).toHaveLength(4);
    expect(result.detailDiagnostics.filter(row => row.executed)).toHaveLength(3);
    expect(result.detailDiagnostics.at(-1)).toMatchObject({ executed: false, outcome: 'acquisition_timeout' });
  });
  it('discloses cached outcomes and does not reset five-minute expiry on hits', async () => {
    const fetcher = mockSequence(response(landing), response(exactArchive), response(exactLot), response(landing), response(exactArchive), response(exactLot));
    const start = Date.now();
    await settle(lookupIconicAuctions(input()));
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    const hit = await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(hit.retrievalCoverage?.[0].outcome).toBe('cached_results_received');
    expect(hit.detailDiagnostics[0]).toMatchObject({ executed: false, outcome: 'cached_completed_detail' });
    expect(hit.sales[0].iconicDetailDiagnostic).toMatchObject({ lotId: '69672', executed: false, status: 'success', outcome: 'cached_completed_detail' });
    await vi.advanceTimersByTimeAsync(start + 5 * 60_000 + 10_000 - Date.now());
    await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(6);
  });
  it('evicts public HTML above the process-local 32-entry cache ceiling', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => response(init.method === 'POST' ? archive([row('1', 'Other Signer Signed Photograph')]) : landing));
    vi.stubGlobal('fetch', fetcher);
    for (let index = 0; index < 33; index++) await settle(lookupIconicAuctions(input(`Cache Signer ${index}`)));
    expect(fetcher).toHaveBeenCalledTimes(66);
    await settle(lookupIconicAuctions(input('Cache Signer 0')));
    expect(fetcher).toHaveBeenCalledTimes(68);
  });
  it('expires public cached HTML after five minutes', async () => {
    const fetcher = mockSequence(response(landing), response(archive([row('1', 'Other Signer')])), response(landing), response(archive([row('1', 'Other Signer')])));
    await settle(lookupIconicAuctions(input())); await vi.advanceTimersByTimeAsync(5 * 60_000 + 1); await settle(lookupIconicAuctions(input()));
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('runs one acquisition at a time with three bounded waiting slots and timeout/full receipts', async () => {
    const fetcher = vi.fn(() => new Promise<Response>(() => {})); vi.stubGlobal('fetch', fetcher);
    const results = await settle(Promise.all(Array.from({ length: 6 }, (_, i) => lookupIconicAuctions(input(`Unique Signer ${i}`)))));
    expect(results.every(row => row.status === 'error')).toBe(true);
    expect(results.filter(row => row.retrievalCoverage?.some(receipt => receipt.outcome === 'acquisition_queue_full'))).toHaveLength(2);
    expect(results.some(row => row.retrievalCoverage?.some(receipt => receipt.outcome === 'acquisition_queue_timeout'))).toBe(true);
    expect(fetcher.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
