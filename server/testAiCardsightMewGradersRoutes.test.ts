import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// Reuses testAiCardsightPokemonValuationRoutes' actual route/adapter/reviewer,
// signer/verifier, JSON transport, intake, normalizer, final audit and React.
// Only external HTTP/model, test signing ENV and forbidden DB are replaced.
// No internal route, scorer, identity owner, approval or valuation is mocked.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Mew Cardsight route fixtures forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'mew-cardsight-offline-signing-key', appId: 'mew-cardsight-tests' } }));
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
import { GRADING_COMPANIES_BY_CATEGORY } from '../client/src/lib/formFieldDefinitions';

type Row = Record<string, any>;
const NOW = new Date('2026-12-26T23:00:00Z');
const KEY = 'mew-cardsight-offline-signing-key';
const CARD_ID = '9e5763df-b747-4f93-9d2b-111111111120';
const GRADE_ID = '2b69914e-cc6b-48b7-b784-777777777770';
const REVERSE_ID = '7f1b4dce-cc6e-4707-a7c3-222222222220';
const TARGET_IMAGE = 'https://example.test/mew-cardsight/target.jpg';
const IMAGE = 'https://example.test/mew-cardsight/independent-candidate.jpg';
const AMOUNT = 957.46;
const DATE = '2026-12-09';
const DETAILS = { cardName: 'Mew Ex', cardNumber: '232', cardType: 'ex', setName: 'Paldean Fates',
  editionEra: 'EX Series', finish: 'Holo', language: 'English', year: '2024' };
const TARGET = { title: '2024 Pokemon Mew Ex 232 Paldean Fates English CGC Cards 10',
  category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'CGC Cards',
  condition: 'mint', itemDetails: JSON.stringify(DETAILS) };
// Independently supplied provider facts. Not target-derived: notably the provider
// has bare 232, Scarlet & Violet, no EX Series, no explicit Holo or ARTWORK.
// Exact-card foil evidence must be bounded to the coherent public-card identity.
const CARD = { id: CARD_ID, name: 'Mew ex', number: '232', releaseName: 'Paldean Fates',
  setName: 'Checklist', releaseYear: '2024', attributes: ['pokemon-illustration-rare'], fields: [
    { key: 'SERIES', value: 'Scarlet & Violet' }, { key: 'RELEASE_CODE', value: 'PAF' },
    { key: 'LANGUAGE', value: 'en' }, { key: 'PRINTED_TOTAL', value: '91' },
    { key: 'ARTIST', value: 'USGMEN' }, { key: 'RARITY', value: 'Special Illustration Rare' },
  ] };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const group = (records: Row[], company = 'CGC', grade = '10', gradeId = GRADE_ID): Row => ({
  company_name: company, grades: [{ grade_value: grade, grade_id: gradeId, records }] });
function sale(patch: Row = {}): Row {
  return { id: 'synthetic-mew-cgc10-auction', saleId: 'synthetic-mew-transaction-1',
    title: '2024 Pokemon Paldean Fates Mew ex Holo #232/091 CGC 10 English',
    price: AMOUNT, currency: 'USD', date: DATE, source: 'ebay', listing_type: 'auction',
    url: 'https://example.test/mew-cardsight/transaction-1', image_url: IMAGE,
    cardName: 'Mew ex', cardNumber: '232/091', cardType: 'ex', setName: 'Paldean Fates',
    year: '2024', language: 'English', finish: 'Holo', ...patch };
}
let pricing: Row, marketplace: Row, catalog: Row[], detail: Row, population: Row;
let decision: 'match' | 'no_match' | 'inconclusive';
let requests: URL[];
let testName: string;
const receipts: Row[] = [];
const member = () => pricing.graded[0].grades[0].records[0] as Row;
function mewFixture(company = 'CGC', grade = '10') {
  catalog = [wire(CARD)];
  detail = { ...wire(CARD), parallels: [{ id: REVERSE_ID, name: 'Reverse Holo' }] };
  pricing = { graded: [group([sale({ title: `2024 Pokemon Paldean Fates Mew ex Holo #232/091 ${company} ${grade} English` })], company, grade)], raw: { records: [] } };
  // This complete provider group is the only source of the native grade UUID.
  marketplace = { graded: [group([], company, grade)], raw: { records: [] } };
  population = { total_population: 4, variants: [{ parallel_id: null, total_population: 4,
    grading_companies: [{ name: company, total_population: 4, grading_types: [] }] }] };
}
function targetWith(details: Row = {}, outer: Row = {}): Row {
  return { ...TARGET, ...outer, itemDetails: JSON.stringify({ ...DETAILS, ...details }) };
}
function changeField(row: Row, field: string, value?: string) {
  row.fields = row.fields.filter((entry: Row) => entry.key !== field);
  if (value !== undefined) row.fields.push({ key: field, value });
}

