import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Screenshot-shaped SYNTHETIC inputs, not captured packets, certificates, owners,
// or live photo proof. Only external eBay HTTP/model and forbidden DB are mocked.
// The actual provider normalizer, native scorer/dispatch, JSON reconstruction,
// Item A intake/audit, market normalizer and React components remain unmocked.
const offline = vi.hoisted(() => {
  vi.stubEnv('JWT_SECRET', 'paldean-routes-synthetic-signing-key');
  vi.stubEnv('DATABASE_URL', '');
  return { fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error('Paldean Fates route tests forbid database access'); }) };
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
const KEY = 'paldean-routes-synthetic-signing-key';
const CLIENT = 'paldean-synthetic-client', SECRET = 'paldean-synthetic-secret', TOKEN = 'paldean-synthetic-token';
const TARGET_IMAGE = 'https://example.test/paldean-fates/target.jpg';
const IMAGE = 'https://example.test/paldean-fates/candidate.jpg';
const TARGET_TITLE = 'CGC 10 Bubble Mew ex 232/091 Special Illustration Rare SIR Pokemon Paldean Fates';
const TITLE = 'Mew ex 232/091 CGC 10 GEM MINT | Pokemon Paldean Fates | English | "Bubble Mew"';
const TARGET_DETAILS = { cardName: 'Mew Ex', cardNumber: '232', setName: 'Paldean Fates', cardType: 'Regular',
  finish: 'Holo', language: 'English', rarity: 'Special Illustration Rare', editionEra: 'EX Series',
  year: '2024', isGraded: 'yes', condition: 'mint' };
const TARGET = { title: TARGET_TITLE, category: 'pokemon', itemType: 'single_card', grade: '10',
  certificationCompany: 'CGC', itemDetails: JSON.stringify(TARGET_DETAILS) };
const CANDIDATE_DETAILS = { cardName: 'Mew', cardNumber: '232/091', cardType: 'Pokémon',
  language: 'English', finish: 'Holo', rarity: 'Special Illustration Rare' };
const ALIASES = ['Paldean Fates', 'SV: Paldean Fates', 'Scarlet & Violet: Paldean Fates'] as const;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
let target: Row, provider: Row, providers: Row[], decision: Decision, evidencePatch: Row, modelLimit: number;

