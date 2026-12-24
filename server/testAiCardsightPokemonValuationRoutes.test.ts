import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// Exercise real Cardsight HTTP adapter, protected route, reviewer, signer,
// JSON transport, Cardsight intake, normalizer, final audit and candidate UI.
// Only external HTTP/model responses, signing configuration and forbidden DB
// access are replaced. No provider adapter or internal decision is mocked.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Cardsight Pokémon valuation fixtures forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'cardsight-pokemon-offline-signing-key', appId: 'cardsight-pokemon-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { verifyCanonicalObservation, getVerifiedIdentityApproval, getVerifiedCurrentMarketContextApproval } from './testAiCanonicalObservation';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { buildApprovalTargetInput } from '../shared/testAiSoldCompsTransport';
import { reconcileCandidateFinalUse, stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { TestAiEvidenceReview, summarizeCurrentMarketPrices, summarizeHistoricMarketContext,
  summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';

type Row = Record<string, any>;
// After the captured USD 3,320 record's original observation timestamp. Move
// the fixture clock, never its source date or the real future-date safeguard.
const NOW = new Date('2026-12-24T03:00:00Z');
const KEY = 'cardsight-pokemon-offline-signing-key';
const CARD_ID = '9e5763df-b747-4f93-9d2b-111111111110';
const GRADE_ID = '2b69914e-cc6b-48b7-b784-777777777777';
const TARGET_IMAGE = 'https://example.test/cardsight-pokemon/target.jpg';
const IMAGE = 'https://example.test/cardsight-pokemon/sale.jpg';
const TITLE = '2011 Pokemon Call of Legends Rayquaza Holo #SL10 BGS 7 English';
const DETAILS = { cardName: 'Rayquaza', cardNumber: 'SL10', cardType: 'Regular', setName: 'Call of Legends',
  editionEra: 'Other', customEditionEra: 'Call of Legends', finish: 'Holo', language: 'English', year: '2011', isGraded: 'Yes' };
const TARGET = { title: TITLE, category: 'pokemon', itemType: 'single_card', grade: '7.00',
  certificationCompany: 'BGS', itemDetails: JSON.stringify(DETAILS) };
const CARD = { id: CARD_ID, name: 'Rayquaza', number: 'SL10', setName: 'Call of Legends',
  releaseName: 'Call of Legends', releaseYear: '2011' };
// Exact owner target aliases and original values; all provider IDs/photos below
// are synthetic. Do not "repair" this inventory to match provider metadata.
const MAGIKARP_DETAILS = { cardName: 'Magikarp & Wailord', cardNumber: 161, cardType: 'GX', certificationCompany: 'PSA',
  editionEra: 'Sun & Moon', finish: 'Full Art', finishVariant: 'GX', isGraded: 'yes', language: 'English', quantity: 1,
  rarity: 'Common', setName: 'Sun & Moon', shippingAvailable: 'yes', specialAttributes: 'None', year: 2019 };
const MAGIKARP_TARGET = { title: '2019 Pokemon Magikarp & Wailord', category: 'pokemon', itemType: 'single_card',
  grade: '10', condition: 'mint', certificationCompany: 'PSA', itemDetails: JSON.stringify(MAGIKARP_DETAILS) };
const MAGIKARP_SALE_TITLE = '2019 Pokemon Sun & Moon Team Up #161 Full Art / Magikarp & Wailord GX PSA 10';
const MAGIKARP_CARD = { id: CARD_ID, name: 'Magikarp & Wailord-GX', number: '161', releaseName: 'Team Up',
  setName: 'Checklist', releaseYear: '2019', attributes: ['pokemon-gx'], fields: [
    { key: 'SERIES', value: 'Sun & Moon' }, { key: 'RELEASE_CODE', value: 'TEU' }, { key: 'LANGUAGE', value: 'en' },
    { key: 'PRINTED_TOTAL', value: '181' }, { key: 'ARTIST', value: 'OOYAMA' },
  ] };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let pricing: Row, marketplace: Row, catalog: Row[], detail: Row;
let catalogMetadata: Row | undefined;
let decision: 'match' | 'no_match' | 'inconclusive';
let rawTarget: boolean;
let requests: URL[];
const sale = (patch: Row = {}): Row => ({ id: 'cardsight-rayquaza-sale', saleId: '176000000154', title: TITLE,
  price: 1500, currency: 'USD', date: '2026-11-16', source: 'ebay', listing_type: 'auction',
  url: 'https://www.ebay.com/itm/176000000154', image_url: IMAGE,
  cardName: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends', year: '2011',
  language: 'English', finish: 'Holo', ...patch });
const group = (records: Row[], company = 'BGS', grade = '7', gradeId = GRADE_ID): Row => ({ company_name: company,
  grades: [{ grade_value: grade, grade_id: gradeId, records }] });
const member = () => pricing.graded[0].grades[0].records[0] as Row;
function magikarpFixture() {
  catalog = [wire(MAGIKARP_CARD)]; catalogMetadata = { total_count: 1, skip: 0, take: 5 };
  detail = { ...wire(MAGIKARP_CARD), parallels: [{ id: '7f1b4dce-cc6e-4707-a7c3-222222222222', name: 'Reverse Holo' }] };
  pricing = { graded: [group([sale({ id: 'cardsight-magikarp-wailord-sale', title: MAGIKARP_SALE_TITLE,
    price: 3499.99, date: '2026-12-09', cardName: 'Magikarp & Wailord-GX', cardNumber: '161',
    cardType: 'GX', setName: 'Team Up', year: '2019', finish: 'Full Art', language: 'English' })], 'PSA', '10')], raw: { records: [] } };
  marketplace = { graded: [group([], 'PSA', '10')], raw: { records: [] } };
}

// Captured scalar facts, not live-photo classification evidence. Keep the exact
// screenshot titles, amounts, dates, marketplaces and listing URLs; only photos
// and internal IDs are controlled offline fixtures. Never repair the target.
const SCREENSHOT_ASKS = [
  { title: '2019 Pokemon Sun & Moon Team Up Full Art Magikarp & Wailord GX #161 PSA 10 GEM MINT',
    price: 3320, date: '2026-12-23T19:42:56.605073Z', source: 'fanatics', url: 'https://showme.cards/VYkRZ32i' },
  { title: '2019 POKEMON SUN & MOON TEAM UP #161 FULL ART/MAGIKARP & WAILORD GX PSA 10',
    price: 5750, date: '2026-12-13T11:20:11.221016Z', source: 'ebay', url: 'https://showme.cards/uy4MkJsC' },
] as const;
function screenshotAskFixture(indices: number[] = [0, 1]) {
  magikarpFixture();
  const base = wire(member());
  pricing.graded = [group(indices.map(index => ({ ...wire(base), ...SCREENSHOT_ASKS[index],
    id: `offline-screenshot-ask-${index}`, saleId: null, currency: 'USD', listing_type: 'fixed', image_url: IMAGE })), 'PSA', '10')];
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; requests = []; decision = 'match'; rawTarget = false;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('CARDSIGHT_API_KEY', 'cardsight-pokemon-offline-key'); vi.stubEnv('DATABASE_URL', '');
  catalog = [wire(CARD)]; catalogMetadata = undefined;
  // A base Holo Rare catalog card is not its separately declared Reverse Holo parallel.
  detail = { ...wire(CARD), attributes: ['pokemon-holo-rare'],
    parallels: [{ id: '7f1b4dce-cc6e-4707-a7c3-222222222222', name: 'Reverse Holo' }] };
  pricing = { graded: [group([sale()])], raw: { records: [] } };
  // The real adapter must discover this UUID from marketplace, not invent it.
  marketplace = { graded: [group([])], raw: { records: [] } };
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.cardsight.ai' && (!init?.method || init.method === 'GET')
      && new Headers(init?.headers).get('X-API-Key') === 'cardsight-pokemon-offline-key') {
      requests.push(url);
      if (url.pathname === '/v1/catalog/cards') return Response.json({ total_count: catalog.length, skip: 0, take: 5, ...catalogMetadata, cards: wire(catalog) });
      if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json(wire(detail));
      if (url.pathname === `/v1/marketplace/${CARD_ID}`) return Response.json(wire(marketplace));
      if (url.pathname === `/v1/pricing/${CARD_ID}`) return Response.json(wire(pricing));
      if (url.pathname === `/v1/pricing/${CARD_ID}/timeseries`) return Response.json({ series: [] });
      if (url.pathname === `/v1/population/card/${CARD_ID}`) return Response.json({ total_population: 4 });
    }
    // Exercise failed real bounded listing recovery without any actual network.
    if ((!init?.method || init.method === 'GET') && (url.href === 'https://www.ebay.com/itm/176000000154'
      || (url.origin === 'https://r.jina.ai' && url.pathname.includes('176000000154')))) {
      return new Response('Fixture has no specimen photo', { status: 404 });
    }
    offline.denied.push(`Unexpected HTTP ${url.origin}${url.pathname}`);
    throw new Error('Unconfigured external HTTP is forbidden');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url');
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const indexes = [...new Set([...text.matchAll(/CANDIDATE (\d+)/g)].map(match => Number(match[1])))];
    if (!indexes.length || images.length !== indexes.length + 1 || images[0].image_url.url !== TARGET_IMAGE
      || images.slice(1).some((image: Row) => image.image_url.url !== IMAGE)) {
      offline.denied.push('Unexpected model image binding'); throw new Error('Unconfigured external model request');
    }
    const match = decision === 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: indexes.map(candidateIndex => ({ candidateIndex, finalDecision: decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: 'Synthetic offline response, not live photo proof: ' + (match ? 'same card, printing and required grading' : 'identity not confirmed'),
      visualDifferences: [], visualEvidence: { identityMatches: match, artworkMatches: match, dateMatches: match, varietyMatches: match,
        slabVisible: !rawTarget, gradingLabelVisible: !rawTarget, graderVisible: !rawTarget, numericGradeVisible: !rawTarget,
        gradeMatches: match, rawOrLooseVisible: rawTarget } })) }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(options: { target?: Row; targetImage?: boolean; displayProtocolVersion?: string } = {}) {
  const target = options.target ?? TARGET, hasImage = options.targetImage !== false;
  const originals = wire({ target, pricing, marketplace, catalog, detail });
  const originalCatalogEnvelope = wire({ total_count: catalog.length, skip: 0, take: 5, ...catalogMetadata, cards: catalog });
  const packet: Row = wire(await caller().getCardsightAiData({ ...target, ...(hasImage ? { imageUrl: TARGET_IMAGE } : {}),
    ...(options.displayProtocolVersion ? { displayProtocolVersion: options.displayProtocolVersion } : {}) } as any));
  const intake = buildItemAuditSubmission([{ id: 'cardsight_ai', label: 'Cardsight.ai', kind: 'market_completed', packet }], 'cardsight-pokemon-run');
  const auditTarget = { ...buildApprovalTargetInput(target as any), ...(hasImage ? { approvalTargetImageReference: TARGET_IMAGE } : {}) };
  const boundaryCalls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaryCalls);
  const profile = audit.snapshot.profile;
  const outcome = {
    side: 'item_a', requestRunId: 'cardsight-pokemon-run', submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: profile.comparables } as const;
  const reconciled = reconcileCandidateFinalUse(intake.sources[0].rows, outcome, { side: 'item_a', sourceId: 'cardsight_ai' });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: intake.sources[0].rows,
    sourceLabel: 'Cardsight.ai', targetImageUrl: hasImage ? TARGET_IMAGE : undefined }) }));
  const evidenceHtml = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiEvidenceReview, { item: { ...target, primaryPhotoUrl: hasImage ? TARGET_IMAGE : undefined } as any,
      side: 'left', summary: normalizeTestAiEvidence(target as any, []), sources: [{ ...intake.sources[0], packet }] }) }));
  const sourceHtml = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    children: createElement(TestAiCandidateMasterList, { listings: intake.sources[0].rows,
      sourceLabel: 'Cardsight.ai', targetImageUrl: hasImage ? TARGET_IMAGE : undefined }) }));
  expect({ target, pricing, marketplace, catalog, detail }).toEqual(originals);
  if (packet.raw.catalog !== null) expect(packet.raw.catalog).toEqual(originalCatalogEnvelope);
  if (packet.raw.pricing !== null) expect(packet.raw.pricing).toEqual(originals.pricing);
  if (packet.raw.marketplace !== null) expect(packet.raw.marketplace).toEqual(originals.marketplace);
  if (packet.raw.detail !== null) expect(packet.raw.detail).toEqual(originals.detail);
  return { packet, intake, profile, normalized, html, evidenceHtml, reconciled, sourceHtml, auditTarget };
}
type Result = Awaited<ReturnType<typeof route>>;
async function auditAgain(result: Result, submitted: Row[], auditTarget: Result['auditTarget'] = result.auditTarget): Promise<Result> {
  const boundaries = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const sales = wire(submitted);
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales }) as any);
  const profile = audit.snapshot.profile;
  const normalized = normalizeAnalysisMarketSales(wire(sales), NOW, { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaries);
  const sources = [{ ...result.intake.sources[0], rows: sales }];
  const outcome = { side: 'item_a', requestRunId: 'cardsight-pokemon-run', submitted: sales,
    analysisRunId: audit.analysisRunId, finalRows: profile.comparables } as const;
  const reconciled = reconcileCandidateFinalUse(sales, outcome, { side: 'item_a', sourceId: 'cardsight_ai' });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: sales, sourceLabel: 'Cardsight.ai', targetImageUrl: TARGET_IMAGE }) }));
  const evidenceHtml = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiEvidenceReview, { item: { ...auditTarget, primaryPhotoUrl: TARGET_IMAGE } as any,
      side: 'left', summary: normalizeTestAiEvidence(auditTarget as any, []), sources: [{ ...sources[0], packet: { sales } }] }) }));
  return { ...result, intake: { ...result.intake, submitted: sales, sources }, auditTarget, profile, normalized, reconciled, html, evidenceHtml };
}
function renderedStat(html: string, label: string) {
  return html.match(new RegExp(`<p[^>]*>([^<]+)</p><p[^>]*>${label}</p>`))?.[1];
}
function destination(result: Result, code: string, label: string) {
  expect(result.profile.comparables).toHaveLength(1);
  expect(result.profile.comparables[0].valuationUse?.use.code).toBe(code);
  expect(result.html).toContain(label);
}
function noSaleAuthority(profile: Row) {
  expect(profile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0, recentSaleCount: 0,
    comparableCount: 0, currentWindowSaleCount: 0, valuationEligibleSaleCount: 0 });
  expect(profile.saleMedianValue).toBeNull();
  for (const row of profile.comparables) {
    expect(row.valuationUse?.use).toMatchObject({ primaryMarketSales: false,
      postPolicySaleDiagnostics: false, currentSaleMedianDiagnostics: false });
    expect(row.valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
  }
}
function confirmedContext(result: Result, prices: number[]) {
  noSaleAuthority(result.profile);
  expect(result.profile.comparables.map(row => row.valuationUse?.use.code)).toEqual(prices.map(() => 'CURRENT_MARKET_CONTEXT'));
  for (const [index, row] of result.normalized.entries()) {
    expect(row.price).toBe(prices[index]);
    expect(row.analysisIntake?.sourceAdmission).toMatchObject({ verification: 'verified', currentMarketContextEligible: true });
    expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(row, result.auditTarget as any)).toMatchObject({ purpose: 'current_market_context' });
    // JSON alone never carries the private verified-object brand.
    expect(getVerifiedCurrentMarketContextApproval(wire(row), result.auditTarget as any)).toBeNull();
    expect(result.intake.submitted[index].identityApproval).toMatchObject({ status: 'approved', purpose: 'current_market_context' });
    expect(verifyCanonicalObservation(result.intake.submitted[index], { now: NOW, signingKey: KEY }).verified).toBe(true);
  }
  expect(result.reconciled).toHaveLength(prices.length);
  for (const [index, row] of result.reconciled.entries()) {
    expect(row.candidatePricingLink).toBe('resolved');
    expect(row.valuationUse?.sourceAdmission.currentMarketContextEligible).toBe(true);
    expect(row.valuationUse?.identityAdmission).toMatchObject({ serverCurrentMarketContextApprovalVerified: true,
      serverFinalApprovalVerified: false, basis: 'server_current_market_visual' });
    expect(row.valuationUse?.use).toMatchObject({ code: 'CURRENT_MARKET_CONTEXT', currentMarketContext: true,
      currentMarketContextPrice: prices[index], currentMarketContextCurrency: 'USD' });
    expect(currentMarketContextAdmission(row)).toMatchObject({ eligible: true, basis: 'visual_match' });
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row).toMatchObject({ completed: false, saleStatus: 'active', evidenceDisposition: 'context_only' });
  }
  expect(summarizeCurrentMarketPrices(result.reconciled)).toEqual({ count: prices.length,
    low: Math.min(...prices), high: Math.max(...prices), average: prices.reduce((sum, price) => sum + price, 0) / prices.length });
  expect(summarizeUsedValuationPrices(result.reconciled).count).toBe(0);
  expect(summarizeHistoricMarketContext(result.reconciled).count).toBe(0);
  expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(result.html).not.toContain('USED IN VALUATION');
  expect(result.html).not.toContain('held for verification / review');
  expect(result.evidenceHtml).toContain(`Based on ${prices.length} active listing`);
  expect(result.evidenceHtml).not.toMatch(/<script\b|provenanceToken|identityApproval|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i);
}
function contextHeld(result: Result) {
  noSaleAuthority(result.profile);
  for (const row of result.normalized) {
    expect(row.analysisIntake?.sourceAdmission?.currentMarketContextEligible).not.toBe(true);
    expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(row, result.auditTarget as any)).toBeNull();
  }
  for (const row of result.reconciled) {
    expect(row.valuationUse?.use.code).not.toBe('CURRENT_MARKET_CONTEXT');
    expect(row.valuationUse?.use.currentMarketContext).not.toBe(true);
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  }
  expect(summarizeCurrentMarketPrices(result.reconciled).count).toBe(0);
  expect(summarizeUsedValuationPrices(result.reconciled).count).toBe(0);
  expect(summarizeHistoricMarketContext(result.reconciled).count).toBe(0);
  expect(result.html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(result.html).not.toContain('USED IN VALUATION');
}
function held(result: Result, code = 'FINAL_HARD_EXCLUDED') {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  destination(result, code, code === 'REVIEW_REQUIRED' ? 'held for verification / review' : 'Final hard exclusion');
  for (const row of result.normalized) expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
}
function acquisitionHeld(result: Result) {
  expect(result.packet.status).toBe('review_required'); expect(result.packet.sales).toEqual([]);
  expect(result.packet.raw.pricing).toBeNull(); expect(result.packet.raw.marketplace).toBeNull();
  expect(requests.some(url => /\/(?:pricing|marketplace|population)\//.test(url.pathname))).toBe(false);
  expect(offline.model).not.toHaveBeenCalled(); expect(result.intake.submitted).toEqual([]);
  expect(result.profile.comparables).toEqual([]); expect(result.profile.primaryValue).toBeNull();
  expect(result.profile.authoritativeSaleCount).toBe(0); expect(result.html).not.toContain('USED IN VALUATION');
}

describe('Cardsight Pokémon actual adapter → protected route → signed JSON → Cardsight intake → final audit → React', () => {
  it('values the immutable captured Magikarp & Wailord target through exact catalog artwork, PSA 10 and real signed final audit', async () => {
    magikarpFixture(); const result = await route({ target: MAGIKARP_TARGET, displayProtocolVersion: 'cardsight-pokemon-identity-v4' });
    expect(Object.fromEntries(requests[0].searchParams)).toEqual({ take: '5', year: '2019', name: 'Magikarp & Wailord', number: '161' });
    expect(result.packet.status).toBe('success'); expect(result.packet.selected.card.id).toBe(CARD_ID);
    expect(result.packet.parallel).toMatchObject({ id: null, status: 'base' });
    const pricingRequest = requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)!;
    expect(Object.fromEntries(pricingRequest.searchParams)).toEqual({ period: '90d', listing_type: 'both', limit: '500', parallel_id: 'null', grade_id: GRADE_ID });
    expect(requests.some(url => url.pathname === `/v1/marketplace/${CARD_ID}` && url.searchParams.get('grade_id') === GRADE_ID
      && url.searchParams.get('parallel_id') === 'null')).toBe(true);
    expect(result.packet.sales).toHaveLength(1); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.packet.sales[0]).toMatchObject({ title: MAGIKARP_SALE_TITLE, price: 3499.99, currency: 'USD', date: '2026-12-09',
      grade: '10', certificationCompany: 'PSA' });
    expect(candidateVisualFinalDecision(result.packet.sales[0])).toBe('match');
    expect(result.packet.sales[0].identityApproval).toMatchObject({ status: 'approved' });
    expect(verifyCanonicalObservation(result.packet.sales[0], { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.normalized).toHaveLength(1); expect(result.normalized[0].price).toBe(3499.99);
    expect(result.normalized[0].analysisIntake?.sourceAdmission).toMatchObject({ verification: 'verified', normalizationEligible: true });
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    expect(result.profile.primaryValue).toBe(3500); expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.html).not.toContain('signing failed'); destination(result, 'CURRENT_SALES_PRIMARY', 'USED IN VALUATION');
    expect(result.html).not.toMatch(/<script\b|provenanceToken|identityApproval|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i);
    if (process.env.CARDSIGHT_ROUTE_EXPORT_SSR === '1') writeFileSync('/tmp/cardsight-magikarp-diagnosis/rendered-cardsight.html',
      '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" '
      + 'content="default-src \'none\'; img-src \'none\'; style-src \'unsafe-inline\'">'
      + '<title>Offline exact-target Cardsight React rendering</title></head><body>' + result.html + '</body></html>\n');
  });
  it('keeps exact-target fixed pricing as live context rather than a completed-sale valuation', async () => {
    magikarpFixture(); member().listing_type = 'fixed';
    const result = await route({ target: MAGIKARP_TARGET });
    expect(result.packet.status).toBe('success'); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.intake.sources[0].rows).toHaveLength(1);
    expect(result.intake.sources[0].rows[0]).toMatchObject({ price: 3499.99, completed: false, saleStatus: 'active' });
    expect(result.normalized[0]).toMatchObject({ saleStatus: 'active', sourceEndpoint: 'pricing', listingType: 'fixed' });
    confirmedContext(result, [3499.99]);
  });
  it('keeps the exact-target marketplace auction live even with an amount and past record date', async () => {
    magikarpFixture(); const active = wire(member()); active.end_date = '2026-12-30';
    pricing.graded = [group([], 'PSA', '10')]; marketplace.graded = [group([active], 'PSA', '10')];
    const result = await route({ target: MAGIKARP_TARGET });
    expect(result.packet.status).toBe('success'); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.intake.sources[0].rows).toHaveLength(1);
    expect(result.intake.sources[0].rows[0]).toMatchObject({ price: 3499.99, completed: false, saleStatus: 'active' });
    expect(result.normalized[0]).toMatchObject({ saleStatus: 'active', sourceEndpoint: 'marketplace' });
    confirmedContext(result, [3499.99]);
  });
  it.each(SCREENSHOT_ASKS.map((record, index) => [record.price, index] as const))(
    'carries screenshot USD %s fixed ask from immutable Magikarp target through signed JSON and final context', async (price, index) => {
      screenshotAskFixture([index]); const captured = wire(member());
      const result = await route({ target: MAGIKARP_TARGET });
      expect(result.packet.status).toBe('success'); expect(offline.model).toHaveBeenCalledTimes(1);
      expect(result.packet.sales[0]).toMatchObject({ ...SCREENSHOT_ASKS[index], price, listing_type: 'fixed',
        completed: false, saleStatus: 'active', certificationCompany: 'PSA', grade: '10' });
      expect(member()).toEqual(captured);
      expect(result.packet.raw.pricing.graded[0].grades[0].records[0]).toEqual(captured);
      confirmedContext(result, [price]);
      expect(result.html).toContain(SCREENSHOT_ASKS[index].title.replaceAll('&', '&amp;'));
      expect(result.html).toContain(price.toLocaleString('en-US'));
    });
  it.each(['no_match', 'inconclusive'] as const)('holds a live fixed ask after actual deciding %s', async value => {
    magikarpFixture(); member().listing_type = 'fixed'; decision = value;
    const result = await route({ target: MAGIKARP_TARGET });
    expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(result.intake.submitted[0])).toBe(value);
    contextHeld(result);
  });
  it.each(['target', 'candidate'] as const)('holds a live fixed ask without the required %s image', async missing => {
    magikarpFixture(); member().listing_type = 'fixed';
    if (missing === 'candidate') { delete member().image_url; detail.imageUrl = IMAGE; }
    const result = await route({ target: MAGIKARP_TARGET, targetImage: missing !== 'target' });
    expect(result.intake.submitted).toHaveLength(1); expect(offline.model).not.toHaveBeenCalled();
    contextHeld(result);
  });
  it('holds a live ask after failed actual visual execution rather than using its metadata score', async () => {
    magikarpFixture(); member().listing_type = 'fixed'; offline.model.mockRejectedValue(new Error('Controlled visual failure'));
    const result = await route({ target: MAGIKARP_TARGET });
    expect(offline.model.mock.calls.length).toBeGreaterThan(0); contextHeld(result);
  });
  it.each([
    ['grade', { title: MAGIKARP_SALE_TITLE.replace('PSA 10', 'PSA 9'), metadata: { grade: '9' } }],
    ['company', { title: MAGIKARP_SALE_TITLE.replace('PSA 10', 'BGS 10'), metadata: { certificationCompany: 'BGS' } }],
    ['quantity', { title: MAGIKARP_SALE_TITLE + ' Lot of 2 Cards', lotQuantity: 2 }],
    ['number', { title: MAGIKARP_SALE_TITLE.replace('#161', '#160'), cardNumber: '160' }],
  ] as const)('retains a genuine live ask %s conflict without context or sale authority', async (_dimension, patch) => {
    magikarpFixture(); Object.assign(member(), { listing_type: 'fixed' }, patch);
    const result = await route({ target: MAGIKARP_TARGET });
    expect(result.intake.submitted).toHaveLength(1); contextHeld(result);
  });
  it('holds genuine Holo versus Non-Holo live printing opposition independently of a visual Match', async () => {
    // Unlike Full Art versus Reverse Holo (artwork and foil), these are opposed
    // declarations of the same dimension, using the unchanged Holo target.
    Object.assign(member(), { listing_type: 'fixed', title: TITLE.replace(' Holo ', ' Non-Holo '), finish: 'Non-Holo' });
    const result = await route(); expect(result.intake.submitted).toHaveLength(1); contextHeld(result);
  });
  it('holds a captured off-grade live fixed ask instead of substituting it for the PSA 10 target', async () => {
    magikarpFixture(); const ask = { ...wire(member()), listing_type: 'fixed', title: MAGIKARP_SALE_TITLE.replace('PSA 10', 'PSA 9') };
    pricing.graded = [group([ask], 'PSA', '9', 'offline-psa9')];
    const result = await route({ target: MAGIKARP_TARGET });
    expect(result.packet.sales).toEqual([]); expect(result.packet.pricingContext).toHaveLength(1);
    expect(offline.model).not.toHaveBeenCalled(); contextHeld(result);
  });
  it.each([
    ['zero USD', 0, 'USD'], ['negative USD', -1, 'USD'], ['missing USD amount', null, 'USD'],
    ['malformed USD amount', 'not-a-price', 'USD'], ['positive non-USD', 3320, 'CAD'],
  ] as const)('holds a live ask with %s without inventing positive USD authority', async (_case, price, currency) => {
    magikarpFixture(); Object.assign(member(), { listing_type: 'fixed', price, currency });
    const result = await route({ target: MAGIKARP_TARGET });
    expect(result.intake.submitted).toHaveLength(1); contextHeld(result);
  });
  it.each(['grade', 'card number', 'target image'] as const)('rejects live context approval after the browser changes %s', async dimension => {
    magikarpFixture(); member().listing_type = 'fixed'; const result = await route({ target: MAGIKARP_TARGET });
    confirmedContext(result, [3499.99]);
    const target = dimension === 'grade' ? { ...MAGIKARP_TARGET, grade: '9' } : dimension === 'card number'
      ? { ...MAGIKARP_TARGET, itemDetails: JSON.stringify({ ...MAGIKARP_DETAILS, cardNumber: 160 }) } : MAGIKARP_TARGET;
    const changedTarget = { ...buildApprovalTargetInput(target), approvalTargetImageReference:
      dimension === 'target image' ? 'https://example.test/cardsight-pokemon/changed-target.jpg' : TARGET_IMAGE };
    contextHeld(await auditAgain(result, result.intake.submitted, changedTarget));
  });
  it('restores signed original live price/status in final context and asking summaries despite client overlays', async () => {
    screenshotAskFixture([0]); const result = await route({ target: MAGIKARP_TARGET }); confirmedContext(result, [3320]);
    const changed = { ...wire(result.intake.submitted[0]), price: 1, completed: true, saleStatus: 'completed',
      listingType: 'auction', listing_type: 'auction', valuationEligible: true, evidenceDisposition: 'valuation_eligible' };
    const signed = await auditAgain(result, [changed]);
    noSaleAuthority(signed.profile);
    expect(signed.normalized[0]).toMatchObject({ price: 3320, saleStatus: 'active', listingType: 'fixed', evidenceDisposition: 'context_only' });
    expect(signed.profile.comparables[0].valuationUse?.use).toMatchObject({ code: 'CURRENT_MARKET_CONTEXT', currentMarketContext: true,
      currentMarketContextPrice: 3320, currentMarketContextCurrency: 'USD' });
    expect(summarizeCurrentMarketPrices(signed.reconciled)).toEqual({ count: 1, low: 3320, high: 3320, average: 3320 });
    expect(renderedStat(signed.evidenceHtml, 'Low Asking Price')).toBe('$3,320');
    expect(signed.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
  it('rejects unsigned actual live Match and client eligibility/status/price flags as context or completed-sale authority', async () => {
    screenshotAskFixture([0]); const result = await route({ target: MAGIKARP_TARGET }); confirmedContext(result, [3320]);
    const changed = { ...wire(result.intake.submitted[0]), price: 1, completed: true, saleStatus: 'completed',
      listingType: 'auction', listing_type: 'auction', valuationEligible: true, currentMarketContextEligible: true,
      evidenceDisposition: 'valuation_eligible' };
    delete changed.provenanceToken;
    const unsigned = await auditAgain(result, [changed]);
    expect(candidateVisualFinalDecision(unsigned.intake.submitted[0])).toBe('match'); contextHeld(unsigned);
  });
  it('renders both actual analyzer sides with reconciled screenshot asking counts/prices and zero sale or historic use', async () => {
    screenshotAskFixture(); const result = await route({ target: MAGIKARP_TARGET }); confirmedContext(result, [3320, 5750]);
    const run = 'cardsight-live-both-sides';
    const left = stampCandidateDisplayIntake(wire(result.intake.submitted), 'item_a', run);
    const right = stampCandidateDisplayIntake(wire(result.intake.submitted), 'item_b', run);
    const fetchCalls = offline.fetch.mock.calls.length;
    offline.model.mockRejectedValue(new Error('Controlled narrative unavailable; deterministic context remains authoritative'));
    const trade = await caller().analyzeTrade(wire({ leftItem: result.auditTarget, rightItem: result.auditTarget,
      leftHistoricalTrendSales: left, rightHistoricalTrendSales: right, useImageAnalyzer: false, useVisualFieldCompletion: false }) as any);
    expect(offline.fetch.mock.calls.length).toBe(fetchCalls);
    const rendered: string[] = [];
    for (const [side, scopeSide, submitted, profile] of [
      ['left', 'item_a', left, trade.leftMarketProfile], ['right', 'item_b', right, trade.rightMarketProfile],
    ] as const) {
      noSaleAuthority(profile);
      const outcome = { side: scopeSide, requestRunId: run, submitted, finalRows: profile.comparables,
        analysisRunId: profile.comparables[0].valuationUse?.auditRef.analysisRunId ?? null };
      const reconciled = reconcileCandidateFinalUse(submitted, outcome, { side: scopeSide, sourceId: 'cardsight_ai' });
      expect(reconciled).toHaveLength(2);
      expect(reconciled.map(row => row.candidatePricingLink)).toEqual(['resolved', 'resolved']);
      expect(reconciled.every(row => row.valuationUse?.use.code === 'CURRENT_MARKET_CONTEXT'
        && row.valuationUse?.use.currentMarketContext === true && currentMarketContextAdmission(row).eligible)).toBe(true);
      expect(summarizeCurrentMarketPrices(reconciled)).toEqual({ count: 2, low: 3320, high: 5750, average: (3320 + 5750) / 2 });
      expect(summarizeUsedValuationPrices(reconciled).count).toBe(0); expect(summarizeHistoricMarketContext(reconciled).count).toBe(0);
      const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: scopeSide, outcome,
        children: createElement(TestAiEvidenceReview, { item: { ...MAGIKARP_TARGET, primaryPhotoUrl: TARGET_IMAGE }, side,
          summary: normalizeTestAiEvidence(MAGIKARP_TARGET, []), sources: [{ id: 'cardsight_ai', label: 'Cardsight.ai', packet: { sales: submitted } }] }) }));
      expect(html).toContain(`aria-label="${scopeSide === 'item_a' ? 'Item A' : 'Item B'} evidence review"`);
      expect(renderedStat(html, 'Candidates')).toBe('2'); expect(renderedStat(html, 'Current market context')).toBe('2');
      expect(renderedStat(html, 'Used in valuation')).toBe('0'); expect(renderedStat(html, 'Historic market context')).toBe('0');
      expect(renderedStat(html, 'Low Asking Price')).toBe('$3,320'); expect(renderedStat(html, 'High Asking Price')).toBe('$5,750');
      expect(renderedStat(html, 'Average Asking Price')).toBe('$4,535');
      expect(html.match(/MATCH CONFIRMED — CURRENT MARKET CONTEXT/g)).toHaveLength(2);
      expect(html).not.toMatch(/<script\b|provenanceToken|identityApproval|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i);
      rendered.push(html);
    }
    if (process.env.CARDSIGHT_LIVE_CONTEXT_EXPORT_SSR === '1') {
      mkdirSync('/tmp/cardsight-live-context', { recursive: true });
      writeFileSync('/tmp/cardsight-live-context/rendered-context.html', '<!doctype html><html><head><meta charset="utf-8">'
        + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'none\'; style-src \'unsafe-inline\'">'
        + '<title>Controlled offline Cardsight final current-market context — both sides</title></head><body>' + rendered.join('\n') + '</body></html>\n');
    }
  });
  it.each(['no_match', 'inconclusive'] as const)('retains the exact-target deciding %s without catalog artwork granting approval', async value => {
    magikarpFixture(); decision = value; const result = await route({ target: MAGIKARP_TARGET });
    expect(result.packet.status).toBe('success'); expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(result.intake.sources[0].rows[0])).toBe(value);
    held(result, value === 'no_match' ? 'FINAL_HARD_EXCLUDED' : 'REVIEW_REQUIRED');
  });
  it('holds the exact target without a target image and never dispatches the model', async () => {
    magikarpFixture(); const result = await route({ target: MAGIKARP_TARGET, targetImage: false });
    expect(result.packet.status).toBe('success'); expect(offline.model).not.toHaveBeenCalled();
    expect(result.packet.context).toHaveLength(1);
    expect(result.packet.context[0].visualExecution.reasonCode).toBe('target_image_unavailable'); held(result, 'REVIEW_REQUIRED');
  });
  it('does not discard a genuine unresolved foil declaration alongside the exact target Full Art artwork', async () => {
    magikarpFixture();
    // Full Art describes artwork, not foil. A real foil claim still requires its
    // own supported partition; unlike the original GX scalar, it is not generic.
    const target = { ...MAGIKARP_TARGET,
      itemDetails: JSON.stringify({ ...MAGIKARP_DETAILS, finishVariant: 'Cosmos Holo' }) };
    acquisitionHeld(await route({ target }));
  });
  it('holds an independently opposed target mechanic before acquiring any candidate records', async () => {
    magikarpFixture(); const target = { ...MAGIKARP_TARGET,
      itemDetails: JSON.stringify({ ...MAGIKARP_DETAILS, cardType: 'VMAX' }) };
    acquisitionHeld(await route({ target }));
  });
  it('holds an exact-target catalog/detail card-number disagreement before requesting prices or model review', async () => {
    magikarpFixture(); detail.number = '160'; acquisitionHeld(await route({ target: MAGIKARP_TARGET }));
  });
  it.each(['grade', 'card number'] as const)('rejects the issued exact-target approval after the browser changes target %s', async dimension => {
    magikarpFixture(); const result = await route({ target: MAGIKARP_TARGET });
    expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    const target = dimension === 'grade' ? { ...MAGIKARP_TARGET, grade: '9' } : { ...MAGIKARP_TARGET,
      itemDetails: JSON.stringify({ ...MAGIKARP_DETAILS, cardNumber: 160 }) };
    const changedTarget = { ...buildApprovalTargetInput(target), approvalTargetImageReference: TARGET_IMAGE };
    const boundaries = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
    const changed = await caller().auditItemValuation(wire({ item: changedTarget, sales: result.intake.submitted }) as any);
    const normalized = normalizeAnalysisMarketSales(wire(result.intake.submitted), NOW, { target: changedTarget as any, signingKey: KEY });
    expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaries);
    expect(changed.snapshot.profile.primaryValue).toBeNull(); expect(changed.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(changed.snapshot.profile.comparables).toHaveLength(1);
    expect(changed.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
    expect(getVerifiedIdentityApproval(normalized[0], changedTarget as any)).toBeNull();
  });
  it('discovers with ONLY take/year/name/number, uses selected UUID and BGS 7 UUID, and values a recent actual Match', async () => {
    const result = await route();
    expect(Object.fromEntries(requests[0].searchParams)).toEqual({ take: '5', year: '2011', name: 'Rayquaza', number: 'SL10' });
    expect(result.packet.status).toBe('success'); expect(result.packet.selected.card.id).toBe(CARD_ID);
    expect(result.packet.parallel).toMatchObject({ id: null, status: 'base' });
    const pricingRequest = requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)!;
    expect(Object.fromEntries(pricingRequest.searchParams)).toEqual({ period: '90d', listing_type: 'both', limit: '500', parallel_id: 'null', grade_id: GRADE_ID });
    expect(requests.some(url => url.pathname === `/v1/marketplace/${CARD_ID}` && url.searchParams.get('grade_id') === GRADE_ID)).toBe(true);
    expect(result.packet.sales).toHaveLength(1); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.packet.sales[0]).toMatchObject({ price: 1500, date: '2026-11-16', currency: 'USD', grade: '7', certificationCompany: 'BGS' });
    expect(candidateVisualFinalDecision(result.packet.sales[0])).toBe('match');
    expect(result.packet.sales[0].identityApproval).toMatchObject({ status: 'approved' });
    expect(verifyCanonicalObservation(result.packet.sales[0], { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    expect(result.profile.primaryValue).toBe(1500); expect(result.profile.authoritativeSaleCount).toBe(1);
    destination(result, 'CURRENT_SALES_PRIMARY', 'USED IN VALUATION');
  });
  it('keeps an older actual Match in Historic Market Context without using its price as current value', async () => {
    member().date = '2025-11-16'; const result = await route();
    expect(candidateVisualFinalDecision(result.packet.sales[0])).toBe('match');
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.normalized[0].recency).toBe('historical');
    destination(result, 'HISTORIC_MARKET_CONTEXT', 'HISTORIC MARKET CONTEXT');
  });
  it('keeps matched fixed pricing as live asking context, never a completed sale valuation', async () => {
    member().listing_type = 'fixed'; const result = await route();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.intake.sources[0].rows[0]).toMatchObject({ completed: false, saleStatus: 'active' });
    expect(result.normalized[0]).toMatchObject({ saleStatus: 'active', sourceEndpoint: 'pricing', listingType: 'fixed' });
    confirmedContext(result, [1500]);
  });
  it('keeps a matched marketplace auction live even when it has a price and an old date', async () => {
    pricing.graded = [group([])]; marketplace.graded = [group([sale({ listing_type: 'auction', end_date: '2026-12-30' })])];
    const result = await route();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.intake.sources[0].rows[0]).toMatchObject({ completed: false, saleStatus: 'active' });
    expect(result.normalized[0]).toMatchObject({ saleStatus: 'active', sourceEndpoint: 'marketplace' });
    confirmedContext(result, [1500]);
  });
  it('uses raw pricing for an explicitly ungraded target with null grade/company, not a graded substitute', async () => {
    rawTarget = true;
    const raw = { ...TARGET, title: TITLE.replace(' BGS 7', ''), grade: null, certificationCompany: null,
      itemDetails: JSON.stringify({ ...DETAILS, isGraded: 'No' }) };
    pricing.graded = [group([sale({ id: 'captured-graded-for-raw', saleId: '176000000155',
      url: 'https://www.ebay.com/itm/176000000155', price: 99999 })])];
    pricing.raw.records = [sale({ title: raw.title })];
    const result = await route({ target: raw });
    expect(requests.filter(url => /\/(?:pricing|marketplace)\//.test(url.pathname)).every(url => !url.searchParams.has('grade_id'))).toBe(true);
    expect(result.packet.sales).toHaveLength(1); expect(result.packet.pricingContext).toHaveLength(1);
    expect(result.packet.sales[0]).toMatchObject({ cardsightGradePartition: 'raw', grade: null, certificationCompany: null });
    expect(candidateVisualFinalDecision(result.packet.sales[0])).toBe('match');
    expect(result.profile.primaryValue).toBe(1500); expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.profile.comparables).toHaveLength(2);
    expect(result.profile.comparables.map(row => row.valuationUse?.use.code)).toEqual(['CURRENT_SALES_PRIMARY', 'REVIEW_REQUIRED']);
    expect(result.packet.pricingContext[0]).toMatchObject({ price: 99999, grade: '7', certificationCompany: 'BGS', valuationEligible: false });
    expect(result.html).toContain('USED IN VALUATION'); expect(result.html).toContain('held for verification / review');
  });
  it.each(['no_match', 'inconclusive'] as const)('retains deciding %s and its actual final hold, never inventing a Match', async value => {
    decision = value; const result = await route();
    expect(candidateVisualFinalDecision(result.intake.sources[0].rows[0])).toBe(value);
    held(result, value === 'no_match' ? 'FINAL_HARD_EXCLUDED' : 'REVIEW_REQUIRED');
  });
  it('holds a missing listing photo despite an available catalog image, after real failed bounded recovery', async () => {
    delete member().image_url; detail.imageUrl = IMAGE;
    const result = await route(); expect(offline.model).not.toHaveBeenCalled();
    expect(result.packet.context).toHaveLength(1);
    expect(result.packet.context[0].visualExecution).toMatchObject({ state: 'not_dispatched', reasonCode: 'selection_excluded' });
    held(result, 'REVIEW_REQUIRED');
  });
  it('holds a missing target image without calling the model or admitting a high-metadata row', async () => {
    const result = await route({ targetImage: false }); expect(offline.model).not.toHaveBeenCalled();
    expect(result.packet.context[0].visualExecution.reasonCode).toBe('target_image_unavailable'); held(result, 'REVIEW_REQUIRED');
  });
  it('retains other grade/company and raw captured auctions without substituting them for BGS 7', async () => {
    const other = (id: string, title: string) => sale({ id, saleId: id, url: `https://www.ebay.com/itm/${id}`, title, price: 99999 });
    pricing.graded = [group([other('176000000155', TITLE.replace('BGS 7', 'BGS 6'))], 'BGS', '6', 'bgs6'),
      group([other('176000000156', TITLE.replace('BGS 7', 'PSA 7'))], 'PSA', '7', 'psa7')];
    pricing.raw.records = [other('176000000157', TITLE.replace(' BGS 7', ''))];
    const result = await route(); expect(result.packet.sales).toEqual([]); expect(result.packet.pricingContext).toHaveLength(3);
    expect(result.intake.submitted).toHaveLength(3); expect(result.profile.comparables).toHaveLength(3);
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables.map(row => row.valuationUse?.use.code)).toEqual(['REVIEW_REQUIRED', 'REVIEW_REQUIRED', 'REVIEW_REQUIRED']);
    expect(result.html).toContain('held for verification / review'); expect(result.html).not.toContain('USED IN VALUATION');
    for (const row of result.normalized) expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
    expect(result.packet.pricingContext.map((row: Row) => row.price)).toEqual([99999, 99999, 99999]);
  });
  it.each([
    ['language', { language: 'German', title: TITLE.replace('English', 'German') }, 'REVIEW_REQUIRED'],
    ['grade', { title: TITLE.replace('BGS 7', 'BGS 6'), metadata: { grade: '6' } }, 'REVIEW_REQUIRED'],
    ['printing', { finish: 'Non-Holo', title: TITLE.replace(' Holo ', ' Non-Holo ') }, 'REVIEW_REQUIRED'],
    ['number', { cardNumber: 'SL11', title: TITLE.replace('#SL10', '#SL11') }, 'FINAL_HARD_EXCLUDED'],
    ['quantity', { lotQuantity: 2, title: TITLE + ' Lot of 2 Cards' }, 'FINAL_HARD_EXCLUDED'],
  ] as const)('holds genuine original %s conflicts through native source filtering and final classification', async (_field, patch, code) => {
    Object.assign(member(), patch); const result = await route(); held(result, code);
    expect(result.packet.context).toHaveLength(1);
    expect(result.intake.sources[0].rows[0].visualExecution.hardExclusion).toBe(true);
  });
  it('holds ambiguous exact catalog UUIDs rather than arbitrarily requesting price data', async () => {
    catalog.push({ ...wire(CARD), id: '9e5763df-b747-4f93-9d2b-111111111111' });
    const result = await route(); expect(result.packet.status).toBe('review_required'); expect(result.packet.selected).toBeNull();
    expect(requests).toHaveLength(1); expect(result.intake.submitted).toEqual([]);
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('uses signed original source amount after a browser edit and rejects unsigned Match authority', async () => {
    const result = await route(); const changed = wire(result.intake.submitted[0]); changed.price = 1;
    const signed = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(signed.snapshot.profile.primaryValue).toBe(1500);
    expect(signed.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    delete changed.provenanceToken;
    const unsigned = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(unsigned.snapshot.profile.primaryValue).toBeNull(); expect(unsigned.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(unsigned.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('REVIEW_REQUIRED');
  });
  it('preserves approved Cardsight sales in both sides of the real trade analyzer without new provider calls', async () => {
    const result = await route(); const fetchCalls = offline.fetch.mock.calls.length;
    // Narrative is external-only and deliberately unavailable; no fabricated model result is needed.
    offline.model.mockRejectedValue(new Error('Controlled narrative unavailable; deterministic valuation remains authoritative'));
    const trade = await caller().analyzeTrade(wire({ leftItem: result.auditTarget, rightItem: result.auditTarget,
      leftHistoricalTrendSales: result.packet.sales, rightHistoricalTrendSales: result.packet.sales,
      useImageAnalyzer: false, useVisualFieldCompletion: false }) as any);
    expect(trade).toMatchObject({ leftMarketProfile: { primaryValue: 1500, authoritativeSaleCount: 1 },
      rightMarketProfile: { primaryValue: 1500, authoritativeSaleCount: 1 } });
    expect(offline.fetch.mock.calls.length).toBe(fetchCalls);
  });
});
