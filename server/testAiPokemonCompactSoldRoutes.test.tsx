import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// Exclusively synthetic, test-owned specimens. Only external provider HTTP/model
// and forbidden DB are isolated. The actual protected source, native scoring,
// JSON signer/verifier, market normalization, Item A audit and React owners run.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Compact Pokemon route tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'compact-pokemon-synthetic-signing-key', appId: 'compact-pokemon-synthetic-app' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter, buildSoldCompsQueryCandidates } from './testAIRouter';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, pokemonVisualScore, pokemonVisualCap } from './testAiVisualSourceFilter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { candidateVisualFinalDecision, SOLD_COMPS_VISUAL_REVIEW_VERSION } from '../shared/testAiVisualDecision';
import { readPokemonCompactTitle } from '../shared/testAiPokemonCompactTitle';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive' | 'missing';
const NOW = new Date('2026-12-28T12:00:00Z');
const KEY = 'compact-pokemon-synthetic-signing-key', API_KEY = 'compact-pokemon-synthetic-api-key';
const TARGET_IMAGE = 'https://example.test/synthetic-pokemon-compact/target.jpg';
const IMAGE = 'https://example.test/synthetic-pokemon-compact/candidate.jpg';
const TITLE = 'Nidoran Male 1st Edition Normal C Base Set 55 LP';
const TARGET_DETAILS = { cardName: 'Nidoran', cardNumber: '55', setName: 'Base', language: 'English',
  finish: 'Normal', cardType: 'Regular', rarity: 'Common', editionEra: '1st Edition', isGraded: 'no',
  year: '1999', condition: 'mint', quantity: '1', shippingAvailable: 'local_only' };
const TARGET = { title: '1999 Pokemon Nidoran', category: 'pokemon', itemType: 'single_card',
  condition: 'mint', itemDetails: JSON.stringify(TARGET_DETAILS) };
const ORIGINAL_UNKNOWN = { cardName: 'Unknown', cardNumber: 'Unknown', setName: 'Unknown', language: 'Unknown',
  finish: 'Unknown', cardType: 'Unknown', rarity: 'Unknown', editionEra: 'Unknown', isGraded: 'Unknown',
  year: 'Unknown', gradingCompany: 'Unknown', grade: 'Unknown' };
const EVIDENCE = { slabVisible: false, gradingLabelVisible: false, graderVisible: false,
  numericGradeVisible: false, rawOrLooseVisible: true, identityMatches: true, artworkMatches: true,
  dateMatches: true, varietyMatches: true };