beforeEach(context => {
  vi.clearAllMocks(); offline.denied.length = 0; requests = []; decision = 'match'; testName = context.task.name;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('CARDSIGHT_API_KEY', 'mew-cardsight-offline-key'); vi.stubEnv('DATABASE_URL', '');
  mewFixture();
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.cardsight.ai' && (!init?.method || init.method === 'GET')
      && new Headers(init?.headers).get('X-API-Key') === 'mew-cardsight-offline-key') {
      requests.push(url);
      if (url.pathname === '/v1/catalog/cards') return Response.json({ total_count: catalog.length, skip: 0, take: 5, cards: wire(catalog) });
      if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json(wire(detail));
      if (url.pathname === `/v1/marketplace/${CARD_ID}`) return Response.json(wire(marketplace));
      if (url.pathname === `/v1/pricing/${CARD_ID}`) return Response.json(wire(pricing));
      if (url.pathname === `/v1/pricing/${CARD_ID}/timeseries`) return Response.json({ series: [] });
      if (url.pathname === `/v1/population/card/${CARD_ID}`) return Response.json(wire(population));
    }
    // A missing listing image may use the real bounded public-URL recovery;
    // even that recovery is denied actual networking and returns no image.
    if ((!init?.method || init.method === 'GET') && (url.href === sale().url
      || (url.origin === 'https://r.jina.ai' && url.pathname === '/https://example.test/mew-cardsight/transaction-1'))) {
      return new Response('Synthetic fixture has no specimen photo', { status: 404 });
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
    const sports = text.includes('Synthetic Player') || text.includes('Rickey Henderson');
    const unsigned = { signature: 'unsigned', label: 'ordinary_card_grade',
      labelText: '2024 TOPPS #12 RICKEY HENDERSON 10',
      observation: 'Synthetic controlled response: no added hand signature or factory facsimile; an ordinary physical-card grade label is visible.' };
    return { choices: [{ message: { content: JSON.stringify({ reviews: indexes.map(candidateIndex => ({ candidateIndex,
      finalDecision: decision, verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: 'Synthetic controlled external response, not live-photo proof: ' + (match ? 'same card, printing and required grading' : 'identity not confirmed'),
      visualDifferences: [], visualEvidence: { identityMatches: match, artworkMatches: match, dateMatches: match,
        varietyMatches: match, slabVisible: true, gradingLabelVisible: true, graderVisible: true,
        numericGradeVisible: true, gradeMatches: match, rawOrLooseVisible: false,
        ...(sports ? { autographAssessment: { target: wire(unsigned), candidate: wire(unsigned) } } : {}) } })) }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    if (process.env.MEW_CARDSIGHT_RECEIPT) {
      mkdirSync('/tmp/mew-cardsight-repair', { recursive: true });
      writeFileSync(process.env.MEW_CARDSIGHT_RECEIPT, JSON.stringify(receipts, null, 2) + '\n');
    }
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(options: { target?: Row; targetImage?: boolean; side?: 'item_a' | 'item_b' } = {}) {
  const target = options.target ?? TARGET, hasImage = options.targetImage !== false, side = options.side ?? 'item_a';
  const originals = wire({ target, pricing, marketplace, catalog, detail, population });
  const packet: Row = wire(await caller().getCardsightAiData({ ...target, ...(hasImage ? { imageUrl: TARGET_IMAGE } : {}) } as any));
  const run = `mew-cardsight-${side}-run`;
  const intake = buildItemAuditSubmission([{ id: 'cardsight_ai', label: 'Cardsight.ai', kind: 'market_completed', packet }], run);
  const auditTarget = { ...buildApprovalTargetInput(target as any), ...(hasImage ? { approvalTargetImageReference: TARGET_IMAGE } : {}) };
  const boundaries = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaries);
  const profile = audit.snapshot.profile;
  const outcome = { side, requestRunId: run, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: profile.comparables } as const;
  const reconciled = reconcileCandidateFinalUse(intake.sources[0].rows, outcome, { side, sourceId: 'cardsight_ai' });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side, outcome,
    children: createElement(TestAiCandidateMasterList, { listings: intake.sources[0].rows,
      sourceLabel: 'Cardsight.ai', targetImageUrl: hasImage ? TARGET_IMAGE : undefined }) }));
  const evidenceHtml = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side, outcome,
    children: createElement(TestAiEvidenceReview, { item: { ...target, primaryPhotoUrl: hasImage ? TARGET_IMAGE : undefined } as any,
      side: side === 'item_a' ? 'left' : 'right', summary: normalizeTestAiEvidence(target as any, []),
      sources: [{ ...intake.sources[0], packet }] }) }));
  expect({ target, pricing, marketplace, catalog, detail, population }).toEqual(originals);
  for (const key of ['pricing', 'marketplace', 'detail', 'population'] as const) {
    if (packet.raw[key] !== null) expect(packet.raw[key]).toEqual(originals[key]);
  }
  if (packet.raw.catalog !== null) expect(packet.raw.catalog).toEqual({ total_count: catalog.length, skip: 0, take: 5, cards: originals.catalog });
  expect(html + evidenceHtml).not.toMatch(/<script\b|provenanceToken|identityApproval|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i);
  const receipt = { test: testName, status: packet.status, diagnostics: packet.diagnostics, parallel: packet.parallel,
    modelCalls: offline.model.mock.calls.length, visualFilter: packet.visualFilter,
    requests: requests.map(url => url.pathname + url.search),
    rows: intake.submitted.map((row: Row) => ({ title: row.title, company: row.certificationCompany,
      grade: row.grade, score: row.metadataMatchScore, decision: candidateVisualFinalDecision(row),
      execution: row.visualExecution, approval: row.identityApproval, holds: row.preVisionExclusionReasons,
      comparisons: row.metadataFieldComparisons })),
    normalized: normalized.map(row => ({ admission: row.analysisIntake?.sourceAdmission,
      saleApproval: Boolean(getVerifiedIdentityApproval(row, auditTarget as any)),
      contextApproval: Boolean(getVerifiedCurrentMarketContextApproval(row, auditTarget as any)) })),
    final: profile.comparables.map(row => ({ decision: candidateVisualFinalDecision(row), valuationUse: row.valuationUse })),
    primaryValue: profile.primaryValue, authoritativeSaleCount: profile.authoritativeSaleCount };
  receipts.push(receipt);
  return { packet, intake, profile, normalized, html, evidenceHtml, reconciled, auditTarget, receipt };
}
type Result = Awaited<ReturnType<typeof route>>;
const diagnosis = (result: Result) => JSON.stringify(result.receipt);
function exactQuery(result: Result, year = '2024', name = 'Mew Ex', number = '232') {
  const queries = requests.filter(url => url.pathname === '/v1/catalog/cards');
  expect(queries, diagnosis(result)).toHaveLength(1);
  expect(Object.fromEntries(queries[0].searchParams)).toEqual({ take: '5', year, name, number });
}
function acquired(result: Result) {
  exactQuery(result);
  expect(result.packet.status, diagnosis(result)).toBe('success');
  expect(result.packet.selected.card.id).toBe(CARD_ID);
  expect(result.packet.parallel).toMatchObject({ id: null, status: 'base' });
  expect(result.packet.diagnostics).toMatchObject({ acquisitionStage: 'complete', marketDataStatus: 'requested', failingDimensions: [] });
  const priceRequest = requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)!;
  expect(priceRequest, diagnosis(result)).toBeDefined();
  expect(Object.fromEntries(priceRequest.searchParams)).toEqual({ period: '90d', listing_type: 'both', limit: '500', parallel_id: 'null', grade_id: GRADE_ID });
  expect(requests.filter(url => url.pathname === `/v1/marketplace/${CARD_ID}`)).toHaveLength(2);
  expect(requests.some(url => url.pathname === `/v1/marketplace/${CARD_ID}` && url.searchParams.get('grade_id') === GRADE_ID
    && url.searchParams.get('parallel_id') === 'null')).toBe(true);
  expect(requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}/timeseries`)?.searchParams.get('grade_id')).toBe(GRADE_ID);
}
function noPrimary(result: Result) {
  expect(result.profile.primaryValue, diagnosis(result)).toBeNull();
  expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  expect(summarizeUsedValuationPrices(result.reconciled).count).toBe(0);
}
function noAuthority(result: Result) {
  noPrimary(result);
  for (const row of result.normalized) {
    expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(row, result.auditTarget as any)).toBeNull();
  }
  for (const row of result.reconciled) {
    expect(row.valuationUse?.use.code).not.toBe('CURRENT_MARKET_CONTEXT');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  }
  expect(summarizeCurrentMarketPrices(result.reconciled).count).toBe(0);
  expect(summarizeHistoricMarketContext(result.reconciled).count).toBe(0);
}
function acquisitionHeld(result: Result) {
  exactQuery(result);
  expect(result.packet.status, diagnosis(result)).toBe('review_required');
  expect(result.packet.diagnostics.marketDataStatus).toBe('not_requested');
  expect(result.packet.sales).toEqual([]); expect(result.packet.raw.pricing).toBeNull();
  expect(result.packet.raw.marketplace).toBeNull();
  expect(requests.some(url => /\/(?:pricing|marketplace|population)\//.test(url.pathname))).toBe(false);
  expect(offline.model).not.toHaveBeenCalled(); expect(result.intake.submitted).toEqual([]);
  expect(result.profile.comparables).toEqual([]); noAuthority(result);
}
function signedSale(result: Result, company = 'CGC', price = AMOUNT) {
  expect(result.packet.sales, diagnosis(result)).toHaveLength(1);
  expect(offline.model, diagnosis(result)).toHaveBeenCalledTimes(1);
  const source = result.packet.sales[0];
  expect(source).toMatchObject({ price, currency: 'USD', date: DATE, certificationCompany: company, grade: '10', cardsightGradePartition: 'exact' });
  expect(candidateVisualFinalDecision(source), diagnosis(result)).toBe('match');
  expect(source.identityApproval, diagnosis(result)).toMatchObject({ status: 'approved' });
  expect(verifyCanonicalObservation(wire(source), { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(result.normalized).toHaveLength(1);
  expect(result.normalized[0].analysisIntake?.sourceAdmission).toMatchObject({ verification: 'verified', normalizationEligible: true });
  expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any), diagnosis(result)).not.toBeNull();
  expect(getVerifiedIdentityApproval(wire(result.normalized[0]), result.auditTarget as any)).toBeNull();
  expect(result.profile.authoritativeSaleCount, diagnosis(result)).toBe(1);
  expect(result.profile.primaryValue).toBe(Math.round(price));
  expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  expect(result.reconciled[0].candidatePricingLink).toBe('resolved');
  expect(result.html).toContain('USED IN VALUATION');
  expect(summarizeUsedValuationPrices(result.reconciled).count).toBe(1);
  expect(summarizeHistoricMarketContext(result.reconciled).count).toBe(0);
}
function signedContext(result: Result) {
  noPrimary(result);
  expect(result.packet.sales, diagnosis(result)).toHaveLength(1); expect(offline.model).toHaveBeenCalledTimes(1);
  expect(candidateVisualFinalDecision(result.packet.sales[0])).toBe('match');
  expect(result.intake.submitted[0].identityApproval, diagnosis(result)).toMatchObject({ status: 'approved', purpose: 'current_market_context' });
  expect(verifyCanonicalObservation(wire(result.intake.submitted[0]), { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(result.normalized[0]).toMatchObject({ price: AMOUNT, saleStatus: 'active', listingType: 'fixed', evidenceDisposition: 'context_only' });
  expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).toBeNull();
  expect(getVerifiedCurrentMarketContextApproval(result.normalized[0], result.auditTarget as any), diagnosis(result)).toMatchObject({ purpose: 'current_market_context' });
  expect(getVerifiedCurrentMarketContextApproval(wire(result.normalized[0]), result.auditTarget as any)).toBeNull();
  expect(result.profile.comparables[0].valuationUse?.use).toMatchObject({ code: 'CURRENT_MARKET_CONTEXT', currentMarketContext: true,
    currentMarketContextPrice: AMOUNT, primaryMarketSales: false });
  expect(currentMarketContextAdmission(result.reconciled[0])).toMatchObject({ eligible: true, basis: 'visual_match' });
  expect(summarizeCurrentMarketPrices(result.reconciled)).toEqual({ count: 1, low: AMOUNT, high: AMOUNT, average: AMOUNT });
  expect(summarizeHistoricMarketContext(result.reconciled).count).toBe(0);
  expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(result.evidenceHtml).toContain('Based on 1 active listing');
}

describe('Mew exact independently coherent catalog → native CGC 10 → signed JSON → final audit → React', () => {
  it('uses only year/name/number, resolves exact Holo without rarity inference, and values the immutable original EX Series target', async () => {
    const result = await route(); acquired(result); signedSale(result);
    expect(JSON.parse(TARGET.itemDetails)).toEqual(DETAILS);
    expect(result.packet.raw.detail.attributes).toEqual(['pokemon-illustration-rare']);
    expect(result.packet.raw.detail.fields.some((row: Row) => row.key === 'ARTWORK')).toBe(false);
    expect(result.packet.raw.detail.fields.find((row: Row) => row.key === 'RARITY').value).toBe('Special Illustration Rare');
    expect(result.packet.raw.detail.parallels).toEqual([{ id: REVERSE_ID, name: 'Reverse Holo' }]);
    expect(member()).not.toHaveProperty('certificationNumber'); expect(member()).not.toHaveProperty('editionEra');
  });
  it.each(['item_a', 'item_b'] as const)('keeps the independently matched fixed ask in CURRENT MARKET CONTEXT on %s, never sale or historic authority', async side => {
    // Single-item audit is explicitly Item A. For Item B, use the actual trade
    // analyzer and its independently stamped right-side final receipts, never
    // relabel an Item A audit as Item B or loosen display receipt binding.
    member().listing_type = 'fixed'; const result = await route(); acquired(result); signedContext(result);
    if (side === 'item_b') {
      const run = 'mew-cardsight-both-sides';
      const left = stampCandidateDisplayIntake(wire(result.intake.submitted), 'item_a', run);
      const right = stampCandidateDisplayIntake(wire(result.intake.submitted), 'item_b', run);
      const fetchCalls = offline.fetch.mock.calls.length;
      offline.model.mockRejectedValue(new Error('Controlled narrative unavailable; signed context remains authoritative'));
      const trade = await caller().analyzeTrade(wire({ leftItem: result.auditTarget, rightItem: result.auditTarget,
        leftHistoricalTrendSales: left, rightHistoricalTrendSales: right,
        useImageAnalyzer: false, useVisualFieldCompletion: false }) as any);
      expect(offline.fetch.mock.calls.length).toBe(fetchCalls);
      for (const [scopeSide, submitted, profile] of [
        ['item_a', left, trade.leftMarketProfile], ['item_b', right, trade.rightMarketProfile],
      ] as const) {
        const outcome = { side: scopeSide, requestRunId: run, submitted, finalRows: profile.comparables,
          analysisRunId: profile.comparables[0].valuationUse?.auditRef.analysisRunId ?? null };
        const reconciled = reconcileCandidateFinalUse(submitted, outcome, { side: scopeSide, sourceId: 'cardsight_ai' });
        expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
        expect(reconciled).toHaveLength(1); expect(reconciled[0].candidatePricingLink).toBe('resolved');
        expect(reconciled[0].valuationUse?.use.code).toBe('CURRENT_MARKET_CONTEXT');
        expect(summarizeCurrentMarketPrices(reconciled)).toEqual({ count: 1, low: AMOUNT, high: AMOUNT, average: AMOUNT });
        expect(summarizeUsedValuationPrices(reconciled).count).toBe(0);
        expect(summarizeHistoricMarketContext(reconciled).count).toBe(0);
        const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: scopeSide, outcome,
          children: createElement(TestAiEvidenceReview, { item: { ...TARGET, primaryPhotoUrl: TARGET_IMAGE },
            side: scopeSide === 'item_a' ? 'left' : 'right', summary: normalizeTestAiEvidence(TARGET, []),
            sources: [{ id: 'cardsight_ai', label: 'Cardsight.ai', packet: { sales: submitted } }] }) }));
        expect(html).toContain(`aria-label="${scopeSide === 'item_a' ? 'Item A' : 'Item B'} evidence review"`);
        expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
        expect(html).not.toContain('USED IN VALUATION');
      }
    }
  });
  it('keeps an old actually matched auction historical, not primary', async () => {
    member().date = '2025-11-16'; const result = await route(); acquired(result);
    expect(candidateVisualFinalDecision(result.packet.sales[0]), diagnosis(result)).toBe('match');
    expect(result.packet.sales[0].identityApproval, diagnosis(result)).toMatchObject({ status: 'approved' });
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    noPrimary(result); expect(result.normalized[0].recency).toBe('historical');
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT');
  });
  it.each(['edition', 'editionEra'] as const)('types whole EX Series only from the %s original carrier as ex throughout the real chain', async carrier => {
    const details: Row = { ...DETAILS }; delete details.editionEra; details[carrier] = 'EX Series';
    const target = { ...TARGET, itemDetails: JSON.stringify(details) };
    const result = await route({ target }); acquired(result); signedSale(result);
    expect(JSON.parse(target.itemDetails)[carrier]).toBe('EX Series');
  });
  it.each(['Edition', 'editionEra'] as const)('retains named %s value/propertyValue provenance while typing the whole EX Series scalar', async name => {
    const details: Row = { ...DETAILS }; delete details.editionEra;
    details.itemSpecifics = [{ name, value: 'EX Series', propertyValue: 'EX Series' }];
    const target = { ...TARGET, itemDetails: JSON.stringify(details) };
    const result = await route({ target }); acquired(result); signedSale(result);
    expect(JSON.parse(target.itemDetails).itemSpecifics).toEqual(details.itemSpecifics);
  });
  it.each([
    ['finish literally EX Series', { editionEra: undefined, finish: 'EX Series' }],
    ['mixed EX Series expansion', { editionEra: 'EX Series / Scarlet & Violet' }],
    ['mixed EX Series printing', { editionEra: 'EX Series First Edition' }],
    ['malformed EXSeries alias', { editionEra: 'EXSeries' }],
    ['historical era opposition', { editionEra: 'EX Ruby & Sapphire' }],
    ['opposed cardType GX', { cardType: 'GX' }],
    ['independent opposed original foil', { finishVariant: 'Reverse Holo' }],
  ] as const)('retains the restrictive %s original instead of erasing it', async (_name, patch) => {
    acquisitionHeld(await route({ target: targetWith(patch) }));
  });
  it('does not borrow a missing detail artist for exact-card foil resolution', async () => {
    changeField(detail, 'ARTIST'); acquisitionHeld(await route());
  });
  it.each([
    ['release', 'RELEASE_CODE', 'MEW'], ['artist', 'ARTIST', 'Other Artist'],
    ['language', 'LANGUAGE', 'ja'], ['printed total', 'PRINTED_TOTAL', '92'],
  ] as const)('holds wrong independent provider %s, not a rarity-based generic Holo', async (_name, field, value) => {
    changeField(catalog[0], field, value); changeField(detail, field, value); acquisitionHeld(await route());
  });
  it('holds same-ID foil opposition rather than hiding it behind the first exact sibling', async () => {
    catalog.push({ ...wire(CARD), artwork: 'Reverse Holo' }); acquisitionHeld(await route());
  });
  it('does not manufacture Match or sale authority from successful empty provider endpoints', async () => {
    pricing.graded[0].grades[0].records = []; const result = await route(); acquired(result);
    expect(result.packet.sales).toEqual([]); expect(result.intake.submitted).toEqual([]);
    expect(offline.model).not.toHaveBeenCalled(); noAuthority(result);
  });
  it.each(['auction', 'fixed'] as const)('keeps genuine CGC 9 / PSA 10 / BVG / BCCG captured %s off-partition and unapproved', async listing_type => {
    pricing.graded = [group([sale({ listing_type, title: sale().title.replace('CGC 10', 'CGC 9') })], 'CGC', '9', 'synthetic-cgc9'),
      ...['PSA', 'BVG', 'BCCG'].map(company => group([sale({ id: `synthetic-${company}-10`, saleId: `transaction-${company}`,
        url: `https://example.test/mew-cardsight/${company}`, listing_type, title: sale().title.replace('CGC 10', `${company} 10`) })], company, '10', `synthetic-${company}-10`))];
    const result = await route(); acquired(result);
    expect(result.packet.sales).toEqual([]); expect(result.packet.pricingContext).toHaveLength(4);
    expect(result.intake.submitted).toHaveLength(4); expect(offline.model).not.toHaveBeenCalled(); noAuthority(result);
    expect(result.packet.pricingContext.map((row: Row) => [row.certificationCompany, row.grade])).toEqual([
      ['CGC', '9'], ['PSA', '10'], ['BVG', '10'], ['BCCG', '10']]);
  });
  it.each(['auction', 'fixed'] as const)('honors genuine No Match and Inconclusive for %s without a source-manufactured Match', async listing_type => {
    for (const value of ['no_match', 'inconclusive'] as const) {
      decision = value; member().listing_type = listing_type;
      const result = await route(); acquired(result);
      expect(offline.model.mock.calls.length, diagnosis(result)).toBeGreaterThan(0);
      expect(candidateVisualFinalDecision(result.intake.submitted[0])).toBe(value); noAuthority(result);
      expect(result.profile.comparables[0].valuationUse?.use.code).toBe(value === 'no_match' ? 'FINAL_HARD_EXCLUDED' : 'REVIEW_REQUIRED');
      offline.model.mockClear(); requests = [];
    }
  });
  it.each(['auction', 'fixed'] as const)('holds missing target image for %s without model dispatch or metadata authority', async listing_type => {
    member().listing_type = listing_type; const result = await route({ targetImage: false }); acquired(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.intake.submitted).toHaveLength(1); noAuthority(result);
  });
  it.each([
    ['missing date', { date: null }], ['future date', { date: '2027-01-01' }],
    ['non-USD', { currency: 'CAD' }], ['malformed reported currency', { currency: '???' }],
    ['opposing number', { cardNumber: '231/091', title: sale().title.replace('232/091', '231/091') }],
    ['opposing denominator', { cardNumber: '232/092', title: sale().title.replace('232/091', '232/092') }],
    ['opposing foil', { finish: 'Reverse Holo', title: sale().title.replace(' ex Holo ', ' ex Reverse Holo ') }],
    ['opposing candidate mechanic', { cardType: 'GX', cardName: 'Mew GX', title: sale().title.replace('Mew ex', 'Mew GX') }],
  ] as const)('retains genuine original listing %s through final audit', async (_name, patch) => {
    // A known opposing denominator needs an independently supplied original
    // target total. Bare 232 versus 232/092 is not itself a total contradiction.
    Object.assign(member(), patch);
    const result = await route(_name === 'opposing denominator' ? { target: targetWith({ cardNumber: '232/091' }) } : {});
    acquired(result);
    expect(result.intake.submitted).toHaveLength(1); noAuthority(result);
  });
  it('holds a missing candidate photo even with an available catalog image', async () => {
    delete member().image_url; detail.imageUrl = IMAGE;
    const result = await route(); acquired(result); expect(offline.model).not.toHaveBeenCalled(); noAuthority(result);
  });
  it('retains native metadata-based 8/6/4/4 visual caps and does not approve unreviewed candidates', async () => {
    pricing.graded[0].grades[0].records = Array.from({ length: 12 }, (_, index) => sale({ id: `synthetic-cap-${index}`,
      saleId: `synthetic-cap-transaction-${index}`, url: `https://example.test/mew-cardsight/cap-${index}` }));
    const result = await route(); acquired(result); expect(result.intake.submitted).toHaveLength(12);
    const scores = result.intake.submitted.map((row: Row) => row.metadataMatchScore);
    expect(scores.every((score: number) => score >= 60), diagnosis(result)).toBe(true);
    const best = Math.max(...scores), expectedCap = best >= 90 ? 8 : best >= 80 ? 6 : 4;
    const matched = result.intake.submitted.filter((row: Row) => candidateVisualFinalDecision(row) === 'match');
    expect(matched, diagnosis(result)).toHaveLength(expectedCap);
    for (const row of result.intake.submitted.filter((row: Row) => candidateVisualFinalDecision(row) !== 'match')) {
      expect(row.identityApproval).toBeUndefined();
    }
  });
});

