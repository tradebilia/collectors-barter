import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// NEW, exclusively test-owned fixture. The protected discovery fixture is unchanged.
// All images, IDs, users and responses are explicitly synthetic: no private owner,
// certification/request packet or live photo classification. Only external HTTP,
// model, test signing ENV and forbidden DB are mocked; all application owners run.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Pokemon title fields routes forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pokemon-title-fields-synthetic-signing-key', appId: 'pokemon-title-fields-synthetic-app' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter, buildSoldCompsQueryCandidates } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, pokemonVisualCap, pokemonVisualScore, VISUAL_REVIEW_OVERALL_DEADLINE_MS } from './testAiVisualSourceFilter';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { candidateVisualFinalDecision, SOLD_COMPS_VISUAL_REVIEW_VERSION } from '../shared/testAiVisualDecision';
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
const KEY = 'pokemon-title-fields-synthetic-signing-key';
const API_KEY = 'pokemon-title-fields-synthetic-api-key';
const TARGET_IMAGE = 'https://example.test/synthetic-pokemon-title-fields/target.jpg';
const IMAGE = 'https://example.test/synthetic-pokemon-title-fields/candidate.jpg';
const TITLE = 'Charizard VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo';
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
  provider = { itemId: 'synthetic-pokemon-title-fields-sold-transaction', title: TITLE,
    url: 'https://example.test/synthetic-pokemon-title-fields/sold-transaction', soldPrice: '37', soldCurrency: 'USD',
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
      rationale: match ? 'Controlled explicitly synthetic response: same explicitly configured target card artwork. Framing only differs. This is not live photo verification.'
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
    visualReviewVersion: SOLD_COMPS_VISUAL_REVIEW_VERSION } as any)) as Row;
  expect(packet.error ?? null).toBeNull(); expect(wire({ target, providers })).toEqual(originals);
  expect(requests.map(url => url.searchParams.get('keyword'))).toEqual(queryChoices());
  expect(packet.audit.ledger).toHaveLength(providers.length);
  const row = packet.audit.ledger.find((entry: Row) => entry.rawMetadata?.itemId === provider.itemId) as Row;
  expect(row).toBeDefined(); expect(row.title).toBe(provider.title); expect(row.rawMetadata).toEqual(wire(provider));
  return { packet, row, image };
}
async function finalAudit(acquired: Awaited<ReturnType<typeof acquire>>, side: Side = 'item_a', auditTarget = target) {
  const { packet, row, image } = acquired, runId = `synthetic-title-fields-${side}-final-run`;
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
  expect(html).not.toMatch(/provenanceToken|pokemon-title-fields-synthetic-(?:signing|api)-key/);
  if (process.env.POKEMON_TITLE_FIELDS_RECEIPT_DIR) {
    mkdirSync(process.env.POKEMON_TITLE_FIELDS_RECEIPT_DIR, { recursive: true });
    writeFileSync(`${process.env.POKEMON_TITLE_FIELDS_RECEIPT_DIR}/observation-${++receiptOrdinal}-${side}.json`, JSON.stringify({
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
function field(result: Result, key: string): Row {
  const rows = result.row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === key);
  expect(rows).toHaveLength(1); return rows[0];
}
function assertField(result: Result, key: string, points: number, status: string, source?: 'title' | 'structured') {
  const native = score(result.row), comparison = field(result, key);
  const awards = native.awards.filter(award => award.field === key);
  expect(result.row.metadataMatchScore).toBe(native.score);
  expect(native.score).toBe(native.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(comparison).toMatchObject({ status, rankingContribution: { awardedPoints: points, matched: points > 0 } });
  expect(awards).toHaveLength(points ? 1 : 0);
  if (source && points) {
    expect(awards[0]).toMatchObject({ awardedPoints: points, source });
    expect(comparison.rankingContribution[source === 'title' ? 'titleDerived' : 'structured']).toBe(true);
    expect(awards[0].evidence).toEqual(expect.arrayContaining([expect.objectContaining({ source })]));
  }
  const rowHtml = result.table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes(comparison.targetField));
  expect(rowHtml).toBeDefined();
  expect(rowHtml).toMatch(new RegExp(`data-ranking-score[^>]*>${points}</td>`));
  expect(rowHtml?.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)?.at(-1)).toMatch(new RegExp(`>${status}</td>`));
  if (source === 'title' && points) {
    expect(rowHtml).toMatch(/data-ranking-contribution[^>]*>title<\/div>/);
    expect(rowHtml).toContain('bg-violet-900/60');
  }
}
function assertTitleCore(result: Result) {
  assertField(result, 'cardName', 20, 'match', 'title');
  assertField(result, 'finish', 10, 'match', 'title');
}
function assertActualMatch(result: Result) {
  expect(candidateVisualFinalDecision(result.row)).toBe('match');
  expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false,
    identity: { origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
  expect(result.row.visualDifferences).toEqual(DIFFERENCES);
  expect(result.row.visualExecution.reasonCode).not.toBe('score_too_low');
  expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(result.row.rawMetadata).toEqual(provider);
  // The exact reported title lacks some independent final completeness fields.
  // Corrected seventy admits review, not a bypass around intact admission owners.
  if (result.profile.authoritativeSaleCount === 0) {
    held(result);
    expect(result.profile.comparables[0]?.valuationUse?.use.code).not.toBe('SCORE_TOO_LOW');
  } else {
    expect(getVerifiedIdentityApproval(result.normalized[0], result.item as any)).not.toBeNull();
    expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.profile.primaryValue).toBe(Math.round(Number(result.normalized[0].price)));
    expect(result.html).toContain('USED IN VALUATION');
  }
}
const CARDS = [
  { name: 'Pikachu', mechanic: 'VMAX', number: '044/185', release: 'Vivid Voltage', year: '2020', era: 'Sword & Shield' },
  { name: 'Umbreon', mechanic: 'VMAX', number: '215/203', release: 'Evolving Skies', year: '2021', era: 'Sword & Shield' },
  { name: 'Mew', mechanic: 'ex', number: '232/091', release: 'Paldean Fates', year: '2024', era: 'Scarlet & Violet' },
];
function useCard(card: typeof CARDS[number]) {
  target.title = `${card.year} Pokemon ${card.name}`;
  target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, cardName: card.name, cardNumber: card.number,
    setName: card.release, year: card.year, cardType: card.mechanic, editionEra: card.era });
  provider.itemDetails = { year: card.year };
  provider.title = `${card.name} ${card.mechanic} ${card.number} ${card.release} Full Art Holo`;
}

describe('Pokemon candidate-owned title fields through protected Sold-Comps routes', () => {
  it('repairs reported 40/name0/finish0/rarity0 to 70/name20/finish10/rarity0 Unknown', () => {
    const native = score();
    expect(native.score).toBe(70);
    expect(native.awards.find(award => award.field === 'cardName')).toMatchObject({ awardedPoints: 20, source: 'title' });
    expect(native.awards.find(award => award.field === 'finish')).toMatchObject({ awardedPoints: 10, source: 'title' });
    expect(native.awards.find(award => award.field === 'rarity')).toBeUndefined();
    expect(provider.itemDetails).toEqual({ year: '2021' });
  });
  it.each<Side>(['item_a', 'item_b'])('reported title reaches actual native review on %s before signed transport and final audit', async side => {
    const result = await finalAudit(await acquire(), side);
    expect(result.row.metadataMatchScore).toBe(70);
    assertTitleCore(result); assertField(result, 'rarity', 0, 'unknown');
    expect(field(result, 'rarity').titleDerivedValue).toBe('Unknown');
    expect(field(result, 'finish').titleDerivedValue).toMatch(/Full Art Holo/i);
    assertActualMatch(result);
    expect(offline.model).toHaveBeenCalledTimes(side === 'item_b' ? 2 : 1);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.row.rawMetadata).toEqual(provider);
  });
  it.each(CARDS.flatMap(card => (['item_a', 'item_b'] as Side[]).map(side => ({ ...card, side }))))(
    'generalizes $name $mechanic complete $release title on $side, never an item-ID exception', async card => {
      useCard(card); const result = await finalAudit(await acquire(), card.side);
      expect(result.row.metadataMatchScore).toBe(70); assertTitleCore(result); assertField(result, 'rarity', 0, 'unknown');
      expect(field(result, 'cardName').titleDerivedValue.toLowerCase()).toContain(card.name.toLowerCase());
      expect(result.row.rawMetadata.itemDetails).toEqual({ year: card.year }); assertActualMatch(result);
    });
  it.each(['Full Art Holo', 'Holo Full Art', 'Full Art Holofoil', 'Holofoil Full Art'])(
    'keeps complete artwork and foil title observation for %s independent of order', async finish => {
      provider.title = TITLE.replace('Full Art Holo', finish);
      const result = await finalAudit(await acquire()); assertTitleCore(result); assertActualMatch(result);
      expect(field(result, 'finish').titleDerivedValue).toMatch(/full art/i);
      expect(field(result, 'finish').titleDerivedValue).toMatch(/holo/i);
      assertField(result, 'rarity', 0, 'unknown');
    });
  it('Full Art alone does not prove target Holo, despite independently parsed name and release', async () => {
    provider.title = TITLE.replace('Full Art Holo', 'Full Art');
    const result = await finalAudit(await acquire()); assertField(result, 'cardName', 20, 'match', 'title');
    assertField(result, 'finish', 0, 'unknown');
    expect(field(result, 'finish').titleDerivedValue).toMatch(/Full Art/i);
    expect(field(result, 'finish').titleDerivedValue).not.toMatch(/Holo/i);
  });
  it('Unknown original name, finish and rarity remain physical originals while valid title earns name/finish only', async () => {
    Object.assign(provider.itemDetails, { cardName: 'Unknown', finish: 'Unknown', rarity: 'Unknown' });
    const result = await finalAudit(await acquire()); assertTitleCore(result); assertField(result, 'rarity', 0, 'unknown');
    expect(result.row.rawMetadata.itemDetails).toEqual(provider.itemDetails); assertActualMatch(result);
  });
  it('matching structured name and composite finish plus title each award once, preserving provider provenance', async () => {
    Object.assign(provider.itemDetails, { cardName: 'Charizard VMAX', finish: 'Full Art Holo' });
    const result = await finalAudit(await acquire());
    assertField(result, 'cardName', 20, 'match', 'structured'); assertField(result, 'finish', 10, 'match', 'structured');
    assertField(result, 'rarity', 0, 'unknown'); expect(result.row.metadataMatchScore).toBe(70);
    expect(result.row.rawMetadata.itemDetails).toEqual(provider.itemDetails); assertActualMatch(result);
  });
  it.each([
    ['same Holo Rare', 'Holo Rare', 'Holo Rare', 5, 'match'],
    ['same Ultra Rare', 'Ultra Rare', 'Ultra Rare', 5, 'match'],
    ['actual Ultra Rare versus Holo Rare', 'Holo Rare', 'Ultra Rare', 0, 'different'],
    ['actual Holo Rare versus Ultra Rare', 'Ultra Rare', 'Holo Rare', 0, 'different'],
  ])('uses bounded candidate-owned rarity: %s, never a rarity-only hold', async (_label, expected, declared, points, status) => {
    target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, rarity: expected });
    provider.title = `${TITLE}${declared ? ` ${declared}` : ''}`;
    const result = await finalAudit(await acquire()); assertTitleCore(result);
    assertField(result, 'rarity', Number(points), String(status), points ? 'title' : undefined);
    expect(result.row.metadataMatchScore).toBe(70 + Number(points));
    expect(field(result, 'rarity').titleDerivedValue).toBe(declared ? `${declared} (detected in title)` : 'Unknown');
    assertActualMatch(result);
  });
  it('matching structured rarity plus opposing supported title earns zero but remains non-blocking', async () => {
    provider.itemDetails.rarity = 'Holo Rare'; provider.title = `${TITLE} Ultra Rare`;
    const result = await finalAudit(await acquire()); assertField(result, 'rarity', 0, 'different');
    expect(field(result, 'rarity').candidateValue).toContain('Holo Rare');
    expect(field(result, 'rarity').titleDerivedValue).toContain('Ultra Rare');
    expect(result.row.rawMetadata.itemDetails.rarity).toBe('Holo Rare'); assertActualMatch(result);
  });
  it.each([
    ['negative', `Not ${TITLE}`], ['reference', `Reference ${TITLE}`],
    ['unknown offer residual', `${TITLE} bargain shipping`],
    ['ambiguous names', TITLE.replace('Charizard', 'Charizard and Pikachu')],
    ['out of bounded title', `${TITLE} ${'x'.repeat(4097)}`],
  ])('missing/ambiguous/negative/malformed %s cannot manufacture title name or a model Match', async (_label, title) => {
    provider.title = title; expect(nameAward()).toEqual([]);
    const result = await finalAudit(await acquire()); held(result);
    expect(field(result, 'cardName').rankingContribution.awardedPoints).toBe(0);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
  });
  it.each([
    ['Reverse Holo title', 'title', { title: TITLE.replace('Full Art Holo', 'Full Art Reverse Holo') }],
    ['Non Holo title', 'title', { title: TITLE.replace('Full Art Holo', 'Full Art Non Holo') }],
    ['original Reverse Holo', 'details', { finish: 'Reverse Holo' }],
    ['original Non Holo alias', 'details', { holoType: 'Non Holo' }],
    ['other mechanic', 'details', { cardType: 'GX' }],
    ['opposing numerator', 'details', { cardNumber: 'SV108/SV122' }],
    ['opposing denominator', 'details', { cardNumber: 'SV107/SV123' }],
    ['opposing release', 'details', { setName: 'Obsidian Flames' }],
    ['graded original on raw target', 'details', { isGraded: 'yes', grade: '10', gradingCompany: 'PSA' }],
  ])('preserves genuine independent %s restriction despite repaired name/finish title', async (_label, owner, patch) => {
    Object.assign(owner === 'title' ? provider : provider.itemDetails, patch);
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.rawMetadata).toEqual(provider);
  });
  it.each(['grader', 'grade'])('preserves exact original %s, no substituted graded identity', async key => {
    target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, isGraded: 'yes', gradingCompany: 'PSA', grade: '10' });
    Object.assign(provider.itemDetails, { isGraded: 'yes', gradingCompany: key === 'grader' ? 'CGC' : 'PSA', grade: key === 'grade' ? '9' : '10' });
    const result = await finalAudit(await acquire()); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
  });
  it.each(['candidate', 'target'])('preserves opposing original Card Name aliases on %s', async side => {
    if (side === 'candidate') provider.itemSpecifics = [{ name: 'Card Name', values: ['Charizard', 'Pikachu'] }];
    else target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, pokemonName: 'Pikachu' });
    const result = await finalAudit(await acquire()); assertField(result, 'cardName', 0, 'different'); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
  });
  it.each((['no_match', 'inconclusive', 'missing'] as Decision[]).flatMap(value => (['item_a', 'item_b'] as Side[]).map(side => ({ value, side }))))(
    'corrected eligibility cannot convert actual deciding $value into Match on $side', async ({ value, side }) => {
    decision = value; const result = await finalAudit(await acquire(), side); assertTitleCore(result); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
    for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.item as any)).toBeNull();
  });
  it.each(['target', 'candidate'])('seventy-point title still requires actual %s image', async side => {
    if (side === 'candidate') { delete provider.thumbnailUrl; delete provider.fullResThumbnailUrl; }
    const result = await finalAudit(await acquire(side === 'target' ? null : TARGET_IMAGE)); assertTitleCore(result); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
  });
  it('preserves native sixty minimum and 8/6/4/4 caps separately from five-slot Sold-Comps buffer', async () => {
    expect([59, 60, 70, 80, 90].map(pokemonVisualCap)).toEqual([0, 4, 4, 6, 8]); modelLimit = 8;
    providers = Array.from({ length: 6 }, (_, index) => ({ ...wire(provider), itemId: `synthetic-fields-cap-${index}`,
      url: `https://example.test/synthetic-pokemon-title-fields/cap-${index}`,
      thumbnailUrl: `https://example.test/synthetic-pokemon-title-fields/candidate-${index}.jpg`,
      fullResThumbnailUrl: `https://example.test/synthetic-pokemon-title-fields/candidate-${index}.jpg` }));
    provider = providers[0]; const budget = buildSoldReviewBudget('pokemon', pokemonVisualCap(70), providers.length);
    expect(budget).toMatchObject({ requestedSelectionBudget: 5, selectedCount: 5 });
    const result = await finalAudit(await acquire());
    expect(offline.model).toHaveBeenCalledTimes(budget.selectedCount);
    expect(result.packet.audit.ledger.map((row: Row) => row.metadataMatchScore)).toEqual([70, 70, 70, 70, 70, 70]);
    expect(result.packet.audit.ledger.filter((row: Row) => row.visualExecution.selectedForReview)).toHaveLength(5);
    const capped = result.packet.audit.ledger.filter((row: Row) => !row.visualExecution.selectedForReview);
    expect(capped).toHaveLength(1); expect(capped[0].identityApproval).toBeUndefined();
    expect(candidateVisualFinalDecision(capped[0])).toBeUndefined();
    expect(result.profile.authoritativeSaleCount).toBeLessThanOrEqual(5);
  });
  it('unchanged overall deadline retains unvisited repaired-score candidates without fabricated approval', async () => {
    modelLimit = 8;
    providers = Array.from({ length: 6 }, (_, index) => ({ ...wire(provider), itemId: `synthetic-fields-deadline-${index}`,
      url: `https://example.test/synthetic-pokemon-title-fields/deadline-${index}`,
      thumbnailUrl: `https://example.test/synthetic-pokemon-title-fields/deadline-${index}.jpg`,
      fullResThumbnailUrl: `https://example.test/synthetic-pokemon-title-fields/deadline-${index}.jpg` }));
    provider = providers[0]; const ordinaryModel = offline.model.getMockImplementation()!;
    offline.model.mockImplementation(async (request: Row) => {
      const response = await ordinaryModel(request);
      vi.setSystemTime(new Date(NOW.getTime() + VISUAL_REVIEW_OVERALL_DEADLINE_MS + 1)); return response;
    });
    const acquired = await acquire(); vi.setSystemTime(NOW);
    const result = await finalAudit(acquired);
    const deadlineRows = result.packet.audit.ledger.filter((row: Row) => row.visualExecution.reasonCode === 'overall_deadline');
    expect(deadlineRows.length).toBeGreaterThan(0);
    for (const row of deadlineRows) { expect(row.identityApproval).toBeUndefined(); expect(candidateVisualFinalDecision(row)).toBeUndefined(); }
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(4);
  });
  it('signed JSON restores physical title/price and rejects altered signature rather than trusting transported fields', async () => {
    const result = await finalAudit(await acquire()); assertTitleCore(result); assertActualMatch(result);
    for (const patch of [{ price: 3700 }, { title: TITLE.replace('Charizard', 'Pikachu') }]) {
      const verified = verifyCanonicalObservation(wire({ ...result.row, ...patch }), { now: NOW, signingKey: KEY });
      expect(verified.verified).toBe(true); expect(verified.sale.price).toBe(result.row.price); expect(verified.sale.title).toBe(TITLE);
    }
    const [payload, signature] = String(result.row.provenanceToken).split('.');
    const altered = `${payload}.${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`;
    expect(verifyCanonicalObservation(wire({ ...result.row, provenanceToken: altered }), { now: NOW, signingKey: KEY }).verified).toBe(false);
    const taintedPacket = wire(result.packet);
    // Exercise the actual client submission and final router after transport;
    // do not stop at a narrow signature helper or browser-carried eligibility.
    const taint = (row: Row) => {
      if (row && typeof row === 'object') {
        if (row.provenanceToken) row.provenanceToken = altered;
        for (const value of Object.values(row)) if (value && typeof value === 'object') {
          if (Array.isArray(value)) value.forEach(taint); else taint(value);
        }
      }
    };
    taint(taintedPacket);
    const tampered = await finalAudit({ ...result, packet: taintedPacket,
      row: wire({ ...result.row, provenanceToken: altered }) });
    held(tampered);
    for (const sale of tampered.normalized) expect(getVerifiedIdentityApproval(sale, tampered.item as any)).toBeNull();
  });
  it('preserves reported positive USD sold price excluding separately retained shipping', async () => {
    const result = await finalAudit(await acquire()); assertTitleCore(result); assertActualMatch(result);
    expect(result.row.price).toBe(37); expect(result.row.shippingPrice).toBe('6.70');
    expect(result.normalized[0].price).toBe(37);
    expect(result.row.rawMetadata).toMatchObject({ soldPrice: '37', shippingPrice: '6.70', soldCurrency: 'USD', endedAt: '2026-11-21' });
  });
  it.each([
    ['future date', { endedAt: '2027-01-01' }, 'INVALID_DATE'],
    ['non-USD', { soldCurrency: 'EUR' }, 'UNSUPPORTED_CURRENCY'],
    ['missing currency', { soldCurrency: null }, 'UNKNOWN_CURRENCY'],
  ])('keeps existing %s financial/date admission hold despite seventy-point title', async (_label, patch, code) => {
    Object.assign(provider, patch); const result = await finalAudit(await acquire()); assertTitleCore(result); held(result);
    expect(result.row.identityApproval).toBeUndefined();
    expect(result.normalized[0]?.analysisIntake?.sourceAdmission?.blockerCodes ?? []).toContain(code);
  });
  it('older genuine controlled signed Match remains Historic, not current valuation', async () => {
    provider.endedAt = '2025-11-21'; const result = await finalAudit(await acquire()); assertTitleCore(result); held(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.profile.comparables[0]?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toMatch(/Historic market context/i); expect(result.row.rawMetadata.endedAt).toBe('2025-11-21');
  });
});