const DIFFERENCES = [{ field: 'framing', targetObservation: 'Synthetic raw-card front.',
  candidateObservation: 'Synthetic raw-card front with different crop.', impact: 'Presentation only; not live image verification.' }];
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
let target: Row, provider: Row, decision: Decision, requests: URL[], receipt = 0;
function targetDetails(patch: Row) { target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch }); }
function score(candidate = provider) { return pokemonVisualScore(candidate, buildVisualTargetMetadata(target as any)); }
function queries() {
  const definition = buildMarketplaceSearchDefinition({ ...target, title: target.title, category: target.category,
    itemDetails: JSON.parse(target.itemDetails) });
  return buildSoldCompsQueryCandidates(definition.query, { preserveGrade: false,
    fallbackQueries: definition.fallbackQueries, prioritizeFallbackQueries: false });
}
function deny(message: string): never { offline.denied.push(message); throw new Error(`Denied compact fixture boundary: ${message}`); }

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; requests = []; decision = 'match';
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = wire(TARGET);
  provider = { itemId: 'synthetic-compact-pokemon-sale', title: TITLE,
    url: 'https://example.test/synthetic-pokemon-compact/sale', soldPrice: '31', soldCurrency: 'USD',
    condition: 'Pre-Owned', endedAt: '2026-10-20', buyingFormat: 'auction', bidCount: 15, listingType: 'sold',
    thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE, itemDetails: wire(ORIGINAL_UNKNOWN) };
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const get = !init?.method || init.method === 'GET';
    if (get && (url.href === provider.url || url.href === `https://r.jina.ai/${provider.url}`))
      return new Response('Synthetic listing page contains no image', { status: 404 });
    if (url.origin !== 'https://api.sold-comps.com' || url.pathname !== '/v1/scrape' || !get
      || new Headers(init?.headers).get('Authorization') !== `Bearer ${API_KEY}`
      || url.searchParams.get('count') !== '100' || url.searchParams.get('sortOrder') !== 'endedRecently'
      || url.searchParams.get('ebaySite') !== 'ebay.com' || url.searchParams.get('exactMatch') !== 'true'
      || url.searchParams.has('hydrateBoa') || !queries().includes(url.searchParams.get('keyword') ?? ''))
      return deny(`unknown HTTP ${url.origin}${url.pathname}`);
    requests.push(url); return Response.json({ items: requests.length === 1 ? [wire(provider)] : [] });
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || !text.includes(target.title) || images.length !== 2
      || images[0].image_url?.url !== TARGET_IMAGE || images[1].image_url?.url !== IMAGE
      || (!text.includes(provider.title) && !text.includes('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION:')))
      return deny('unknown model request');
    const match = decision === 'match';
    const review = { candidateIndex: Number(index), finalDecision: decision === 'missing' ? undefined : decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match ? 'Controlled synthetic response: same offered card identity and artwork; different framing only. Not live photo verification.'
        : decision === 'no_match' ? 'Controlled synthetic response: offered artwork and card identity differ.'
          : 'Controlled synthetic response: required offered card identity cannot be resolved; retain Inconclusive.',
      visualDifferences: match ? wire(DIFFERENCES) : [], visualEvidence: { ...EVIDENCE, identityMatches: match, artworkMatches: match } };
    return { choices: [{ message: { content: JSON.stringify({ reviews: decision === 'missing' ? [] : [review] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(2); expect(requests.length).toBeLessThanOrEqual(3);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function acquire(image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, provider });
  const packet = wire(await caller().getSoldCompsData({ ...target, approvalTarget: wire(target),
    ...(image ? { imageUrl: image, approvalTargetImageReference: image } : {}),
    visualReviewVersion: SOLD_COMPS_VISUAL_REVIEW_VERSION } as any)) as Row;
  expect(packet.error ?? null).toBeNull(); expect(packet.processingIssue).toBeUndefined();
  expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(queries());
  expect(packet.audit.ledger).toHaveLength(1);
  const row = packet.audit.ledger[0] as Row;
  expect(row.rawMetadata).toEqual(originals.provider); expect(row.title).toBe(provider.title);
  expect(wire({ target, provider })).toEqual(originals); return { packet, row, image };
}
async function finalAudit(acquired: Awaited<ReturnType<typeof acquire>>, auditTarget = target) {
  const { packet, row, image } = acquired, runId = 'synthetic-compact-pokemon-item-a';
  const intake = wire(buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId));
  expect(intake.submitted).toHaveLength(1);
  const item = { ...wire(auditTarget), ...(image ? { approvalTargetImageReference: image } : {}) };
  const before = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = wire(await caller().auditItemValuation(wire({ item, sales: intake.submitted }) as any));
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: item as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(before);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: intake.submitted, analysisRunId: audit.analysisRunId,
    finalRows: profile.comparables }, children: createElement(TestAiCandidateMasterList, {
      listings: packet.audit.ledger, sourceLabel: 'eBay Sold-Comps', targetImageUrl: image ?? undefined }) }));
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
  expect(html.match(/data-candidate-card="true"/g) ?? []).toHaveLength(1);
  expect(html).not.toMatch(/provenanceToken|compact-pokemon-synthetic-(?:signing|api)-key/);
  if (process.env.POKEMON_COMPACT_ROUTE_RECEIPT_DIR) {
    const directory = process.env.POKEMON_COMPACT_ROUTE_RECEIPT_DIR; mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/route-${++receipt}.json`, JSON.stringify({ title: row.title,
      metadataMatchScore: row.metadataMatchScore, metadataScoreAwards: row.metadataScoreAwards,
      metadataFieldComparisons: row.metadataFieldComparisons, visualExecution: row.visualExecution,
      decision: candidateVisualFinalDecision(row), identityApproval: row.identityApproval?.status,
      approvalFailure: row.approvalFailure, price: row.price, condition: row.condition,
      normalized: normalized.map(sale => ({ price: sale.price, admission: sale.analysisIntake?.sourceAdmission })),
      primaryValue: profile.primaryValue, authoritativeSaleCount: profile.authoritativeSaleCount,
      finalCodes: profile.comparables.map((entry: Row) => entry.valuationUse?.use.code) }, null, 2) + '\n');
  }
  return { ...acquired, intake, item, normalized, profile, html, table };
}
type Result = Awaited<ReturnType<typeof finalAudit>>;
function held(result: Result) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  for (const comparable of result.profile.comparables) expect(comparable.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
}
function field(result: Result, key: string): Row {
  const rows = result.row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === key);
  expect(rows).toHaveLength(1); return rows[0];
}
function exactScore(result: Result) {
  const native = score(result.row); expect(native.score).toBe(70); expect(result.row.metadataMatchScore).toBe(70);
  expect(native.score).toBe(native.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(new Set(native.awards.map(award => award.field)).size).toBe(native.awards.length);
  expect(Object.fromEntries(native.awards.map(award => [award.field, award.awardedPoints])))
    .toEqual({ cardName: 20, setName: 15, cardNumber: 15, finish: 10, rarity: 5, editionEra: 5 });
  for (const [key, points] of [['cardName', 20], ['setName', 15], ['cardNumber', 15], ['finish', 10], ['rarity', 5], ['editionEra', 5]] as const) {
    const comparison = field(result, key);
    expect(comparison).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: points } });
    expect(comparison.candidateValue).toBe('Unknown');
    expect(comparison.titleDerivedValue).not.toBe('Unknown');
    const tr = result.table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(row => row.includes(comparison.targetField));
    expect(tr).toBeDefined(); expect(tr).toMatch(new RegExp(`data-ranking-score[^>]*>${points}</td>`));
    expect(tr?.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)?.at(-1)).toMatch(/>match<\/td>/);
  }
  for (const key of ['language', 'cardType', 'grade', 'gradingCompany'])
    expect(field(result, key).rankingContribution.awardedPoints).toBe(0);
}
function reviewed(result: Result) {
  expect(offline.model).toHaveBeenCalledTimes(1); expect(candidateVisualFinalDecision(result.row)).toBe('match');
  expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false,
    identity: { origin: 'visual', finalDecision: 'match' }, attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
  expect(result.row.visualEvidence).toMatchObject(EVIDENCE); expect(result.row.visualDifferences).toEqual(DIFFERENCES);
  expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
}

describe('Compact Pokémon title through actual protected Sold-Comps, signed JSON, Item A audit and React', () => {
  it('awards the exact original compact title seventy with no invented language/year/grading/Regular evidence', () => {
    const native = score(); expect(native.score).toBe(70);
    expect(Object.fromEntries(native.awards.map(award => [award.field, award.awardedPoints])))
      .toEqual({ cardName: 20, setName: 15, cardNumber: 15, finish: 10, rarity: 5, editionEra: 5 });
    expect(provider.itemDetails).toEqual(ORIGINAL_UNKNOWN); expect(JSON.parse(target.itemDetails)).toEqual(TARGET_DETAILS);
  });
  it('dispatches exact seventy, retains Male and originals once, and exposes actual final destination without padding missing facts', async () => {
    const result = await finalAudit(await acquire()); exactScore(result); reviewed(result);
    const compact = readPokemonCompactTitle(result.row.title)!;
    expect(compact.subject).toMatchObject({ value: 'Nidoran Male', raw: 'Nidoran Male', source: 'title' });
    expect(compact.gender).toMatchObject({ value: 'male', raw: 'Male' });
    expect(compact.cardNumber).toMatchObject({ value: '55', raw: '55' });
    expect(compact.release).toMatchObject({ value: 'Base Set', raw: 'Base Set' });
    expect(compact.condition).toMatchObject({ value: 'Lightly Played', raw: 'LP' });
    expect(compact.evidence.map(witness => witness.field))
      .toEqual(['cardName', 'gender', 'edition', 'finish', 'rarity', 'setName', 'cardNumber', 'condition']);
    for (const witness of compact.evidence) expect(TITLE.slice(witness.start, witness.end)).toBe(witness.raw);
    expect(field(result, 'cardName').titleDerivedValue).toMatch(/Nidoran.*Male/i);
    expect(field(result, 'rarity').titleDerivedValue).toMatch(/Common/i);
    expect(field(result, 'finish').titleDerivedValue).toMatch(/Normal/i);
    expect(field(result, 'condition').candidateValue).toBe('Pre-Owned');
    expect(field(result, 'condition')).toMatchObject({ titleDerivedValue: 'Lightly Played (detected in title)',
      status: 'different', rankingContribution: { awardedPoints: 0 } });
    for (const key of ['language', 'year', 'grade', 'gradingCompany', 'isGraded', 'cardType']) {
      expect(field(result, key).titleDerivedValue).toBe('Unknown');
      expect(field(result, key).rankingContribution.awardedPoints).toBe(0);
    }
    expect(result.row.rawMetadata.itemDetails).toEqual(ORIGINAL_UNKNOWN);
    expect(result.row.condition).toBe('Pre-Owned'); expect(provider.condition).toBe('Pre-Owned');
    expect(JSON.parse(target.itemDetails)).toEqual(TARGET_DETAILS);
    expect(result.row.price).toBe(31); expect(result.normalized[0].price).toBe(31);
    // The controlled external Match must survive real signing and final audit;
    // the separate missing/failed/No Match controls retain their actual holds.
    expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).not.toBeNull();
    expect(result.profile.authoritativeSaleCount).toBe(1); expect(result.profile.primaryValue).toBe(31);
    expect(result.profile.comparables[0]?.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(result.html).toContain('USED IN VALUATION');
  });
  it.each([
    { name: 'Pidgey', number: '57', set: 'Base', release: 'Base Set' },
    { name: 'Oddish', number: '58', set: 'Jungle', release: 'Jungle' },
  ])('generalizes complete compact $name / $release without a card or release exception', async card => {
    target.title = `1999 Pokemon ${card.name}`; targetDetails({ cardName: card.name, cardNumber: card.number, setName: card.set });
    provider.title = `${card.name} 1st Edition Normal C ${card.release} ${card.number} LP`;
    const result = await finalAudit(await acquire()); exactScore(result); reviewed(result);
    expect(provider.itemDetails).toEqual(ORIGINAL_UNKNOWN);
    expect(field(result, 'cardName').titleDerivedValue.toLowerCase()).toContain(card.name.toLowerCase());
  });
  it.each([
    { name: 'explicit target Female versus candidate Male', target: { cardName: 'Nidoran Female' } },
    { name: 'opposing original Female versus title Male', original: { cardName: 'Nidoran Female' } },
  ])('preserves gender and blocks $name, never dropping it into species-only Match', async control => {
    if (control.target) targetDetails(control.target); if (control.original) Object.assign(provider.itemDetails, control.original);
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(field(result, 'cardName').rankingContribution.awardedPoints).toBe(0);
    expect(result.row.rawMetadata.title).toContain('Male');
    expect(JSON.stringify(result.row.metadataFieldComparisons)).toMatch(/Female|Male/);
  });
  it.each(['Holo', 'Reverse Holo'].flatMap(finish => ['Normal', 'Regular'].map(titleFinish => ({ finish, titleFinish }))))
  ('does not let $titleFinish compact title override opposing original $finish', async ({ finish, titleFinish }) => {
    provider.title = TITLE.replace('Normal', titleFinish); provider.itemDetails.finish = finish;
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(field(result, 'finish').rankingContribution.awardedPoints).toBe(0); expect(provider.itemDetails.finish).toBe(finish);
  });
  it.each([
    { name: 'Character alias', patch: { character: TITLE.replace('1st Edition', 'Unlimited') } },
    { name: 'Card Name alias', patch: { cardName: TITLE.replace('1st Edition', 'Unlimited') } },
    { name: 'named value/values siblings', patch: { itemSpecifics: [{ name: 'Character', value: TITLE,
      values: [TITLE.replace('1st Edition', 'Unlimited')] }] } },
    { name: 'named propertyValue sibling', patch: { localizedAspects: [{ name: 'Character', value: TITLE,
      propertyValue: TITLE.replace('1st Edition', 'Unlimited') }] } },
  ])('compact $name cannot erase opposing original edition at the actual protected route', async control => {
    Object.assign(provider, control.patch);
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.rawMetadata).toMatchObject(control.patch);
    expect(JSON.stringify(result.row)).toContain('Unlimited');
  });
  it.each([
    { name: 'collector numerator', title: TITLE, original: TITLE.replace('55 LP', '56 LP') },
    { name: 'known collector denominator', title: TITLE.replace('55 LP', '55/102 LP'),
      original: TITLE.replace('55 LP', '55/999 LP') },
    { name: 'complete named release', title: TITLE, original: TITLE.replace('Base Set', 'Jungle') },
  ])('compact original $name remains independently restrictive after name separation', async control => {
    provider.title = control.title; provider.character = control.original;
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.rawMetadata.character).toBe(control.original);
  });
  it('a compact original omitting only the set total does not invent a collector conflict', async () => {
    provider.title = TITLE.replace('55 LP', '55/102 LP'); provider.character = TITLE;
    const result = await finalAudit(await acquire()); reviewed(result);
    expect(score(result.row).score).toBe(70); expect(result.row.metadataMatchScore).toBe(70);
    expect(field(result, 'cardName').candidateValue).toBe(TITLE);
    expect(field(result, 'cardNumber')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 15 } });
    expect(result.profile.primaryValue).toBe(31); expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.row.rawMetadata.character).toBe(TITLE);
  });
  it.each([['sports_cards', 'single_card'], ['pokemon', 'set'], ['pokemon', 'unopened_product']])
  ('compact condition display stays scoped away from %s / %s', (category, itemType) => {
    const metadata = buildVisualTargetMetadata({ ...target, category, itemType } as any);
    const rows = buildMetadataFieldComparisons(metadata, provider as any);
    expect(rows.find(row => row.fieldKey === 'condition')?.titleDerivedValue).toBe('Unknown');
    expect(provider.condition).toBe('Pre-Owned'); expect(offline.model).not.toHaveBeenCalled();
  });
  it.each([
    { name: 'number', patch: { cardNumber: '56' } }, { name: 'name', patch: { cardName: 'Pikachu' } },
    { name: 'language', patch: { language: 'Japanese' } },
    { name: 'grader/raw state', patch: { gradingCompany: 'PSA', grade: '10', isGraded: 'yes' } },
  ])('retains independent conflicting original $name gate despite the complete title', async control => {
    Object.assign(provider.itemDetails, control.patch); const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.rawMetadata.itemDetails).toMatchObject(control.patch);
  });
  it.each([
    ['C outside rarity slot', 'Nidoran Male 1st Edition C Normal Base Set 55 LP'],
    ['missing release', 'Nidoran Male 1st Edition Normal C 55 LP'],
    ['negative', `Not ${TITLE}`], ['reference', `Reference ${TITLE}`],
    ['multi-offer', `${TITLE} and Pikachu 58`], ['malformed number', TITLE.replace('55 LP', '55x2 LP')],
    ['ambiguous number', TITLE.replace('55 LP', '55 56 LP')], ['unbounded residual', `${TITLE} ${'x'.repeat(4097)}`],
  ])('%s cannot invent compact identity or automatic Match', async (_label, title) => {
    provider.title = title; const result = await finalAudit(await acquire()); held(result);
    expect(result.row.identityApproval).toBeUndefined(); expect(candidateVisualFinalDecision(result.row)).not.toBe('match');
    expect(offline.model).not.toHaveBeenCalled();
    expect(score(result.row).awards.some(award => award.field === 'cardName')).toBe(false);
  });
  it.each<Decision>(['no_match', 'inconclusive', 'missing'])('seventy cannot replace actual deciding %s with metadata Match', async value => {
    decision = value; const result = await finalAudit(await acquire()); exactScore(result); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).toBeNull();
  });
  it.each(['target', 'candidate'])('exact title with missing %s image never becomes valuation', async side => {
    if (side === 'candidate') { delete provider.thumbnailUrl; delete provider.fullResThumbnailUrl; }
    const result = await finalAudit(await acquire(side === 'target' ? null : TARGET_IMAGE)); exactScore(result); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
    expect(result.row.identityApproval).toBeUndefined();
  });
  it.each([
    ['future date', { endedAt: '2027-01-01' }, 'INVALID_DATE'],
    ['invalid date', { endedAt: 'not-a-date' }, 'INVALID_DATE'],
    ['non-USD', { soldCurrency: 'EUR' }, 'UNSUPPORTED_CURRENCY'],
    ['missing currency', { soldCurrency: null }, 'UNKNOWN_CURRENCY'],
  ])('preserves unchanged %s admission gate', async (_label, patch, code) => {
    Object.assign(provider, patch); const result = await finalAudit(await acquire()); exactScore(result); held(result);
    expect(result.row.identityApproval).toBeUndefined();
    expect(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes ?? []).toContain(code);
  });
  it('older than 365 days never supplies current value, preserving actual Historic or stricter completeness hold', async () => {
    provider.endedAt = '2025-10-20'; const result = await finalAudit(await acquire()); exactScore(result); reviewed(result); held(result);
    const code = result.profile.comparables[0]?.valuationUse?.use.code;
    expect(code).not.toBe('CURRENT_SALES_PRIMARY');
    if (result.row.identityApproval?.status === 'approved') {
      expect(code).toBe('HISTORIC_MARKET_CONTEXT'); expect(result.html).toMatch(/Historic market context/i);
    } else expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).toBeNull();
    expect(result.row.rawMetadata.endedAt).toBe('2025-10-20');
  });
  it('actual eBay Active compact-title Match remains asking context, never a completed sold valuation', async () => {
    // A listingType string is not a status override on a completed-sale endpoint.
    // Exercise the genuine active endpoint rather than relabeling a sold packet.
    const client = 'compact-active-synthetic-client', secret = 'compact-active-synthetic-secret', token = 'compact-active-synthetic-token';
    vi.stubEnv('EBAY_PROD_CLIENT_ID', client); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', secret);
    const original = wire(provider), activeRequests: URL[] = [];
    const activeProvider = { itemId: 'synthetic-compact-active-card', title: TITLE,
      itemWebUrl: 'https://example.test/synthetic-pokemon-compact/active', condition: 'Used',
      price: { value: '31', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], image: { imageUrl: IMAGE },
      itemDetails: wire(ORIGINAL_UNKNOWN) };
    offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input)), headers = new Headers(init?.headers);
      if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token'
        && init?.method === 'POST' && headers.get('Authorization') === `Basic ${Buffer.from(`${client}:${secret}`).toString('base64')}`)
        return Response.json({ access_token: token });
      if (url.origin === 'https://api.ebay.com' && (!init?.method || init.method === 'GET') && headers.get('Authorization') === `Bearer ${token}`) {
        if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('q')
          && url.searchParams.get('limit') === '40' && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
          && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}') {
          activeRequests.push(url); return Response.json({ total: 1, itemSummaries: [wire(activeProvider)] });
        }
        if (url.pathname === `/buy/browse/v1/item/${activeProvider.itemId}`) return Response.json(wire(activeProvider));
      }
      return deny(`unknown active HTTP ${url.origin}${url.pathname}`);
    });
    const packet = wire(await caller().getEbayData({ ...target, imageUrl: TARGET_IMAGE,
      includeVisualReview: true, visualReviewVersion: SOLD_COMPS_VISUAL_REVIEW_VERSION } as any)) as Row;
    expect(packet.error ?? null).toBeNull(); expect(activeRequests.length).toBeGreaterThan(0); expect(activeRequests.length).toBeLessThanOrEqual(3);
    const intake = wire(buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }], 'synthetic-compact-active-run'));
    const rows = intake.sources[0].rows as Row[]; expect(rows).toHaveLength(1); expect(intake.submitted).toEqual([]);
    expect(rows[0].metadataMatchScore).toBe(70); expect(candidateVisualFinalDecision(rows[0])).toBe('match');
    const item = { ...target, approvalTargetImageReference: TARGET_IMAGE }, calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
    const audit = wire(await caller().auditItemValuation({ item, sales: intake.submitted } as any));
    const normalized = normalizeAnalysisMarketSales(wire(rows), NOW, { target: item as any, signingKey: KEY });
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(normalized).toHaveLength(1); expect(getVerifiedIdentityApproval(normalized[0], item as any)).toBeNull();
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', children:
      createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE }) }));
    expect(html).not.toContain('USED IN VALUATION'); expect(html).toContain('MATCH CONFIRMED');
    expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
    expect(offline.model).toHaveBeenCalledTimes(1); expect(provider).toEqual(original);
  });
  it('actual signed JSON restores physical price/title and rejects signature tamper at final audit', async () => {
    const acquired = await acquire(); const result = await finalAudit(acquired); exactScore(result); reviewed(result);
    for (const patch of [{ price: 3100 }, { title: TITLE.replace('Nidoran', 'Pikachu') }]) {
      const verified = verifyCanonicalObservation(wire({ ...result.row, ...patch }), { now: NOW, signingKey: KEY });
      expect(verified.verified).toBe(true); expect(verified.sale.price).toBe(31); expect(verified.sale.title).toBe(TITLE);
    }
    const [payload, signature] = String(result.row.provenanceToken).split('.');
    const altered = `${payload}.${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`;
    expect(verifyCanonicalObservation(wire({ ...result.row, provenanceToken: altered }), { now: NOW, signingKey: KEY }).verified).toBe(false);
    const tainted = wire(acquired);
    function taint(row: Row) {
      if (row && typeof row === 'object') {
        if (row.provenanceToken) row.provenanceToken = altered;
        for (const value of Object.values(row)) if (value && typeof value === 'object') {
          if (Array.isArray(value)) value.forEach(taint); else taint(value);
        }
      }
    }
    taint(tainted); const tampered = await finalAudit(tainted); held(tampered);
    expect(getVerifiedIdentityApproval(tampered.normalized[0], tampered.item as any)).toBeNull();
  });
  it('signed source approval cannot be replayed against changed target number or explicit gender', async () => {
    const acquired = await acquire(); reviewed(await finalAudit(acquired));
    for (const patch of [{ cardNumber: '56' }, { cardName: 'Nidoran Female' }]) {
      const changed = { ...target, itemDetails: JSON.stringify({ ...TARGET_DETAILS, ...patch }) };
      const result = await finalAudit(acquired, changed); held(result);
      expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).toBeNull();
    }
    expect(offline.model).toHaveBeenCalledTimes(1);
  });
  it('preserves native sixty minimum and 8/6/4/4 review caps without asking metadata to decide Match', () => {
    expect([59, 60, 70, 80, 90].map(pokemonVisualCap)).toEqual([0, 4, 4, 6, 8]);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('retains actual protected admin-only source authorization without any provider call', async () => {
    await expect(caller('user').getSoldCompsData({ ...target } as any)).rejects.toThrow();
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });
});
