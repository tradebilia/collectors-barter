import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Offline acquisition seams only. The reader, actual visual request/parser,
// population ranking, routes, signatures, normalization, valuation and SSR run.
const offline = vi.hoisted(() => ({ card: vi.fn(), cardsight: vi.fn(), model: vi.fn(), fetch: vi.fn(),
  denied: [] as string[], db: vi.fn(() => { throw new Error('Reader integration forbids database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'listing-reader-offline-signing-key', appId: 'listing-reader-offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./theCardApi', () => ({ lookupTheCardApi: offline.card }));
vi.mock('./cardsightAi', async importOriginal => ({ ...await importOriginal<typeof import('./cardsightAi')>(), lookupCardsightAi: offline.cardsight }));

import { testAIRouter } from './testAIRouter';
import { annotatePreVisualComparableScores, buildVisualTargetMetadata, filterVisualSourceCandidates, type VisualSourceCandidate } from './testAiVisualSourceFilter';
import { bindMetadataRankingPopulation, freezeMetadataRankingPopulation } from '../shared/testAiRankingPopulation';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Mode = 'match' | 'no_match' | 'inconclusive' | 'failure';
type Fixture = { sourceId: 'the_card_api' | 'cardsight_ai'; active: boolean; price: number; url: string; resolved: string; images: string[] };
const NOW = new Date('2026-12-17T12:00:00.000Z');
const KEY = 'listing-reader-offline-signing-key';
const TITLE = '1989 Upper Deck Ken Griffey Jr. #1 PSA 10';
const TARGET_IMAGE = 'https://example.test/reader-integration/target.png';
const DETAILS = { year: '1989', manufacturer: 'Upper Deck', setName: 'Upper Deck', player: 'Ken Griffey Jr.', cardNumber: '1',
  sport: 'Baseball', grade: '10', certificationCompany: 'PSA', isGraded: 'yes', rookieCard: 'yes', autograph: 'no', serialNumbered: 'no' };
const TARGET = { title: TITLE, category: 'sports_cards', itemType: 'single_card', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify(DETAILS), imageUrl: TARGET_IMAGE };
// Sanitized listing and CDN paths, not captured private/signed image paths.
const SOLD: Fixture = { sourceId: 'the_card_api', active: false, price: 4440,
  url: 'https://www.fanaticscollect.com/weekly/offline-weekly/griffey-1989-psa10',
  resolved: 'https://www.fanaticscollect.com/weekly/offline-weekly/griffey-1989-psa10',
  images: ['https://cdn-vault.fanaticscollect.com/offline-fixture/weekly-front.png',
    'https://dilxwvfkfup17.cloudfront.net/offline-fixture/weekly-back.png'] };
const ACTIVE: Fixture = { sourceId: 'cardsight_ai', active: true, price: 15000,
  url: 'https://showme.cards/qAqXyfzo', resolved: 'https://www.fanaticscollect.com/buy-now/offline-buy-now/griffey-1989-psa10',
  images: ['https://dilxwvfkfup17.cloudfront.net/offline-fixture/buy-now-front.png',
    'https://cdn-vault.fanaticscollect.com/offline-fixture/buy-now-back.png'] };
// Independent supported-origin positive control, never a relabeled Fanatics sale.
const SIGNABLE: Fixture = { ...SOLD, url: 'https://www.ebay.com/itm/176198900001',
  resolved: 'https://www.ebay.com/itm/176198900001',
  images: ['https://example.test/reader-integration/supported-front.png', 'https://example.test/reader-integration/supported-back.png'] };
const RECOMMENDATION = 'https://cdn-vault.fanaticscollect.com/offline-fixture/not-the-listing.png';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzWQAAAAASUVORK5CYII=', 'base64');
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
let mode: Mode, readerUnavailable: boolean, requireGalleryDecision: boolean, fixtures: Fixture[];
function originalRow(fixture: Fixture, patch: Row = {}): Row {
  return { id: `${fixture.sourceId}-offline-griffey`, saleId: `${fixture.sourceId}-offline-griffey`, sourceId: fixture.sourceId,
    title: TITLE, url: fixture.url, price: fixture.price, currency: 'USD', date: fixture.active ? null : '2026-12-01T00:00:00.000Z',
    completed: !fixture.active, confirmed: !fixture.active, saleStatus: fixture.active ? 'active' : 'completed',
    priceBasis: fixture.active ? 'asking' : 'sold', valuationEligible: !fixture.active,
    platform: fixture === SIGNABLE ? 'eBay' : 'Fanatics Collect', marketplace: fixture === SIGNABLE ? 'ebay' : 'fanatics',
    sourceEndpoint: fixture.active ? 'marketplace' : 'pricing',
    listingType: fixture.active ? 'fixed' : 'auction', itemDetails: { ...DETAILS },
    ...(fixture.sourceId === 'cardsight_ai' ? { cardsightGradePartition: 'exact', certificationCompany: 'PSA', grade: '10' } : {}),
    raw: { sentinel: 'preserve-original-provider-facts', original_price: fixture.price, currency: 'USD' }, ...patch };
}
function markdown(fixture: Fixture): string {
  return `Title: ${TITLE}\n\nURL Source: ${fixture.resolved}\n\nMarkdown Content:\n# ${TITLE}\n\n` +
    '## Listing Gallery\n\n' +
    `![${TITLE} - Front](${fixture.images[0]})\n\n![${TITLE} - Back](${fixture.images[1]})\n\n` +
    `## You may also like\n\n![Recommended different card - Front](${RECOMMENDATION})\n`;
}
function response(body: BodyInit, status: number, contentType: string, url: string): Response {
  const value = new Response(body, { status, headers: { 'content-type': contentType } });
  Object.defineProperty(value, 'url', { value: url });
  return value;
}
function modelParts(request: Row): Row[] {
  return request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
}
function expectRecovery(row: Row, fixture: Fixture) {
  expect(row).toMatchObject({ imageUrl: fixture.images[0], imageUrls: fixture.images, imageAvailability: 'available',
    imageRetrieval: { method: 'listing_reader_fallback', listingUrl: fixture.url, imageUrl: fixture.images[0], imageUrls: fixture.images } });
  expect(row.imageUrls.length).toBeLessThanOrEqual(3);
  expect(row.imageUrls).not.toContain(RECOMMENDATION);
}
function expectReaderRequests(fixture: Fixture) {
  const calls = offline.fetch.mock.calls;
  expect(calls.some(([input]) => String(input) === fixture.url)).toBe(true);
  const readers = calls.filter(([input]) => String(input) === `https://r.jina.ai/${fixture.url}`
    || String(input) === `https://r.jina.ai/${fixture.resolved}`);
  expect(readers).toHaveLength(1);
  expect(new Headers(readers[0][1]?.headers).get('X-With-Images-Summary')).toBe('true');
  for (const image of fixture.images) expect(calls.some(([input]) => String(input) === image)).toBe(true);
}
function expectHeld(row: Row) {
  expect(row.visualReviewFinalDecision).not.toBe('match');
  expect(row.identityApproval).toBeUndefined();
  expect(currentMarketContextAdmission({ ...row, saleStatus: 'active', priceBasis: 'asking', visualRequirement: 'required' }).eligible).toBe(false);
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; mode = 'match'; readerUnavailable = false; requireGalleryDecision = false; fixtures = [SOLD, ACTIVE, SIGNABLE];
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.stubEnv('DATABASE_URL', '');
  offline.card.mockRejectedValue(new Error('Unconfigured Card API call forbidden'));
  offline.cardsight.mockRejectedValue(new Error('Unconfigured Cardsight call forbidden'));
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'object' && 'url' in input ? input.url : String(input);
    const direct = fixtures.find(fixture => fixture.url === url);
    if (direct && direct.url !== direct.resolved) {
      const redirect = response('Redirect', 302, 'text/html', direct.url);
      redirect.headers.set('Location', direct.resolved); return redirect;
    }
    if (direct || fixtures.some(fixture => fixture.resolved === url)) return response('Forbidden', 403, 'text/html', url);
    const reader = fixtures.find(fixture => url === `https://r.jina.ai/${fixture.url}` || url === `https://r.jina.ai/${fixture.resolved}`);
    if (reader) {
      expect(new Headers(init?.headers).get('X-With-Images-Summary')).toBe('true');
      return response(readerUnavailable ? 'Reader unavailable' : markdown(reader), readerUnavailable ? 503 : 200, 'text/plain; charset=utf-8', url);
    }
    if (fixtures.some(fixture => fixture.images.includes(url))) return response(PNG, 200, 'image/png', url);
    offline.denied.push(`Unconfigured offline HTTP: ${url}`); throw new Error('No live HTTP permitted');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = modelParts(request), text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = parts.filter(part => part.type === 'image_url').map(part => part.image_url?.url);
    const fixture = fixtures.find(fixture => fixture.images.some(image => images.includes(image)));
    if (!fixture || !images.includes(TARGET_IMAGE) || !images.includes(fixture.images[0])
      || images.includes(RECOMMENDATION) || !text.includes('Ken Griffey')) {
      offline.denied.push('Model request did not contain the target and validated original listing photo');
      throw new Error('Unconfigured model request forbidden');
    }
    if (images.length > 2) expect(fixture.images.every(image => images.includes(image))).toBe(true);
    if (mode === 'failure') throw new Error('Controlled offline model failure');
    const deciding = requireGalleryDecision && !images.includes(fixture.images[1]) ? 'inconclusive' : mode;
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(text.match(/CANDIDATE (\d+)/)?.[1] ?? 0),
      finalDecision: deciding, verdict: deciding === 'match' ? 'match' : deciding === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: deciding === 'match' ? 'Controlled fixture pixels confirm this one 1989 Upper Deck Ken Griffey Jr. #1 PSA 10 card.'
        : 'Controlled deciding response does not establish a matching product; retain for review.', visualDifferences: [],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        autographAssessment: {
          target: { signature: 'unsigned', label: 'ordinary_card_grade', labelText: 'PSA 10',
            observation: 'Controlled model-response target: clear card surfaces have no added signature ink, and PSA 10 is an ordinary card grade. This synthetic observation is not inferred from the title or captured photos.' },
          candidate: deciding === 'inconclusive'
            ? { signature: 'unreadable', label: 'unreadable', labelText: '',
              observation: 'Controlled inconclusive model-response candidate: relevant card surfaces and label remain unresolved in this pass. No signed or unsigned conclusion is made about the original listing photos.' }
            : { signature: 'unsigned', label: 'ordinary_card_grade', labelText: 'PSA 10',
              observation: 'Controlled model-response candidate: clear card surfaces have no added signature ink, and PSA 10 is an ordinary card grade. This separate synthetic observation is not inferred from listing text or captured photos.' },
        },
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: mode !== 'no_match', artworkMatches: mode !== 'no_match',
        dateMatches: true, varietyMatches: true } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); }
});

describe('403 reader gallery through real visual filter and immutable ranking population', () => {
  it.each([SOLD, ACTIVE])('$sourceId preserves original rank, score and financial facts and dispatches the validated listing photo', async fixture => {
    const row = originalRow(fixture), original = wire(row);
    const frozen = freezeMetadataRankingPopulation([row], { populationId: `reader-${fixture.sourceId}`, sourceId: fixture.sourceId, scorerRole: 'exact_comparable' });
    const population = bindMetadataRankingPopulation(frozen, annotatePreVisualComparableScores(frozen.listings, buildVisualTargetMetadata(TARGET)));
    const bindings = [...population.bindings], entries = new Map(population.entries);
    const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: fixture.sourceId,
      visualProvider: 'openai', targetImageUrl: TARGET_IMAGE, targetMetadata: buildVisualTargetMetadata(TARGET),
      listings: population.listings as VisualSourceCandidate[], rankingPopulation: population });
    const emitted = [...filtered.listings, ...(filtered.contextListings ?? [])];
    expect(emitted).toHaveLength(1); expectRecovery(emitted[0], fixture); expectReaderRequests(fixture);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(emitted[0]).toMatchObject({ price: fixture.price, currency: 'USD', url: fixture.url, raw: original.raw,
      metadataMatchScore: population.listings[0].metadataMatchScore, metadataMatchRank: 1,
      visualReviewFinalDecision: 'match', visualExecution: { state: 'completed', identity: { result: 'match', origin: 'visual' },
        attempts: [{ stage: 'initial', outcome: 'usable_review' }] } });
    expect(emitted[0].metadataScoreAwards).toEqual(population.listings[0].metadataScoreAwards);
    expect(emitted[0].metadataRanking).toEqual(bindings[0]);
    expect(population.bindings).toEqual(bindings); expect(population.entries).toEqual(entries); expect(row).toEqual(original);
    expect(population.listings[0]).not.toHaveProperty('imageUrl');
  });

  it.each([SOLD, ACTIVE])('$sourceId independent deciding gallery pass receives both recovered photos', async fixture => {
    requireGalleryDecision = true;
    const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: fixture.sourceId, visualProvider: 'openai',
      targetImageUrl: TARGET_IMAGE, targetMetadata: buildVisualTargetMetadata(TARGET), listings: [originalRow(fixture)] });
    const row = [...filtered.listings, ...(filtered.contextListings ?? [])][0]; expectRecovery(row, fixture);
    expect(offline.model.mock.calls.length).toBeGreaterThanOrEqual(2);
    const decidingImages = modelParts(offline.model.mock.calls.at(-1)![0]).filter(part => part.type === 'image_url').map(part => part.image_url?.url);
    expect(decidingImages).toEqual(expect.arrayContaining([TARGET_IMAGE, ...fixture.images]));
    expect(row).toMatchObject({ visualReviewFinalDecision: 'match', visualExecution: { state: 'completed',
      attempts: [{ stage: 'initial', outcome: 'usable_review' }, { stage: 'high_resolution_retry', outcome: 'usable_review' }] } });
  });

  it.each(['no_match', 'inconclusive', 'failure'] as const)('recovered images plus actual deciding %s stay fail-closed at score 98', async decision => {
    mode = decision;
    const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: ACTIVE.sourceId, visualProvider: 'openai',
      targetImageUrl: TARGET_IMAGE, targetMetadata: buildVisualTargetMetadata(TARGET), listings: [originalRow(ACTIVE)] });
    const rows = [...filtered.listings, ...(filtered.contextListings ?? [])]; expect(rows).toHaveLength(1);
    expectRecovery(rows[0], ACTIVE); expect(offline.model).toHaveBeenCalled(); expectHeld({ ...rows[0], metadataMatchScore: 98 });
  });

  it('retains the full population and frozen high score when a recovered required row is cap-skipped', async () => {
    const candidates = Array.from({ length: 13 }, (_, index) => originalRow(ACTIVE, { id: `cap-${index}`, saleId: `cap-${index}`,
      // Distinct URLs preserve separate offered occurrences; just the last row needs recovery.
      url: index === 12 ? ACTIVE.url : `https://example.test/reader-cap/${index}`,
      ...(index < 12 ? { imageUrl: ACTIVE.images[0], imageUrls: ACTIVE.images } : {}) }));
    const frozen = freezeMetadataRankingPopulation(candidates, { populationId: 'reader-cap-population', sourceId: ACTIVE.sourceId, scorerRole: 'exact_comparable' });
    const population = bindMetadataRankingPopulation(frozen, annotatePreVisualComparableScores(frozen.listings, buildVisualTargetMetadata(TARGET)));
    const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: ACTIVE.sourceId,
      visualProvider: 'openai', targetImageUrl: TARGET_IMAGE, targetMetadata: buildVisualTargetMetadata(TARGET),
      listings: population.listings, rankingPopulation: population });
    const rows = [...filtered.listings, ...(filtered.contextListings ?? [])]; expect(rows).toHaveLength(13);
    const recovered = rows.find(row => row.saleId === 'cap-12')!; expectRecovery(recovered, ACTIVE);
    expect(recovered).toMatchObject({ metadataMatchScore: 98, metadataMatchRank: 13, price: 15000, currency: 'USD',
      visualReviewStatus: 'not_reviewed', visualExecution: { state: 'not_dispatched', attempts: [] } });
    expectHeld({ ...recovered, visualRequirement: 'required' });
    expect(currentMarketContextAdmission(recovered).eligible).toBe(false);
    expect(offline.model.mock.calls.length).toBeGreaterThan(0); expect(offline.model.mock.calls.length).toBeLessThanOrEqual(10);
    for (const original of population.listings) {
      const emitted = rows.find(row => row.saleId === original.saleId)!;
      expect(emitted.metadataRanking).toEqual(original.metadataRanking); expect(emitted.metadataMatchScore).toBe(98);
      expect(emitted.metadataScoreAwards).toEqual(original.metadataScoreAwards); expect(emitted.price).toBe(original.price);
    }
  });

  it('failed recovery never turns an explicitly required missing-image row into current context at score 98', async () => {
    readerUnavailable = true;
    const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: ACTIVE.sourceId, visualProvider: 'openai',
      targetImageUrl: TARGET_IMAGE, targetMetadata: buildVisualTargetMetadata(TARGET), listings: [originalRow(ACTIVE, { visualRequirement: 'required' })] });
    const rows = [...filtered.listings, ...(filtered.contextListings ?? [])]; expect(rows).toHaveLength(1);
    expect(rows[0].imageUrl ?? null).toBeNull(); expect(offline.model).not.toHaveBeenCalled();
    expectHeld({ ...rows[0], metadataMatchScore: 98, visualRequirement: 'required' });
  });

  it('failed recovery preserves incoming required and cannot authorize high-score context', async () => {
    readerUnavailable = true;
    const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: ACTIVE.sourceId, visualProvider: 'openai',
      targetImageUrl: TARGET_IMAGE, targetMetadata: buildVisualTargetMetadata(TARGET), listings: [originalRow(ACTIVE, { visualRequirement: 'required' })] });
    const rows = [...filtered.listings, ...(filtered.contextListings ?? [])]; expect(rows).toHaveLength(1);
    expect(offline.model).not.toHaveBeenCalled(); expect(rows[0].imageUrl ?? null).toBeNull();
    expect(rows[0].visualRequirement).toBe('required');
    expectHeld(rows[0]);
    expect(currentMarketContextAdmission({ ...rows[0], metadataMatchScore: 98 }).eligible,
      JSON.stringify({ requirement: rows[0].visualRequirement, execution: rows[0].visualExecution })).toBe(false);
  });

  it.each(['mixed-match', 'mixed-failure', 'no-target', 'unranked-no-image', 'unranked-no-target'] as const)(
    '%s return preserves required without changing other model decisions or provider facts', async branch => {
      readerUnavailable = true; mode = branch === 'mixed-failure' ? 'failure' : 'match';
      const required = originalRow(ACTIVE, { visualRequirement: 'required' }), original = wire(required);
      const mixed = branch.startsWith('mixed-');
      const filtered = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: ACTIVE.sourceId, visualProvider: 'openai',
        targetImageUrl: branch.endsWith('no-target') ? null : TARGET_IMAGE,
        targetMetadata: branch.startsWith('unranked-') ? 'title=Example collectible; category=other' : buildVisualTargetMetadata(TARGET),
        listings: [required, ...(mixed ? [originalRow(ACTIVE, { id: 'reviewable', saleId: 'reviewable',
          url: 'https://example.test/reader-integration/reviewable', imageUrl: ACTIVE.images[0], imageUrls: ACTIVE.images })] : [])] });
      const rows = [...filtered.listings, ...(filtered.contextListings ?? [])], row = rows.find(row => row.saleId === required.saleId)!;
      expect(row).toMatchObject({ visualRequirement: 'required', price: original.price, currency: original.currency, url: original.url, raw: original.raw });
      expect(currentMarketContextAdmission({ ...row, metadataMatchScore: 98 })).toEqual({ eligible: false, basis: 'held' });
      expect(required).toEqual(original); expect(rows).toHaveLength(mixed ? 2 : 1);
      if (mixed) {
        expect(offline.model).toHaveBeenCalled();
        const reviewed = rows.find(row => row.saleId === 'reviewable')!;
        expect(reviewed.visualReviewFinalDecision).toBe(branch === 'mixed-match' ? 'match' : 'inconclusive');
      } else expect(offline.model).not.toHaveBeenCalled();
    });

  it('a failed started review stays required when its image and explicit required flag are absent', async () => {
    readerUnavailable = true;
    const checked = await route(ACTIVE, { visualExecution: { version: 1, state: 'timed_out', reasonCode: 'candidate_timeout',
      selectedForReview: true, hardExclusion: false, identity: { result: 'manual_unknown', origin: 'unknown' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'timed_out' }] } });
    expect(checked.row.visualRequirement).toBe('required');
    // Preserve the existing failed review, without inventing a fresh model call.
    expect(checked.row.visualExecution).toMatchObject({ state: 'timed_out', attempts: [{ outcome: 'timed_out' }] });
    expect(offline.model).not.toHaveBeenCalled(); expect(checked.row.imageUrl ?? null).toBeNull();
    expect(currentMarketContextAdmission(checked.row)).toEqual({ eligible: false, basis: 'held' });
    expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(checked.html).not.toContain('CURRENT MARKET CONTEXT'); expect(checked.html).not.toContain('USED IN VALUATION');
  });

  it('an untouched Sports Card missing-image row stays held even when its required flag is omitted', async () => {
    readerUnavailable = true;
    const checked = await route(ACTIVE);
    expect(checked.row.visualRequirement).toBe('not_required_pre_visual');
    expect(currentMarketContextAdmission(checked.row)).toEqual({ eligible: false, basis: 'held' });
    expect(offline.model).not.toHaveBeenCalled(); expect(checked.profile.primaryValue).toBeNull();
    expect(checked.row.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: false, attempts: [] });
    expect(checked.html).toContain('NOT USED');
    expect(checked.html).not.toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT');
    expect(checked.html).not.toContain('CURRENT MARKET CONTEXT — HIGH METADATA SCORE');
  });

  it.each([
    ['title=Example original art; category=comics; itemType=original_art', 'not_required_original_art'],
    ['title=Example lot; category=other; itemType=lot', 'not_required_pre_visual'],
    ['title=Example signed item; category=autographs; itemType=signed_item', 'not_required_autograph_market_context'],
  ])('intentional nonvisual workflow stays nonvisual with omitted or explicit required: %s', async (targetMetadata, requirement) => {
    for (const patch of [{}, { visualRequirement: 'required' }]) {
      const filtered = await filterVisualSourceCandidates<Row>({ sourceRole: 'marketplace', sourceLabel: 'Offline context only',
        targetImageUrl: TARGET_IMAGE, targetMetadata, listings: [{ title: 'Example context listing', url: ACTIVE.url, ...patch }] });
      const rows = [...filtered.listings, ...(filtered.contextListings ?? [])];
      expect(rows).toHaveLength(1); expect(rows[0].visualRequirement).toBe(requirement);
      expect(rows[0].visualExecution).toMatchObject({ state: 'not_dispatched', attempts: [] });
    }
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });
});

