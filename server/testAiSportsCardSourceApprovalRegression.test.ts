import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Replace only external acquisition/model/DB boundaries. Routes, final reviewer,
// canonical signer/verifier, normalization, private approval and scorer are real.
const offline = vi.hoisted(() => ({ card: vi.fn(), cardsight: vi.fn(), model: vi.fn(), fetch: vi.fn(),
  db: vi.fn(() => { throw new Error('Source approval regression forbids DB'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'source-approval-regression-offline-key', appId: 'source-approval-regression' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./theCardApi', () => ({ lookupTheCardApi: offline.card }));
vi.mock('./cardsightAi', () => ({ lookupCardsightAi: offline.cardsight,
  splitCardsightMarketplacePartitions: (listings: any[]) => ({ primary: listings, secondary: [] }) }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';
import { extractIdentityState } from './testAiIdentityState';
import { canonicalizeIdentityApprovalTarget } from '../shared/testAiIdentityApprovalTarget';
import { readServerNormalizationReport } from '../shared/testAiValuationUse';
import { TestAiCandidateStatus } from '../client/src/components/TestAiCandidateStatus';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

type Row = Record<string, any>;
const NOW = new Date('2026-11-09T12:00:00.000Z');
const KEY = 'source-approval-regression-offline-key';
const IMAGE = 'https://example.test/stage6/source-target.jpg';
const CARD = { title: '1996 Topps Kobe Bryant #138 PSA 10', category: 'sports_cards', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', imageUrl: IMAGE,
  itemDetails: JSON.stringify({ year: '1996', manufacturer: 'Topps', player: 'Kobe Bryant', cardNumber: '138' }) };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const reports: Row[] = [];
let decision = 'match';
let recoveringImage = false;
function providerRow(id: string, patch: Row = {}) {
  return { title: CARD.title, saleId: id, lotId: id, id, price: 120, currency: 'USD', date: '2026-11-01T00:00:00.000Z',
    url: `https://synthetic.invalid/lot/${id}`, imageUrl: `https://example.test/stage6/${id}.jpg`,
    completed: true, confirmed: true, saleStatus: 'completed', priceBasis: 'sold', identityMatched: true,
    valuationEligible: true, raw: { sentinel: `actual-raw-${id}` }, ...patch };
}
function result(row: Row) { return { status: 'success', query: 'unchanged synthetic acquisition query', sales: [row], context: [], activeListings: [], messages: [], raw: {} }; }
async function acquire(source: 'card' | 'cardsight' = 'card', patch: Row = {}, target: Row = CARD) {
  const row = providerRow('approval-regression', source === 'card' ? { platform: 'eBay', ...patch }
    : { sourceId: 'cardsight_ai', marketplace: 'ebay', sourceEndpoint: 'pricing', listingType: 'auction',
      completed: true, saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included', ...patch });
  const original = wire(row), originalTarget = wire(target);
  offline[source].mockResolvedValue(result(row));
  const response = await (source === 'card' ? caller().getTheCardApiData(target as any) : caller().getCardsightAiData(target as any)) as Row;
  expect(row).toEqual(original); expect(target).toEqual(originalTarget);
  expect(offline[source]).toHaveBeenCalledWith(target);
  return wire([...response.sales, ...response.context][0]) as Row;
}
function inspect(sale: Row, target: Row = CARD, label = 'control') {
  const verification = verifyCanonicalObservation(wire(sale), { now: NOW, signingKey: KEY });
  const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: KEY, target: target as any, category: target.category });
  const profile = buildMarketProfile(target as any, [normalized.sale], null, NOW);
  const final = profile.comparables[0];
  reports.push({ label, verified: verification.verified,
    approvalWithActualTargetImageBeforeNormalization: Boolean(getVerifiedIdentityApproval(verification.sale, target, target.imageUrl)),
    approvalWithBindingFieldBeforeNormalization: Boolean(getVerifiedIdentityApproval(verification.sale, target, target.approvalTargetImageReference)),
    approvalWithActualTargetImageAfterNormalization: Boolean(getVerifiedIdentityApproval(normalized.sale, target, target.imageUrl)),
    targetCanonicalFields: canonicalizeIdentityApprovalTarget(target).fields,
    targetIdentityState: extractIdentityState(target), candidateIdentityState: extractIdentityState({ actualCategory: target.category,
      title: verification.sale.title, itemDetails: JSON.stringify(verification.sale.normalizedStructuredMetadata ?? {}) }),
    signedFacts: { title: verification.sale.title, saleForm: verification.sale.saleForm, lotQuantity: verification.sale.lotQuantity,
      sourceEndpoint: verification.sale.sourceEndpoint, listingType: verification.sale.listingType },
    normalizationReport: readServerNormalizationReport(normalized.sale), approvalFailure: final?.valuationUse?.sourceAdmission?.approvalFailure ?? null,
    identityAdmission: final?.identityAdmission, finalUse: final?.valuationUse?.use, primaryValue: profile.primaryValue });
  return { verification, normalized, profile, final };
}
function held(value: ReturnType<typeof inspect>) {
  expect(value.profile.primaryValue).toBeNull(); expect(value.profile.authoritativeSaleCount).toBe(0);
  expect(value.final?.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(value.final?.valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
}

beforeEach(() => {
  vi.clearAllMocks(); decision = 'match'; recoveringImage = false;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.stubEnv('DATABASE_URL', '');
  offline.card.mockImplementation(() => { throw new Error('Unconfigured external Card API'); });
  offline.cardsight.mockImplementation(() => { throw new Error('Unconfigured external Cardsight'); });
  offline.fetch.mockImplementation(async (input: unknown) => {
    expect(recoveringImage).toBe(true); expect(String(input)).toBe('https://showme.cards/cardsight-url-only');
    return { ok: true, status: 200, url: String(input), headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => '<html><head><meta property="og:image" content="https://images.example.test/cardsight-url-only.jpg"></head></html>' };
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    expect(index).toBeDefined();
    expect(parts.some((part: Row) => part.type === 'image_url' && part.image_url?.url === IMAGE)).toBe(true);
    expect(parts.filter((part: Row) => part.type === 'image_url').length).toBeGreaterThanOrEqual(2);
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index), finalDecision: decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: 'Synthetic deciding pixels confirm card identity and grading label.', visualDifferences: [],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: decision !== 'no_match', artworkMatches: decision !== 'no_match' } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.db).not.toHaveBeenCalled(); if (!recoveringImage) expect(offline.fetch).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); }
});
afterAll(() => {
  if (!process.env.SOURCE_APPROVAL_REGRESSION_RESULTS_DIR) return;
  mkdirSync(process.env.SOURCE_APPROVAL_REGRESSION_RESULTS_DIR, { recursive: true });
  writeFileSync(`${process.env.SOURCE_APPROVAL_REGRESSION_RESULTS_DIR}/witness.json`, JSON.stringify(reports, null, 2) + '\n');
});

describe('Sports Cards source approval survives actual-target-image fallback', () => {
  const cases = [
    { label: 'Card API eBay current', source: 'card', patch: {}, historic: false },
    { label: 'Card API Goldin current', source: 'card', patch: { platform: 'Goldin' }, historic: false },
    { label: 'Card API eBay historic', source: 'card', patch: { date: '2024-01-15T00:00:00.000Z' }, historic: true },
    { label: 'Cardsight current', source: 'cardsight', patch: {}, historic: false },
    { label: 'Cardsight recovered image', source: 'cardsight', patch: { url: 'https://showme.cards/cardsight-url-only', imageUrl: null, imageUrls: [] }, historic: false },
    { label: 'Cardsight historic', source: 'cardsight', patch: { date: '2024-01-15T00:00:00.000Z' }, historic: true },
    { label: 'Cardsight high-value sale', source: 'cardsight', patch: { price: 360_000 }, historic: false },
  ] as const;
  it.each(cases)('$label retains real private approval, unchanged identity facts and correct destination', async ({ label, source, patch, historic }) => {
    recoveringImage = label === 'Cardsight recovered image';
    const sale = await acquire(source, patch);
    const target = label === 'Cardsight high-value sale' ? { ...CARD, statedTradeValue: 100_000 } : CARD;
    const checked = inspect(sale, target, label);
    expect(checked.verification.verified).toBe(true);
    expect(getVerifiedIdentityApproval(checked.verification.sale, CARD, IMAGE)).not.toBeNull();
    expect(extractIdentityState(CARD)).toMatchObject({ state: 'graded', grade: '10', grader: 'psa', autograph: 'unknown', lot: false, transactionQuantity: null });
    expect(extractIdentityState({ actualCategory: CARD.category, title: checked.verification.sale.title,
      itemDetails: JSON.stringify(checked.verification.sale.normalizedStructuredMetadata ?? {}) }).autograph).toBe('unknown');
    expect(canonicalizeIdentityApprovalTarget(CARD).fields).not.toHaveProperty('autograph');
    expect(canonicalizeIdentityApprovalTarget(CARD).fields).not.toHaveProperty('sport');
    expect(canonicalizeIdentityApprovalTarget(CARD).fields).not.toHaveProperty('lotQuantity');
    expect(checked.verification.sale).toMatchObject({ title: CARD.title, saleForm: null, lotQuantity: null });
    expect(offline.model).toHaveBeenCalled();
    expect(checked.normalized.valuationEligible).toBe(!historic);
    expect(readServerNormalizationReport(checked.normalized.sale)?.sourceAdmission.blockerCodes).toEqual(historic ? ['HISTORICAL_DATE'] : []);
    expect(getVerifiedIdentityApproval(checked.normalized.sale, CARD, IMAGE)).not.toBeNull();
    expect(checked.final?.valuationUse?.use.code).toBe(historic ? 'HISTORIC_MARKET_CONTEXT' : 'CURRENT_SALES_PRIMARY');
    expect(candidateFinalDecision(checked.final as any).code).toBe(historic ? 'HISTORIC_MARKET_CONTEXT' : 'CURRENT_SALES_PRIMARY');
    expect(checked.profile.authoritativeSaleCount).toBe(historic ? 0 : 1);
    expect(checked.profile.primaryValue).toBe(historic ? null : (patch as Row).price ?? 120);
    if (source === 'cardsight') expect(checked.normalized.sale).toMatchObject({ sourceEndpoint: 'pricing', listingType: 'auction' });
    expect(renderToStaticMarkup(createElement(TestAiCandidateStatus, { listing: sale }))).toContain('confirmed completed-sale evidence');
  });
  it('explicit binding remains authoritative rather than falling through to a matching display image', async () => {
    const sale = await acquire();
    const matching = inspect(sale, { ...CARD, approvalTargetImageReference: IMAGE }, 'explicit matching binding');
    expect(matching.profile.primaryValue).toBe(120);
    held(inspect(sale, { ...CARD, approvalTargetImageReference: 'https://example.test/changed.jpg' }, 'explicit mismatched binding'));
    held(inspect(sale, { ...CARD, approvalTargetImageReference: '' }, 'explicit empty binding'));
  });
  it.each(['missing', 'changed', 'target', 'unsigned', 'public-overlay', 'tampered-currency', 'tampered-source', 'tampered-date'])('%s cannot manufacture or replay private approval', async attack => {
    const sale = await acquire(); let target: Row = wire(CARD);
    if (attack === 'missing') delete target.imageUrl;
    if (attack === 'changed') target.imageUrl = 'https://example.test/changed.jpg';
    if (attack === 'target') target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), cardNumber: '139' });
    if (['unsigned', 'public-overlay'].includes(attack)) delete sale.provenanceToken;
    if (attack === 'public-overlay') { sale.metadataMatchScore = 98; sale.evidenceDisposition = 'valuation_eligible'; sale.visualReviewStatus = 'match'; }
    if (attack.startsWith('tampered-')) {
      const [encoded, signature] = sale.provenanceToken.split('.');
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (attack === 'tampered-currency') payload.facts.currency = 'GBP';
      if (attack === 'tampered-source') payload.facts.sourceId = 'goldin';
      if (attack === 'tampered-date') payload.facts.date = '2026-11-08T00:00:00.000Z';
      sale.provenanceToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    }
    held(inspect(sale, target, attack));
  });
  it('a missing original target image stays held at metadata score 98 without model dispatch', async () => {
    const target: Row = { ...CARD }; delete target.imageUrl;
    const sale = await acquire('card', {}, target); sale.metadataMatchScore = 98;
    expect(offline.model).not.toHaveBeenCalled(); expect(sale.identityApproval).toBeUndefined();
    held(inspect(sale, target, 'missing dispatch image score 98'));
  });
  it.each(['no_match', 'inconclusive'])('actual deciding %s cannot create approval through the image fallback', async mode => {
    decision = mode; const sale = await acquire(); expect(offline.model).toHaveBeenCalled();
    expect(sale.identityApproval).toBeUndefined(); held(inspect(sale, CARD, mode));
  });
});