function setLabel(value: string) { provider.localizedAspects[3].value = value; }
function targetSet(value: string) { target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), setName: value }); }
function candidateDetails(patch: Row) {
  Object.assign(provider.itemDetails, wire(patch)); Object.assign(provider.itemSpecifics, wire(patch));
}
function createProvider(): Row {
  return { itemId: 'synthetic-paldean-mew-232', title: TITLE,
    itemWebUrl: 'https://example.test/paldean-fates/listing-232',
    price: { value: '1195', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], condition: 'Graded',
    image: { imageUrl: IMAGE }, itemDetails: wire(CANDIDATE_DETAILS), itemSpecifics: wire(CANDIDATE_DETAILS),
    localizedAspects: [
      { name: 'Card Name', value: 'Mew' }, { name: 'Card Number', value: '232/091' },
      { name: 'Card Type', value: 'Pokémon' }, { name: 'Set', value: 'SV: Paldean Fates' },
      { name: 'Language', value: 'English' }, { name: 'Finish', value: 'Holo' },
      { name: 'Rarity', value: 'Special Illustration Rare' },
    ] };
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; evidencePatch = {}; modelLimit = 2;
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
      offline.denied.push('Unconfigured model request'); throw new Error('Unexpected synthetic Mew model boundary');
    }
    const review = { candidateIndex: Number(index), finalDecision: decision === 'missing' ? undefined : decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: decision === 'match'
        ? 'Controlled synthetic response: same offered Mew ex card and CGC 10 grading. Not live image verification.'
        : decision === 'no_match' ? 'Controlled synthetic response: materially different offered card artwork and identity.'
          : 'Controlled synthetic response: required identity remains unresolved; retain Inconclusive.',
      visualDifferences: [], visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
        numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
        identityMatches: decision === 'match', artworkMatches: decision === 'match', dateMatches: true,
        varietyMatches: true, ...evidencePatch } };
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
    'synthetic-paldean-route-run'));
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(providers.length);
  const row = rows.find(entry => entry.title === provider.title && JSON.stringify(entry).includes(provider.itemId));
  expect(row).toBeDefined(); expect(packet.sourcePopulation.retainedIngressCount).toBe(providers.length);
  expect(intake.submitted).toEqual([]);
  const auditTarget = { ...target, ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = wire(await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any));
  const normalized = normalizeAnalysisMarketSales(wire([row!]), NOW, { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', children:
    createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'eBay Active', targetImageUrl: image ?? undefined }) }));
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(rows.length);
  expect(wire({ target, providers })).toEqual(originals);
  expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
  expect(html).not.toContain('USED IN VALUATION');
  for (const sale of normalized) expect(getVerifiedIdentityApproval(sale, auditTarget as any)).toBeNull();
  return { packet, row: row!, rows, intake, auditTarget, normalized, profile, html, table };
}
type Result = Awaited<ReturnType<typeof route>>;
function held(result: Result) {
  expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 0, low: null, high: null, average: null });
  expect(candidateFinalDecision(result.row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  expect(result.row.identityApproval).toBeUndefined();
  if (result.rows.length === 1) expect(result.html).not.toContain('MATCH CONFIRMED');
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
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 1195, high: 1195, average: 1195 });
  expect(result.html).toContain('MATCH CONFIRMED');
  expect(result.row).toMatchObject({ title: provider.title, currency: 'USD', listingType: 'FIXED_PRICE' });
  expect(Number(provider.price.value)).toBe(1195);
}
function setEvidence(result: Result, expectedLabel = provider.localizedAspects[3].value) {
  const metadata = buildVisualTargetMetadata(target as any);
  const score = pokemonVisualScore(result.row, metadata);
  expect(result.row.metadataMatchScore).toBe(score.score);
  expect(score.score).toBe(score.awards.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(new Set(score.awards.map(award => award.field)).size).toBe(score.awards.length);
  const awards = score.awards.filter(award => award.field === 'setName');
  expect(awards).toHaveLength(1); expect(awards[0].awardedPoints).toBe(15);
  expect(score.score).toBeGreaterThanOrEqual(60); expect(score.score).toBeLessThanOrEqual(100);
  const setRows = result.row.metadataFieldComparisons.filter((field: Row) => field.fieldKey === 'setName');
  expect(setRows).toHaveLength(1);
  expect(setRows[0]).toMatchObject({ candidateValue: expectedLabel, status: 'match',
    rankingContribution: { potentialPoints: 15, awardedPoints: 15 } });
  const setHtml = result.table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes('Set Name'));
  expect(setHtml).toContain(expectedLabel.replace(/&/g, '&amp;'));
  expect(setHtml).toMatch(/data-ranking-potential-points[^>]*>15<\/td>/);
  expect(setHtml).toMatch(/data-ranking-score[^>]*>15<\/td>/);
  const resultCell = setHtml?.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)?.at(-1);
  expect(resultCell).toMatch(/>match<\/td>/);
  expect(resultCell).not.toMatch(/original|score|metadata|differs/i);
  const observations = readPokemonSemanticObservations(result.row);
  expect(observations.truncated).toBe(false);
  expect(observations.observations).toContainEqual(expect.objectContaining({ field: 'setName', value: expectedLabel,
    path: expect.stringMatching(/localizedAspects\[3\]\.value$/) }));
  // The scalar-only repair is insufficient: the real whole-original dimension
  // owner and actual route must BOTH agree, including named aspect provenance.
  expect(comparePokemonMetadataField('setName', JSON.parse(target.itemDetails).setName, expectedLabel)).toBe('match');
  expect(pokemonSemanticMetadataConflicts({ ...target, fullItemDetails: JSON.parse(target.itemDetails) }, result.row))
    .toEqual([]);
  return score;
}
function screenshotOriginals(result: Result) {
  expect(target).toEqual(TARGET); expect(JSON.parse(target.itemDetails)).toEqual(TARGET_DETAILS);
  expect(provider.itemDetails).toEqual(CANDIDATE_DETAILS); expect(provider.itemSpecifics).toEqual(CANDIDATE_DETAILS);
  expect(provider.localizedAspects[3]).toEqual({ name: 'Set', value: 'SV: Paldean Fates' });
  const actual = normalizeVisualSourceCandidate(normalizeEbayMarketplaceCandidate(provider) as any);
  expect(actual.details).toMatchObject(CANDIDATE_DETAILS);
  expect(readMetadataValue(actual.details, ['setName', 'set'])).toBe('SV: Paldean Fates');
  for (const details of [actual.details, provider.itemDetails, provider.itemSpecifics]) {
    expect(details.year).toBeUndefined(); expect(details.editionEra).toBeUndefined();
    expect(details.grade).toBeUndefined(); expect(details.gradingCompany).toBeUndefined();
  }
  expect(result.row.title).toBe(TITLE);
  expect(JSON.stringify(result.row)).not.toMatch(/grading company differs|numeric grade differs|raw\/graded state differs/i);
}

