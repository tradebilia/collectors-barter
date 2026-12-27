import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// NEW, exclusively test-owned fixture. The protected discovery fixture is unchanged.
// All images, IDs, users and responses are explicitly synthetic: no private owner,
// certification/request packet or live photo classification. Only external HTTP,
// model, test signing ENV and forbidden DB are mocked; all application owners run.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Card Name evidence routes forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pokemon-name-synthetic-signing-key', appId: 'pokemon-name-synthetic-app' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter, buildSoldCompsQueryCandidates } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, pokemonVisualCap, pokemonVisualScore } from './testAiVisualSourceFilter';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { buildSoldReviewBudget } from '../shared/testAiSalesEvidencePolicy';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive' | 'missing';
type Side = 'item_a' | 'item_b';
const NOW = new Date('2026-12-26T12:00:00Z');
const KEY = 'pokemon-name-synthetic-signing-key';
const API_KEY = 'pokemon-name-synthetic-api-key';
const TARGET_IMAGE = 'https://example.test/synthetic-pokemon-name/target.jpg';
const IMAGE = 'https://example.test/synthetic-pokemon-name/candidate.jpg';
const TITLE = 'Charizard VMAX SV107/SV122 Sword & Shield Ultra Rare Holo English 2021 330HP';
const TARGET_DETAILS = { cardName: 'Charizard', cardNumber: 'SV107', setName: 'Shining Fates Shiny Vault',
  year: '2021', language: 'English', finish: 'Holo', cardType: 'VMAX', rarity: 'Holo Rare',
  editionEra: 'Sword & Shield', isGraded: 'no', quantity: '1' };
const TARGET = { title: '2021 Pokemon Charizard', category: 'pokemon', itemType: 'single_card',
  condition: 'mint', itemDetails: JSON.stringify(TARGET_DETAILS) };
const DIFFERENCES = [{ field: 'framing', targetObservation: 'Straight-on explicitly synthetic raw card.',
  candidateObservation: 'Closer explicitly synthetic raw card crop.', impact: 'Presentation only; not a material card difference.' }];