async function route(fixture: Fixture, patch: Row = {}) {
  const raw = originalRow(fixture, patch), original = wire(raw), target = wire(TARGET);
  const result = { status: 'success', query: 'offline original acquisition query', sales: fixture.active ? [] : [raw],
    activeListings: fixture.active ? [raw] : [], context: [], messages: [], raw: { sentinel: 'original-provider-response' } };
  (fixture.sourceId === 'the_card_api' ? offline.card : offline.cardsight).mockResolvedValue(result);
  const packet = wire(await (fixture.sourceId === 'the_card_api' ? caller().getTheCardApiData(TARGET) : caller().getCardsightAiData(TARGET))) as Row;
  expect(raw).toEqual(original); expect(TARGET).toEqual(target);
  const rows = [...packet.sales, ...packet.context, ...(packet.activeListings ?? [])];
  const row = rows.find((row: Row) => row.url === fixture.url) as Row;
  expect(row, JSON.stringify(packet)).toBeDefined();
  const intake = buildItemAuditSubmission([{ id: fixture.sourceId, label: fixture.sourceId, kind: 'market_completed', packet }], 'reader-integration-route');
  const normalized = normalizeAnalysisMarketSale(wire(row), NOW, { signingKey: KEY, target: TARGET, category: TARGET.category });
  const profile = buildMarketProfile(TARGET, [normalized.sale], null, NOW);
  const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const { imageUrl: _acquisitionImage, ...auditTarget } = TARGET;
  const audit = await caller().auditItemValuation(wire({ item: { ...auditTarget, approvalTargetImageReference: TARGET_IMAGE }, sales: intake.submitted }) as any);
  expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  expect(audit.snapshot.profile.primaryValue).toBe(profile.primaryValue);
  expect(audit.snapshot.profile.authoritativeSaleCount).toBe(profile.authoritativeSaleCount);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: 'reader-integration-route', submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: fixture.active ? profile.comparables : audit.snapshot.profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: fixture.sourceId, targetImageUrl: TARGET_IMAGE }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  return { packet, row, intake, normalized, profile, audit, html };
}