describe('Mew ex Paldean Fates through actual offline eBay Active route', () => {
  it('admits the unchanged screenshot-shaped CGC 10 target only after an actual synthetic deciding Match; Set Name MATCH 15 once, asking 1195, never valuation', async () => {
    const result = await route(); screenshotOriginals(result); setEvidence(result); matched(result);
    expect(result.normalized[0].title).toBe(TITLE);
  });
  it.each(ALIASES.flatMap(targetLabel => ALIASES.map(candidateLabel => ({ targetLabel, candidateLabel }))))
  ('shares named expansion symmetrically: target $targetLabel, original provider $candidateLabel', async ({ targetLabel, candidateLabel }) => {
    targetSet(targetLabel); setLabel(candidateLabel); const result = await route();
    setEvidence(result, candidateLabel); matched(result);
    expect(JSON.parse(target.itemDetails)).toEqual({ ...TARGET_DETAILS, setName: targetLabel });
    expect(provider.itemDetails).toEqual(CANDIDATE_DETAILS);
  });
  it('retains all three equivalent independent original aliases rather than hiding a duplicate dimensions conflict behind scalar equality', async () => {
    candidateDetails({ setName: 'Paldean Fates', cardSet: 'Scarlet & Violet: Paldean Fates' });
    const result = await route(); matched(result);
    const score = pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any));
    expect(score.awards.filter(award => award.field === 'setName')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'setName')?.awardedPoints).toBe(15);
    const originals = readPokemonSemanticObservations(result.row).observations.filter(o => o.field === 'setName');
    for (const value of ALIASES) expect(originals.some(o => o.value === value)).toBe(true);
    expect(pokemonSemanticMetadataConflicts({ ...target, fullItemDetails: JSON.parse(target.itemDetails) }, result.row)).toEqual([]);
    expect(provider.localizedAspects[3].value).toBe('SV: Paldean Fates');
  });
  it.each(['SWSH: Paldean Fates', 'Sword & Shield: Paldean Fates'])
  ('uses the complete agreeing suffix, not prefix-family opposition: %s', async label => {
    setLabel(label); const result = await route(); setEvidence(result, label); matched(result);
  });
  it('applies the same recognized-family suffix rule beyond a Paldean Fates-specific exception', async () => {
    targetSet('Obsidian Flames'); target.title = TARGET_TITLE.replace('Paldean Fates', 'Obsidian Flames');
    setLabel('SV: Obsidian Flames'); provider.title = TITLE.replace('Paldean Fates', 'Obsidian Flames');
    const result = await route(); setEvidence(result, 'SV: Obsidian Flames'); matched(result);
  });
  it.each<Decision>(['no_match', 'inconclusive', 'missing'])
  ('does not let correct Set Name replace synthetic deciding %s', async value => {
    decision = value; const result = await route(); held(result); setEvidence(result);
    expect(offline.model).toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
  });
  it('does not invent a visual Match when the target image is absent', async () => {
    const result = await route(null); held(result); setEvidence(result); expect(offline.model).not.toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
  });
  it.each([
    { name: 'different complete named expansion suffix', label: 'SV: Obsidian Flames' },
    { name: 'different full suffix containing the target as a substring', label: 'SV: Paldean Fates Shiny Vault' },
    { name: 'arbitrary non-family prefix', label: 'Seller Collection: Paldean Fates' },
    { name: 'multiple colons', label: 'SV: Scarlet & Violet: Paldean Fates' },
    { name: 'mixed expansion suffix', label: 'SV: Paldean Fates / Obsidian Flames' },
    { name: 'empty suffix', label: 'SV:' },
  ])('retains $name despite Paldean Fates in the unchanged title', async ({ label }) => {
    setLabel(label); const result = await route(); held(result); expect(offline.model).not.toHaveBeenCalled();
    expect(provider.title).toBe(TITLE); expect(provider.localizedAspects[3].value).toBe(label);
    expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'setName')).toBe(false);
  });
  it.each([
    { name: 'direct cardSet alias', patch: { cardSet: 'Obsidian Flames' } },
    { name: 'named values sibling', sibling: { values: ['SV: Obsidian Flames'] } },
    { name: 'named propertyValue sibling', sibling: { propertyValue: 'Scarlet & Violet: Obsidian Flames' } },
    { name: 'opposing separately declared series', patch: { series: 'Sun & Moon' }, targetSeries: 'Scarlet & Violet' },
  ])('does not overwrite $name with the agreeing primary value or Paldean Fates title', async ({ patch, sibling, targetSeries }) => {
    if (patch) candidateDetails(patch);
    if (sibling) Object.assign(provider.localizedAspects[3], sibling);
    if (targetSeries) target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), series: targetSeries });
    const result = await route(); held(result); expect(offline.model).not.toHaveBeenCalled();
    expect(provider.title).toBe(TITLE); expect(provider.localizedAspects[3].value).toBe('SV: Paldean Fates');
    expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'setName')).toBe(false);
  });
  it.each([
    { name: 'opposing target original expansion', patch: { cardSet: 'Obsidian Flames' } },
    { name: 'opposing target named original expansion', patch: { localizedAspects: [{ name: 'Set', value: 'SV: Obsidian Flames' }] } },
  ])('preserves $name rather than silently repairing target metadata', async ({ patch }) => {
    target.itemDetails = JSON.stringify({ ...TARGET_DETAILS, ...patch });
    const result = await route(); held(result); expect(offline.model).not.toHaveBeenCalled();
    expect(JSON.parse(target.itemDetails)).toEqual({ ...TARGET_DETAILS, ...patch });
  });
  it.each([
    { name: 'different physical grade', title: TITLE.replace('CGC 10', 'CGC 9'), patch: {} },
    { name: 'different physical grader', title: TITLE.replace('CGC 10', 'PSA 10'), patch: {} },
    { name: 'opposing original physical grade', title: TITLE, patch: { grade: '9' } },
    { name: 'opposing original grader', title: TITLE, patch: { gradingCompany: 'PSA' } },
  ])('retains actual eBay grading/pre-vision $name despite synthetic Match availability', async ({ title, patch }) => {
    provider.title = title; candidateDetails(patch); const result = await route(); held(result);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('retains native 60-point floor and 4/6/8 caps without substituting metadata for capped-out visual review', async () => {
    expect([59, 60, 70, 80, 90].map(pokemonVisualCap)).toEqual([0, 4, 4, 6, 8]);
    const candidate = normalizeEbayMarketplaceCandidate(provider);
    const score = pokemonVisualScore(candidate as any, buildVisualTargetMetadata(target as any)).score;
    const cap = pokemonVisualCap(score); expect(cap).toBeGreaterThan(0);
    providers = [...Array.from({ length: cap }, (_, index) => ({ ...wire(provider), itemId: `synthetic-paldean-cap-${index}`,
      itemWebUrl: `https://example.test/paldean-fates/listing-cap-${index}`,
      image: { imageUrl: `https://example.test/paldean-fates/cap-${index}.jpg` } })), provider];
    decision = 'inconclusive'; modelLimit = cap * 2;
    const result = await route(); held(result);
    expect(result.row.metadataMatchRank).toBe(cap + 1); expect(result.row.visualReviewStatus).toBe('not_reviewed');
    expect(result.row.visualReviewRationale).toMatch(/cap/i);
    expect(offline.model).toHaveBeenCalled();
    expect(offline.model.mock.calls.some(([request]) => parts(request).some(part => part.type === 'image_url'
      && part.image_url.url === IMAGE))).toBe(false);
  });
});