const EVIDENCE = { slabVisible: false, gradingLabelVisible: false, rawOrLooseVisible: true,
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
let target: Row, provider: Row, providers: Row[], decision: Decision, requests: URL[], modelLimit: number;
let receiptOrdinal = 0;
function score(candidate = provider) { return pokemonVisualScore(candidate, buildVisualTargetMetadata(target as any)); }
function nameAward(candidate = provider) { return score(candidate).awards.filter(award => award.field === 'cardName'); }
function queryChoices() {
  const definition = buildMarketplaceSearchDefinition({ title: target.title, category: target.category,
    ...target, itemDetails: JSON.parse(target.itemDetails) });
  return buildSoldCompsQueryCandidates(definition.query, { preserveGrade: false, fallbackQueries: definition.fallbackQueries,
    prioritizeFallbackQueries: false });
}
function boundary(message: string): never { offline.denied.push(message); throw new Error(`Unconfigured synthetic boundary: ${message}`); }

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; requests = []; modelLimit = 2;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = wire(TARGET);
  // Exact screenshot-visible originals. In particular, cardName/setName are NOT
  // supplied, target-copied or added by the fixture. Price excludes shipping here.
  provider = { itemId: 'synthetic-charizard-name-sold-transaction', title: TITLE,
    url: 'https://example.test/synthetic-pokemon-name/sold-transaction', soldPrice: '37', soldCurrency: 'USD',
    shippingPrice: '6.70', bestOfferAccepted: false, buyingFormat: 'buyItNow', listingType: 'sold',
    endedAt: '2026-11-21', condition: 'Pre-Owned', thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE,
    itemDetails: { year: '2021' } };
  providers = [provider];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers);
    // Existing bounded listing-photo recovery is external HTTP as well. Supply
    // controlled empty responses, never a catalog or target image substitute.
    if (url.href === provider.url || url.href === `https://r.jina.ai/${provider.url}`)
      return new Response('Synthetic listing page has no image', { status: 404 });
    if (url.origin !== 'https://api.sold-comps.com' || url.pathname !== '/v1/scrape'
      || init?.method && init.method !== 'GET' || headers.get('Authorization') !== `Bearer ${API_KEY}`
      || url.searchParams.get('count') !== '100' || url.searchParams.get('sortOrder') !== 'endedRecently'
      || url.searchParams.get('ebaySite') !== 'ebay.com' || url.searchParams.has('hydrateBoa'))
      return boundary(`HTTP ${url.origin}${url.pathname}`);
    if (!queryChoices().includes(url.searchParams.get('keyword') ?? '')) return boundary('query changed beyond existing primary ladder');
    if (url.searchParams.get('exactMatch') !== 'true') return boundary('relaxed/missing exactMatch');
    requests.push(url);
    return Response.json({ items: requests.length === 1 ? wire(providers) : [] });
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const plainText = request.messages.map((message: Row) => typeof message.content === 'string' ? message.content : '').join('\n');
    // The protected trade route makes a separate narrative-only call. An empty
    // response exercises its deterministic fallback; it supplies no authority.
    if (!images.length && plainText.includes('TRADE ANALYZER 2.0 DETERMINISTIC PROFILES'))
      return { choices: [{ message: { content: '{}' } }] };
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || !text.includes(target.title) || images.length !== 2
      || images[0].image_url?.url !== TARGET_IMAGE || !providers.some(row => row.fullResThumbnailUrl === images[1].image_url?.url))
      return boundary('model request');
    const match = decision === 'match';
    const review = { candidateIndex: Number(index), finalDecision: decision === 'missing' ? undefined : decision,
      verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match ? 'Controlled explicitly synthetic response: same Charizard VMAX SV107/SV122 raw English Holo 2021 card artwork. Framing only differs. This is not live photo verification.'
        : decision === 'no_match' ? 'Controlled synthetic response: visibly different offered card artwork and identity.'
          : 'Controlled synthetic response: required card identity cannot be resolved; retain Inconclusive.',
      visualDifferences: match ? wire(DIFFERENCES) : [],
      visualEvidence: { ...EVIDENCE, identityMatches: match, artworkMatches: match } };
    return { choices: [{ message: { content: JSON.stringify({ reviews: decision === 'missing' ? [] : [review] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(modelLimit);
    const counts = new Map<string, number>();
    for (const [request] of offline.model.mock.calls) {
      const image = parts(request).filter(part => part.type === 'image_url')[1]?.image_url?.url;
      if (!image) continue; // Narrative is not a candidate visual attempt.
      counts.set(image, (counts.get(image) ?? 0) + 1);
    }
    for (const count of counts.values()) expect(count).toBeLessThanOrEqual(2);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function acquire(image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, providers });
  const packet = wire(await caller().getSoldCompsData({ ...target,
    ...(image ? { imageUrl: image, approvalTargetImageReference: image } : {}), approvalTarget: wire(target),
    visualReviewVersion: `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-pokemon-find-v1` } as any)) as Row;
  expect(packet.error ?? null).toBeNull(); expect(wire({ target, providers })).toEqual(originals);
  expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(queryChoices());
  expect(packet.audit.ledger).toHaveLength(providers.length);
  const row = packet.audit.ledger.find((entry: Row) => entry.rawMetadata?.itemId === provider.itemId) as Row;
  expect(row).toBeDefined(); expect(row.title).toBe(provider.title); expect(row.rawMetadata).toEqual(wire(provider));
  return { packet, row, image };
}
async function finalAudit(acquired: Awaited<ReturnType<typeof acquire>>, side: Side = 'item_a', auditTarget = target) {
  const { packet, row, image } = acquired, runId = `synthetic-name-${side}-final-run`;
  const intake = wire(buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId));
  expect(intake.submitted).toHaveLength(providers.length);
  if (side === 'item_b') intake.submitted = wire(stampCandidateDisplayIntake(intake.submitted, side, runId));
  const item = { ...wire(auditTarget), ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  // Standalone audit is expressly Item A-only; Item B uses the actual protected
  // trade caller with its separate real side stamping and one narrative call.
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
    children: createElement(TestAiCandidateMasterList, { listings: packet.audit.ledger, sourceLabel: 'eBay Sold-Comps',
      targetImageUrl: image ?? undefined }) }));
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
  expect(html.match(/data-candidate-card="true"/g) ?? []).toHaveLength(providers.length);
  expect(html).not.toMatch(/provenanceToken|pokemon-name-synthetic-(?:signing|api)-key/);
  if (process.env.POKEMON_NAME_RECEIPT_DIR) {
    mkdirSync(process.env.POKEMON_NAME_RECEIPT_DIR, { recursive: true });
    writeFileSync(`${process.env.POKEMON_NAME_RECEIPT_DIR}/observation-${++receiptOrdinal}-${side}.json`, JSON.stringify({
      title: row.title, metadataMatchScore: row.metadataMatchScore, metadataScoreAwards: row.metadataScoreAwards,
      metadataFieldComparisons: row.metadataFieldComparisons, visualExecution: row.visualExecution,
      visualFinalDecision: candidateVisualFinalDecision(row), identityApprovalStatus: row.identityApproval?.status,
      canonicalVerified: verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified,
      price: row.price, shippingPrice: row.shippingPrice, normalized: normalized.map(sale => ({ price: sale.price,
        sourceAdmission: sale.analysisIntake?.sourceAdmission, disposition: sale.evidenceDisposition })),
      primaryValue: profile.primaryValue, authoritativeSaleCount: profile.authoritativeSaleCount,
      comparables: profile.comparables.map((entry: Row) => ({ valuationUse: entry.valuationUse,
        eligibility: entry.eligibility, exclusionReason: entry.exclusionReason })) }, null, 2) + '\n');
  }
  return { ...acquired, intake, item, normalized, profile, html, table };
}
type Result = Awaited<ReturnType<typeof finalAudit>>;
function held(result: Result) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const comparable of result.profile.comparables) expect(comparable.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).not.toContain('USED IN VALUATION');
}
function assertNameEvidence(result: Result, source: 'title' | 'structured' = 'title') {
  const native = score(result.row);
  expect(result.row.metadataMatchScore).toBe(native.score);
  expect(native.score).toBe(native.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  const awards = native.awards.filter(award => award.field === 'cardName');
  expect(awards).toHaveLength(1); expect(awards[0]).toMatchObject({ awardedPoints: 20, source });
  expect(awards[0].evidence).toEqual(expect.arrayContaining([expect.objectContaining({ source,
    value: source === 'title' ? expect.stringMatching(/\bcharizard\b/i) : 'Charizard' })]));
  const rows = result.row.metadataFieldComparisons.filter((field: Row) => field.fieldKey === 'cardName');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 20, awardedPoints: 20,
    matched: true, titleDerived: source === 'title', structured: source === 'structured' } });
  const cardHtml = result.table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes('Card Name'));
  expect(cardHtml).toMatch(/data-ranking-potential-points[^>]*>20<\/td>/);
  expect(cardHtml).toMatch(/data-ranking-score[^>]*>20<\/td>/);
  expect(cardHtml?.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)?.at(-1)).toMatch(/>match<\/td>/);
  // The real renderer omits a duplicate selected-evidence line when its value
  // already equals the parsed title cell; the title contribution/highlight is
  // still visible. Do not force duplicate prose or fabricate a resolved value.
  if (source === 'title') {
    expect(cardHtml).toMatch(/data-ranking-contribution[^>]*>title<\/div>/);
    expect(cardHtml).toContain('bg-violet-900/60');
  }
}

