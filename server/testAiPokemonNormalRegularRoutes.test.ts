import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Screenshot-shaped SYNTHETIC fixtures only: no captured packets, member data,
// certificates, private photos, live provider traffic or live image proof.
// Only external eBay HTTP/model boundaries and forbidden DB are mocked. Actual
// provider normalization, native scoring, original-aspect owners, protected
// routes, JSON/intake/market normalization, final audit and React remain real.
const offline = vi.hoisted(() => {
  vi.stubEnv('JWT_SECRET', 'normal-regular-routes-synthetic-signing-key');
  vi.stubEnv('DATABASE_URL', '');
  return { fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error('Normal/Regular route tests forbid database access'); }) };
});
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, normalizeVisualSourceCandidate, pokemonVisualCap, pokemonVisualScore } from './testAiVisualSourceFilter';
import { readMetadataValue } from '../shared/testAiMetadataValues';
import { comparePokemonMetadataField, pokemonSemanticMetadataConflicts, readPokemonSemanticObservations } from '../shared/testAiPokemonSemanticIdentity';
import { currentMarketContextAdmission, currentMarketContextGradingHold, hasCompletedUsableVisualResponse } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive' | 'missing';
const NOW = new Date('2026-12-26T12:00:00Z');
const KEY = 'normal-regular-routes-synthetic-signing-key';
const CLIENT = 'normal-regular-synthetic-client', SECRET = 'normal-regular-synthetic-secret', TOKEN = 'normal-regular-synthetic-token';
const TARGET_IMAGE = 'https://example.test/normal-regular/target.jpg';
const IMAGE = 'https://example.test/normal-regular/candidate.jpg';
const TARGET_TITLE = '1999 Pokemon Nidoran 55/102 Base Set English';
const TITLE = 'Nidoran 55/102 Pokemon Base Set 1999 English Common';
const TARGET_DETAILS = { cardName: 'Nidoran', cardNumber: '55/102', setName: 'Base Set',
  cardType: 'Regular', finish: 'Normal', language: 'English', rarity: 'Common', year: '1999', isGraded: 'No' };
const TARGET = { title: TARGET_TITLE, category: 'pokemon', itemType: 'single_card',
  condition: 'mint', itemDetails: JSON.stringify(TARGET_DETAILS) };
