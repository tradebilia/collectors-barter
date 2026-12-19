import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Only external HTTP/model responses, signing configuration and forbidden DB access
// are isolated. Goldin acquisition/parsing, routing, policy, signatures and audit are real.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Goldin quantity route tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'goldin-quantity-offline-key', appId: 'goldin-quantity-offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { analysisMarketSaleTransportSchema, testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const NOW = new Date('2026-12-18T21:48:46.397Z');
const KEY = 'goldin-quantity-offline-key';
const TARGET_IMAGE = 'https://example.test/goldin-quantity/target.jpg';
const TITLE = '1980 Topps #482 Rickey Henderson Signed Rookie Card - PSA NM 7, PSA/DNA GEM MT 10';
const DESCRIPTION = 'Presented is one of more than 4,000 items in our 2022 Jackie Robinson 75th Anniversary Auction, closing between April 30 and May 2, 2022.';
const DATE = '2025-02-16T03:30:05.826Z';
const TARGET = { title: '1980 Topps Rickey Henderson #482', category: 'sports_cards', itemType: 'single_card',
  grade: '7.00', certificationCompany: 'PSA', itemDetails: JSON.stringify({ year: '1980', sport: 'Baseball',
    manufacturer: 'Topps', setName: 'Topps', player: 'Rickey Henderson', cardNumber: '482', autograph: 'yes', isGraded: 'yes' }) };
const SIGNED = { signature: 'hand_signed', label: 'autograph_authenticated',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7 PSA/DNA AUTO 10',
  observation: 'Controlled fixture: added blue hand ink is distinct from the printed facsimile; the label separately grades the physical card NM 7 and authenticates its autograph AUTO 10.' };
const PRINTED = { signature: 'printed_facsimile_only', label: 'ordinary_card_grade',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7',
  observation: 'Controlled fixture: only the printed facsimile signature is visible; no added hand ink or autograph authentication is present.' };
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any,
  req: { headers: {} } as any, res: {} as any });
let lots: Row[];
let decision: 'match' | 'no_match' | 'inconclusive';
let requestedModelCalls: number;
const image = (index: number) => `https://example.test/goldin-quantity/${index}.jpg`;

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; requestedModelCalls = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('DATABASE_URL', '');
  for (const method of ['info', 'log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  lots = [0, 5, 33].map(index => ({ lot_id: `quantity-fixture-${index}`, meta_slug: `quantity-fixture-${index}`,
    title: index === 0 ? TITLE : index === 5 ? '1980 Topps #482 Rickey Henderson Rookie Card - PSA NM 7'
      : index === 33 ? '1980 Topps #482 Rickey Henderson Signed Rookie Card - PSA/DNA 10 Auto'
      : `1981 Topps #482 Rickey Henderson Signed Rookie Card PSA NM 8 AUTO 10`,
    description: index === 5 || index === 33 ? DESCRIPTION : '', status: 'Completed_Sold',
    current_price: index === 0 ? 700 : index === 5 ? 210 : index === 33 ? 420 : 100 + index,
    buyer_premium: index === 0 ? 22 : 0, end_timestamp: index === 0 ? DATE : '2022-05-02T02:30:15.546Z',
    image_url: image(index) }));
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.href === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      expect(body.search.keyword).toContain('Henderson');
      return Response.json({ searchalgolia: { lots: wire(lots) } });
    }
    if (url.origin === 'https://lot-retrieval-bidder.api.prod.goldin.com' && (!init?.method || init.method === 'GET')) {
      const lot = lots.find(row => url.pathname === `/api/meta_slug/${row.meta_slug}`);
      if (lot) return Response.json({ lot: wire(lot) });
    }
    offline.denied.push(`Unexpected HTTP ${url.origin}${url.pathname}`);
    throw new Error('No live HTTP is permitted in Goldin quantity regressions');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    requestedModelCalls++;
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url');
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const candidateIndex = Number(text.match(/CANDIDATE (\d+)/)?.[1]);
    expect(images).toHaveLength(2); expect(images[0].image_url.url).toBe(TARGET_IMAGE);
    const index = lots.findIndex(lot => lot.image_url === images[1].image_url.url);
    expect(index).toBeGreaterThanOrEqual(0);
    const finalDecision = index === 0 ? decision : 'no_match';
    const candidate = finalDecision === 'no_match' ? PRINTED : SIGNED;
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex,
      finalDecision, verdict: finalDecision === 'match' ? 'match' : finalDecision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: finalDecision === 'match' ? 'Controlled fixture confirms the same Rickey Henderson #482, PSA physical grade 7, and added hand autograph. Holder layout is presentation only.'
        : finalDecision === 'no_match' ? 'Controlled fixture shows no added hand autograph on the candidate, unlike the signed target.'
          : 'Controlled fixture cannot resolve the signature evidence; retain Inconclusive.',
      visualDifferences: finalDecision === 'no_match' ? [{ field: 'autograph', targetObservation: SIGNED.observation,
        candidateObservation: PRINTED.observation, impact: 'Material added-hand-autograph difference.' }] : [],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true,
        varietyMatches: true, autographAssessment: { target: SIGNED, candidate } } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); expect(requestedModelCalls).toBeLessThanOrEqual(20); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

