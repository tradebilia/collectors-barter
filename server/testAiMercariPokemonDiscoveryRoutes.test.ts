import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Synthetic offline originals only. Actual protected routing, native scoring,
// visual parsing, signing/verification, JSON, final audit and React remain real.
// No source adapter, approval helper, normalizer or financial engine is mocked.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Mercari Pokemon route tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'mercari-pokemon-route-synthetic-signing-key', appId: 'mercari-pokemon-offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => new Proxy({ getDb: offline.db, requireDb: offline.db }, {
  get: (object, property) => property === 'then' ? undefined : property === '__esModule' ? true
    : typeof property === 'symbol' ? undefined : Reflect.get(object, property) ?? offline.db,
}));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, pokemonVisualScore } from './testAiVisualSourceFilter';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { buildMercariAnalysisSales } from '../shared/testAiMercariTransport';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Side = 'item_a' | 'item_b';
type Decision = 'match' | 'no_match' | 'inconclusive';
type PrimaryMode = 'empty' | 'sale' | 'rejected' | 'mixed_rejected' | '401' | '429' | '503' | 'network' | 'malformed' | 'shape';
const NOW = new Date('2026-12-27T12:00:00Z');
const KEY = 'mercari-pokemon-route-synthetic-signing-key';
const API_KEY = 'mercari-pokemon-route-synthetic-provider-key';
const TARGET_IMAGE = 'https://example.test/mercari-pokemon/target.jpg';
const IMAGE = 'https://example.test/mercari-pokemon/candidate.jpg';
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, gradeMatches: true,
  rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, varietyMatches: true };
const DIFFERENCES = [{ field: 'framing', targetObservation: 'Synthetic straight-on slab framing.',
  candidateObservation: 'Synthetic closer slab framing.', impact: 'Presentation only; not an identity difference.' }];