const CANDIDATE_DETAILS = { cardName: 'Nidoran', cardNumber: '55/102', cardType: 'Regular',
  language: 'English', rarity: 'Common', year: '1999', isGraded: 'No' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
let target: Row, provider: Row, providers: Row[], decision: Decision, modelLimit: number;

function targetDetails(patch: Row) { target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch }); }
function candidateDetails(patch: Row) {
  Object.assign(provider.itemDetails, wire(patch)); Object.assign(provider.itemSpecifics, wire(patch));
}
function finish(value: string) { provider.localizedAspects[5].value = value; }
function createProvider(): Row {
  return { itemId: 'synthetic-normal-regular-nidoran-55', title: TITLE,
    itemWebUrl: 'https://example.test/normal-regular/listing-55',
    price: { value: '7.25', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], condition: 'Used',
    image: { imageUrl: IMAGE }, itemDetails: wire(CANDIDATE_DETAILS), itemSpecifics: wire(CANDIDATE_DETAILS),
    localizedAspects: [
      { name: 'Card Name', value: 'Nidoran' }, { name: 'Card Number', value: '55/102' },
      { name: 'Card Type', value: 'Regular' }, { name: 'Set', value: 'Base Set' },
      { name: 'Language', value: 'English' }, { name: 'Finish', value: 'Regular' },
      { name: 'Rarity', value: 'Common' }, { name: 'Graded', value: 'No' },
    ] };
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; modelLimit = 2;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('JWT_SECRET', KEY); vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = wire(TARGET); provider = createProvider(); providers = [provider];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token'
      && init?.method === 'POST' && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`)
      return Response.json({ access_token: TOKEN });
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('q')
        && url.searchParams.get('limit') === '40' && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}') {
        const offset = Number(url.searchParams.get('offset'));
        return Response.json({ total: providers.length, itemSummaries: wire(providers.slice(offset, offset + 40)) });
      }
      const found = providers.find(item => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(item.itemId)}`);
      if (found) return Response.json(wire(found));
    }
    // Missing specimen images may invoke the existing bounded public-page
    // recovery. Its synthetic empty response is not an image/catalog substitute.
    if (get && providers.some(item => url.href === item.itemWebUrl || url.href === `https://r.jina.ai/${item.itemWebUrl}`))
      return new Response('Synthetic listing page has no image', { status: 404 });
    offline.denied.push(`Unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only controlled external eBay HTTP is allowed; no live access');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE
      || !providers.some(item => item.image?.imageUrl === images[1].image_url?.url)) {
      offline.denied.push('Unconfigured model request'); throw new Error('Unexpected synthetic Normal/Regular model boundary');
    }
    const match = decision === 'match';
    const review = { candidateIndex: Number(index), finalDecision: decision === 'missing' ? undefined : decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match
        ? 'Controlled synthetic response: same offered raw card identity and artwork. Not live image verification.'
        : decision === 'no_match' ? 'Controlled synthetic response: materially different offered card artwork and identity.'
          : 'Controlled synthetic response: required identity remains unresolved; retain Inconclusive.',
      visualDifferences: [], visualEvidence: { slabVisible: false, gradingLabelVisible: false,
        graderVisible: false, numericGradeVisible: false, rawOrLooseVisible: true,
        identityMatches: match, artworkMatches: match, dateMatches: true, varietyMatches: true } };
    return { choices: [{ message: { content: JSON.stringify({ reviews: decision === 'missing' ? [] : [review] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(modelLimit);
    const perCandidate = new Map<string, number>();
    for (const [request] of offline.model.mock.calls) {
      const image = parts(request).filter(part => part.type === 'image_url')[1].image_url.url;
      perCandidate.set(image, (perCandidate.get(image) ?? 0) + 1);
    }
    for (const count of perCandidate.values()) expect(count).toBeLessThanOrEqual(2);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, providers });
  const packet = wire(await caller().getEbayData({ ...target, ...(image ? { imageUrl: image } : {}),
    includeVisualReview: true, visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION } as any)) as Row;
  expect(packet.error ?? null).toBeNull();
  const intake = wire(buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }],
    'synthetic-normal-regular-route-run'));
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(providers.length);
  const row = rows.find(entry => entry.title === provider.title && JSON.stringify(entry).includes(provider.itemId));
  expect(row).toBeDefined(); expect(packet.sourcePopulation.retainedIngressCount).toBe(providers.length);
  // Active asks never enter the submitted completed-sale valuation population.
  expect(intake.submitted).toEqual([]);
  const auditTarget = { ...target, ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = wire(await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any));
  const normalized = normalizeAnalysisMarketSales(wire(rows), NOW, { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', children:
    createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'eBay Active', targetImageUrl: image ?? undefined }) }));
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(rows.length);
  expect(wire({ target, providers })).toEqual(originals);
  expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
  expect(html).not.toContain('USED IN VALUATION');
  expect(html).not.toMatch(/provenanceToken|normal-regular-(?:routes-synthetic-signing|synthetic-client|synthetic-secret|synthetic-token)/);
  expect(normalized).toHaveLength(rows.length);
  for (const sale of normalized) expect(getVerifiedIdentityApproval(sale, auditTarget as any)).toBeNull();
  return { packet, row: row!, rows, intake, auditTarget, normalized, profile, html, table };
}
type Result = Awaited<ReturnType<typeof route>>;
function held(result: Result) {
  expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 0, low: null, high: null, average: null });
  expect(candidateFinalDecision(result.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  expect(result.row.identityApproval).toBeUndefined();
  expect(result.html).not.toContain('MATCH CONFIRMED');
  for (const row of result.profile.comparables) expect(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT', 'CURRENT_MARKET_CONTEXT'])
    .not.toContain(row.valuationUse?.use.code);
}
function matched(result: Result) {
  expect(offline.model).toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBe('match');
  expect(hasCompletedUsableVisualResponse(result.row)).toBe(true);
  expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false,
    identity: { origin: 'visual', result: 'match', finalDecision: 'match' } });
  expect(result.row.visualExecution.attempts.at(-1).outcome).toBe('usable_review');
  expect(currentMarketContextGradingHold(result.row)).toBeNull();
  expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
  expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 7.25, high: 7.25, average: 7.25 });
  expect(result.html).toContain('MATCH CONFIRMED');
  expect(result.row).toMatchObject({ title: provider.title, currency: 'USD', listingType: 'FIXED_PRICE' });
  expect(Number(provider.price.value)).toBe(7.25);
}
function finishEvidence(result: Result) {
  const targetFinish = JSON.parse(target.itemDetails).finish, candidateFinish = provider.localizedAspects[5].value;
  const metadata = buildVisualTargetMetadata(target as any), score = pokemonVisualScore(result.row, metadata);
  expect(result.row.metadataMatchScore).toBe(score.score);
  expect(score.score).toBe(score.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(new Set(score.awards.map(award => award.field)).size).toBe(score.awards.length);
  const awards = score.awards.filter(award => award.field === 'finish');
  expect(awards).toHaveLength(1); expect(awards[0]).toMatchObject({ awardedPoints: 10, source: 'structured' });
  expect(score.score).toBeGreaterThanOrEqual(60); expect(score.score).toBeLessThanOrEqual(100);
  const fields = result.row.metadataFieldComparisons.filter((field: Row) => field.fieldKey === 'finish');
  expect(fields).toHaveLength(1);
  expect(fields[0]).toMatchObject({ targetValue: targetFinish, candidateValue: candidateFinish, status: 'match',
    rankingContribution: { potentialPoints: 10, awardedPoints: 10 } });
  const rowHtml = result.table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes('Finish'));
  expect(rowHtml).toContain(targetFinish); expect(rowHtml).toContain(candidateFinish);
  expect(rowHtml).toMatch(/data-ranking-potential-points[^>]*>10<\/td>/);
  expect(rowHtml).toMatch(/data-ranking-score[^>]*>10<\/td>/);
  const resultCell = rowHtml?.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)?.at(-1);
  expect(resultCell).toMatch(/>match<\/td>/);
  expect(resultCell).not.toMatch(/original|score|metadata|differs/i);
  const original = readPokemonSemanticObservations(provider);
  expect(original.truncated).toBe(false);
  expect(original.observations).toContainEqual({ field: 'finish', value: candidateFinish, path: 'localizedAspects[5].value' });
  expect(readPokemonSemanticObservations({ fullItemDetails: JSON.parse(target.itemDetails) }, 'target').observations)
    .toContainEqual({ field: 'finish', value: targetFinish, path: 'fullItemDetails.finish' });
  const normalizedProvider = normalizeEbayMarketplaceCandidate(provider), visual = normalizeVisualSourceCandidate(normalizedProvider as any);
  expect(readMetadataValue(visual.details, ['finish', 'finishVariant'])).toBe(candidateFinish);
  const observations = readPokemonSemanticObservations(result.row);
  expect(observations.truncated).toBe(false);
  expect(observations.observations).toContainEqual({ field: 'finish', value: candidateFinish,
    path: 'normalizedStructuredMetadata.localizedAspects[5].value' });
  // Verify the actual whole-original conflict owner as well as scalar equality.
  expect(comparePokemonMetadataField('finish', targetFinish, candidateFinish)).toBe('match');
  expect(pokemonSemanticMetadataConflicts({ ...target, fullItemDetails: JSON.parse(target.itemDetails) }, result.row)).toEqual([]);
  return score;
}
function conflictingFinish(result: Result) {
  held(result); expect(offline.model).not.toHaveBeenCalled();
  expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'finish')).toBe(false);
  const field = result.row.metadataFieldComparisons.find((entry: Row) => entry.fieldKey === 'finish');
  expect(field?.status).toBe('different');
  expect(field?.rankingContribution.awardedPoints).toBe(0);
}

describe('Normal/Regular Finish through the actual offline eBay Active Pokémon route', () => {
  it.each([['Normal', 'Regular'], ['Regular', 'Normal']])
  ('admits synthetic Nidoran target %s / named candidate %s only after deciding visual Match, with Finish 10 once', async (left, right) => {
    targetDetails({ finish: left }); finish(right);
    const result = await route(); finishEvidence(result); matched(result);
    expect(JSON.parse(target.itemDetails)).toEqual({ ...TARGET_DETAILS, finish: left });
    expect(provider.itemDetails).toEqual(CANDIDATE_DETAILS);
    expect(provider.itemSpecifics).toEqual(CANDIDATE_DETAILS);
    expect(provider.localizedAspects[5]).toEqual({ name: 'Finish', value: right });
    expect(result.row.title).toBe(TITLE);
  });
  it('supports a second independent screenshot-style Nidoran title without title-copying Finish into provider originals', async () => {
    target.title = 'Nidoran Pokemon Base Set 55/102 1999 English';
    provider.title = '1999 Pokemon Nidoran 55/102 Base Set English Common';
    const result = await route(); finishEvidence(result); matched(result);
    expect(provider.itemDetails.finish).toBeUndefined(); expect(provider.itemSpecifics.finish).toBeUndefined();
  });
  it.each([['Normal', 'Regular'], ['Regular', 'Normal']])
  ('applies Finish %s / %s to independent Pidgey identity, not a Nidoran-specific exception', async (left, right) => {
    targetDetails({ cardName: 'Pidgey', cardNumber: '57/102', finish: left });
    target.title = '1999 Pokemon Pidgey 57/102 Base Set English';
    candidateDetails({ cardName: 'Pidgey', cardNumber: '57/102' });
    provider.title = 'Pidgey 57/102 Pokemon Base Set 1999 English Common';
    provider.localizedAspects[0].value = 'Pidgey'; provider.localizedAspects[1].value = '57/102'; finish(right);
    const result = await route(); finishEvidence(result); matched(result);
  });
  it('retains agreeing independent finish spellings and named siblings but earns the Finish weight only once', async () => {
    candidateDetails({ finish: 'Normal', finishVariant: 'Regular' });
    Object.assign(provider.localizedAspects[5], { values: ['Normal'], propertyValue: 'Regular' });
    const result = await route(); matched(result);
    const score = pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any));
    expect(score.awards.filter(award => award.field === 'finish')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'finish')?.awardedPoints).toBe(10);
    const observations = readPokemonSemanticObservations(result.row).observations;
    expect(observations).toContainEqual({ field: 'finish', value: 'Normal', path: 'normalizedStructuredMetadata.itemDetails.finish' });
    expect(observations).toContainEqual({ field: 'finish', value: 'Normal', path: 'normalizedStructuredMetadata.localizedAspects[5].values[0]' });
    expect(observations).toContainEqual({ field: 'finish', value: 'Regular', path: 'normalizedStructuredMetadata.localizedAspects[5].propertyValue' });
    expect(pokemonSemanticMetadataConflicts({ ...target, fullItemDetails: JSON.parse(target.itemDetails) }, result.row)).toEqual([]);
    expect(result.row.metadataFieldComparisons.find((entry: Row) => entry.fieldKey === 'finish')).toMatchObject({
      status: 'match', rankingContribution: { awardedPoints: 10, potentialPoints: 10 } });
  });
  it.each<Decision>(['no_match', 'inconclusive', 'missing'])
  ('does not promote equivalent Finish to automatic Match when the deciding model returns %s', async value => {
    decision = value; const result = await route(); held(result); finishEvidence(result);
    expect(offline.model).toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
  });
  it('retains equivalent Finish scoring without inventing Match when the target image is missing', async () => {
    const result = await route(null); held(result); finishEvidence(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
  });
  it('retains equivalent Finish scoring without inventing Match when the candidate specimen image is missing', async () => {
    delete provider.image;
    const result = await route(); finishEvidence(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
    expect(hasCompletedUsableVisualResponse(result.row)).toBe(false);
    expect(result.row.visualExecution).toMatchObject({ state: 'not_dispatched', selectedForReview: false,
      reasonCode: 'selection_excluded', attempts: [] });
    expect(currentMarketContextAdmission(result.row).basis).not.toBe('visual_match');
    expect(candidateFinalDecision(result.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(result.html).not.toContain('MATCH CONFIRMED'); expect(result.row.identityApproval).toBeUndefined();
    // Preserve the existing non-Match missing-image asking-context policy;
    // route() separately proves it never becomes a completed-sale valuation.
  });
  it.each(['Holo', 'Reverse Holo'])('keeps genuine named original %s opposition hard-held before visual review', async value => {
    finish(value); conflictingFinish(await route()); expect(provider.localizedAspects[5].value).toBe(value);
  });
  it.each([
    { name: 'direct independent finish alias', patch: { finishVariant: 'Holo' } },
    { name: 'named aspect values sibling', sibling: { values: ['Reverse Holo'] } },
  ])('keeps $name opposition despite the agreeing Regular aspect and unchanged title', async ({ patch, sibling }) => {
    if (patch) candidateDetails(patch);
    if (sibling) Object.assign(provider.localizedAspects[5], sibling);
    conflictingFinish(await route()); expect(provider.localizedAspects[5].value).toBe('Regular'); expect(provider.title).toBe(TITLE);
  });
  it('does not silently repair an opposing original target Finish alias into Normal', async () => {
    targetDetails({ finishVariant: 'Holo' });
    conflictingFinish(await route()); expect(JSON.parse(target.itemDetails)).toEqual({ ...TARGET_DETAILS, finishVariant: 'Holo' });
  });
  it.each(['Holo', 'Reverse Holo'])('keeps supported opposing title %s despite equivalent target/original Finish', async value => {
    provider.title = `${TITLE} ${value}`;
    conflictingFinish(await route()); expect(provider.localizedAspects[5].value).toBe('Regular');
  });
  it.each([
    { name: 'opposing named original number', aspect: '56/102' },
    { name: 'opposing title number', title: TITLE.replace('55/102', '56/102') },
  ])('retains $name conflict rather than using Finish equivalence to bypass card identity', async ({ aspect, title }) => {
    if (aspect) provider.localizedAspects[1].value = aspect;
    if (title) provider.title = title;
    const result = await route(); held(result); expect(offline.model).not.toHaveBeenCalled();
    expect(provider.localizedAspects[5].value).toBe('Regular');
    expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'cardNumber')).toBe(false);
  });
  it.each([
    { name: 'graded listing title', title: `${TITLE} PSA 10` },
    { name: 'graded independent originals', patch: { isGraded: 'Yes', grade: '10', gradingCompany: 'PSA' } },
  ])('retains raw/graded $name conflict despite Finish equivalence and available synthetic Match', async ({ title, patch }) => {
    if (title) provider.title = title;
    if (patch) { candidateDetails(patch); provider.localizedAspects[7].value = 'Yes'; provider.condition = 'Graded'; }
    const result = await route(); held(result);
    expect(result.row.visualExecution.hardExclusion).toBe(true);
    expect(currentMarketContextGradingHold(result.row)).not.toBeNull();
    if (title) {
      // The actual route reviews pixels before joining outer title holds. Its
      // retained synthetic Match must still not authorize market admission.
      expect(offline.model).toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBe('match');
    } else expect(offline.model).not.toHaveBeenCalled();
    expect(JSON.parse(target.itemDetails).isGraded).toBe('No');
    expect(provider.localizedAspects[5].value).toBe('Regular');
  });
  it('does not replace capped-out visual review with equivalent Finish metadata despite an eligible native score', async () => {
    const score = pokemonVisualScore(normalizeEbayMarketplaceCandidate(provider) as any, buildVisualTargetMetadata(target as any));
    const cap = pokemonVisualCap(score.score); expect(cap).toBeGreaterThan(0);
    providers = [...Array.from({ length: cap }, (_, index) => ({ ...wire(provider), itemId: `synthetic-normal-regular-cap-${index}`,
      itemWebUrl: `https://example.test/normal-regular/listing-cap-${index}`,
      image: { imageUrl: `https://example.test/normal-regular/cap-${index}.jpg` } })), provider];
    decision = 'inconclusive'; modelLimit = cap * 2;
    const result = await route(); held(result); finishEvidence(result);
    expect(result.row.metadataMatchRank).toBe(cap + 1); expect(result.row.visualReviewStatus).toBe('not_reviewed');
    expect(result.row.visualReviewRationale).toMatch(/cap/i);
    expect(offline.model).toHaveBeenCalled();
    expect(offline.model.mock.calls.some(([request]) => parts(request).some(part => part.type === 'image_url'
      && part.image_url.url === IMAGE))).toBe(false);
  });
  it('retains the native score floor and review caps instead of treating equivalent Finish as visual authority', () => {
    expect([59, 60, 70, 80, 90].map(pokemonVisualCap)).toEqual([0, 4, 4, 6, 8]);
    const normalized = normalizeEbayMarketplaceCandidate(provider);
    const score = pokemonVisualScore(normalized as any, buildVisualTargetMetadata(target as any));
    expect(score.awards.filter(award => award.field === 'finish')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'finish')?.awardedPoints).toBe(10);
    expect(pokemonVisualCap(score.score)).toBeGreaterThan(0); expect(offline.model).not.toHaveBeenCalled();
  });
});