// Whole-company comparison scope: every current physical-card dropdown label,
// plus independently supported expanded aliases. Other is a selector, not a
// company. Do not use Sports-only season/autograph/BBCE rules in Pokémon tests.
const ALIAS_PAIRS = [
  ['CGC Cards', 'CGC'], ['TAG Grading', 'TAG'],
  ['CGC', 'CGC Cards'], ['TAG', 'TAG Grading'],
  ['PSA', 'Professional Sports Authenticator'], ['Professional Sports Authenticator (PSA)', 'PSA'],
] as const;
function sportFixture(targetCompany: string, providerCompany: string): Row {
  catalog = [{ id: CARD_ID, name: 'Rickey Henderson', number: '12', setName: 'Topps', releaseName: 'Topps', releaseYear: '2024' }];
  detail = { ...wire(catalog[0]), parallels: [] };
  const title = `2024 Topps Rickey Henderson #12 ${providerCompany} 10`;
  const candidateDetails = { player: 'Rickey Henderson', manufacturer: 'Topps', setName: 'Topps', cardNumber: '12',
    year: '2024', sport: 'Baseball', isGraded: 'Yes', grade: '10', gradingCompany: providerCompany,
    rookieCard: 'No', autograph: 'No', relic: 'No', serialNumbered: 'No' };
  pricing = { graded: [group([{ id: 'synthetic-sport-sale', saleId: 'synthetic-sport-transaction', title, price: AMOUNT,
    currency: 'USD', date: DATE, source: 'ebay', listing_type: 'auction', url: 'https://example.test/mew-cardsight/sport',
    image_url: IMAGE, cardName: 'Rickey Henderson', cardNumber: '12', setName: 'Topps', year: '2024',
    itemDetails: candidateDetails }], providerCompany)], raw: { records: [] } };
  marketplace = { graded: [group([], providerCompany)], raw: { records: [] } };
  population = { total_population: 4 };
  return { title: `2024 Topps Rickey Henderson #12 ${targetCompany} 10`, category: 'sports_cards',
    itemType: 'single_card', grade: '10', certificationCompany: targetCompany,
    itemDetails: JSON.stringify({ player: 'Rickey Henderson', manufacturer: 'Topps', setName: 'Topps', cardNumber: '12',
      year: '2024', sport: 'Baseball', isGraded: 'Yes', grade: '10', gradingCompany: targetCompany,
      rookieCard: 'No', autograph: 'No', relic: 'No', serialNumbered: 'No', quantity: 1 }) };
}
for (const category of ['pokemon', 'sports_cards'] as const) {
  describe(`Cardsight complete physical-card grader identity in ${category}`, () => {
    const pairs = [...GRADING_COMPANIES_BY_CATEGORY[category].map(label => [label, label] as const), ...ALIAS_PAIRS];
    it.each(pairs)('retains exact target %s / independent provider %s through native review, signer and final valuation', async (targetCompany, providerCompany) => {
      let target: Row;
      if (category === 'pokemon') {
        mewFixture(providerCompany); target = targetWith({}, { certificationCompany: targetCompany,
          title: `2024 Pokemon Mew ex 232/091 Paldean Fates English ${targetCompany} 10` });
      } else target = sportFixture(targetCompany, providerCompany);
      const result = await route({ target });
      if (category === 'pokemon') acquired(result);
      else {
        expect(result.packet.status, diagnosis(result)).toBe('success');
        const priceRequest = requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)!;
        expect(priceRequest?.searchParams.get('grade_id'), diagnosis(result)).toBe(GRADE_ID);
      }
      signedSale(result, providerCompany);
      expect(result.packet.raw.pricing.graded[0].company_name).toBe(providerCompany);
      expect(target.certificationCompany).toBe(targetCompany);
    });
    it.each(['BVG', 'BCCG'] as const)('does not collapse genuinely distinct %s into BGS despite the same numerical grade', async providerCompany => {
      const target = category === 'pokemon' ? targetWith({}, { certificationCompany: 'BGS', title: '2024 Pokemon Mew ex 232/091 Paldean Fates BGS 10 English' })
        : sportFixture('BGS', providerCompany);
      if (category === 'pokemon') mewFixture(providerCompany);
      const result = await route({ target }); expect(result.packet.sales).toEqual([]);
      expect(result.packet.pricingContext).toHaveLength(1); expect(offline.model).not.toHaveBeenCalled(); noAuthority(result);
    });
  });
}