async function acquire(targetImage: string | null = TARGET_IMAGE, expandAudit = false) {
  const original = wire(lots);
  const packet = wire(await caller().getSpecialistMarketplaceData({ ...TARGET, sourceId: 'goldin',
    ...(targetImage ? { imageUrl: targetImage } : {}), visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION } as any)) as Row;
  expect(packet.status).toBe('success'); expect(lots).toEqual(original);
  if (expandAudit) {
    // Three actual source-route rows plus independently retained, unverified
    // diagnostics exercise the original 50-row audit without 47 unrelated reviews.
    const extras = Array.from({ length: 47 }, (_, i) => ({ sourceId: 'goldin',
      title: `Unverified diagnostic ${i}`, url: `https://goldin.co/item/unverified-diagnostic-${i}`,
      price: null, date: null, currency: null, lotQuantity: null, evidenceDisposition: 'context_only' }));
    packet.context = [...packet.context, ...extras];
  }
  const runId = 'goldin-quantity-regression';
  const intake = buildItemAuditSubmission([{ id: 'goldin', label: 'Goldin', kind: 'market_completed', packet }], runId);
  expect(intake.submitted).toHaveLength(expandAudit ? 50 : 3); expect(intake.omitted).toBe(0);
  if (expandAudit) {
    const held = [5, 33].map(index => intake.submitted.find((row: Row) => row.url.endsWith(`/quantity-fixture-${index}`)));
    const ordered = intake.submitted.filter(row => !held.includes(row));
    ordered.splice(5, 0, held[0]); ordered.splice(33, 0, held[1]);
    intake.submitted.splice(0, intake.submitted.length, ...ordered);
  }
  const matched = intake.submitted.find((row: Row) => row.url.endsWith('/quantity-fixture-0'));
  expect(matched).toBeDefined();
  const target = { ...TARGET, ...(targetImage ? { approvalTargetImageReference: targetImage } : {}) };
  return { packet, intake, target, matched, runId };
}
async function audit(result: Awaited<ReturnType<typeof acquire>>, submitted = result.intake.submitted) {
  const before = wire(submitted), http = offline.fetch.mock.calls.length, model = offline.model.mock.calls.length;
  const response = await caller().auditItemValuation(wire({ item: result.target, sales: submitted }) as any);
  expect(submitted).toEqual(before); expect(offline.fetch).toHaveBeenCalledTimes(http); expect(offline.model).toHaveBeenCalledTimes(model);
  expect(response.snapshot.profile.comparables).toHaveLength(submitted.length);
  return response;
}
function finalMatch(response: Row) { return response.snapshot.profile.comparables.find((row: Row) => row.url.endsWith('/quantity-fixture-0')); }
function codes(response: Row) { return response.snapshot.profile.comparables.map((row: Row) => row.valuationUse?.use.code); }
function render(result: Awaited<ReturnType<typeof acquire>>, response: Row, submitted = result.intake.submitted) {
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: result.runId, submitted, analysisRunId: response.analysisRunId,
    finalRows: response.snapshot.profile.comparables }, children: createElement(TestAiCandidateMasterList,
      { listings: result.intake.sources[0].rows, sourceLabel: 'Goldin', targetImageUrl: TARGET_IMAGE }) }));
}