describe('connected Card API/Cardsight routes with reader recovery, signed economics and rendered destinations', () => {
  it.each([false, true])('completed Fanatics Card API sale historic=%s retains its independent unresolved-origin financial hold after actual Match', async historic => {
    const checked = await route(SOLD, historic ? { date: '2024-12-01T00:00:00.000Z' } : {});
    expectRecovery(checked.row, SOLD); expectReaderRequests(SOLD); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(checked.row).toMatchObject({ title: TITLE, price: 4440, currency: 'USD', url: SOLD.url, visualReviewFinalDecision: 'match' });
    expect(verifyCanonicalObservation(wire(checked.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(checked.normalized.sale, TARGET, TARGET_IMAGE)).toBeNull();
    expect(checked.row.identityApproval).toBeUndefined();
    expect(checked.row.sourceEconomics).toMatchObject({ convention: 'origin_unresolved', finalContextOnly: true });
    expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(checked.profile.comparables[0].valuationUse?.sourceAdmission.blockerCodes).toContain('AUCTION_AMOUNT_UNRESOLVED');
    expect(checked.profile.comparables[0].valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
    expect(checked.html).not.toContain('USED IN VALUATION');
  });

  it.each([false, true])('separate supported eBay-origin Card API control historic=%s preserves signed approval and recency destination', async historic => {
    const checked = await route(SIGNABLE, historic ? { date: '2024-12-01T00:00:00.000Z' } : {});
    expectRecovery(checked.row, SIGNABLE); expectReaderRequests(SIGNABLE); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(checked.row).toMatchObject({ title: TITLE, price: 4440, currency: 'USD', url: SIGNABLE.url, visualReviewFinalDecision: 'match' });
    expect(verifyCanonicalObservation(wire(checked.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(checked.normalized.sale, TARGET, TARGET_IMAGE)).not.toBeNull();
    expect(checked.intake.submitted).toHaveLength(1);
    expect(checked.profile.primaryValue).toBe(historic ? null : 4440);
    expect(checked.profile.authoritativeSaleCount).toBe(historic ? 0 : 1);
    const code = historic ? 'HISTORIC_MARKET_CONTEXT' : 'CURRENT_SALES_PRIMARY';
    expect(checked.profile.comparables[0].valuationUse?.use.code).toBe(code);
    expect(checked.html).toContain(historic ? 'HISTORIC MARKET CONTEXT' : 'USED IN VALUATION');
  });

  it('Cardsight shortlink Buy Now Match is asking context only, never a completed-sale value', async () => {
    const checked = await route(ACTIVE); expectRecovery(checked.row, ACTIVE); expectReaderRequests(ACTIVE);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(checked.row).toMatchObject({ sourceId: 'cardsight_ai', sourceEndpoint: 'marketplace', title: TITLE,
      price: 15000, currency: 'USD', url: ACTIVE.url, saleStatus: 'active', priceBasis: 'unknown', visualReviewFinalDecision: 'match' });
    expect(currentMarketContextAdmission(checked.row)).toMatchObject({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(checked.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(checked.html).not.toContain('USED IN VALUATION');
    expect(checked.html).toContain('CURRENT MARKET CONTEXT');
  });

  it.each(['no_match', 'inconclusive', 'failure'] as const)('Card API reader recovery with actual %s has no signed approval or valuation', async decision => {
    mode = decision; const checked = await route(SOLD); expectRecovery(checked.row, SOLD); expect(offline.model).toHaveBeenCalled();
    expectHeld(checked.row); expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(getVerifiedIdentityApproval(checked.normalized.sale, TARGET, TARGET_IMAGE)).toBeNull();
    expect(checked.profile.comparables[0].valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
    expect(checked.html).not.toContain('MATCH CONFIRMED'); expect(checked.html).not.toContain('USED IN VALUATION');
  });

  it.each(['no_match', 'inconclusive', 'failure'] as const)('Cardsight Buy Now actual deciding %s cannot acquire context from its high metadata score', async decision => {
    mode = decision; const checked = await route(ACTIVE); expectRecovery(checked.row, ACTIVE); expect(offline.model).toHaveBeenCalled();
    expect(checked.row.metadataMatchScore).toBeGreaterThanOrEqual(90);
    expectHeld(checked.row); expect(currentMarketContextAdmission(checked.row).eligible).toBe(false);
    expect(candidateFinalDecision(checked.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(checked.html).not.toContain('MATCH CONFIRMED'); expect(checked.html).not.toContain('USED IN VALUATION');
  });

  it.each([SOLD])('$sourceId unavailable reader leaves required missing-image rows held through JSON/audit/SSR', async fixture => {
    readerUnavailable = true; const checked = await route(fixture, { visualRequirement: 'required' });
    expect(offline.model).not.toHaveBeenCalled(); expect(checked.row.imageUrl ?? null).toBeNull();
    expect(checked.row.metadataMatchScore).toBeGreaterThanOrEqual(90);
    expectHeld(checked.row); expect(currentMarketContextAdmission(checked.row).eligible).toBe(false);
    expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(checked.html).not.toContain('MATCH CONFIRMED'); expect(checked.html).not.toContain('USED IN VALUATION');
  });

  it('Cardsight unavailable reader retains required through JSON/audit/SSR instead of high-score context', async () => {
    readerUnavailable = true; const checked = await route(ACTIVE, { visualRequirement: 'required' });
    expect(offline.model).not.toHaveBeenCalled(); expect(checked.row.imageUrl ?? null).toBeNull();
    expect(checked.row.visualRequirement).toBe('required');
    expect(checked.row.metadataMatchScore).toBeGreaterThanOrEqual(90);
    expectHeld(checked.row); expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
    expect(checked.html).not.toContain('MATCH CONFIRMED'); expect(checked.html).not.toContain('USED IN VALUATION');
    expect(checked.html).not.toContain('CURRENT MARKET CONTEXT'); expect(checked.html).not.toContain('HISTORIC MARKET CONTEXT');
    expect(candidateFinalDecision(checked.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(checked.audit.snapshot.profile.comparables.every((row: Row) => row.valuationUse?.use.code !== 'HISTORIC_MARKET_CONTEXT')).toBe(true);
    expect(currentMarketContextAdmission(checked.row)).toEqual({ eligible: false, basis: 'held' });
  });

  it.each(['unsigned', 'price', 'currency', 'target-image'] as const)('%s cannot turn reader-recovered Match into replayable valuation authority', async attack => {
    const checked = await route(SIGNABLE), sale = wire(checked.row), target = wire(TARGET);
    expect(checked.profile.primaryValue).toBe(4440);
    if (attack === 'unsigned') delete sale.provenanceToken;
    if (attack === 'price' || attack === 'currency') {
      const [encoded, signature] = sale.provenanceToken.split('.');
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      payload.facts[attack] = attack === 'price' ? 15000 : 'GBP';
      sale.provenanceToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    }
    if (attack === 'target-image') target.imageUrl = 'https://example.test/reader-integration/changed-target.png';
    const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const normalized = normalizeAnalysisMarketSale(sale, NOW, { signingKey: KEY, target, category: target.category });
    const profile = buildMarketProfile(target, [normalized.sale], null, NOW);
    expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
    expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  });
});
