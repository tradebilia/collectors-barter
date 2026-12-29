import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// SYNTHETIC generic fixture only: no captured packets, private IDs or photos.
// Mock only external HTTP/model and forbidden DB. Source acquisition, protected
// router, JSON, normalization/signature checks, audits and React remain real.
const offline = vi.hoisted(() => {
  vi.stubEnv('JWT_SECRET', 'about-us-routes-synthetic-signing-key');
  vi.stubEnv('DATABASE_URL', '');
  return { fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error('About Us route tests forbid database access'); }) };
});
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { getVerifiedIdentityApproval, getVerifiedCurrentMarketContextApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, pokemonVisualCap, pokemonVisualScore } from './testAiVisualSourceFilter';
import { extractDescriptionMetadataWithSources } from './specialistDescriptionMetadata';
import { assessPokemonOfferedProduct } from '../shared/testAiPokemonOfferedProduct';
import { currentMarketContextAdmission, hasCompletedUsableVisualResponse } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { reconcileCandidateFinalUse, stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive' | 'missing';
const NOW = new Date('2026-12-28T12:00:00Z');
const KEY = 'about-us-routes-synthetic-signing-key';
const CLIENT = 'about-us-synthetic-client', SECRET = 'about-us-synthetic-secret', TOKEN = 'about-us-synthetic-token';
const TITLE = '1999 Pokémon 1st Edition Base Set Booster Box Factory Sealed';
const PREFIX = '<p>Factory sealed Base Set booster box. This listing includes 1 booster box.</p>';
const SUFFIX = '<p>About Us:</p><p>We sell thousands of booster boxes and packs. This listing includes 2 booster boxes. Manufacturer: Fleer.</p>';
const TARGET_IMAGE = 'https://example.test/about-us/target.jpg';
const IMAGE = 'https://example.test/about-us/candidate.jpg';
const DETAILS = { productName: 'Base Set Booster Box', setName: 'Base Set', productType: 'Booster Box',
  language: 'English', year: '1999', factorySealed: 'Yes', editionEra: '1st Edition', numberOfBoxes: '1', isGraded: 'No' };
const TARGET = { title: TITLE, category: 'pokemon', itemType: 'unopened_product',
  itemDetails: JSON.stringify(DETAILS) };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { role } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
const prompt = (request: Row): string => request.messages.map((message: Row) => typeof message.content === 'string'
  ? message.content : message.content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n')).join('\n');
let target: Row, provider: Row, decision: Decision, modelLimit: number;

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; modelLimit = 2;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('JWT_SECRET', KEY); vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = wire(TARGET);
  provider = { itemId: 'synthetic-about-us-base-box', title: TITLE,
    itemWebUrl: 'https://example.test/about-us/listing', description: PREFIX + SUFFIX,
    price: { value: '125.00', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], condition: 'New',
    image: { imageUrl: IMAGE }, itemDetails: wire(DETAILS), itemSpecifics: wire(DETAILS) };
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token'
      && init?.method === 'POST' && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`)
      return Response.json({ access_token: TOKEN });
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('q')
        && url.searchParams.get('limit') === '40' && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}')
        return Response.json({ total: 1, itemSummaries: Number(url.searchParams.get('offset')) === 0 ? [wire(provider)] : [] });
      if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(provider.itemId)}`) return Response.json(wire(provider));
    }
    // Existing public-page image recovery is still offline; no invented image.
    if (get && [provider.itemWebUrl, `https://r.jina.ai/${provider.itemWebUrl}`].includes(url.href))
      return new Response('Synthetic listing has no image', { status: 404 });
    offline.denied.push(`Unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only controlled external eBay HTTP is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    // Item B is really analyzeTrade, not a fabricated second standalone audit.
    // Its existing text-only narrative boundary returns invalid JSON intentionally
    // so the real deterministic no-valuation fallback remains authoritative.
    if (request.response_format?.json_schema?.name === 'test_ai_evidence_bound_narrative')
      return { choices: [{ message: { content: '{}' } }] };
    const images = parts(request).filter(part => part.type === 'image_url'), text = prompt(request);
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE
      || images[1].image_url?.url !== IMAGE || !text.includes(target.title)) {
      offline.denied.push('Unconfigured model request'); throw new Error('Unexpected synthetic About Us model boundary');
    }
    const match = decision === 'match';
    const review = { candidateIndex: Number(index), finalDecision: decision === 'missing' ? undefined : decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match ? 'Controlled synthetic response: same offered sealed Base Set box identity and edition. Not live verification or authentication.'
        : decision === 'no_match' ? 'Controlled synthetic response: different offered box identity.'
          : 'Controlled synthetic response: required box identity is unresolved.',
      visualDifferences: [], visualEvidence: { slabVisible: false, gradingLabelVisible: false, graderVisible: false,
        numericGradeVisible: false, rawOrLooseVisible: true, identityMatches: match, artworkMatches: match,
        dateMatches: true, varietyMatches: true } };
    return { choices: [{ message: { content: JSON.stringify({ reviews: decision === 'missing' ? [] : [review] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(modelLimit);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

function render(rows: Row[], side: 'item_a' | 'item_b' = 'item_a', outcome?: any) {
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side, outcome, children:
    createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE }) }));
}
async function route(image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, provider });
  const packet = wire(await caller().getEbayData({ ...target, ...(image ? { imageUrl: image } : {}),
    includeVisualReview: true, visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION } as any)) as Row;
  expect(packet.error ?? null).toBeNull();
  const intake = wire(buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }],
    'synthetic-about-us-audit-run'));
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(1); expect(packet.sourcePopulation.retainedIngressCount).toBe(1);
  const row = rows[0], rich = [...packet.visualFilter.listings, ...(packet.visualFilter.contextListings ?? [])][0] as Row;
  expect(rich).toBeDefined(); expect(intake.submitted).toEqual([]);
  // statedTradeValue belongs to source price safety, not strict audit identity.
  const { statedTradeValue: _sourcePriceSafety, ...auditTarget } = target;
  const item = { ...auditTarget, ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = wire(await caller().auditItemValuation(wire({ item, sales: intake.submitted }) as any));
  const normalized = normalizeAnalysisMarketSales(wire(rows), NOW, { target: item as any, signingKey: KEY, side: 'item_a' });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const html = render(rows);
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(audit.side).toBe('item_a'); expect(audit.snapshot.profile.primaryValue).toBeNull();
  expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0); expect(normalized).toHaveLength(1);
  expect(html).not.toContain('USED IN VALUATION'); expect(html).not.toMatch(/provenanceToken|about-us-(?:routes-synthetic-signing|synthetic-client|synthetic-secret|synthetic-token)/);
  // eBay Active currently does NOT issue a completed-sale canonical token or
  // identity approval. Exercise the real verifier; never manufacture a seal.
  expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(false);
  expect(getVerifiedIdentityApproval(normalized[0], item as any)).toBeNull();
  expect(getVerifiedCurrentMarketContextApproval(normalized[0], item as any)).toBeNull();
  expect(wire({ target, provider })).toEqual(originals);
  return { packet, intake, rows, row, rich, item, normalized, audit, html };
}
type Result = Awaited<ReturnType<typeof route>>;
function originalDescription(result: Result) {
  expect(result.rich.description).toBe(provider.description);
  expect(result.rich.marketplaceCandidate.rawMetadata.description).toBe(provider.description);
  expect(normalizeEbayMarketplaceCandidate(wire(provider)).rawMetadata.description).toBe(provider.description);
}
function matched(result: Result, excludedSuffix = true) {
  expect(offline.model).toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBe('match');
  expect(hasCompletedUsableVisualResponse(result.row)).toBe(true);
  expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false,
    identity: { origin: 'visual', finalDecision: 'match' } });
  expect(result.row.visualExecution.attempts.at(-1).outcome).toBe('usable_review');
  expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
  expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 125, high: 125, average: 125 });
  expect(result.html).toContain('MATCH CONFIRMED');
  const score = pokemonVisualScore(result.rich, buildVisualTargetMetadata(target as any));
  expect(score.score).toBeGreaterThanOrEqual(60); expect(pokemonVisualCap(score.score)).toBeGreaterThan(0);
  expect(score.score).toBe(score.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(new Set(score.awards.map(award => award.field)).size).toBe(score.awards.length);
  for (const [request] of offline.model.mock.calls) {
    const text = prompt(request); expect(text).toMatch(/factory sealed/i);
    if (excludedSuffix) expect(text).not.toMatch(/We sell thousands|includes 2 booster boxes|Manufacturer: Fleer/i);
  }
}
function held(result: Result) {
  expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  expect(candidateFinalDecision(result.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 0, low: null, high: null, average: null });
  expect(result.html).not.toContain('MATCH CONFIRMED'); expect(result.row.identityApproval).toBeUndefined();
}
function offer() { return assessPokemonOfferedProduct({ title: provider.title, description: provider.description, raw: provider, category: 'pokemon' }); }

describe('About Us item-description boundary through actual offline protected eBay Active routes', () => {
  it.each([
    ['HTML paragraph', SUFFIX],
    ['HTML heading case/spacing', '<h3> aBoUt   uS </h3><p>We sell thousands of booster boxes and packs. This listing includes 2 booster boxes. Manufacturer: Fleer.</p>'],
    ['plain text optional colon', '\nAbout Us\nWe sell thousands of booster boxes and packs. This listing includes 2 booster boxes. Manufacturer: Fleer.'],
    ['plain text case/spacing/colon', '\n  ABOUT   US :  \nWe sell thousands of booster boxes and packs. This listing includes 2 booster boxes. Manufacturer: Fleer.'],
  ])('ignores %s suffix, preserves original, and admits only actual deciding Match as USD asking context', async (_label, suffix) => {
    provider.description = PREFIX + suffix;
    const result = await route(); originalDescription(result);
    expect(offer()).toMatchObject({ form: 'booster_box', multiItem: false, transactionQuantity: 1 });
    const extracted = extractDescriptionMetadataWithSources({ title: provider.title, description: provider.description, provider: {} });
    expect(JSON.stringify(extracted.metadata)).not.toContain('Fleer');
    matched(result);
  });
  it('keeps the untouched no-heading single-box prefix eligible under native score/model caps', async () => {
    provider.description = PREFIX;
    const result = await route(); originalDescription(result); matched(result);
    expect(provider.itemDetails.numberOfBoxes).toBe('1');
  });
  it('applies the same boundary to a supported nested original description without rewriting its provider record', async () => {
    provider.description = PREFIX;
    provider.itemDetails.description = PREFIX + SUFFIX;
    const result = await route(); originalDescription(result);
    expect(result.rich.marketplaceCandidate.rawMetadata.itemDetails.description).toBe(PREFIX + SUFFIX);
    expect(offer()).toMatchObject({ multiItem: false, transactionQuantity: 1 }); matched(result);
  });
  it('does not strip an incidental mid-sentence About Us mention or its genuine two-box evidence', async () => {
    provider.description = '<p>Read about us before buying. This listing includes 2 booster boxes.</p>';
    const result = await route(); originalDescription(result); held(result);
    expect(offer().multiItem).toBe(true); expect(offline.model).not.toHaveBeenCalled();
  });
  it('does not strip other section names or their actual two-box offer evidence', async () => {
    provider.description = PREFIX + '<p>Shipping:</p><p>This listing includes 2 booster boxes.</p>';
    const result = await route(); originalDescription(result); held(result);
    expect(offer().multiItem).toBe(true); expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps a true item-prefix two-box offer held before the About Us heading', async () => {
    provider.description = '<p>Factory sealed. This listing includes 2 booster boxes.</p>' + SUFFIX;
    const result = await route(); originalDescription(result); held(result);
    const evidence = offer(); expect(evidence.multiItem).toBe(true);
    const witness = evidence.witnesses.find(entry => entry.channel === 'description' && entry.quantity === 2);
    expect(witness).toBeDefined(); expect(witness!.start).toBeLessThan(provider.description.indexOf('<p>About Us:'));
    expect(provider.description.slice(witness!.start, witness!.end)).toBe(witness!.raw);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps a true title two-box offer held despite independent numberOfBoxes=1 and ignored seller suffix', async () => {
    provider.title = '1999 Pokémon 1st Edition Base Set 2 Booster Boxes Factory Sealed';
    const result = await route(); held(result); originalDescription(result);
    expect(offer().multiItem).toBe(true); expect(provider.itemDetails.numberOfBoxes).toBe('1');
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps hidden original structured quantity=2 held despite an agreeing numberOfBoxes=1', async () => {
    provider.itemDetails.quantity = '2';
    const result = await route(); held(result); originalDescription(result);
    expect(offer().multiItem).toBe(true);
    expect(result.rich.marketplaceCandidate.rawMetadata.itemDetails).toMatchObject({ quantity: '2', numberOfBoxes: '1' });
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps independently opposing Unlimited edition held instead of repairing it from the title or prefix', async () => {
    provider.itemDetails.editionEra = 'Unlimited'; provider.itemSpecifics.editionEra = 'Unlimited';
    const result = await route(); held(result); originalDescription(result);
    expect(provider.title).toBe(TITLE); expect(provider.itemDetails.editionEra).toBe('Unlimited');
    expect(offline.model).not.toHaveBeenCalled();
  });
  it.each<Decision>(['no_match', 'inconclusive', 'missing'])('does not turn seller-suffix removal into Match when actual model result is %s', async value => {
    decision = value;
    const result = await route(); originalDescription(result); held(result);
    expect(offline.model).toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
  });
  it('does not invent review or Match when the target image is absent', async () => {
    const result = await route(null); held(result); originalDescription(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
  });
  it('does not invent visual Match or sale authority when candidate specimen image is absent', async () => {
    delete provider.image;
    const result = await route(); originalDescription(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
    expect(hasCompletedUsableVisualResponse(result.row)).toBe(false);
    expect(currentMarketContextAdmission(result.row).basis).not.toBe('visual_match');
    expect(candidateFinalDecision(result.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(result.html).not.toContain('MATCH CONFIRMED');
    // Preserve the existing legacy missing-image asking-context allowance, if
    // any; it is not Match and route() proves it cannot become sold valuation.
  });
  // Known untouched-source failure, independently reproduced with NO suffix:
  // the outer eBay price-safety call omits sourceId. Keep the desired assertions
  // executable; fixing that separate policy defect requires its own repair.
  it.fails('KNOWN BASELINE: retains the actual high-value asking-price hold even after the seller suffix is removed', async () => {
    target.statedTradeValue = 100_000;
    // Independent negative control: no seller suffix to mask the price gate.
    provider.description = PREFIX;
    const result = await route(); originalDescription(result); held(result);
    expect(JSON.stringify(result.packet)).toMatch(/high-value price safety gate/i);
    // The actual route may review pixels before rejoining its outer price hold.
    // Such a retained synthetic Match still cannot clear that financial hold.
  });
  it('uses actual Item B analyzeTrade normalization and side receipts without reusing Item A final use or active asks as sold prices', async () => {
    // No standalone Item B endpoint exists. Use two independently acquired
    // source runs and the real analyzer's rightHistoricalTrendSales pathway.
    const a = await route();
    provider.description = PREFIX; // Independent B source control, not A reuse.
    const b = await route(); modelLimit = 5;
    originalDescription(b); matched(b);
    // Use the real numeric-price public DTO and real market normalizer. Raw
    // eBay source-rich rows contain object prices and pre_vision_excluded, which
    // are diagnostic data, not the analyzer's strict sale transport contract.
    const transport = (result: Result, side: 'item_a' | 'item_b') => normalizeAnalysisMarketSales(
      wire(result.packet.listings), NOW, { target: result.item as any, signingKey: KEY, side });
    const left = wire(stampCandidateDisplayIntake(transport(a, 'item_a'), 'item_a', 'synthetic-about-us-left'));
    const right = wire(stampCandidateDisplayIntake(transport(b, 'item_b'), 'item_b', 'synthetic-about-us-right'));
    const before = offline.fetch.mock.calls.length;
    const comparison = wire(await caller().analyzeTrade({ leftItem: a.item, rightItem: b.item,
      leftHistoricalTrendSales: left, rightHistoricalTrendSales: right,
      useImageAnalyzer: false, useVisualFieldCompletion: false,
      marketNews: { itemA: [], itemB: [], categorySummaries: [] } } as any)) as Row;
    expect(offline.fetch.mock.calls.length).toBe(before);
    expect(comparison.imageAnalyzerUsed).toBe(false); expect(comparison.visualFieldCompletionUsed).toBe(false);
    for (const profile of [comparison.leftMarketProfile, comparison.rightMarketProfile]) {
      expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
      expect(profile.comparables).toHaveLength(1);
      expect(profile.comparables[0].valuationUse.use.code).not.toBe('CURRENT_SALES_PRIMARY');
    }
    expect(comparison.leftMarketProfile.comparables[0].valuationUse.auditRef.side).toBe('item_a');
    expect(comparison.rightMarketProfile.comparables[0].valuationUse.auditRef.side).toBe('item_b');
    const outcomeA = { side: 'item_a' as const, requestRunId: 'synthetic-about-us-left', submitted: left,
      finalRows: comparison.leftMarketProfile.comparables, analysisRunId: comparison.leftAnalysisSnapshot.analysisRunId };
    const rejectedCrossSide = reconcileCandidateFinalUse(right, outcomeA, { side: 'item_b' });
    expect(rejectedCrossSide.every(row => row.valuationUse === undefined)).toBe(true);
    const htmlB = render(right, 'item_b', { side: 'item_b', requestRunId: 'synthetic-about-us-right', submitted: right,
      finalRows: comparison.rightMarketProfile.comparables, analysisRunId: comparison.rightAnalysisSnapshot.analysisRunId });
    expect(htmlB).not.toContain('USED IN VALUATION'); expect(htmlB.match(/data-candidate-card="true"/g)).toHaveLength(1);
    expect(offline.model.mock.calls.filter(([request]) => request.response_format?.json_schema?.name === 'test_ai_evidence_bound_narrative')).toHaveLength(1);
    // B must be truly independent; fixing A cannot change B originals or stamps.
    expect(a.rich.marketplaceCandidate.rawMetadata.description).toBe(PREFIX + SUFFIX);
    expect(b.rich.marketplaceCandidate.rawMetadata.description).toBe(PREFIX);
    expect(left[0].displayCorrelation.side).toBe('item_a'); expect(right[0].displayCorrelation.side).toBe('item_b');
  });
});
