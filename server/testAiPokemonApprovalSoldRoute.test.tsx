import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// Minimal synthetic scenario, not a captured packet, certification number, token,
// or live photograph verification. Only external HTTP/model, signing ENV and
// forbidden DB are replaced; route, scoring, signing, JSON, audit and SSR are real.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Pokemon Sold-Comps approval tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pokemon-sold-binding-test-only-key', appId: 'pokemon-sold-binding-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { canonicalizeIdentityApprovalTarget, canonicalizeIdentityApprovalCandidateFields } from '../shared/testAiIdentityApprovalTarget';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
const NOW = new Date('2026-12-23T12:00:00Z');
const KEY = 'pokemon-sold-binding-test-only-key';
const API_KEY = 'pokemon-sold-binding-fixture-api-key';
const TARGET_IMAGE = 'https://example.test/pokemon-sold-binding/target.jpg';
const IMAGE = 'https://example.test/pokemon-sold-binding/candidate.jpg';
const TITLE = '2019 POKEMON SUN & MOON TEAM UP #161 FULL ART/MAGIKARP & WAILORD GX PSA 10';
const TARGET_DETAILS = { cardName: 'Magikarp & Wailord', cardNumber: '161', cardType: 'GX',
  finish: 'Full Art', finishVariant: 'GX', isGraded: 'yes', language: 'English', quantity: '1',
  rarity: 'Common', setName: 'Sun & Moon', editionEra: 'Sun & Moon', year: '2019' };
