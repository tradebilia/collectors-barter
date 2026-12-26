import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Entirely synthetic, offline fixtures: no captured packet, certification ID,
// owner information or live photograph proof. Only external HTTP/model, test-only
// signing ENV and forbidden DB are mocked. Routing, scoring, review parsing,
// canonical signing/verification, JSON, final audit and React SSR remain real.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Pokemon discovery route tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pokemon-discovery-test-only-key', appId: 'pokemon-discovery-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter, buildSoldCompsQueryCandidates } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, pokemonVisualCap, pokemonVisualScore } from './testAiVisualSourceFilter';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
type PrimaryMode = 'empty' | 'sale' | 'rejected' | 'mixed_rejected' | '401' | '429' | '500' | 'transport' | 'malformed' | 'shape';
const NOW = new Date('2026-12-26T12:00:00Z');
const KEY = 'pokemon-discovery-test-only-key';
const API_KEY = 'pokemon-discovery-fixture-api-key';
const TARGET_IMAGE = 'https://example.test/pokemon-discovery/target.jpg';
const IMAGE = 'https://example.test/pokemon-discovery/candidate.jpg';
const PRIMARY = '2024 EX Series Mew Ex 232 Holo Regular English CGC 10';
const CORE = 'Mew Ex 232 Paldean Fates CGC 10';
const TITLE = '2024 Mew Ex 232/091 Paldean Fates Holo English CGC 10';
const TARGET_DETAILS = { cardName: 'Mew Ex', cardNumber: '232', setName: 'Paldean Fates',
  year: '2024', editionEra: 'EX Series', finish: 'Holo', cardType: 'Regular', language: 'English',
  isGraded: 'yes', quantity: '1' };
const TARGET = { title: '2024 Pokemon Mew Ex', category: 'pokemon', itemType: 'single_card',
  grade: '10', certificationCompany: 'CGC', condition: 'mint', itemDetails: JSON.stringify(TARGET_DETAILS) };
// Independently supplied compatible originals, not a proposed Regular/ex
// equivalence. The provider independently declares the same Regular class.
const CANDIDATE_DETAILS = { cardName: 'Mew Ex', cardNumber: '232/091', setName: 'Paldean Fates',
  year: '2024', editionEra: 'EX Series', finish: 'Holo', cardType: 'Regular', language: 'English',
  gradingCompany: 'CGC', grade: '10', isGraded: 'yes', quantity: '1' };
// No Sports-only graderVisible/numericGradeVisible observations are invented.
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, gradeMatches: true,
  rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const DIFFERENCES = [{ field: 'framing', targetObservation: 'Straight-on synthetic slab photo.',
  candidateObservation: 'Closer synthetic slab crop.', impact: 'Presentation-only difference, not card identity.' }];
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
let target: Row, provider: Row, primaryMode: PrimaryMode, decision: Decision, fallbackRows: Row[], requests: URL[];