describe('Goldin auction inventory quantity through the real HTTP adapter and final audit', { timeout: 30_000 }, () => {
  it('keeps auction inventory unknown and sends the exact-title $854 signed Match to historic, not current value', async () => {
    const result = await acquire(TARGET_IMAGE, true);
    expect(result.matched).toMatchObject({ title: TITLE, price: 854, currency: 'USD', date: DATE,
      lotQuantity: null, visualReviewFinalDecision: 'match' });
    for (const index of [5, 33]) {
      const row = result.intake.submitted.find((entry: Row) => entry.url.endsWith(`/quantity-fixture-${index}`));
      expect(row.description).toBe(DESCRIPTION); expect(row.lotQuantity).toBeNull();
    }
    const verified = verifyCanonicalObservation(wire(result.matched), { now: NOW, signingKey: KEY });
    expect(verified.verified).toBe(true); expect(getVerifiedIdentityApproval(verified.sale, result.target, TARGET_IMAGE)).not.toBeNull();
    const response = await audit(result);
    const normalized = normalizeAnalysisMarketSales(wire(result.intake.submitted), NOW, { target: result.target, signingKey: KEY });
    expect(normalized.find(row => row.url?.endsWith('/quantity-fixture-0'))).toMatchObject({ price: 854, lotQuantity: null });
    expect(candidateFinalDecision(finalMatch(response)).code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(finalMatch(response)?.valuationUse.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(response.snapshot.profile.primaryValue).toBeNull(); expect(response.snapshot.profile.authoritativeSaleCount).toBe(0);
    const html = render(result, response);
    expect(html).toContain('HISTORIC_MARKET_CONTEXT'); expect(html).not.toContain('VALUATION NOT RUN');
    expect(html.match(/data-candidate-card="true"/g)).toHaveLength(50);
  });
  it('does not let the two retained zero-quantity held rows abort the other 48 candidates', async () => {
    const result = await acquire(TARGET_IMAGE, true);
    const submitted = wire(result.intake.submitted);
    for (const index of [5, 33]) submitted.find((entry: Row) => entry.url.endsWith(`/quantity-fixture-${index}`)).lotQuantity = 0;
    expect(submitted.filter((entry: Row) => entry.lotQuantity === 0)).toHaveLength(2);
    expect(submitted.flatMap((row: Row, index: number) => row.lotQuantity === 0 ? [index] : [])).toEqual([5, 33]);
    const response = await audit(result, submitted);
    expect(finalMatch(response)?.valuationUse.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    for (const index of [5, 33]) {
      const held = response.snapshot.profile.comparables.find((entry: Row) => entry.url.endsWith(`/quantity-fixture-${index}`));
      expect(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']).not.toContain(held?.valuationUse?.use.code);
    }
    expect(codes(response).filter((code: string) => code === 'HISTORIC_MARKET_CONTEXT')).toHaveLength(1);
    const html = render(result, response, submitted);
    expect(html).toContain('HISTORIC_MARKET_CONTEXT'); expect(html).not.toContain('VALUATION NOT RUN');
  });
  it.each([0, -1, 0.5, 'unknown', '2 or 3'])('retains malformed diagnostic scalar %s without creating sale authority', async quantity => {
    const result = await acquire(), submitted = wire(result.intake.submitted);
    const row = submitted.find((entry: Row) => entry.url.endsWith('/quantity-fixture-5'));
    row.lotQuantity = quantity; delete row.provenanceToken; row.evidenceDisposition = 'valuation_eligible';
    const response = await audit(result, submitted);
    expect(finalMatch(response)?.valuationUse.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    const held = response.snapshot.profile.comparables.find((entry: Row) => entry.url === row.url);
    expect(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']).not.toContain(held?.valuationUse?.use.code);
    expect(submitted.find((entry: Row) => entry.url === row.url).lotQuantity).toBe(quantity);
  });
  it('still allows a recent verified matching sale into current valuation', async () => {
    lots[0].end_timestamp = '2026-11-30T00:00:00.000Z';
    const result = await acquire(), response = await audit(result);
    expect(finalMatch(response)?.valuationUse.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(response.snapshot.profile.primaryValue).toBe(854); expect(response.snapshot.profile.authoritativeSaleCount).toBe(1);
  });
  it.each([
    { name: 'non-positive price', patch: { current_price: 0 } },
    { name: 'invalid date', patch: { end_timestamp: 'not-a-date' } },
    { name: 'non-completed status', patch: { status: 'Active' } },
  ])('does not bypass the independent $name gate', async ({ patch }) => {
    Object.assign(lots[0], patch);
    const result = await acquire(), response = await audit(result);
    expect(['HISTORIC_MARKET_CONTEXT', 'CURRENT_SALES_PRIMARY']).not.toContain(finalMatch(response)?.valuationUse.use.code);
    expect(response.snapshot.profile.primaryValue).toBeNull();
  });
  it.each(['no_match', 'inconclusive'] as const)('does not promote a %s to historic or current value', async value => {
    decision = value;
    const result = await acquire(), response = await audit(result);
    expect(['HISTORIC_MARKET_CONTEXT', 'CURRENT_SALES_PRIMARY']).not.toContain(finalMatch(response)?.valuationUse.use.code);
    expect(response.snapshot.profile.primaryValue).toBeNull();
  });
  it('cannot admit a Match without the actual target image approval binding', async () => {
    const result = await acquire(null), response = await audit(result);
    expect(['HISTORIC_MARKET_CONTEXT', 'CURRENT_SALES_PRIMARY']).not.toContain(finalMatch(response)?.valuationUse.use.code);
  });
  it('preserves a genuine signed two-card lot and never guesses a per-card price', async () => {
    lots[0].title = TITLE + ' Lot of 2 Cards'; lots[0].lotQuantity = 2;
    const result = await acquire(), response = await audit(result);
    const row = finalMatch(response);
    expect(row.lotQuantity).toBe(2); expect(row.price).toBe(854);
    expect(['HISTORIC_MARKET_CONTEXT', 'CURRENT_SALES_PRIMARY']).not.toContain(row.valuationUse.use.code);
  });
  it('cannot erase a genuine signed two-card quantity with a zero browser diagnostic', async () => {
    lots[0].title = TITLE + ' Lot of 2 Cards'; lots[0].lotQuantity = 2;
    const result = await acquire(), submitted = wire(result.intake.submitted);
    const row = submitted.find((entry: Row) => entry.url.endsWith('/quantity-fixture-0'));
    row.lotQuantity = 0; row.evidenceDisposition = 'valuation_eligible'; row.visualReviewFinalDecision = 'match';
    const response = await audit(result, submitted), final = finalMatch(response);
    expect(final.lotQuantity).toBe(2); expect(final.price).toBe(854);
    expect(['HISTORIC_MARKET_CONTEXT', 'CURRENT_SALES_PRIMARY']).not.toContain(final.valuationUse.use.code);
  });
  it.each(['price', 'title', 'date'])('uses signed %s rather than an unsigned browser replacement', async field => {
    const result = await acquire(), submitted = wire(result.intake.submitted);
    const row = submitted.find((entry: Row) => entry.url.endsWith('/quantity-fixture-0'));
    row[field] = field === 'price' ? 1 : field === 'date' ? '2026-12-01T00:00:00Z' : 'Different card';
    const response = await audit(result, submitted), final = finalMatch(response);
    expect(final).toMatchObject({ title: TITLE, price: 854, date: DATE });
    expect(final.valuationUse.use.code).toBe('HISTORIC_MARKET_CONTEXT');
  });
  it('requires a valid signature even if a browser supplies Match and positive financial fields', async () => {
    const result = await acquire(), submitted = wire(result.intake.submitted);
    submitted.find((entry: Row) => entry.url.endsWith('/quantity-fixture-0')).provenanceToken += 'tampered';
    const response = await audit(result, submitted);
    expect(['HISTORIC_MARKET_CONTEXT', 'CURRENT_SALES_PRIMARY']).not.toContain(finalMatch(response)?.valuationUse.use.code);
  });
  it('leaves the shared trade transport positive-only and retains admin and audit-cap restrictions', async () => {
    expect(analysisMarketSaleTransportSchema.safeParse({ lotQuantity: 0 }).success).toBe(false);
    expect(analysisMarketSaleTransportSchema.safeParse({ lotQuantity: 2 }).success).toBe(true);
    expect(analysisMarketSaleTransportSchema.safeParse({ lotQuantity: null }).success).toBe(true);
    await expect(caller('user').auditItemValuation({ item: TARGET, sales: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(caller().auditItemValuation({ item: TARGET, sales: Array.from({ length: 121 }, () => ({})) })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