// Each provider declaration is authored independently, never copied from target
// fields during fixture construction. These are synthetic, not catalog claims.
const FIXTURES = [
  { name: 'Zeraora V', primary: '2021 Sword & Shield Zeraora V 053 Holo V English CGC 9',
    core: 'Zeraora V 053 Chilling Reign CGC 9', price: 72.25,
    target: { title: 'Synthetic Zeraora V inventory', category: 'pokemon', itemType: 'single_card',
      certificationCompany: 'CGC', grade: '9', condition: 'mint', itemDetails: JSON.stringify({
        cardName: 'Zeraora V', cardNumber: '053', setName: 'Chilling Reign', year: '2021',
        editionEra: 'Sword & Shield', finish: 'Holo', cardType: 'V', language: 'English', isGraded: 'yes', quantity: '1' }) },
    provider: { itemId: 'synthetic-zeraora-transaction', title: '2021 Zeraora V 053/198 Chilling Reign Holo V English CGC 9',
      price: '72.25', currency: 'USD', status: 'sold', marketplace: 'mercari',
      url: 'https://www.mercari.com/us/item/synthetic-zeraora-transaction/', imageUrl: IMAGE,
      itemDetails: { cardName: 'Zeraora V', cardNumber: '053/198', setName: 'Chilling Reign', year: '2021',
        editionEra: 'Sword & Shield', finish: 'Holo', cardType: 'V', language: 'English',
        gradingCompany: 'CGC', grade: '9', isGraded: 'yes', quantity: '1' } } },
  { name: 'Espeon V', primary: '2021 Sword & Shield Espeon V 180 Holo V English PSA 10',
    core: 'Espeon V 180 Evolving Skies PSA 10', price: 84.75,
    target: { title: 'Synthetic Espeon V inventory', category: 'pokemon', itemType: 'single_card',
      certificationCompany: 'PSA', grade: '10', condition: 'mint', itemDetails: JSON.stringify({
        cardName: 'Espeon V', cardNumber: '180', setName: 'Evolving Skies', year: '2021',
        editionEra: 'Sword & Shield', finish: 'Holo', cardType: 'V', language: 'English', isGraded: 'yes', quantity: '1' }) },
    provider: { itemId: 'synthetic-espeon-transaction', title: '2021 Espeon V 180/203 Evolving Skies Holo V English PSA 10',
      price: '84.75', currency: 'USD', status: 'sold', marketplace: 'mercari',
      url: 'https://www.mercari.com/us/item/synthetic-espeon-transaction/', imageUrl: IMAGE,
      itemDetails: { cardName: 'Espeon V', cardNumber: '180/203', setName: 'Evolving Skies', year: '2021',
        editionEra: 'Sword & Shield', finish: 'Holo', cardType: 'V', language: 'English',
        gradingCompany: 'PSA', grade: '10', isGraded: 'yes', quantity: '1' } } },
];
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
let target: Row, provider: Row, fallbackRows: Row[], primaryMode: PrimaryMode, decision: Decision, requests: URL[];
function definition() { return buildMarketplaceSearchDefinition(target as any); }
function legacyQueries() { const value = definition(); return [value.query, ...value.fallbackQueries].slice(0, 4); }
function coreQuery() {
  const details = JSON.parse(target.itemDetails);
  return [details.cardName, details.cardNumber, details.setName, target.certificationCompany, target.grade].filter(Boolean).join(' ');
}
function useFixture(index: number) { target = wire(FIXTURES[index].target); provider = wire(FIXTURES[index].provider); fallbackRows = [provider]; }
function boundary(message: string): never { offline.denied.push(message); throw new Error(`Unconfigured offline boundary: ${message}`); }

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; useFixture(0); primaryMode = 'empty'; decision = 'match'; requests = [];
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin !== 'https://api.sold-comps.com' || url.pathname !== '/v1/mercari'
      || init?.method && init.method !== 'GET' || new Headers(init?.headers).get('Authorization') !== `Bearer ${API_KEY}`
      || url.searchParams.get('sold') !== 'true' || url.searchParams.get('count') !== '100'
      || url.searchParams.get('page') !== '1' || url.searchParams.get('sortOrder') !== 'newest'
      || url.searchParams.has('exactMatch')) return boundary(`HTTP ${url.origin}${url.pathname}`);
    const query = url.searchParams.get('keyword') ?? '';
    if (![...legacyQueries(), coreQuery()].includes(query)) return boundary(`query ${query}`);
    // Allow the old ladder to really run on RED: only the new identity query
    // returns the fallback fixture; generic tiers return genuine empty arrays.
    requests.push(url);
    if (requests.length === 1) {
      if (['401', '429', '503'].includes(primaryMode)) return Response.json({ items: [] }, { status: Number(primaryMode) });
      if (primaryMode === 'network') throw new TypeError('Controlled offline transport failure');
      if (primaryMode === 'malformed') return new Response('{controlled-invalid-json');
      if (primaryMode === 'shape') return Response.json({ records: [] });
      if (primaryMode === 'rejected') return Response.json({ items: [{ title: 'Synthetic rejected row', price: '0' }] });
      if (primaryMode === 'mixed_rejected') return Response.json({ items: [wire(provider), { title: '', price: '0' }] });
      return Response.json({ items: primaryMode === 'sale' ? [wire(provider)] : [], scrapedAt: NOW.toISOString() });
    }
    return Response.json({ items: query === coreQuery() ? wire(fallbackRows) : [], scrapedAt: NOW.toISOString() });
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const plain = request.messages.map((message: Row) => typeof message.content === 'string' ? message.content : '').join('\n');
    // Item B's protected trade route has one separate narrative-only boundary.
    // An empty narrative response exercises real deterministic fallback, not approval.
    if (!images.length && plain.includes('TRADE ANALYZER 2.0 DETERMINISTIC PROFILES'))
      return { choices: [{ message: { content: '{}' } }] };
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const independentGrading = text.includes('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION:');
    if (index === undefined || !text.includes(target.title) || (!independentGrading && !text.includes(provider.title))
      || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE || images[1].image_url?.url !== IMAGE)
      return boundary('model request');
    const match = decision === 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index),
      finalDecision: decision, verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match ? 'Controlled synthetic comparison confirms the same declared card artwork and readable matching grading label. Framing differs only. This is not live photo classification.'
        : decision === 'no_match' ? 'Controlled synthetic comparison shows different card artwork and identity.'
          : 'Controlled synthetic comparison cannot resolve the artwork or label identity; retain Inconclusive.',
      visualEvidence: { ...EVIDENCE, identityMatches: match, artworkMatches: match }, visualDifferences: match ? wire(DIFFERENCES) : [] }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(3);
    expect(requests.length).toBeLessThanOrEqual(4);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function acquire(image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, provider, fallbackRows });
  const packet = wire(await caller().getMercariSoldCompsData(wire({ ...target, approvalTarget: target,
    ...(image ? { imageUrl: image, approvalTargetImageReference: image } : {}) }) as any)) as Row;
  expect(wire({ target, provider, fallbackRows })).toEqual(originals);
  expect(packet.requestedMode).toBe('sold'); expect(packet.audit.retrievalCoverage).toEqual(packet.retrievalCoverage);
  for (const receipt of packet.retrievalCoverage) expect(receipt.requestedMode).toBe('sold');
  for (const url of requests) {
    expect(url.searchParams.get('sold')).toBe('true'); expect(url.searchParams.get('count')).toBe('100');
    expect(url.searchParams.get('sortOrder')).toBe('newest'); expect(url.searchParams.has('exactMatch')).toBe(false);
  }
  return { packet, row: packet.audit.ledger[0] as Row | undefined, image };
}
function discovered(acquired: Awaited<ReturnType<typeof acquire>>, accepted = 1) {
  const { packet, row } = acquired;
  expect(requests.map(url => url.searchParams.get('keyword'))).toEqual([definition().query, coreQuery()]);
  expect(packet.query).toBe(definition().query); expect(packet.plannedFallbackQueries).toEqual([coreQuery()]);
  expect(packet.retrievalCoverage).toHaveLength(2);
  expect(packet.retrievalCoverage[0]).toMatchObject({ query: definition().query, searchMode: 'strict_primary', executed: true,
    requestedMode: 'sold', status: 'success', outcome: 'not_found', httpStatus: 200, received: 0, accepted: 0, rejected: 0 });
  expect(packet.retrievalCoverage[1]).toMatchObject({ query: coreQuery(), searchMode: 'pokemon_identity_fallback',
    executed: true, requestedMode: 'sold', received: fallbackRows.length, accepted });
  expect(packet.audit.ledger).toHaveLength(accepted);
  if (accepted) {
    expect(row).toMatchObject({ title: provider.title, rawMetadata: wire(provider) });
    expect(packet.audit.rawReceived).toBe(accepted);
    expect(packet.sourcePopulation.retainedIngressCount).toBe(accepted);
  }
}
async function finalAudit(acquired: Awaited<ReturnType<typeof acquire>>, side: Side = 'item_a', auditTarget = target,
  mutate?: (sale: Row) => Row, imageOverride?: string) {
  const { packet, row, image } = acquired, runId = `synthetic-mercari-pokemon-${side}`;
  const intake = wire(buildItemAuditSubmission([{ id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet }], runId));
  expect(intake.submitted).toHaveLength(packet.audit.ledger.length);
  if (mutate) intake.submitted = intake.submitted.map(mutate);
  if (side === 'item_b') intake.submitted = wire(stampCandidateDisplayIntake(intake.submitted, side, runId));
  const item = { ...wire(auditTarget), ...(image ? { approvalTargetImageReference: imageOverride ?? image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const trade = side === 'item_b' ? wire(await caller().analyzeTrade(wire({ leftItem: item, rightItem: item,
    leftHistoricalTrendSales: [], rightHistoricalTrendSales: intake.submitted,
    useImageAnalyzer: false, useVisualFieldCompletion: false }) as any)) : null;
  const audit = trade ? { snapshot: trade.rightAnalysisSnapshot,
    analysisRunId: trade.rightMarketProfile.comparables[0]?.valuationUse?.auditRef?.analysisRunId }
    : wire(await caller().auditItemValuation(wire({ item, sales: intake.submitted }) as any));
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: item as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual([calls[0], calls[1] + (trade ? 1 : 0)]);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side, outcome: {
    side, requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: packet.audit.ledger, sourceLabel: 'Mercari Sold',
      targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g) ?? []).toHaveLength(packet.audit.ledger.length);
  expect(html).not.toMatch(/provenanceToken|mercari-pokemon-route-synthetic-(?:signing|provider)-key/);
  return { ...acquired, intake, item, normalized, profile, html };
}
type Result = Awaited<ReturnType<typeof finalAudit>>;
function held(result: Result) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const comparable of result.profile.comparables) expect(comparable.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).not.toContain('USED IN VALUATION');
}
function valued(result: Result, price: number, minimum = 60) {
  const row = result.row!; expect(row).toBeDefined();
  const native = pokemonVisualScore(provider, buildVisualTargetMetadata(target as any));
  expect(native.score).toBeGreaterThanOrEqual(minimum); expect(native.score).toBeLessThanOrEqual(100);
  expect(native.score).toBe(native.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(row.metadataMatchScore).toBe(native.score);
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(row.visualExecution).toMatchObject({ state: 'completed', hardExclusion: false,
    identity: { origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 } });
  expect(row.visualDifferences).toEqual(DIFFERENCES); expect(row.visualEvidence).toMatchObject(EVIDENCE);
  expect(row).toMatchObject({ price, currency: 'USD', date: null, endedAt: null, recency: 'undated',
    saleDatePolicy: 'mercari_undated_sold_v1', valuationEligible: true, evidenceDisposition: 'valuation_eligible' });
  expect(row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual', verdict: 'match' });
  expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).not.toBeNull();
  expect(result.normalized[0].date).toBeNull();
  expect(result.normalized[0].analysisIntake?.sourceAdmission.blockerCodes).not.toContain('INVALID_DATE');
  expect(result.profile.primaryValue).toBe(Math.round(price)); expect(result.profile.authoritativeSaleCount).toBe(1);
  expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).toContain('USED IN VALUATION');
  expect(result.html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g) ?? []).toHaveLength(1);
}
function noIdentityExecution(packet: Row) {
  expect(requests.some(url => url.searchParams.get('keyword') === coreQuery())).toBe(false);
  expect(packet.retrievalCoverage.some((receipt: Row) => receipt.searchMode === 'pokemon_identity_fallback')).toBe(false);
  expect(packet.retrievalCoverage[0]).toMatchObject({ searchMode: 'strict_primary', requestedMode: 'sold' });
  for (const receipt of packet.retrievalCoverage.slice(1)) expect(receipt.searchMode).toBe('existing_fallback');
}