function definition(item = target) { return buildMarketplaceSearchDefinition({ ...item, itemDetails: JSON.parse(item.itemDetails) }); }
function legacyQueries(item = target) {
  const standard = definition(item);
  return buildSoldCompsQueryCandidates(standard.query, { preserveGrade: item.category === 'sports_cards',
    fallbackQueries: standard.fallbackQueries, prioritizeFallbackQueries: item.category === 'autographs' });
}
function coreQuery(item = target) {
  const details = JSON.parse(item.itemDetails);
  return [details.cardName, details.cardNumber, details.setName, 'CGC', '10'].filter(Boolean).join(' ');
}
function rejectBoundary(message: string): never {
  offline.denied.push(message); throw new Error(`Unconfigured offline boundary: ${message}`);
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; primaryMode = 'empty'; decision = 'match'; requests = [];
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'pokemon-discovery-synthetic-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'pokemon-discovery-synthetic-secret');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = wire(TARGET);
  provider = { itemId: 'synthetic-mew-sold-transaction-232', title: TITLE,
    url: 'https://example.test/pokemon-discovery/sold-transaction-232', soldPrice: '957.46', soldCurrency: 'USD',
    buyingFormat: 'buyItNow', listingType: 'sold', endedAt: '2026-12-09', thumbnailUrl: IMAGE,
    fullResThumbnailUrl: IMAGE, itemDetails: wire(CANDIDATE_DETAILS) };
  fallbackRows = [provider];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin !== 'https://api.sold-comps.com' || url.pathname !== '/v1/scrape' || !get
      || headers.get('Authorization') !== `Bearer ${API_KEY}` || url.searchParams.get('count') !== '100'
      || url.searchParams.get('sortOrder') !== 'endedRecently' || url.searchParams.get('ebaySite') !== 'ebay.com'
      || url.searchParams.has('hydrateBoa')) return rejectBoundary(`HTTP ${url.origin}${url.pathname}`);
    const query = url.searchParams.get('keyword') ?? '';
    if (![...legacyQueries(), coreQuery()].includes(query)) return rejectBoundary(`Sold-Comps query ${query}`);
    // Missing/false exactMatch is asserted by tests, not used to fake a provider
    // failure. This lets pre-fix discovery actually execute and genuinely fail.
    if (url.searchParams.has('exactMatch') && url.searchParams.get('exactMatch') !== 'true')
      return rejectBoundary('provider relaxed matching');
    requests.push(url);
    if (requests.length === 1) {
      if (['401', '429', '500'].includes(primaryMode)) return Response.json({ items: [] }, { status: Number(primaryMode) });
      if (primaryMode === 'transport') throw new TypeError('Controlled synthetic transport failure');
      if (primaryMode === 'malformed') return new Response('{synthetic-invalid-json', { status: 200 });
      if (primaryMode === 'shape') return Response.json({ records: [] });
      if (primaryMode === 'rejected') return Response.json({ items: [{ title: 'Synthetic invalid sale', soldPrice: '0' }] });
      if (primaryMode === 'mixed_rejected') return Response.json({ items: [wire(provider), { title: '', soldPrice: '0' }] });
      return Response.json({ items: primaryMode === 'sale' ? [wire(provider)] : [] });
    }
    return Response.json({ items: query === coreQuery() ? wire(fallbackRows) : [] });
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const independentGrading = text.includes('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION:');
    if (index === undefined || (!independentGrading && !text.includes(provider.title)) || !text.includes(target.title)
      || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE || images[1].image_url?.url !== IMAGE)
      return rejectBoundary('model request');
    const match = decision === 'match';
    const review = { candidateIndex: Number(index), finalDecision: decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match ? 'Controlled synthetic comparison: same Mew Ex 232/091 Paldean Fates card artwork, Holo English 2024 issue and readable CGC 10 slabs. Framing differs only. Not live photo verification.'
        : decision === 'no_match' ? 'Controlled comparison: visibly different offered card artwork and identity, despite agreeing source metadata.'
          : 'Controlled comparison: card artwork and label identity cannot be resolved; retain Inconclusive.',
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

async function acquire(image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, provider, fallbackRows });
  const packet = wire(await caller().getSoldCompsData({ ...target,
    ...(image ? { imageUrl: image, approvalTargetImageReference: image } : {}), approvalTarget: wire(target),
    visualReviewVersion: `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-pokemon-find-v1` } as any)) as Row;
  expect(wire({ target, provider, fallbackRows })).toEqual(originals);
  return { packet, row: packet.audit.ledger[0] as Row | undefined, image };
}
function discovered(acquired: Awaited<ReturnType<typeof acquire>>, accepted = 1) {
  const { packet } = acquired;
  expect(requests.map(url => url.searchParams.get('keyword'))).toEqual([PRIMARY, CORE]);
  expect(requests).toHaveLength(2);
  for (const url of requests) expect(url.searchParams.get('exactMatch')).toBe('true');
  expect(packet.query).toBe(PRIMARY);
  expect(packet.retrievalCoverage).toHaveLength(2);
  expect(packet.retrievalCoverage[0]).toMatchObject({ query: PRIMARY, searchMode: 'strict_primary', exactMatch: true,
    executed: true, status: 'success', outcome: 'not_found', httpStatus: 200, received: 0, accepted: 0, rejected: 0 });
  expect(packet.retrievalCoverage[1]).toMatchObject({ query: CORE, searchMode: 'pokemon_identity_fallback', exactMatch: true,
    executed: true, received: fallbackRows.length, accepted });
  expect(packet.audit.retrievalCoverage).toEqual(packet.retrievalCoverage);
  expect(packet.audit.ledger).toHaveLength(accepted);
  if (accepted) {
    expect(acquired.row).toMatchObject({ title: provider.title, retrievalQuery: CORE, rawMetadata: wire(provider) });
    expect(packet.audit.rawReceived).toBe(accepted);
    expect(packet.sourcePopulation.retainedIngressCount).toBe(accepted);
  }
}
async function finalAudit(acquired: Awaited<ReturnType<typeof acquire>>, auditTarget = target) {
  const { packet, row, image } = acquired;
  const runId = 'synthetic-pokemon-discovery-final-run';
  const intake = wire(buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId));
  expect(intake.submitted).toHaveLength(row ? 1 : 0);
  const item = { ...wire(auditTarget), ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = wire(await caller().auditItemValuation(wire({ item, sales: intake.submitted }) as any));
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: item as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: profile.comparables }, children: createElement(TestAiCandidateMasterList, {
      listings: row ? [row] : [], sourceLabel: 'eBay Sold-Comps', targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g) ?? []).toHaveLength(row ? 1 : 0);
  expect(html).not.toMatch(/provenanceToken|pokemon-discovery-(?:test-only-key|fixture-api-key)/i);
  return { ...acquired, intake, item, normalized, profile, html };
}
type Result = Awaited<ReturnType<typeof finalAudit>>;
function held(result: Result) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const comparable of result.profile.comparables) expect(comparable.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).not.toContain('USED IN VALUATION');
}
function valued(result: Result) {
  expect(result.row).toBeDefined();
  const row = result.row!;
  expect(offline.model).toHaveBeenCalledTimes(1);
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(row.visualExecution).toMatchObject({ state: 'completed', hardExclusion: false,
    identity: { origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
  expect(row.visualDifferences).toEqual(DIFFERENCES); expect(row.visualEvidence).toMatchObject(EVIDENCE);
  expect(row.rawMetadata.itemDetails).toEqual(CANDIDATE_DETAILS);
  expect(row.price).toBe(957.46); expect(result.normalized[0]?.price).toBe(957.46);
  expect(row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual', verdict: 'match', decidingPass: 'initial' });
  expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).not.toBeNull();
  expect(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes).not.toContain('REQUIRED_APPROVAL_MISSING');
  expect(result.profile.primaryValue).toBe(Math.round(957.46)); expect(result.profile.authoritativeSaleCount).toBe(1);
  expect(result.profile.comparables[0]?.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).toContain('USED IN VALUATION');
  expect(result.html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g) ?? []).toHaveLength(1);
}

describe('eBay Sold-Comps Pokemon single-card source-local identity discovery', () => {
  it('strict successful empty -> exactly one core query -> real normalizer/ledger/visual Match/signing/JSON/final audit/React USD 957.46', async () => {
    expect(definition().query).toBe(PRIMARY);
    expect(definition().fallbackQueries).not.toContain(CORE);
    const acquired = await acquire(); discovered(acquired);
    valued(await finalAudit(acquired));
    expect(JSON.parse(target.itemDetails)).toEqual(TARGET_DETAILS);
    expect(provider.itemDetails).toEqual(CANDIDATE_DETAILS);
  });
  it('keeps the same independently compatible fixture usable through unchanged nonempty strict-primary production', async () => {
    primaryMode = 'sale'; const acquired = await acquire();
    expect(acquired.packet.audit.ledger).toHaveLength(1); expect(acquired.row?.retrievalQuery).toBe(PRIMARY);
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
    expect(requests.some(url => url.searchParams.get('keyword') === CORE)).toBe(false);
    valued(await finalAudit(acquired));
  });
  it('records explicit strict-primary exact matching even when that primary is nonempty', async () => {
    primaryMode = 'sale'; const acquired = await acquire();
    expect(requests[0].searchParams.get('keyword')).toBe(PRIMARY);
    expect(requests[0].searchParams.get('exactMatch')).toBe('true');
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ searchMode: 'strict_primary', exactMatch: true,
      outcome: 'success_records', received: 1, accepted: 1, rejected: 0 });
    expect(requests.some(url => url.searchParams.get('keyword') === CORE)).toBe(false);
  });
  it('bounds genuinely empty Mew discovery to two requests, even when the core is also empty', async () => {
    fallbackRows = []; const acquired = await acquire(); discovered(acquired, 0);
    expect(acquired.packet.retrievalCoverage[1]).toMatchObject({ status: 'success', outcome: 'not_found', received: 0, accepted: 0, rejected: 0 });
    expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired));
  });
  it.each<Decision>(['no_match', 'inconclusive'])('retains a raw fallback return but never values the actual controlled deciding %s', async value => {
    decision = value; const acquired = await acquire(); discovered(acquired);
    const result = await finalAudit(acquired); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row!)).toBe(value);
    expect(result.row?.identityApproval).toBeUndefined();
    for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.item as any)).toBeNull();
  });
  it('retains fallback sale but holds it with no target image, rather than fabricating visual Match', async () => {
    const acquired = await acquire(null); discovered(acquired); const result = await finalAudit(acquired); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row?.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row!)).toBeUndefined();
    expect(result.row?.visualExecution?.reasonCode).toBe('target_image_unavailable');
  });
  it.each([
    { name: 'grade', patch: { grade: '9' }, title: TITLE.replace('CGC 10', 'CGC 9') },
    { name: 'grader', patch: { gradingCompany: 'PSA' }, title: TITLE.replace('CGC 10', 'PSA 10') },
    { name: 'card numerator', patch: { cardNumber: '233/091' }, title: TITLE.replace('232/091', '233/091') },
    { name: 'opposing known card total', patch: { cardNumber: '232/092' }, targetNumber: '232/091', title: TITLE.replace('232/091', '232/092') },
    { name: 'set', patch: { setName: 'Obsidian Flames' }, title: TITLE.replace('Paldean Fates', 'Obsidian Flames') },
    { name: 'material finish', patch: { finish: 'Reverse Holo' }, title: TITLE.replace('Holo', 'Reverse Holo') },
  ])('keeps original $name restriction despite retrieval and controlled Match availability (strict control)', async ({ patch, title, targetNumber }) => {
    primaryMode = 'sale'; Object.assign(provider.itemDetails, patch); provider.title = title;
    if (targetNumber) target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, cardNumber: targetNumber });
    const acquired = await acquire(); expect(acquired.packet.audit.ledger).toHaveLength(1);
    const result = await finalAudit(acquired); held(result);
    expect(result.row?.identityApproval).toBeUndefined(); expect(offline.model).not.toHaveBeenCalled();
    expect(result.row?.rawMetadata.itemDetails).toEqual(provider.itemDetails);
    expect(requests.some(url => url.searchParams.get('keyword') === coreQuery())).toBe(false);
  });
  it.each([
    { name: 'grade', patch: { grade: '9' }, title: TITLE.replace('CGC 10', 'CGC 9') },
    { name: 'grader', patch: { gradingCompany: 'PSA' }, title: TITLE.replace('CGC 10', 'PSA 10') },
    { name: 'card number', patch: { cardNumber: '233/091' }, title: TITLE.replace('232/091', '233/091') },
    { name: 'set', patch: { setName: 'Obsidian Flames' }, title: TITLE.replace('Paldean Fates', 'Obsidian Flames') },
    { name: 'material finish', patch: { finish: 'Reverse Holo' }, title: TITLE.replace('Holo', 'Reverse Holo') },
  ])('does not weaken $name safeguards for rows found by the new core query', async ({ patch, title }) => {
    Object.assign(provider.itemDetails, patch); provider.title = title;
    const acquired = await acquire(); discovered(acquired); const result = await finalAudit(acquired); held(result);
    expect(result.row?.identityApproval).toBeUndefined(); expect(offline.model).not.toHaveBeenCalled();
  });
  it('classifies a valid actual matched sale older than 365 elapsed days as Historic, not current valuation (strict control)', async () => {
    primaryMode = 'sale'; provider.endedAt = '2025-12-20';
    const acquired = await acquire(); expect(acquired.packet.audit.ledger).toHaveLength(1);
    const result = await finalAudit(acquired); held(result);
    expect(candidateVisualFinalDecision(result.row!)).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row!), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.profile.comparables[0]?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toMatch(/Historic market context/i);
  });
  it.each([
    { name: 'invalid date', patch: { endedAt: 'synthetic-not-a-date' }, code: 'INVALID_DATE' },
    { name: 'future date', patch: { endedAt: '2027-01-01' }, code: 'INVALID_DATE' },
    { name: 'non-USD amount', patch: { soldCurrency: 'EUR' }, code: 'UNSUPPORTED_CURRENCY' },
  ])('preserves $name source-admission hold on fallback rows', async ({ patch, code }) => {
    Object.assign(provider, patch); const acquired = await acquire(); discovered(acquired);
    const result = await finalAudit(acquired); held(result); expect(result.row?.identityApproval).toBeUndefined();
    expect(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes).toContain(code);
  });
  it.each(['0', '-1'])('rejects nonpositive realized price %s at fallback ingress without granting visual approval', async price => {
    provider.soldPrice = price; const acquired = await acquire(); discovered(acquired, 0);
    expect(acquired.packet.retrievalCoverage[1]).toMatchObject({ outcome: 'row_rejection', rejected: 1, rejectionCounts: { invalid_price: 1 } });
    expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired));
  });
  it.each<{ mode: PrimaryMode; outcome: string }>([
    { mode: '401', outcome: 'auth_error' }, { mode: '429', outcome: 'rate_limited' },
    { mode: '500', outcome: 'http_error' }, { mode: 'transport', outcome: 'network_error' },
    { mode: 'malformed', outcome: 'invalid_json' }, { mode: 'shape', outcome: 'unexpected_shape' },
  ])('never treats $mode primary failure as genuine empty-success core discovery', async ({ mode, outcome }) => {
    primaryMode = mode; const acquired = await acquire();
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual([PRIMARY]);
    expect(acquired.packet.retrievalCoverage).toHaveLength(1);
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ status: 'error', outcome, received: null, accepted: null, rejected: null });
    expect(acquired.packet.error).toBeTruthy(); expect(acquired.packet.audit.ledger).toEqual([]);
    expect(requests.some(url => url.searchParams.get('keyword') === CORE)).toBe(false);
    expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired));
  });
  it.each<PrimaryMode>(['rejected', 'mixed_rejected'])('does not replace existing generic behavior after $mode primary rows', async mode => {
    primaryMode = mode; const acquired = await acquire();
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
    expect(requests.some(url => url.searchParams.get('keyword') === CORE)).toBe(false);
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ received: mode === 'rejected' ? 1 : 2,
      accepted: mode === 'rejected' ? 0 : 1, rejected: 1 });
    expect(acquired.packet.attemptIssues).not.toEqual([]);
    if (mode === 'rejected') { expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired)); }
    else valued(await finalAudit(acquired));
  });
  it('retains native Pokemon score floor and visual caps, rather than creating a discovery-specific award', () => {
    expect([59, 60, 70, 80, 90].map(pokemonVisualCap)).toEqual([0, 4, 4, 6, 8]);
    const score = pokemonVisualScore(provider, buildVisualTargetMetadata(target as any));
    expect(score.score).toBe(score.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
    expect(score.score).toBeGreaterThanOrEqual(60); expect(score.score).toBeLessThanOrEqual(100);
    expect(new Set(score.awards.map(award => award.field)).size).toBe(score.awards.length);
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });
  it.each([
    { name: 'missing name', patch: { cardName: '' } }, { name: 'missing number', patch: { cardNumber: '' } },
    { name: 'unknown name', patch: { cardName: 'Unknown' } }, { name: 'unknown number', patch: { cardNumber: 'Unknown' } },
  ])('keeps the old ladder for $name, never substituting title/candidate identity', async ({ patch }) => {
    target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, ...patch }); fallbackRows = [];
    const acquired = await acquire();
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
    expect(acquired.packet.retrievalCoverage.some((receipt: Row) => receipt.searchMode === 'pokemon_identity_fallback')).toBe(false);
    expect(acquired.packet.audit.ledger).toEqual([]); expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps the old ladder when core identity equals the strict primary', async () => {
    target.itemDetails = JSON.stringify({ cardName: 'Mew Ex', cardNumber: '232' }); fallbackRows = [];
    expect(definition().query).toBe(coreQuery()); const acquired = await acquire();
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
    expect(acquired.packet.retrievalCoverage.some((receipt: Row) => receipt.searchMode === 'pokemon_identity_fallback')).toBe(false);
  });
  it('does not broaden the Sports Cards route or alter the shared generic helper', async () => {
    target = { title: 'Synthetic Sports Card', category: 'sports_cards', itemType: 'single_card', grade: '10',
      certificationCompany: 'CGC', itemDetails: JSON.stringify({ player: 'Synthetic Player', cardNumber: '77', year: '2024', manufacturer: 'Topps', sport: 'Baseball' }) };
    fallbackRows = []; const expected = legacyQueries(); const acquired = await acquire();
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(expected);
    for (const url of requests) expect(url.searchParams.has('exactMatch')).toBe(false);
    expect(acquired.packet.retrievalCoverage.some((receipt: Row) => receipt.searchMode === 'pokemon_identity_fallback')).toBe(false);
    expect(offline.model).not.toHaveBeenCalled();
  });
});
