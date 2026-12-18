import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Real routes, adapters, normalization, visual filter, signer and UI. Only HTTP,
// model and DB boundaries are mocked; no live provider/network/database access.
const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Mandatory-image route tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'mandatory-image-offline-signing-key', appId: 'mandatory-image-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { buildEbayVisualReviewListings, preserveParentDisplayRanking } from '../shared/testAiRankingDisplay';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
const TARGET_IMAGE = 'https://example.test/mandatory/target.jpg';
const IMAGE = 'https://example.test/mandatory/card.jpg';
const DETAILS = { year: '1989', manufacturer: 'Upper Deck', setName: 'Upper Deck', sport: 'Baseball',
  player: 'Ken Griffey Jr.', cardNumber: '1', isGraded: 'Yes', grade: '10', gradingCompany: 'PSA', autograph: 'No' };
const TARGET = { title: '1989 Upper Deck Ken Griffey Jr. #1 PSA 10', category: 'sports_cards', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify(DETAILS) };
const CALLER = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const response = (value: unknown, contentType = 'application/json') => new Response(typeof value === 'string' ? value : JSON.stringify(value), { headers: { 'content-type': contentType } });
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
let active: Row[], sold: Row[], mercari: Row[], goldin: Row[], pricing: Row[], extraPricingGrades: Row[], marketplace: Row;
let catalogHtml: string;
let decisions: Map<string, string>;
let seenImages: string[];
let evidenceOverrides: Map<string, Row>;
let defaultEvidence: Row;
function activeRow(index: number, patch: Row = {}): Row {
  return { itemId: `v1|1761989000${index}|0`, title: TARGET.title, itemWebUrl: `https://www.ebay.com/itm/1761989000${index}`,
    price: { value: '125', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], image: { imageUrl: `https://example.test/mandatory/card-${index}.jpg` },
    itemSpecifics: { ...DETAILS }, itemDetails: { ...DETAILS }, ...patch };
}
function soldRow(index: number, patch: Row = {}): Row {
  return { saleId: `1761989000${index}`, title: TARGET.title, url: `https://www.ebay.com/itm/1761989000${index}`,
    soldPrice: '125', soldCurrency: 'USD', endedAt: new Date().toISOString(), imageUrl: IMAGE,
    itemDetails: { ...DETAILS }, ...patch };
}
function assertReviewedHeld(row: Row, decision = 'match') {
  expect(candidateVisualFinalDecision(row), JSON.stringify({ execution: row.visualExecution, audit: row.visualAudit, status: row.visualReviewStatus, final: row.visualReviewFinalDecision })).toBe(decision);
  expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: true,
    identity: { origin: 'visual', finalDecision: decision } });
  expect(row.visualExecution.attempts).toEqual(expect.arrayContaining([expect.objectContaining({ stage: 'initial', outcome: 'usable_review' })]));
  expect(row.evidenceDisposition).not.toBe('valuation_eligible');
  expect(currentMarketContextAdmission({ ...row, sourceId: 'ebay_active' }).eligible).toBe(false);
}
function assertUnreviewedHeld(row: Row) {
  expect(row.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: true, attempts: [] });
  expect(candidateVisualFinalDecision(row)).not.toBe('match');
  expect(row.identityApproval).toBeUndefined();
  expect(row.evidenceDisposition).not.toBe('valuation_eligible');
  expect(currentMarketContextAdmission({ ...row, sourceId: 'ebay_active' }).eligible).toBe(false);
}
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  active = []; sold = []; mercari = []; goldin = []; pricing = []; extraPricingGrades = []; marketplace = { graded: [], raw: [] };
  decisions = new Map(); evidenceOverrides = new Map(); defaultEvidence = {}; seenImages = []; catalogHtml = '';
  for (const key of ['SOLD_COMPS_API_KEY', 'CARDSIGHT_API_KEY']) vi.stubEnv(key, 'mandatory-offline-key');
  vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'mandatory-offline-client'); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'mandatory-offline-secret');
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers);
    if (url.origin === 'https://api.ebay.com') {
      if (url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') return response({ access_token: 'mandatory-offline-token' });
      if (headers.get('Authorization') === 'Bearer mandatory-offline-token') {
        if (url.pathname === '/buy/browse/v1/item_summary/search') {
          expect(url.searchParams.get('limit')).toBe('40');
          return response({ itemSummaries: Number(url.searchParams.get('offset') ?? 0) === 0 ? wire(active) : [] });
        }
        const detail = active.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
        if (detail) return response(wire(detail));
      }
    }
    if (url.origin === 'https://api.sold-comps.com' && headers.get('Authorization') === 'Bearer mandatory-offline-key') {
      expect(url.searchParams.get('count')).toBe('100');
      if (url.pathname === '/v1/scrape') return response({ items: wire(sold) });
      if (url.pathname === '/v1/mercari') {
        expect(url.searchParams.get('sold')).toBe('true');
        return response({ items: wire(mercari), hasNextPage: false });
      }
    }
    if (url.href === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2' && init?.method === 'POST') {
      expect(JSON.parse(String(init.body)).search).toMatchObject({ size: 50, from: 0 });
      return response({ searchalgolia: { lots: wire(goldin) } });
    }
    if (url.origin === 'https://lot-retrieval-bidder.api.prod.goldin.com') {
      const row = goldin.find(row => url.pathname === `/api/meta_slug/${row.meta_slug}`);
      if (row) return response({ lot: wire(row) });
    }
    if (url.origin === 'https://api.cardsight.ai' && headers.get('X-API-Key') === 'mandatory-offline-key') {
      const card = { id: 'mandatory-griffey', name: 'Ken Griffey Jr.', number: '1', setName: 'Upper Deck', releaseName: 'Upper Deck', releaseYear: '1989' };
      if (url.pathname === '/v1/catalog/cards') return response({ cards: [card] });
      if (url.pathname === '/v1/catalog/cards/mandatory-griffey') return response({ ...card, parallels: [] });
      if (url.pathname === '/v1/marketplace/mandatory-griffey') return response(wire(marketplace));
      if (url.pathname === '/v1/pricing/mandatory-griffey') return response({ graded: [{ company_name: 'PSA', grades: [{ grade_value: '10', records: wire(pricing) }, ...wire(extraPricingGrades)] }] });
      if (/^\/v1\/(?:pricing\/mandatory-griffey\/timeseries|population\/card\/mandatory-griffey)$/.test(url.pathname)) return response({});
    }
    if (url.origin === 'https://www.hakes.com') {
      if (url.pathname === '/search/search') return response('<a href="/auctions/hakes-auctions/mandatory/catalog">View Catalog</a>', 'text/html');
      if (url.pathname === '/auctions/hakes-auctions/mandatory/catalog') return response(catalogHtml, 'text/html');
    }
    offline.denied.push(url.href); throw new Error('Unconfigured HTTP is forbidden');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const images = parts.filter((part: Row) => part.type === 'image_url').map((part: Row) => part.image_url.url);
    expect(images).toContain(TARGET_IMAGE); expect(images.length).toBeGreaterThanOrEqual(2);
    const candidateImage = images.find((url: string) => url !== TARGET_IMAGE)!;
    seenImages.push(candidateImage);
    const index = Number(text.match(/CANDIDATE (\d+)/)?.[1] ?? 0);
    const finalDecision = decisions.get(candidateImage) ?? 'match';
    if (finalDecision === 'missing') return { choices: [{ message: { content: JSON.stringify({ reviews: [] }) } }] };
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: index, finalDecision,
      verdict: finalDecision === 'match' ? 'match' : finalDecision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: finalDecision === 'no_match' ? 'The actual offered product is a T-shirt, not the target trading card.' : 'Controlled pixels independently confirm the offered identity; original source holds remain separate.',
      visualDifferences: [], visualEvidence: { identityMatches: finalDecision === 'match', artworkMatches: finalDecision === 'match',
        slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true,
        rawOrLooseVisible: false, dateMatches: true, varietyMatches: true, boxIdentityAssessment: 'same_product', ...defaultEvidence, ...evidenceOverrides.get(candidateImage) } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

describe('bounded comparison and mandatory admission at actual source route boundaries', () => {
  it('bounds Active reviews, retains all 35 display rows, and never admits the capped-out USD20 T-shirt', async () => {
    active = Array.from({ length: 35 }, (_, index) => activeRow(index));
    active[33] = activeRow(33, { title: TARGET.title.replace('PSA', 'BGS'), itemDetails: { ...DETAILS, gradingCompany: 'BGS' }, itemSpecifics: { ...DETAILS, gradingCompany: 'BGS' } });
    active[34] = activeRow(34, { title: 'Ken Griffey Jr. 1989 Upper Deck #1 T-shirt XL', price: { value: '20', currency: 'USD' } });
    decisions.set(active[34].image.imageUrl, 'no_match');
    const original = wire(active);
    const packet: any = wire(await CALLER().getEbayData({ ...TARGET, imageUrl: TARGET_IMAGE, includeVisualReview: true }));
    expect(packet.error).toBeNull(); expect(active).toEqual(original);
    expect(new Set(seenImages).size).toBeGreaterThan(0);
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(10);
    expect(packet.visualReviewListings).toHaveLength(35); expect(buildEbayVisualReviewListings(packet)).toHaveLength(30);
    expect(packet.sourcePopulation.execution).toMatchObject({ inputOccurrenceCount: 35,
      dispatchedCandidateCount: offline.model.mock.calls.length, responseReviewedCandidateCount: offline.model.mock.calls.length });
    const held = packet.visualReviewListings.find((row: Row) => row.itemUrl === active[33].itemWebUrl);
    expect(held.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: true });
    expect(held.evidenceReasons.join(' ')).toMatch(/company|grader/i);
    const shirt = packet.visualReviewListings.find((row: Row) => row.price === 20);
    expect(shirt.visualExecution.attempts).toEqual([]);
    expect(candidateVisualFinalDecision(shirt)).not.toBe('match');
    expect(currentMarketContextAdmission({ ...shirt, sourceId: 'ebay_active' }).eligible).toBe(false);
    const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }]);
    expect(intake.submitted).toEqual([]); expect(intake.sources[0].rows).toHaveLength(35);
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
      children: createElement(TestAiCandidateMasterList, { listings: [shirt], sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE }) }));
    expect(html).toContain('T-shirt'); expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  }, 90_000);

  it('still rejects the actual offered T-shirt when selected for a controlled No Match review', async () => {
    active = [activeRow(1, { title: 'Ken Griffey Jr. 1989 Upper Deck #1 T-shirt XL', price: { value: '20', currency: 'USD' } })];
    decisions.set(active[0].image.imageUrl, 'no_match');
    const packet: any = wire(await CALLER().getEbayData({ ...TARGET, imageUrl: TARGET_IMAGE, includeVisualReview: true }));
    const shirt = packet.visualReviewListings[0];
    expect(offline.model).toHaveBeenCalled();
    assertReviewedHeld(shirt, 'no_match');
    expect(shirt.visualReviewRationale).toContain('T-shirt');
    expect(packet.visualMatchMetrics).toBeNull();
  });

  it('rejects more than 30 images through the standalone POST mutation before any provider call', async () => {
    const listings = Array.from({ length: 31 }, (_, index) => ({ ...activeRow(index), price: 125, imageUrl: `https://example.test/mandatory/subset-${index}.jpg` }));
    await expect(CALLER().reviewEbayVisualData({ targetImageUrl: TARGET_IMAGE,
      targetMetadata: `title=${TARGET.title}; category=sports_cards; itemType=single_card; grade=10; certificationCompany=PSA; itemDetails=${TARGET.itemDetails}`, listings })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled();
  }, 90_000);

  it('preserves Sold-Comps grading and quantity holds without visual calls, with one audit occurrence per sale', async () => {
    sold = [soldRow(1, { title: TARGET.title.replace('PSA', 'BGS'), itemDetails: { ...DETAILS, gradingCompany: 'BGS' } }),
      soldRow(2, { title: `${TARGET.title} Lot of 2`, lotQuantity: 2, imageUrl: 'https://example.test/mandatory/lot.jpg' })];
    const packet: any = wire(await CALLER().getSoldCompsData({ ...TARGET, imageUrl: TARGET_IMAGE,
      approvalTarget: TARGET, approvalTargetImageReference: TARGET_IMAGE }));
    expect(packet.error).toBeNull(); expect(offline.model).not.toHaveBeenCalled();
    expect(packet.audit.ledger).toHaveLength(2); packet.audit.ledger.forEach((row: Row) => assertUnreviewedHeld(row));
    expect(packet.metrics).toBeNull(); expect(packet.audit.valuationEligible).toBe(0);
    expect(packet.sourcePopulation.execution.dispatchedCandidateCount).toBe(0);
  });

  it('does not let high metadata score admit an unfinished candidate comparison', async () => {
    active = [activeRow(1)]; decisions.set(active[0].image.imageUrl, 'missing');
    const packet: any = await CALLER().getEbayData({ ...TARGET, imageUrl: TARGET_IMAGE, includeVisualReview: true });
    const row = packet.visualReviewListings[0];
    expect(row.metadataMatchScore).toBeGreaterThan(70); expect(offline.model).toHaveBeenCalled();
    expect(row.visualExecution.attempts.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(row)).not.toBe('match');
    expect(currentMarketContextAdmission({ ...row, sourceId: 'ebay_active' }).eligible).toBe(false);
    expect(packet.visualMatchMetrics).toBeNull();
  });

  it('reviews a captured Mercari status-held candidate and preserves its source hold without stale duplicate rows', async () => {
    mercari = [{ itemId: 'm17619890001', title: TARGET.title, price: '125', currency: 'USD', status: 'active',
      marketplace: 'mercari', url: 'https://www.mercari.com/us/item/m17619890001/', imageUrl: IMAGE, itemDetails: { ...DETAILS } }];
    const packet: any = wire(await CALLER().getMercariSoldCompsData({ ...TARGET, imageUrl: TARGET_IMAGE,
      approvalTarget: TARGET, approvalTargetImageReference: TARGET_IMAGE }));
    expect(packet.error).toBeNull(); expect(offline.model).toHaveBeenCalledTimes(1); expect(packet.audit.ledger).toHaveLength(1);
    assertReviewedHeld(packet.audit.ledger[0]); expect(packet.audit.ledger[0].valuationEligible).toBe(false);
    expect(packet.audit.ledger[0].identityApproval).toBeUndefined();
  });

  it('reviews Mercari Video Game status and assessment-held rows through the separate game route branch', async () => {
    const target = { title: 'The Legend of Zelda NES WATA 7.5', category: 'video_games', itemType: 'game', grade: '7.5', certificationCompany: 'WATA',
      itemDetails: JSON.stringify({ gameTitle: 'The Legend of Zelda', platform: 'NES', isGraded: 'Yes', grade: '7.5', gradingCompany: 'WATA' }) };
    mercari = [{ itemId: 'm-game-held', title: 'The Legend of Zelda NES WATA 7.5', price: '125', currency: 'USD', status: 'active',
      marketplace: 'mercari', url: 'https://www.mercari.com/us/item/m-game-held/', imageUrl: IMAGE }];
    const packet: any = wire(await CALLER().getMercariSoldCompsData({ ...target, imageUrl: TARGET_IMAGE,
      approvalTarget: target, approvalTargetImageReference: TARGET_IMAGE }));
    expect(packet.error).toBeNull(); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(packet.audit.ledger).toHaveLength(1); assertReviewedHeld(packet.audit.ledger[0]);
    expect(packet.audit.ledger[0].identityApproval).toBeUndefined();
  });

  it('reviews a Goldin explicit graded/raw conflict and preserves the independent restriction after model Match', async () => {
    goldin = [{ lot_id: 'mandatory-goldin', meta_slug: 'mandatory-goldin', title: TARGET.title,
      final_price: 125, current_price: 125, buyer_premium: '20', end_timestamp: new Date().toISOString(), status: 'Completed_Sold',
      grade: '10', grading_company: 'PSA', image_url: IMAGE, primary_image_name: 'mandatory.jpg' }];
    // Pixels can independently show the same raw card despite contrary original provider grading.
    // A contradictory visual response must remain Inconclusive, not be forced to Match.
    defaultEvidence = { slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false, rawOrLooseVisible: true };
    const rawTarget = { ...TARGET, title: TARGET.title.replace(' PSA 10', ''), grade: undefined, certificationCompany: undefined,
      itemDetails: JSON.stringify({ ...DETAILS, isGraded: 'No', grade: undefined, gradingCompany: undefined }) };
    const packet: any = wire(await CALLER().getSpecialistMarketplaceData({ ...rawTarget, sourceId: 'goldin', imageUrl: TARGET_IMAGE }));
    expect(packet.status).toBe('success'); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(packet.visualReviewListings).toHaveLength(1); assertReviewedHeld(packet.visualReviewListings[0]);
    expect(packet.sales).toHaveLength(0);
  });

  it('does not route an image-bearing Goldin row through metadata-only valuation when the target image is missing', async () => {
    goldin = [{ lot_id: 'mandatory-goldin', meta_slug: 'mandatory-goldin', title: TARGET.title,
      final_price: 125, current_price: 125, buyer_premium: '20', end_timestamp: new Date().toISOString(), status: 'Completed_Sold',
      grade: '10', grading_company: 'PSA', image_url: IMAGE, primary_image_name: 'mandatory.jpg' }];
    const packet: any = wire(await CALLER().getSpecialistMarketplaceData({ ...TARGET, sourceId: 'goldin' }));
    expect(packet.status).toBe('success'); expect(offline.model).not.toHaveBeenCalled(); expect(packet.sales).toHaveLength(0);
    expect(packet.visualReviewListings).toHaveLength(1);
    expect(packet.visualReviewListings[0].visualRequirement).toBe('required');
    expect(packet.visualReviewListings[0].visualExecution.attempts).toEqual([]);
    expect(packet.visualReviewListings[0].visualExecution.reasonCode).toBe('target_image_unavailable');
    expect(candidateVisualFinalDecision(packet.visualReviewListings[0])).not.toBe('match');
  });

  it('reviews the selected Cardsight grade while retaining off-grade rows without model calls or admission', async () => {
    marketplace = { graded: [{ company_name: 'PSA', grades: [
      { grade_value: '10', grade_id: 'exact', records: [{ title: TARGET.title, url: 'https://www.ebay.com/itm/17619890001', price: 125, image_url: IMAGE, listing_type: 'fixed' }] },
      { grade_value: '9', grade_id: 'secondary', records: [{ title: TARGET.title.replace('10', '9'), url: 'https://www.ebay.com/itm/17619890002', price: 90, image_url: 'https://example.test/mandatory/secondary.jpg', listing_type: 'fixed' }] },
    ] }] };
    const packet: any = wire(await CALLER().getCardsightAiData({ ...TARGET, imageUrl: TARGET_IMAGE }));
    expect(packet.status).toBe('success'); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(packet.activeListings).toHaveLength(1); expect(packet.broaderActiveListings).toHaveLength(1);
    assertUnreviewedHeld(packet.broaderActiveListings[0]); expect(packet.sales).toHaveLength(0);
  });

  it('retains captured off-grade pricing without reviewing or admitting it when no selected record exists', async () => {
    extraPricingGrades = [{ grade_value: '9', grade_id: 'pricing-psa9', records: [{
      saleId: 'captured-pricing-psa9', title: TARGET.title.replace('10', '9'),
      url: 'https://www.ebay.com/itm/17619890003', price: 90, currency: 'USD',
      date: new Date().toISOString(), image_url: 'https://example.test/mandatory/pricing-psa9.jpg', listing_type: 'auction',
    }] }];
    const packet: any = wire(await CALLER().getCardsightAiData({ ...TARGET, imageUrl: TARGET_IMAGE }));
    expect(packet.status).toBe('success');
    expect(offline.model).not.toHaveBeenCalled();
    expect(seenImages).not.toContain('https://example.test/mandatory/pricing-psa9.jpg');
    expect(packet.sales).toHaveLength(0);
    expect(packet.pricingContext).toHaveLength(1);
    assertUnreviewedHeld(packet.pricingContext[0]);
    expect(packet.pricingContext[0].price).toBe(90);
    expect(packet.pricingContext[0].completed).toBe(true);
    expect(packet.pricingContext[0].evidenceReasons.join(' ')).toContain('outside the selected');
  });

  it('does not conflate same-title same-price Hakes listings with distinct listing URLs and image observations', async () => {
    catalogHtml = [9830655, 9830656].map((id, index) => `<div class="gtm-visible_item" id="stl-${id}"><a href="https://www.hakes.com/online-auctions/hakes-auctions/star-wars-1-cgc-98-${id}">STAR WARS #1 CGC 9.8</a><img src="/images/hakes-${index}.jpg" />Lot ${index + 1} Sold for $2,400 September 30, 2026</div>`).join('');
    const packet: any = wire(await CALLER().getSpecialistMarketplaceData({ sourceId: 'hakes', title: 'Star Wars #1 1977 CGC 9.8',
      category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC', imageUrl: TARGET_IMAGE,
      itemDetails: JSON.stringify({ comicTitle: 'Star Wars', issueNumber: '1', year: '1977' }) }));
    expect(packet.status).toBe('success'); expect(offline.model).toHaveBeenCalledTimes(2);
    expect(packet.visualReviewListings).toHaveLength(2); expect(new Set(packet.visualReviewListings.map((row: Row) => row.url)).size).toBe(2);
    packet.visualReviewListings.forEach((row: Row) => expect(row.visualExecution.attempts.length).toBeGreaterThan(0));
  });

  it('reviews a captured Hakes title-held photo without promoting the source identity hold after Match', async () => {
    catalogHtml = '<div class="gtm-visible_item" id="stl-9830657"><a href="https://www.hakes.com/online-auctions/hakes-auctions/star-trek-1-cgc-98-9830657">STAR TREK #1 CGC 9.8</a><img src="/images/title-held.jpg" />Lot 3 Sold for $2,400 September 30, 2026</div>';
    const packet: any = wire(await CALLER().getSpecialistMarketplaceData({ sourceId: 'hakes', title: 'Star Wars #1 1977 CGC 9.8',
      category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC', imageUrl: TARGET_IMAGE,
      itemDetails: JSON.stringify({ comicTitle: 'Star Wars', issueNumber: '1', year: '1977' }) }));
    expect(packet.status).toBe('success');
    expect(seenImages).toContain('https://www.hakes.com/images/title-held.jpg');
    expect(packet.sales).toHaveLength(0);
    const row = packet.visualReviewListings[0];
    assertReviewedHeld(row);
    expect(row.valuationEligible).toBe(false);
    expect(row.marketUseHoldReasons.length).toBeGreaterThan(0);
  });
});