const TARGET = { title: '2019 Pokemon Magikarp & Wailord', category: 'pokemon', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', condition: 'mint', itemDetails: JSON.stringify(TARGET_DETAILS) };
const CANDIDATE_DETAILS = { cardName: 'Magikarp & Wailord', cardNumber: '161', cardType: 'GX',
  finish: 'Full Art', finishVariant: 'GX', setName: 'Pokemon Sun & Moon Team Up', editionEra: 'Sun & Moon',
  year: '2019', language: 'English', gradingCompany: 'PSA', grade: '10', isGraded: 'yes', quantity: '1' };
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
  numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const DIFFERENCES = [
  { field: 'framing', targetObservation: 'Straight-on complete slab.', candidateObservation: 'Closer crop of the same slabbed card.', impact: 'Presentation-only difference.' },
  { field: 'labelTextFormatting', targetObservation: 'Label uses mixed case.', candidateObservation: 'Label uses uppercase for the same card, set and PSA 10.', impact: 'Presentation-only difference.' },
  { field: 'holderReflections', targetObservation: 'Little glare on holder.', candidateObservation: 'Holder reflects light outside the visible card identity.', impact: 'Presentation-only difference.' },
];
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, provider: Row, providerCalls: number, decision: Decision;
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; providerCalls = 0; decision = 'match';
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = wire(TARGET);
  provider = { title: TITLE, itemId: 'synthetic-pokemon-transaction-161',
    url: 'https://example.test/pokemon-sold-binding/transaction-161', soldPrice: '3499.99', soldCurrency: 'USD',
    buyingFormat: 'buyItNow', listingType: 'sold', endedAt: '2026-12-09',
    thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE, itemDetails: wire(CANDIDATE_DETAILS) };
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && (!init?.method || init.method === 'GET') && new Headers(init?.headers).get('Authorization') === `Bearer ${API_KEY}`
      && url.searchParams.get('count') === '100' && url.searchParams.get('sortOrder') === 'endedRecently'
      && url.searchParams.get('ebaySite') === 'ebay.com' && url.searchParams.get('keyword')
      && !url.searchParams.has('hydrateBoa')) {
      return Response.json({ items: ++providerCalls === 1 ? [wire(provider)] : [] });
    }
    offline.denied.push(`unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only controlled Sold-Comps provider HTTP is permitted');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const independentGrading = text.includes('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION:');
    if (index === undefined || (!independentGrading && !text.includes(provider.title)) || !text.includes(target.title)
      || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE || images[1].image_url?.url !== IMAGE) {
      offline.denied.push('unconfigured model request'); throw new Error('Unexpected Pokemon model boundary');
    }
    const match = decision === 'match';
    const review = { candidateIndex: Number(index), finalDecision: decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match
        ? 'Controlled synthetic comparison: same Magikarp & Wailord GX #161 artwork and Sun & Moon Team Up card, both visible PSA slabs with readable PSA 10 labels. Framing, label text formatting and holder reflections are presentation differences only; they do not change identity.'
        : decision === 'no_match' ? 'Controlled comparison: candidate artwork is visibly a different card despite similar title metadata.'
          : 'Controlled comparison: required card artwork and label identity cannot be resolved; retain Inconclusive.',
      visualDifferences: match ? wire(DIFFERENCES) : [],
      visualEvidence: { ...EVIDENCE, identityMatches: match, artworkMatches: match } };
    return { choices: [{ message: { content: JSON.stringify({ reviews: [review] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(2);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function acquire(image: string | null = TARGET_IMAGE, allowEmpty = false) {
  const originals = wire({ target, provider });
  const packet = wire(await caller().getSoldCompsData({ ...target,
    ...(image ? { imageUrl: image, approvalTargetImageReference: image } : {}),
    approvalTarget: wire(target), visualReviewVersion: `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}` } as any)) as Row;
  if (allowEmpty) expect(packet.error).toContain('failed minimal validation');
  else expect(packet.error ?? null).toBeNull();
  expect(packet.audit.ledger.length).toBe(allowEmpty ? 0 : 1);
  expect(wire({ target, provider })).toEqual(originals);
  const row = packet.audit.ledger[0] as Row | undefined;
  if (row) {
    expect(row.title).toBe(provider.title);
    expect(row.rawMetadata.itemDetails).toEqual(originals.provider.itemDetails);
  }
  return { packet, row, image };
}
async function finalAudit(acquired: Awaited<ReturnType<typeof acquire>>, auditTarget: Row = target) {
  const { packet, row, image } = acquired;
  const runId = 'pokemon-sold-target-binding-regression';
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId);
  expect(intake.submitted).toHaveLength(row ? 1 : 0);
  const item = { ...wire(auditTarget), ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = await caller().auditItemValuation(wire({ item, sales: intake.submitted }) as any);
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: item as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: profile.comparables }, children: createElement(TestAiCandidateMasterList, {
      listings: row ? [row] : [], sourceLabel: 'eBay Sold-Comps', targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g) ?? []).toHaveLength(row ? 1 : 0);
  return { ...acquired, intake, item, normalized, profile, html };
}
type Result = Awaited<ReturnType<typeof finalAudit>>;
const diagnostic = (result: Result) => JSON.stringify({ canonicalConflicts: canonicalizeIdentityApprovalTarget(target as any).conflicts,
  decision: result.row && candidateVisualFinalDecision(result.row), approvalFailure: result.row?.approvalFailure,
  execution: result.row?.visualExecution, sourceBlockers: result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes,
  finalUse: result.profile.comparables[0]?.valuationUse?.use.code, primaryValue: result.profile.primaryValue });
function held(result: Result) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.item as any)).toBeNull();
  for (const comparable of result.profile.comparables) expect(comparable.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).not.toContain('USED IN VALUATION');
}

describe('Pokemon Full Art plus misfiled GX through the real Sold-Comps signed route', () => {
  it('preserves originals, actual deciding Match, signed JSON approval, native rounding and USED IN VALUATION', async () => {
    const result = await finalAudit(await acquire());
    const row = result.row!, detail = diagnostic(result);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row.visualExecution).toMatchObject({ state: 'completed', hardExclusion: false,
      identity: { origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 },
      attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
    expect(row.visualDifferences).toEqual(DIFFERENCES); expect(row.visualEvidence).toMatchObject(EVIDENCE);
    expect(JSON.parse(target.itemDetails)).toEqual(TARGET_DETAILS);
    expect(provider.itemDetails).toEqual(CANDIDATE_DETAILS);
    expect(row.rawMetadata).toMatchObject({ title: TITLE, soldPrice: '3499.99', soldCurrency: 'USD', endedAt: '2026-12-09',
      itemDetails: { cardNumber: '161', finish: 'Full Art', finishVariant: 'GX' } });
    // Soft assertions keep the unchanged application running through the actual
    // final audit and renderer, reporting every boundary of the same regression.
    const canonical = canonicalizeIdentityApprovalTarget(target as any);
    expect.soft(canonical.conflicts, detail).toEqual([]);
    expect.soft(canonical.fields, detail).toMatchObject({ finish: 'full art', cardType: 'gx', cardNumber: '161', grade: '10' });
    expect.soft(canonicalizeIdentityApprovalCandidateFields('pokemon', wire(CANDIDATE_DETAILS)).conflicts, detail).toEqual([]);
    expect.soft(row.approvalFailure?.code, detail).not.toBe('APPROVAL_TARGET_BINDING_INVALID');
    expect.soft(row.identityApproval, detail).toMatchObject({ status: 'approved', origin: 'server_final_visual',
      verdict: 'match', decidingPass: 'initial', targetFields: { finish: 'full art', cardType: 'gx', grade: '10' } });
    expect.soft(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified, detail).toBe(true);
    expect.soft(getVerifiedIdentityApproval(result.normalized[0], result.item as any), detail).not.toBeNull();
    expect.soft(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes, detail).not.toContain('REQUIRED_APPROVAL_MISSING');
    expect.soft(result.normalized[0]?.analysisIntake?.sourceAdmission?.approvalFailure?.code, detail).not.toBe('APPROVAL_TARGET_BINDING_INVALID');
    expect.soft(row.price, detail).toBe(3499.99);
    expect.soft(result.normalized[0]?.price, detail).toBe(3499.99);
    expect.soft(result.profile.primaryValue, detail).toBe(Math.round(3499.99));
    expect.soft(result.profile.authoritativeSaleCount, detail).toBe(1);
    expect.soft(result.profile.comparables[0]?.valuationUse?.use.code, detail).toBe('CURRENT_SALES_PRIMARY');
    expect.soft(result.html.includes('USED IN VALUATION'), detail).toBe(true);
    expect.soft(result.html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g) ?? [], detail).toHaveLength(1);
    if (process.env.POKEMON_SOLD_ROUTE_SSR_ARTIFACT === '1') {
      expect(result.html).not.toMatch(/<script\b|provenanceToken|identityApproval|pokemon-sold-binding-(?:test-only-key|fixture-api-key)/i);
      mkdirSync('/tmp/pokemon-target-binding', { recursive: true });
      writeFileSync('/tmp/pokemon-target-binding/rendered-sold.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Controlled Pokemon Sold-Comps fixture</title></head><body><h1>Controlled offline route — not live photo verification</h1>${result.html}</body></html>\n`);
    }
  });

  it('keeps a genuine Full Art plus Reverse Holo target finish hold with an informative producer code', async () => {
    target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, finishVariant: 'Reverse Holo' });
    const result = await finalAudit(await acquire()); held(result);
    expect(canonicalizeIdentityApprovalTarget(target as any).conflicts).toContain('conflicting finish');
    expect(result.row?.identityApproval).toBeUndefined();
    const codes = [result.row?.approvalFailure?.code, result.row?.visualExecution?.reasonCode,
      ...(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes ?? [])];
    expect(codes).toEqual(expect.arrayContaining([expect.stringMatching(/APPROVAL_TARGET_BINDING_INVALID|declared_identity_conflict|universal_pre_visual_hold|outer_metadata_hold/)]));
  });

  it('keeps a genuine opposing VMAX mechanic restrictive despite a controlled Match being available', async () => {
    provider.title = TITLE.replace('WAILORD GX', 'WAILORD VMAX');
    provider.itemDetails.cardType = 'VMAX'; provider.itemDetails.finishVariant = 'VMAX';
    const result = await finalAudit(await acquire()); held(result);
    expect(result.row?.identityApproval).toBeUndefined(); expect(result.row?.visualExecution?.hardExclusion).toBe(true);
    expect(offline.model).not.toHaveBeenCalled();
    expect(JSON.stringify(result.row?.evidenceReasons ?? [])).toMatch(/mechanic|card.?type|VMAX/i);
  });

  it('rejects replay of the actual signed approval after grade or card number changes after review', async () => {
    const acquired = await acquire();
    // This must be a real route-issued approval, never an invented/re-signed token.
    expect(acquired.row?.identityApproval, JSON.stringify(acquired.row?.approvalFailure)).toMatchObject({ status: 'approved' });
    expect(verifyCanonicalObservation(wire(acquired.row!), { now: NOW, signingKey: KEY }).verified).toBe(true);
    for (const changed of [{ ...target, grade: '9' }, { ...target, itemDetails: JSON.stringify({ ...TARGET_DETAILS, cardNumber: '162' }) }]) {
      const result = await finalAudit(acquired, changed); held(result);
      expect(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
      expect(candidateVisualFinalDecision(result.row!)).toBe('match');
    }
    expect(offline.model).toHaveBeenCalledTimes(1);
  });

  it.each<Decision>(['no_match', 'inconclusive'])('never replaces the actual deciding %s with metadata agreement', async value => {
    decision = value; const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row!)).toBe(value);
    expect(result.row?.identityApproval).toBeUndefined();
  });

  it('does not invent approval with a missing target image', async () => {
    const result = await finalAudit(await acquire(null)); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row?.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row!)).toBeUndefined();
    expect(result.row?.visualExecution?.reasonCode).toBe('target_image_unavailable');
  });

  it.each([
    { name: 'invalid sale date', patch: { endedAt: 'not-a-date' }, code: 'INVALID_DATE' },
    { name: 'future sale date', patch: { endedAt: '2027-01-01' }, code: 'INVALID_DATE' },
    { name: 'non-USD currency', patch: { soldCurrency: 'EUR' }, code: 'UNSUPPORTED_CURRENCY' },
    { name: 'non-positive price', patch: { soldPrice: '0' }, code: 'INVALID_PRICE' },
  ])('retains the existing $name financial safeguard', async ({ patch, code }) => {
    Object.assign(provider, patch);
    const emptyAtIngress = code === 'INVALID_PRICE';
    const result = await finalAudit(await acquire(TARGET_IMAGE, emptyAtIngress)); held(result);
    expect(result.row?.identityApproval).toBeUndefined();
    if (emptyAtIngress) {
      expect(offline.model).not.toHaveBeenCalled();
      expect(result.packet.retrievalCoverage.some((receipt: Row) => receipt.rejected > 0 || Object.keys(receipt.rejectionCounts ?? {}).length > 0)).toBe(true);
    } else expect(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes).toContain(code);
  });
});