describe('Mercari Sold Pokemon successful-empty single-card protected discovery', () => {
  function boundaryFixture(score: 45 | 50 | 55) {
    target = { title: 'Synthetic graded Charizard inventory', category: 'pokemon', itemType: 'single_card',
      certificationCompany: 'CGC', grade: '9', condition: 'mint', itemDetails: JSON.stringify({
        cardName: 'Charizard', cardNumber: '4/102', setName: 'Base Set', rarity: 'Common',
        finish: 'Normal', language: 'English', editionEra: '1st Edition', isGraded: 'yes', quantity: '1' }) };
    provider = { itemId: 'synthetic-charizard-fifty', title: `Charizard Base Set ${score >= 50 ? 'Common ' : ''}${score === 55 ? '1st Edition ' : ''}CGC 9`,
      price: '72.25', currency: 'USD', status: 'sold', marketplace: 'mercari',
      url: 'https://www.mercari.com/us/item/synthetic-charizard-fifty/', imageUrl: IMAGE,
      itemDetails: { cardName: 'Charizard', setName: 'Base Set', gradingCompany: 'CGC', grade: '9',
        isGraded: 'yes', quantity: '1', ...(score >= 50 ? { rarity: 'Common' } : {}),
        ...(score === 55 ? { editionEra: '1st Edition' } : {}) } };
    fallbackRows = [provider]; primaryMode = 'sale';
    expect(pokemonVisualScore(provider, buildVisualTargetMetadata(target as any)).score).toBe(score);
  }
  it.each([50, 55] as const)('Mercari-only minimum: native %i reaches deciding visual, signed valuation and actual React', async score => {
    boundaryFixture(score);
    const acquired = await acquire();
    expect(requests).toHaveLength(1);
    const result = await finalAudit(acquired); valued(result, 72.25, 50);
    expect(result.row?.metadataMatchScore).toBe(score);
    expect(result.row?.cardNumber).toBeUndefined();
  });
  it.each<Decision>(['no_match', 'inconclusive'])('fifty points cannot bypass deciding %s or create valuation', async value => {
    boundaryFixture(50); decision = value;
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(result.row?.identityApproval).toBeUndefined();
  });
  it('retains a real forty-five-point Mercari row without dispatch or valuation', async () => {
    boundaryFixture(45); const result = await finalAudit(await acquire()); held(result);
    expect(result.row?.metadataMatchScore).toBe(45); expect(offline.model).not.toHaveBeenCalled();
    expect(result.row?.visualReviewRationale).toContain('50');
  });
  it.each(FIXTURES.flatMap((fixture, index) => (['item_a', 'item_b'] as Side[]).map(side => ({ name: fixture.name, index, side }))))
  ('$name $side: empty strict -> one original identity query -> actual signed undated valuation and React', async ({ index, side }) => {
    useFixture(index); expect(definition().query).toBe(FIXTURES[index].primary); expect(coreQuery()).toBe(FIXTURES[index].core);
    expect(definition().fallbackQueries).not.toContain(coreQuery());
    const acquired = await acquire(); discovered(acquired); valued(await finalAudit(acquired, side), FIXTURES[index].price);
    const left = wire(buildMercariAnalysisSales(acquired.packet, true)), right = wire(buildMercariAnalysisSales(acquired.packet, true));
    expect(left).toEqual(right); expect(left[0].provenanceToken).toBe(acquired.row!.provenanceToken);
    expect(JSON.parse(target.itemDetails)).toEqual(JSON.parse(FIXTURES[index].target.itemDetails));
    expect(provider.itemDetails).toEqual(FIXTURES[index].provider.itemDetails);
  });
  it('nonempty strict retains actual native Match without executing the planned conditional identity query', async () => {
    primaryMode = 'sale'; const acquired = await acquire();
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual([definition().query]);
    expect(acquired.packet.plannedFallbackQueries).toEqual([coreQuery()]); noIdentityExecution(acquired.packet);
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ outcome: 'success_records', received: 1, accepted: 1, rejected: 0 });
    valued(await finalAudit(acquired), FIXTURES[0].price);
  });
  it('bounds an empty identity response to two actual requests with no model or valuation authority', async () => {
    fallbackRows = []; const acquired = await acquire(); discovered(acquired, 0);
    expect(acquired.packet.retrievalCoverage[1]).toMatchObject({ outcome: 'not_found', received: 0, accepted: 0, rejected: 0 });
    expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired));
  });
  it.each<Decision>(['no_match', 'inconclusive'])('keeps controlled deciding %s unused after genuine identity discovery', async value => {
    decision = value; const acquired = await acquire(); discovered(acquired);
    const result = await finalAudit(acquired); held(result); expect(offline.model).toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row!)).toBe(value); expect(result.row?.identityApproval).toBeUndefined();
  });
  it.each(['target', 'candidate'])('does not invent a deciding Match with missing %s image', async missing => {
    if (missing === 'candidate') { delete provider.imageUrl; delete provider.url; }
    const acquired = await acquire(missing === 'target' ? null : TARGET_IMAGE); discovered(acquired);
    held(await finalAudit(acquired)); expect(offline.model).not.toHaveBeenCalled(); expect(acquired.row?.identityApproval).toBeUndefined();
  });
  it.each([
    { name: 'actual grade', patch: { grade: '8' }, from: 'CGC 9', to: 'CGC 8' },
    { name: 'actual grader', patch: { gradingCompany: 'PSA' }, from: 'CGC 9', to: 'PSA 9' },
    { name: 'actual number', patch: { cardNumber: '054/198' }, from: '053/198', to: '054/198' },
    { name: 'actual finish', patch: { finish: 'Reverse Holo' }, from: 'Holo', to: 'Reverse Holo' },
  ])('retains $name opposition after discovery; controlled Match availability supplies no bypass', async ({ patch, from, to }) => {
    Object.assign(provider.itemDetails, patch); provider.title = provider.title.replace(from, to);
    const acquired = await acquire(); discovered(acquired); held(await finalAudit(acquired));
    expect(acquired.row?.rawMetadata.itemDetails).toEqual(provider.itemDetails); expect(acquired.row?.identityApproval).toBeUndefined();
    expect(offline.model).not.toHaveBeenCalled();
  });
  it.each([{ name: 'non-USD', patch: { currency: 'CAD' } }, { name: 'explicit supplied date', patch: { soldAt: '2026-12-09' } },
    { name: 'conflicting final price', patch: { finalPrice: '999.00' } }])('preserves $name hold, not just discovery', async ({ patch }) => {
    Object.assign(provider, patch); const acquired = await acquire(); discovered(acquired); held(await finalAudit(acquired));
    expect(acquired.row?.identityApproval).toBeUndefined(); expect(acquired.row?.rawMetadata).toEqual(provider);
  });
  it.each<{ mode: PrimaryMode; outcome: string }>([
    { mode: '401', outcome: 'auth_error' }, { mode: '429', outcome: 'rate_limited' }, { mode: '503', outcome: 'http_error' },
    { mode: 'network', outcome: 'network_error' }, { mode: 'malformed', outcome: 'invalid_json' }, { mode: 'shape', outcome: 'unexpected_shape' },
  ])('$mode primary is not empty-success even when a later legacy tier is empty', async ({ mode, outcome }) => {
    primaryMode = mode; const acquired = await acquire(); noIdentityExecution(acquired.packet);
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ status: 'error', outcome, received: null, accepted: null, rejected: null });
    expect(acquired.packet.audit.ledger).toEqual([]); expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired));
  });
  it.each<PrimaryMode>(['rejected', 'mixed_rejected'])('%s primary never opens the new tier or erases original rejected counts', async mode => {
    primaryMode = mode; const acquired = await acquire(); noIdentityExecution(acquired.packet);
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ received: mode === 'rejected' ? 1 : 2,
      accepted: mode === 'rejected' ? 0 : 1, rejected: 1 }); expect(acquired.packet.attemptIssues).not.toEqual([]);
    if (mode === 'rejected') { expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired)); }
    else valued(await finalAudit(acquired), FIXTURES[0].price);
  });
  it.each(['cardName', 'cardNumber'])('missing original %s cannot be substituted from title/provider to plan identity discovery', async field => {
    target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), [field]: '' }); fallbackRows = [];
    const acquired = await acquire(); noIdentityExecution(acquired.packet);
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries()); expect(acquired.packet.audit.ledger).toEqual([]);
  });
  it('an omitted item type does not manufacture single-card discovery even with normalized Pokemon category', async () => {
    delete target.itemType; target.category = '  Pokemon  ';
    const acquired = await acquire(); noIdentityExecution(acquired.packet);
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
    expect(acquired.packet.audit.ledger).toHaveLength(0);
  });
  it('missing optional original set omits only that discovery token and preserves all remaining originals', async () => {
    const details = JSON.parse(target.itemDetails); delete details.setName; target.itemDetails = JSON.stringify(details);
    const acquired = await acquire(); discovered(acquired);
    expect(coreQuery()).toBe('Zeraora V 053 CGC 9'); expect(JSON.parse(target.itemDetails)).toEqual(details);
  });
  it('unavailable configuration transports the plan separately from an unexecuted strict receipt', async () => {
    vi.stubEnv('SOLD_COMPS_API_KEY', ''); const acquired = await acquire();
    expect(acquired.packet.plannedFallbackQueries).toEqual([coreQuery()]); expect(requests).toEqual([]);
    expect(acquired.packet.retrievalCoverage).toHaveLength(1);
    expect(acquired.packet.retrievalCoverage[0]).toMatchObject({ query: definition().query, searchMode: 'strict_primary',
      executed: false, status: 'error', outcome: 'config_unavailable', received: null, accepted: null, rejected: null });
    expect(offline.model).not.toHaveBeenCalled(); held(await finalAudit(acquired));
  });
  it('non-Pokemon category retains the legacy route ladder', async () => {
    target = { title: 'Synthetic Documentary LaserDisc', category: 'movies', itemType: 'individual_movie',
      itemDetails: JSON.stringify({ movieTitle: 'Synthetic Documentary', format: 'LaserDisc' }) }; fallbackRows = [];
    const acquired = await acquire(); noIdentityExecution(acquired.packet);
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
  });
  it.each(['set', 'unopened'])('Pokemon %s retains existing behavior and cannot activate SingleCard discovery', async itemType => {
    target.itemType = itemType; fallbackRows = [];
    const acquired = await acquire(); noIdentityExecution(acquired.packet);
    expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(legacyQueries());
  });
  it.each(['price', 'source', 'candidate image', 'target number', 'target image'])
  ('JSON handoff %s presentation mutation cannot replace signed canonical facts or target/image binding', async mutation => {
    primaryMode = 'sale'; const acquired = await acquire();
    expect(acquired.row).toBeDefined();
    expect(verifyCanonicalObservation(wire(acquired.row!), { now: NOW, signingKey: KEY }).verified).toBe(true);
    let auditTarget = wire(target);
    if (mutation === 'target number') auditTarget.itemDetails = JSON.stringify({ ...JSON.parse(auditTarget.itemDetails), cardNumber: '054' });
    const change = mutation === 'price' ? (sale: Row) => ({ ...sale, price: 999 })
      : mutation === 'source' ? (sale: Row) => ({ ...sale, sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay' })
      : mutation === 'candidate image' ? (sale: Row) => ({ ...sale, imageUrl: 'https://example.test/mercari-pokemon/other.jpg',
        imageUrls: ['https://example.test/mercari-pokemon/other.jpg'], thumbnailUrl: 'https://example.test/mercari-pokemon/other.jpg' }) : undefined;
    const result = await finalAudit(acquired, 'item_a', auditTarget, change,
      mutation === 'target image' ? 'https://example.test/mercari-pokemon/other-target.jpg' : undefined);
    if (mutation.startsWith('target')) held(result);
    else {
      // The real verifier deliberately reconstructs from the signed token;
      // unsigned presentation mutations are discarded, not a new authority.
      valued(result, FIXTURES[0].price);
      expect(result.normalized[0]).toMatchObject({ price: 72.25, sourceId: 'mercari_sold_comps', originMarketplace: 'mercari' });
      if (mutation === 'candidate image') expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).not.toBeNull();
    }
  });
  it('changed signed payload cannot cross JSON normalization/final audit/React as an approved source observation', async () => {
    primaryMode = 'sale'; const acquired = await acquire();
    const originalToken = acquired.row!.provenanceToken;
    const [encoded, signature] = originalToken.split('.');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    payload.facts.price = 999;
    const tampered = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    expect(tampered).not.toBe(originalToken);
    expect(verifyCanonicalObservation({ ...wire(acquired.row), provenanceToken: tampered }, { now: NOW, signingKey: KEY }).verified).toBe(false);
    held(await finalAudit(acquired, 'item_a', target, sale => ({ ...sale, provenanceToken: tampered })));
    expect(acquired.row!.provenanceToken).toBe(originalToken);
  });
});