describe('bounded eBay transport and fallback queue', () => {
  it('uses a later captured photo when the first projection of the same occurrence has no image', () => {
    const binding = { occurrenceKey: 'recovered-parent-occurrence' };
    const rows = buildEbayVisualReviewListings({
      visualReviewListings: [{ id: 'same', title: TARGET.title, imageUrl: null, metadataRanking: binding }],
      listings: [{ id: 'same', title: TARGET.title, imageUrl: IMAGE, imageUrls: [IMAGE, `${IMAGE}?back`], metadataRanking: binding }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].imageUrl).toBe(IMAGE);
    expect(rows[0].imageUrls).toEqual([IMAGE, `${IMAGE}?back`]);
    expect(rows[0].metadataRanking).toEqual(binding);
  });

  it('unions complementary projections by actual occurrence before applying the restored 30-row review cap', () => {
    const rows = Array.from({ length: 42 }, (_, index) => ({ id: String(index), title: TARGET.title, imageUrl: IMAGE,
      metadataRanking: { occurrenceKey: `occ:${index}` } }));
    const repeated = { id: 'same-provider-id', imageUrl: IMAGE, title: TARGET.title };
    const result = buildEbayVisualReviewListings({ visualReviewListings: rows.slice(0, 2), listings: rows.slice(1, 20),
      visualFilter: { contextListings: [...rows.slice(19), repeated, { ...repeated }] } });
    expect(result).toHaveLength(30);
    expect(result.map(row => row.metadataRanking.occurrenceKey)).toEqual(rows.slice(0, 30).map(row => row.metadataRanking.occurrenceKey));
  });

  it('retains a known parent source hold while replacing its unreviewed receipt with completed actual visual evidence', () => {
    const parent = { metadataRanking: { occurrenceKey: 'held-parent' }, metadataMatchScore: 90,
      preVisionExclusionReasons: ['Original independent source restriction'], evidenceDisposition: 'pre_vision_excluded',
      visualExecution: { state: 'not_dispatched', hardExclusion: true, attempts: [] } };
    const reviewed = { metadataOriginOccurrenceKey: 'held-parent', visualReviewFinalDecision: 'match', visualReviewStatus: 'match',
      evidenceDisposition: 'valuation_eligible', visualExecution: { state: 'completed', hardExclusion: false,
        identity: { origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 }, attempts: [{ ordinal: 1, outcome: 'usable_review' }] } };
    const merged = preserveParentDisplayRanking(parent, reviewed);
    expect(merged.visualExecution).toMatchObject({ state: 'completed', hardExclusion: true, identity: { finalDecision: 'match' } });
    expect(candidateVisualFinalDecision(merged)).toBe('match'); expect(merged.evidenceDisposition).toBe('pre_vision_excluded');
    expect(merged.visualExecution.attempts).toEqual(reviewed.visualExecution.attempts);
  });

  it('legacy queue enforces the prior batch, target-match and aggregate deadline stops', () => {
    const page = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
    const queue = page.slice(page.indexOf('const reviewBatchInputs ='), page.indexOf('// Newer eBay requests'));
    expect(queue).toContain('VISUAL_REVIEW_CLIENT_MAX_BATCHES');
    expect(queue).toContain('deadlineAt'); expect(queue).toContain('VISUAL_REVIEW_CLIENT_TARGET_MATCHES');
    expect(queue).toContain('visualReviewMutateAsyncRef.current('); expect(queue).toContain('break;');
  });
});