describe('Pokemon Card Name evidence through protected native Sold-Comps routes', () => {
  it('exact title repairs old 50/name0 to 70/name20 without adding candidate name or set', () => {
    expect(score().score).toBe(70); expect(nameAward()).toHaveLength(1);
    expect(nameAward()[0]).toMatchObject({ awardedPoints: 20, source: 'title' });
    expect(provider.itemDetails).toEqual({ year: '2021' });
    expect(provider.title).toBe(TITLE); expect(JSON.parse(target.itemDetails)).toEqual(TARGET_DETAILS);
  });
  it.each([
    ['rarity descriptor', TITLE.replace('Ultra Rare', 'Rare')],
    ['HP descriptor', TITLE.replace('330HP', '330 HP')],
    ['no HP descriptor', TITLE.replace(' 330HP', '')],
  ])('uses bounded independently parsed title name with %s', (_name, title) => {
    provider.title = title; expect(nameAward()).toHaveLength(1); expect(nameAward()[0].awardedPoints).toBe(20);
  });
  it.each<Side>(['item_a', 'item_b'])('real route -> native controlled Match -> signed JSON -> normalizer -> final audit -> React on %s', async side => {
    const result = await finalAudit(await acquire(), side); assertNameEvidence(result);
    expect(result.row.metadataMatchScore).toBe(70); expect(offline.model).toHaveBeenCalledTimes(side === 'item_b' ? 2 : 1);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false,
      identity: { origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 }, attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
    expect(result.row.visualExecution.reasonCode).not.toBe('score_too_low');
    expect(result.row.visualDifferences).toEqual(DIFFERENCES);
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.row.rawMetadata).toEqual(provider);
    expect(result.row.rawMetadata).toMatchObject({ soldPrice: '37', shippingPrice: '6.70', endedAt: '2026-11-21',
      soldCurrency: 'USD', condition: 'Pre-Owned', bestOfferAccepted: false, itemDetails: { year: '2021' } });
    // A corrected component is not an approval bypass. Existing financial and
    // canonical completeness can truthfully hold this deliberately set-less sale.
    if (result.profile.authoritativeSaleCount === 0) {
      held(result);
      expect(result.profile.comparables[0]?.valuationUse?.use.code).toBeTruthy();
      expect(result.profile.comparables[0]?.valuationUse?.use.code).not.toBe('SCORE_TOO_LOW');
    } else {
      expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).not.toBeNull();
      // The unchanged Sold-Comps owner selects the reported soldPrice. The
      // separate shippingPrice is retained, not added by this name-score test.
      expect(result.normalized[0].price).toBe(result.row.price);
      expect(result.row.price).toBe(Number(provider.soldPrice));
      expect(result.profile.primaryValue).toBe(Math.round(Number(result.normalized[0].price)));
      expect(result.profile.authoritativeSaleCount).toBe(1); expect(result.html).toContain('USED IN VALUATION');
    }
  });
  it.each(['Charizard', 'Charizard VMAX'])('structured original %s plus matching title awards twenty only once', async name => {
    provider.itemDetails.cardName = name;
    const result = await finalAudit(await acquire());
    const awards = score(result.row).awards.filter(award => award.field === 'cardName');
    expect(awards).toHaveLength(1); expect(awards[0].awardedPoints).toBe(20);
    expect(result.row.metadataFieldComparisons.filter((field: Row) => field.fieldKey === 'cardName'))
      .toEqual([expect.objectContaining({ status: 'match', rankingContribution: expect.objectContaining({ awardedPoints: 20 }) })]);
    expect(result.row.rawMetadata.itemDetails.cardName).toBe(name);
  });
  it('Unknown structured provider name cannot suppress independently valid title name', async () => {
    provider.itemDetails.cardName = 'Unknown';
    const result = await finalAudit(await acquire()); assertNameEvidence(result);
    expect(result.row.rawMetadata.itemDetails.cardName).toBe('Unknown'); expect(candidateVisualFinalDecision(result.row)).toBe('match');
  });
  it.each([
    ['missing subject', 'VMAX SV107/SV122 Sword & Shield Ultra Rare Holo English 2021 330HP'],
    ['ambiguous multi-subject', TITLE.replace('Charizard', 'Charizard and Pikachu')],
    ['negative', `Not ${TITLE}`], ['reference', `Reference ${TITLE}`],
    ['near substring', TITLE.replace('Charizard', 'Charizardite')],
    ['partial substring', TITLE.replace('Charizard', 'Char')],
    ['bounded out', `${TITLE} ${'x'.repeat(4097)}`],
  ])('never awards title-only name for %s or forces a model Match', async (_name, title) => {
    provider.title = title; expect(nameAward()).toEqual([]);
    const result = await finalAudit(await acquire()); held(result);
    expect(result.row.identityApproval).toBeUndefined(); expect(offline.model).not.toHaveBeenCalled();
    expect(result.row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'cardName')?.status).not.toBe('match');
  });
  it.each([
    ['candidate direct opposing name', 'candidate', 'cardName'],
    ['candidate named sibling opposing name', 'candidate', 'named'],
    ['target opposing original name', 'target', 'pokemonName'],
  ])('retains %s despite the exact title', async (_name, side, field) => {
    if (side === 'target') target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, [field]: 'Pikachu' });
    else if (field === 'named') provider.itemSpecifics = [{ name: 'Card Name', values: ['Charizard', 'Pikachu'] }];
    else provider[field] = 'Pikachu';
    expect(nameAward()).toEqual([]);
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.metadataFieldComparisons.find((entry: Row) => entry.fieldKey === 'cardName')?.status).toBe('different');
  });
  it.each([
    ['mechanic', { cardType: 'GX' }], ['card numerator', { cardNumber: 'SV108/SV122' }],
    ['card denominator', { cardNumber: 'SV107/SV123' }], ['expansion', { setName: 'Obsidian Flames' }],
    ['graded original', { isGraded: 'yes', grade: '10', gradingCompany: 'PSA' }],
    ['finish', { finish: 'Reverse Holo' }],
  ])('title name points cannot clear independent original %s restriction', async (_name, patch) => {
    Object.assign(provider.itemDetails, patch);
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.rawMetadata.itemDetails).toEqual(provider.itemDetails);
  });
  it.each<Decision>(['no_match', 'inconclusive', 'missing'])('corrected name/score does not manufacture a deciding %s into Match', async value => {
    decision = value; const result = await finalAudit(await acquire()); assertNameEvidence(result); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
    for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.item as any)).toBeNull();
  });
  it.each(['target', 'candidate'])('eligible name/score still requires the actual %s image', async side => {
    if (side === 'candidate') { delete provider.thumbnailUrl; delete provider.fullResThumbnailUrl; }
    const result = await finalAudit(await acquire(side === 'target' ? null : TARGET_IMAGE)); assertNameEvidence(result); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
  });
  it('preserves sixty-point minimum and 8/6/4/4 native caps, including the repaired seventy', () => {
    expect([59, 60, 70, 80, 90].map(pokemonVisualCap)).toEqual([0, 4, 4, 6, 8]);
    expect(score().score).toBe(70); expect(pokemonVisualCap(score().score)).toBe(4);
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps native cap four at seventy while preserving the existing Sold-Comps five-slot buffered budget', async () => {
    modelLimit = 8;
    providers = Array.from({ length: 6 }, (_, index) => ({ ...wire(provider),
      itemId: `synthetic-charizard-name-cap-${index}`,
      url: `https://example.test/synthetic-pokemon-name/cap-${index}`,
      thumbnailUrl: `https://example.test/synthetic-pokemon-name/candidate-${index}.jpg`,
      fullResThumbnailUrl: `https://example.test/synthetic-pokemon-name/candidate-${index}.jpg` }));
    provider = providers[0];
    expect(pokemonVisualCap(70)).toBe(4);
    // Real pre-existing sold_source policy separately takes max(native cap,
    // minimum sale 1 + single-marketplace 2 + review buffer 2). This fixture
    // reports that distinction; the Card Name repair must not narrow/widen it.
    const budget = buildSoldReviewBudget('pokemon', pokemonVisualCap(70), providers.length);
    expect(budget).toMatchObject({ requestedSelectionBudget: 5, selectedCount: 5 });
    const result = await finalAudit(await acquire());
    expect(offline.model).toHaveBeenCalledTimes(budget.selectedCount);
    const ledger = result.packet.audit.ledger as Row[];
    expect(ledger.map(row => row.metadataMatchScore)).toEqual([70, 70, 70, 70, 70, 70]);
    expect(ledger.filter(row => row.visualExecution.selectedForReview)).toHaveLength(budget.selectedCount);
    const capped = ledger.filter(row => !row.visualExecution.selectedForReview);
    expect(capped).toHaveLength(providers.length - budget.selectedCount);
    for (const row of capped) {
      expect(candidateVisualFinalDecision(row)).toBeUndefined(); expect(row.identityApproval).toBeUndefined();
      expect(row.visualExecution.hardExclusion).toBe(false);
      expect(row.visualExecution.reasonCode).not.toBe('score_too_low');
    }
    expect(result.profile.authoritativeSaleCount).toBeLessThanOrEqual(budget.selectedCount);
  });
  it('a real controlled signed Match outside 365 days remains Historic rather than current valuation', async () => {
    provider.endedAt = '2025-11-21';
    const result = await finalAudit(await acquire()); assertNameEvidence(result); held(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.profile.comparables[0]?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toMatch(/Historic market context/i);
    expect(result.row.rawMetadata.endedAt).toBe('2025-11-21');
  });
  it('signed JSON restores original title/price and rejects altered signature, never browser-carried authority', async () => {
    const result = await finalAudit(await acquire());
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    for (const patch of [{ price: 3700 }, { title: TITLE.replace('Charizard', 'Pikachu') }]) {
      const verified = verifyCanonicalObservation(wire({ ...result.row, ...patch }), { now: NOW, signingKey: KEY });
      expect(verified.verified).toBe(true); expect(verified.sale.price).toBe(result.row.price);
      expect(verified.sale.title).toBe(TITLE);
    }
    const [payload, signature] = String(result.row.provenanceToken).split('.');
    const changed = `${payload}.${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`;
    expect(verifyCanonicalObservation(wire({ ...result.row, provenanceToken: changed }), { now: NOW, signingKey: KEY }).verified).toBe(false);
  });
  it.each([
    ['future date', { endedAt: '2027-01-01' }, 'INVALID_DATE'],
    ['non-USD amount', { soldCurrency: 'EUR' }, 'UNSUPPORTED_CURRENCY'],
    ['missing original currency', { soldCurrency: null }, 'UNKNOWN_CURRENCY'],
  ])('retains existing %s financial/date hold despite corrected title evidence', async (_name, patch, code) => {
    Object.assign(provider, patch); const result = await finalAudit(await acquire()); assertNameEvidence(result); held(result);
    expect(result.row.identityApproval).toBeUndefined();
    const blockers = result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes ?? [];
    expect(blockers).toContain(code);
  });
});
