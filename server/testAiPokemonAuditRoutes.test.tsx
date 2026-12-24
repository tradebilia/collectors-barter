import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';

// Synthetic/minimal facts from the 2026-12-19 audit, not captured packets or photos.
// Only external HTTP/model responses, test signing configuration and forbidden DB
// access are replaced. Acquisition, scoring, route, signer/verifier, JSON, audit,
// normalization and React SSR are real. Controlled responses are NOT live photo proof.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Pokémon audit routes forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pokemon-route-test-only-key', appId: 'pokemon-route-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, pokemonVisualScore, pokemonVisualCap } from './testAiVisualSourceFilter';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Row = Record<string, any>;
type Source = 'active' | 'completed';
type Decision = 'match' | 'no_match' | 'inconclusive' | 'missing';
const SOURCES: Source[] = ['active', 'completed'];
const NOW = new Date('2026-12-19T12:00:00Z');
const KEY = 'pokemon-route-test-only-key';
// Deliberately non-secret fixture strings, never values read from the environment.
const CLIENT = 'pokemon-fixture-client', SECRET = 'pokemon-fixture-secret';
const TOKEN = 'pokemon-fixture-token', API_KEY = 'pokemon-fixture-cardapi';
const TARGET_IMAGE = 'https://example.test/pokemon-audit/target.jpg';
const IMAGE = 'https://example.test/pokemon-audit/candidate.jpg';
const TITLE = '2022 POKEMON BRILLIANT STARS #154 FULL ART/CHARIZARD V PSA 10 English';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, provider: Row, sale: Row, providers: Row[], decision: Decision, modelLimit: number;
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);

function setCandidate(title: string, details: Row, price = 710) {
  provider = { itemId: 'v1|176000000154|0', title, itemWebUrl: 'https://www.ebay.com/itm/176000000154',
    price: { value: String(price), currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
    image: { imageUrl: IMAGE }, condition: 'Graded', itemDetails: wire(details), itemSpecifics: wire(details) };
  providers = [provider];
  sale = { ...wire(details), id: '176000000154', listing_id: '176000000154', listing_url: provider.itemWebUrl,
    title, grader: 'PSA', grade: '10', platform: 'eBay', listing_type: 'auction',
    price, price_usd: price, price_confirmed: true, currency: 'USD',
    sold_at: '2026-11-30T00:00:00Z', sale_date: '2026-11-30T00:00:00Z', image_url: IMAGE };
}
function details(patch: Row) {
  Object.assign(provider.itemDetails, patch); Object.assign(provider.itemSpecifics, patch); Object.assign(sale, patch);
}
function changeTitle(title: string) { provider.title = sale.title = title; }
function targetDetails(patch: Row) { target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch }); }
function useMagikarpWailord(rarity = 'Common', finish = 'Normal') {
  // Screenshot-shaped synthetic metadata, not captured listing photos or live
  // provider verification. Rarity is original descriptive evidence, not an
  // inventory correction or an assumed catalog identity.
  target = { title: 'Magikarp & Wailord', category: 'pokemon', itemType: 'single_card',
    grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({
      cardName: 'Magikarp & Wailord', cardNumber: '161', setName: 'Sun & Moon',
      language: 'English', finish: 'Normal', cardType: 'GX', rarity,
      editionEra: 'Sun & Moon', isGraded: 'yes' }) };
  setCandidate('Magikarp & Wailord GX English Sun & Moon Team Up #161 Gem Mint PSA 10', {
    cardName: 'Magikarp & Wailord', cardNumber: '161', setName: 'Pokémon Sun & Moon Team Up',
    language: 'English', finish, finishVariant: 'GX', cardType: 'Unknown',
    rarity: 'Ultra Rare', editionEra: 'Sun & Moon', gradingCompany: 'PSA', grade: '10', isGraded: 'yes',
  }, 3694.39);
}
function useBaseSet() {
  target = { title: 'Pokemon Charizard', category: 'pokemon', itemType: 'single_card', grade: '9.00',
    certificationCompany: 'PSA', itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '4',
      setName: 'Shadowless', editionEra: 'Shadowless', finishVariant: 'Holo', isGraded: 'yes', language: 'English', year: '1999' }) };
  setCandidate('PSA 9 Mint 1999 Base Set Shadowless Charizard #4 Pokemon WOTC English', {
    cardName: 'Charizard', cardNumber: '4', setName: 'Base Set', editionEra: 'Shadowless',
    finishVariant: 'Holo', language: 'English', year: '1999', gradingCompany: 'PSA', grade: '9', isGraded: 'yes' }, 17000);
  sale.grade = '9';
}
function useBoosterBox() {
  target = { title: 'Pokémon TCG Base Set 1st Edition Booster Box 36 Packs English 1999 WOTC', category: 'pokemon', itemType: 'unopened_product',
    itemDetails: JSON.stringify({ productName: 'Pokemon', productType: 'Booster Box', setName: 'Base Set',
      releaseYear: '1999', year: '1999', factorySealed: 'yes', authenticated: 'no' }) };
  // The candidate year exists ONLY in the original named provider aspect; target
  // language exists ONLY in the target title. Neither is copied into the other.
  setCandidate('Wizards of the Coast Pokémon TCG Base Set 1st Edition English Booster Box', {
    productType: 'Booster Box', setName: 'Base Set', language: 'English', factorySealed: 'yes',
  }, 9999.99);
  provider.condition = 'New/Factory Sealed';
  provider.localizedAspects = [{ name: 'Year Manufactured', value: '1999' }, { name: 'Number of Boxes', value: '1' }];
  delete sale.grade; delete sale.grader;
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; modelLimit = 2;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  vi.stubEnv('THE_CARD_API_KEY', API_KEY); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = { title: '2022 Charizard', category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'PSA',
    itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '154', cardType: 'V', editionEra: 'Sword & Shield',
      finish: 'Full Art', isGraded: 'yes', language: 'English', setName: 'Pokemon Sword & Shield', year: '2022' }) };
  setCandidate(TITLE, { cardName: 'FULL ART/CHARIZARD V', cardNumber: '154', cardType: 'V', setName: 'Brilliant Stars',
    editionEra: 'Sword & Shield', finish: 'Holo', language: 'English', year: '2022', gradingCompany: 'PSA', grade: '10', isGraded: 'yes' });
  // Original independently supplied aliases must remain intact, yet PSA and its
  // actual expanded name are the same company, not PSA/DNA/CGC/BGS/SGC.
  sale.grading_company = 'Professional Sports Authenticator';
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`)
      return Response.json({ access_token: TOKEN });
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('q')
        && url.searchParams.get('limit') === '40' && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}') {
        const offset = Number(url.searchParams.get('offset'));
        return Response.json({ total: providers.length, itemSummaries: wire(providers.slice(offset, offset + 40)) });
      }
      const found = providers.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
      if (found) return Response.json(wire(found));
    }
    if (get && url.origin === 'https://thecardapi.com' && url.pathname === '/api/v1/market/sales'
      && headers.get('x-market-api-key') === API_KEY && url.searchParams.get('limit') === '20'
      && url.searchParams.get('sort') === 'date_desc') return Response.json({ data: [wire(sale)] });
    if (get && url.origin === 'https://www.thecardapi.com' && url.pathname === '/api/v1/catalog'
      && headers.get('x-api-key') === API_KEY && url.searchParams.get('limit') === '5') {
      expect(url.searchParams.has('category')).toBe(false);
      return Response.json({ data: [] });
    }
    offline.denied.push(`Unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only controlled Pokémon provider HTTP responses are allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE
      || !providers.some(item => item.image.imageUrl === images[1].image_url?.url)) {
      offline.denied.push('Unconfigured model request'); throw new Error('Unexpected Pokémon model boundary');
    }
    const graded = target.itemType === 'single_card';
    const review = { candidateIndex: Number(index), finalDecision: decision === 'missing' ? undefined : decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: decision === 'match' ? 'Controlled synthetic response: same offered Pokémon product, identity and required grading. This is not a live image verification.'
        : decision === 'no_match' ? 'Controlled synthetic response: materially different offered card artwork and identity.'
          : 'Controlled synthetic response: required identity cannot be resolved; retain Inconclusive.',
      visualDifferences: [], visualEvidence: { slabVisible: graded, gradingLabelVisible: graded, graderVisible: graded,
        numericGradeVisible: graded, gradeMatches: true, rawOrLooseVisible: !graded,
        identityMatches: decision === 'match', artworkMatches: decision === 'match', dateMatches: true, varietyMatches: true } };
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

async function route(source: Source, image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, providers, sale });
  const input = { ...target, ...(image ? { imageUrl: image } : {}), includeVisualReview: true,
    visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION };
  const packet = wire(source === 'active' ? await caller().getEbayData(input as any) : await caller().getTheCardApiData(input as any)) as Row;
  expect(packet.error ?? null).toBeNull();
  const runId = 'pokemon-audit-controlled-route';
  const intake = buildItemAuditSubmission([{ id: source === 'active' ? 'ebay_active' : 'the_card_api',
    label: source === 'active' ? 'eBay Active' : 'The Card API', kind: source === 'active' ? 'market_current' : 'market_completed', packet }], runId);
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(source === 'active' ? providers.length : 1);
  const row = source === 'active' ? rows.find(entry => entry.title === provider.title && JSON.stringify(entry).includes('176000000154'))! : rows[0];
  expect(row).toBeDefined(); expect(row.title).toBe(source === 'active' ? provider.title : sale.title);
  if (source === 'active') { expect(packet.sourcePopulation.retainedIngressCount).toBe(providers.length); expect(intake.submitted).toEqual([]); }
  else { expect(packet.raw.sales.data).toEqual([originals.sale]); expect(intake.submitted).toHaveLength(1); }
  const auditTarget = { ...target, ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  const normalized = normalizeAnalysisMarketSales(wire(source === 'active' ? [row] : intake.submitted), NOW,
    { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    ...(source === 'completed' ? { outcome: { side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted),
      analysisRunId: audit.analysisRunId, finalRows: profile.comparables } } : {}), children:
    createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: source === 'active' ? 'eBay Active' : 'The Card API', targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(rows.length);
  expect(wire({ target, providers, sale })).toEqual(originals);
  return { packet, row, rows, intake, auditTarget, normalized, profile, html };
}
type Result = Awaited<ReturnType<typeof route>>;
function nativeScore(result: Result) {
  const score = pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any));
  expect(result.row.metadataMatchScore).toBe(score.score);
  expect(score.score).toBe(score.awards!.reduce((sum, award) => sum + award.awardedPoints, 0));
  expect(new Set(score.awards!.map(award => award.field)).size).toBe(score.awards!.length);
  expect(score.score).toBeGreaterThanOrEqual(60); expect(score.score).toBeLessThanOrEqual(100);
  return score;
}
function held(result: Result) {
  expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  expect(summarizeCurrentMarketPrices([result.row]).count).toBe(0);
  expect(result.row.identityApproval).toBeUndefined();
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.auditTarget as any)).toBeNull();
  for (const row of result.profile.comparables) expect(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT', 'CURRENT_MARKET_CONTEXT']).not.toContain(row.valuationUse?.use.code);
  if (result.rows.length === 1) { expect(result.html).not.toContain('MATCH CONFIRMED'); expect(result.html).not.toContain('USED IN VALUATION'); }
}
function matched(result: Result, source: Source, historic = false, expectedPrimaryValue = sale.price) {
  expect(offline.model).toHaveBeenCalled(); expect(candidateVisualFinalDecision(result.row)).toBe('match');
  if (source === 'active') {
    expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([result.row])).toMatchObject({ count: 1, average: Number(provider.price.value) });
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.html).toContain('MATCH CONFIRMED'); expect(result.html).not.toContain('USED IN VALUATION');
  } else {
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual' });
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.facts).toMatchObject({ title: sale.title, price: sale.price, currency: 'USD', visualReviewFinalDecision: 'match' });
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe(historic ? 'HISTORIC_MARKET_CONTEXT' : 'CURRENT_SALES_PRIMARY');
    expect(result.profile.primaryValue).toBe(historic ? null : expectedPrimaryValue);
    expect(result.profile.authoritativeSaleCount).toBe(historic ? 0 : 1);
    expect(result.html).toContain(historic ? 'HISTORIC MARKET CONTEXT' : 'USED IN VALUATION');
  }
}

function commonRarityEvidence(result: Result, candidateRarity: 'Ultra Rare' | 'Unknown' = 'Ultra Rare') {
  expect(JSON.parse(target.itemDetails).rarity).toBe('Common');
  expect(provider.itemDetails.rarity).toBe(candidateRarity);
  expect(provider.itemSpecifics.rarity).toBe(candidateRarity);
  expect(sale.rarity).toBe(candidateRarity);
  // Check every actual dispatch, including the bounded retry when needed.
  // The policy guides the model; it must never replace its deciding response.
  for (const [request] of offline.model.mock.calls) {
    const text = parts(request).filter(part => part.type === 'text').map(part => part.text).join('\n');
    expect(text).toContain('POKÉMON RARITY POLICY');
  }
  const score = nativeScore(result);
  expect(score.awards.find(award => award.field === 'setName')?.awardedPoints).toBe(15);
  expect(score.awards.find(award => award.field === 'cardType')?.awardedPoints).toBe(10);
  expect(score.awards.filter(award => award.field === 'rarity').reduce((sum, award) => sum + award.awardedPoints, 0)).toBe(0);
  const rarity = result.row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'rarity');
  expect(rarity).toMatchObject({ targetValue: expect.stringContaining('Common'),
    status: candidateRarity === 'Unknown' ? 'unknown' : 'different',
    rankingContribution: { potentialPoints: 5, awardedPoints: 0 } });
  if (candidateRarity === 'Unknown') expect(rarity.candidateValue).toBe('Unknown');
  else expect(rarity.candidateValue).toContain('Ultra Rare');
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: result.row }));
  const rarityHtml = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes('Rarity'));
  expect(rarityHtml).toContain('Common'); expect(rarityHtml).toContain(candidateRarity);
  expect(rarityHtml).toContain(candidateRarity === 'Unknown' ? 'unknown' : 'different');
  expect(rarityHtml).toMatch(/data-ranking-potential-points[^>]*>5<\/td>/);
  expect(rarityHtml).toMatch(/data-ranking-score[^>]*>0<\/td>/);
  if (candidateRarity === 'Unknown') expect(rarityHtml).not.toContain('Ultra Rare');
  expect(JSON.stringify(result.row)).not.toMatch(/target.data review required/i);
  return { score, table };
}

const NUMBER_TITLE = '2019 Pokemon Magikarp & Wailord GX 161/181 Sm-Team Up Holo PSA 10';
function useCollectorNumber(finish = 'Holo') {
  useMagikarpWailord('Common', 'Holo');
  // Independently compatible fixture, not a correction to GX/class or finish policy.
  targetDetails({ finish, year: '2019' });
  details({ cardNumber: '161/181', cardType: 'GX', year: '2019' });
  changeTitle(NUMBER_TITLE);
}
function collectorNumberEvidence(result: Result) {
  const score = nativeScore(result);
  const awards = score.awards.filter(award => award.field === 'cardNumber');
  expect(awards).toHaveLength(1);
  expect(awards[0]).toMatchObject({ awardedPoints: 15,
    evidence: [expect.objectContaining({ field: 'cardNumber', value: '161/181', source: 'structured' })] });
  expect(JSON.parse(target.itemDetails).cardNumber).toBe('161');
  for (const original of [provider.itemDetails, provider.itemSpecifics, sale]) expect(original.cardNumber).toBe('161/181');
  expect(result.row.title).toBe(NUMBER_TITLE);
  const number = wire(result.row.metadataFieldComparisons).find((field: Row) => field.fieldKey === 'cardNumber');
  expect(number).toMatchObject({ targetValue: '161', candidateValue: '161/181', status: 'match',
    titleDerivedValue: expect.stringContaining('161/181'), titleDerivedStatus: 'match',
    rankingContribution: { potentialPoints: 15, awardedPoints: 15 } });
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: result.row }));
  const numberHtml = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes('Card Number'));
  expect(numberHtml).toContain('161/181'); expect(numberHtml).toContain('match');
  expect(numberHtml).toMatch(/data-ranking-potential-points[^>]*>15<\/td>/);
  expect(numberHtml).toMatch(/data-ranking-score[^>]*>15<\/td>/);
  expect(numberHtml).not.toContain('unknown');
  return table;
}

describe.each(SOURCES)('Pokémon collector number through actual %s route, controlled offline responses', source => {
  it('earns Card Number Match 15/15 for target 161 and original/title 161/181 through native destination gates', async () => {
    useCollectorNumber(); const result = await route(source);
    const table = collectorNumberEvidence(result);
    matched(result, source, false, Math.round(sale.price));
    expect(result.normalized[0].title).toBe(NUMBER_TITLE);
    if (source === 'completed') {
      expect(result.packet.raw.sales.data[0]).toMatchObject({ cardNumber: '161/181', title: NUMBER_TITLE });
      expect(result.normalized[0].visualReviewFinalDecision).toBe('match');
      const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
      expect(payload.facts.title).toBe(NUMBER_TITLE);
    }
    if (source === 'active' && process.env.POKEMON_ROUTE_SSR_ARTIFACT === '1') {
      const body = `${result.html}${table}`;
      expect(body).not.toMatch(/<script\b|provenanceToken|identityApproval|pokemon-route-test-only-key|pokemon-fixture-(?:client|secret|token|cardapi)/i);
      mkdirSync('/tmp/pokemon-card-number-policy', { recursive: true });
      writeFileSync('/tmp/pokemon-card-number-policy/rendered-number.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Controlled Pokémon collector-number route fixture</title><style>body{background:#0f172a;color:#e2e8f0;font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #334155;padding:8px;text-align:left}details{margin:12px 0}img{display:none}a{color:#67e8f9}</style></head><body><h1>Controlled offline route fixture — not live verification</h1><p>Target 161 and original candidate 161/181 earn Card Number Match 15/15; 181 is the set total, retained with the original title witness. This separately compatible Holo/Holo fixture received the controlled model's actual Match and entered Current Market Context only. Number agreement does not clear an independent Normal/Holo hold or create completed-sale valuation.</p>${body}</body></html>\n`);
    }
  });
  it('still earns Card Number 15/15 while the screenshot Normal/Holo finish conflict remains held', async () => {
    useCollectorNumber('Normal'); details({ cardType: 'Unknown' }); const result = await route(source);
    collectorNumberEvidence(result); held(result);
    expect(JSON.parse(target.itemDetails).finish).toBe('Normal'); expect(provider.itemDetails.finish).toBe('Holo');
    expect(provider.itemDetails).toMatchObject({ cardType: 'Unknown', finishVariant: 'GX' });
    expect(result.row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'finish').status).toBe('different');
    expect(offline.model).not.toHaveBeenCalled();
  });
  it.each([
    { name: 'known opposing denominator', targetNumber: '161/181', patch: { cardNumber: '161/182' }, title: NUMBER_TITLE.replace('161/181', '161/182') },
    { name: 'different numerator', targetNumber: '161', patch: { cardNumber: '162/181' }, title: NUMBER_TITLE.replace('161/181', '162/181') },
    { name: 'opposing original number alias', targetNumber: '161', patch: { cardNo: '162/181' }, title: NUMBER_TITLE },
  ])('keeps $name held without a card-number award despite controlled Match availability', async ({ targetNumber, patch, title }) => {
    useCollectorNumber(); targetDetails({ cardNumber: targetNumber }); details(patch); changeTitle(title);
    const result = await route(source); held(result);
    expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'cardNumber')).toBe(false);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('does not promote number agreement over the controlled deciding No Match', async () => {
    useCollectorNumber(); decision = 'no_match'; const result = await route(source);
    collectorNumberEvidence(result); held(result); expect(offline.model).toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
  });
  it('does not invent visual Match for number agreement without a target image', async () => {
    useCollectorNumber(); const result = await route(source, null);
    collectorNumberEvidence(result); held(result); expect(offline.model).not.toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
  });
});

describe.each(SOURCES)('Pokémon audited semantic eligibility through actual %s route, controlled offline responses', source => {
  it('restores Charizard V #154 Brilliant Stars/series and Full Art/Holo eligibility, preserving original PSA aliases', async () => {
    const result = await route(source); nativeScore(result); matched(result, source);
    if (source === 'completed') expect(result.packet.raw.sales.data[0]).toMatchObject({ grader: 'PSA', grading_company: 'Professional Sports Authenticator' });
    const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: result.row }));
    expect(table).toContain('154'); expect(table).toContain('Charizard');
  });
  it('does not classify a single numbered Base Set Shadowless card as an offered lot', async () => {
    useBaseSet(); const result = await route(source); nativeScore(result); matched(result, source);
    expect(result.row.lotQuantity == null || result.row.lotQuantity === 1).toBe(true);
  });
  it('keeps Mint physical quality independent of original Graded marketplace condition', async () => {
    target.condition = 'Mint'; details({ condition: 'Graded' });
    const result = await route(source); nativeScore(result); matched(result, source);
  });
  it('does not compare Pokémon class to V mechanic or award class mechanic points', async () => {
    targetDetails({ setName: 'Brilliant Stars' }); details({ cardType: 'Pokémon' });
    const result = await route(source); const score = nativeScore(result); matched(result, source);
    expect(score.awards.some(award => award.field === 'cardType')).toBe(false);
  });
  it.each(['pulled from booster box', 'from my collection'])('retains single-card %s provenance through the actual final route', async provenance => {
    changeTitle(TITLE + ' ' + provenance);
    const result = await route(source); nativeScore(result); matched(result, source);
  });
  it.each(['PSA/DNA', 'PSA DNA'])('holds title-only %s separately from physical PSA despite controlled Match availability', async company => {
    for (const record of [provider.itemDetails, provider.itemSpecifics, sale]) {
      delete record.gradingCompany; delete record.certificationCompany; delete record.grader; delete record.grading_company;
    }
    changeTitle(TITLE.replace('PSA 10', `${company} 10`));
    const result = await route(source); held(result);
    expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'gradingCompany')).toBe(false);
  });
  it.each<Decision>(['no_match', 'inconclusive', 'missing'])('corrected metadata cannot override controlled deciding %s', async value => {
    decision = value; const result = await route(source); nativeScore(result);
    expect(offline.model).toHaveBeenCalled();
    // Empty reviews have no deciding model response. Do not invent a completed
    // Inconclusive identity decision merely to represent a transport failure.
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value); held(result);
  });
  it('does not create visual approval when no target photo is supplied', async () => {
    const result = await route(source, null); nativeScore(result); expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
  it('retains original Common target rarity without a target-data hold, requiring controlled deciding Match', async () => {
    target.title = '2019 Pokemon Magikarp & Wailord';
    targetDetails({ cardName: 'Magikarp & Wailord', cardNumber: '161', setName: 'Sun & Moon', editionEra: 'Sun & Moon',
      cardType: 'GX', finish: 'GX', rarity: 'Common', year: '2019' });
    setCandidate('2019 Pokemon Team Up Magikarp & Wailord-GX #161/181 PSA 10 English', {
      cardName: 'Magikarp & Wailord-GX', cardNumber: '161/181', setName: 'Team Up', editionEra: 'Sun & Moon',
      cardType: 'GX', finish: 'Full Art', rarity: 'Ultra Rare', language: 'English', year: '2019',
      gradingCompany: 'PSA', grade: '10', isGraded: 'yes' });
    const result = await route(source); matched(result, source); commonRarityEvidence(result);
    // Compatible number/denominator evidence is not a fabricated scalar Match.
    expect(JSON.parse(target.itemDetails).cardNumber).toBe('161');
    expect(provider.itemDetails.cardNumber).toBe('161/181'); expect(sale.cardNumber).toBe('161/181');
  });
  it.each([
    { name: 'different Pokémon name', patch: { cardName: 'Blastoise' }, title: TITLE.replace('CHARIZARD', 'BLASTOISE') },
    { name: 'different card number', patch: { cardNumber: '153' }, title: TITLE.replace('#154', '#153') },
    { name: 'different VMAX mechanic', patch: { cardType: 'VMAX' }, title: TITLE.replace('CHARIZARD V ', 'CHARIZARD VMAX ') },
    { name: 'different physical grade', patch: { grade: '9' }, title: TITLE.replace('PSA 10', 'PSA 9') },
    { name: 'different CGC grader', patch: { gradingCompany: 'CGC', grader: 'CGC', grading_company: 'CGC' }, title: TITLE.replace('PSA', 'CGC') },
    { name: 'different German language', patch: { language: 'German' }, title: TITLE.replace('English', 'German') },
    { name: 'genuine two-card transaction', patch: { lotQuantity: 2 }, title: TITLE + ' Lot of 2 Cards' },
    { name: 'opposing original name alias', patch: { pokemonName: 'Blastoise' }, title: TITLE },
  ])('keeps independent $name held even when a controlled Match is available', async ({ patch, title }) => {
    details(patch); changeTitle(title); const result = await route(source); held(result);
  });
});

describe.each(SOURCES)('Pokémon screenshot set/GX regression through actual %s route, controlled offline responses', source => {
  it('allows original Common/candidate Ultra Rare through controlled deciding Match with fifteen set and ten GX points', async () => {
    useMagikarpWailord(); const result = await route(source);
    matched(result, source, false, Math.round(sale.price));
    const { score, table } = commonRarityEvidence(result);
    expect(score.awards.filter(award => award.field === 'setName')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'setName')?.awardedPoints).toBe(15);
    const set = result.row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'setName');
    expect(set).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 15, awardedPoints: 15 } });
    expect(table).toContain('Team Up');
    const setHtml = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(html => html.includes('Set Name'));
    expect(setHtml).toMatch(/data-ranking-potential-points[^>]*>15<\/td>/);
    expect(setHtml).toMatch(/data-ranking-score[^>]*>15<\/td>/);
    expect(provider.itemDetails).toMatchObject({ cardType: 'Unknown', finishVariant: 'GX', rarity: 'Ultra Rare' });
    expect(sale).toMatchObject({ cardType: 'Unknown', finishVariant: 'GX', rarity: 'Ultra Rare' });
    // Optional controlled offline artifact: real React SSR, no script or signed packet.
    if (source === 'active' && process.env.POKEMON_ROUTE_SSR_ARTIFACT === '1') {
      const body = `${result.html}${table}`;
      expect(body).not.toMatch(/<script\b|provenanceToken|identityApproval|pokemon-route-test-only-key/i);
      mkdirSync('/tmp/pokemon-rarity-policy', { recursive: true });
      writeFileSync('/tmp/pokemon-rarity-policy/rendered-common.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Controlled Pokémon non-blocking rarity route fixture</title><style>body{background:#0f172a;color:#e2e8f0;font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #334155;padding:8px;text-align:left}details{margin:12px 0}img{display:none}a{color:#67e8f9}</style></head><body><h1>Controlled offline route fixture — not live verification</h1><p>Original target Common and candidate Ultra Rare remain different, with zero rarity points and no rarity-only hold. Independently supplied series coverage earns 15 set points and GX earns 10 mechanic points. The actual route received a controlled deciding Match and admitted Current Market Context only, not completed-sale valuation. No live provider/model or photo proof.</p>${body}</body></html>\n`);
    }
    expect(Number(provider.price.value)).toBe(3694.39);
  });
  it('keeps original Common/candidate Unknown descriptive and unawarded without assuming Ultra Rare', async () => {
    useMagikarpWailord(); details({ rarity: 'Unknown' });
    const result = await route(source); matched(result, source, false, Math.round(sale.price));
    commonRarityEvidence(result, 'Unknown');
  });
  it.each(['target', 'candidate'] as const)('retains opposing original %s rarity aliases without withholding controlled Match or unrelated set/GX awards', async side => {
    useMagikarpWailord();
    if (side === 'target') targetDetails({ Rarity: 'Ultra Rare' });
    else details({ Rarity: 'Common' });
    const result = await route(source); matched(result, source, false, Math.round(sale.price));
    commonRarityEvidence(result);
    if (side === 'target') expect(JSON.parse(target.itemDetails)).toMatchObject({ rarity: 'Common', Rarity: 'Ultra Rare' });
    else {
      expect(provider.itemDetails).toMatchObject({ rarity: 'Ultra Rare', Rarity: 'Common' });
      expect(provider.itemSpecifics).toMatchObject({ rarity: 'Ultra Rare', Rarity: 'Common' });
      expect(sale).toMatchObject({ rarity: 'Ultra Rare', Rarity: 'Common' });
    }
  });
  it('projects candidate-owned GX under Card Type instead of preserving Unknown as the comparison value', async () => {
    useMagikarpWailord('Ultra Rare'); const result = await route(source);
    const type = result.row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'cardType');
    expect(type).toMatchObject({ candidateValue: 'GX', status: 'match' });
    expect(provider.itemDetails).toMatchObject({ cardType: 'Unknown', finishVariant: 'GX' });
    expect(sale).toMatchObject({ cardType: 'Unknown', finishVariant: 'GX' });
    expect(type.titleDerivedValue).toMatch(/GX/i);
    const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: result.row }));
    expect(table).toContain('Card Type'); expect(table).toContain('GX');
  });
  it.each(['Normal', 'Unknown'])('removes false finish-original and rarity-only holds for original Common and candidate finish %s', async finish => {
    useMagikarpWailord('Common', finish); const result = await route(source);
    matched(result, source, false, Math.round(sale.price)); commonRarityEvidence(result);
    expect(JSON.stringify(result.row)).not.toMatch(/finish differs|foil differs|artwork differs|finish[^\"]*original[^\"]*conflict/i);
    expect(JSON.parse(target.itemDetails)).toMatchObject({ rarity: 'Common', finish: 'Normal' });
    expect(provider.itemDetails).toMatchObject({ finish, finishVariant: 'GX', cardType: 'Unknown' });
  });
  it.each(['Normal', 'Unknown'])('allows an explicitly corrected Ultra Rare target and controlled deciding Match for original finish %s through native destination gates', async finish => {
    useMagikarpWailord('Ultra Rare', finish); const result = await route(source); const score = nativeScore(result);
    expect(score.awards.find(award => award.field === 'setName')?.awardedPoints).toBe(15);
    expect(offline.model.mock.calls.length, JSON.stringify({ score, receipt: result.row.visualExecution, reasons: result.row.evidenceReasons })).toBeGreaterThan(0);
    // Canonical source facts retain cents; the existing final summary rounds.
    matched(result, source, false, Math.round(sale.price));
    expect(JSON.parse(target.itemDetails).rarity).toBe('Ultra Rare');
    expect(JSON.stringify(result.row)).not.toMatch(/target.data review required|finish differs|foil differs|artwork differs/i);
  });
  it.each([
    ...(['no_match', 'inconclusive', 'missing'] as Decision[]).map(value => ({ rarity: 'Common', value })),
    ...(['no_match', 'missing'] as Decision[]).map(value => ({ rarity: 'Ultra Rare', value })),
  ])('keeps original $rarity set/mechanic metadata held for controlled deciding $value', async ({ rarity, value }) => {
    useMagikarpWailord(rarity); decision = value;
    const result = await route(source); held(result); expect(offline.model).toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBe(value === 'missing' ? undefined : value);
    if (rarity === 'Common') {
      commonRarityEvidence(result);
      if (value === 'no_match') {
        expect(offline.model).toHaveBeenCalledTimes(2);
        expect(parts(offline.model.mock.calls[1][0]).some(part => part.type === 'text' && /INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION/.test(part.text))).toBe(true);
      }
    }
  });
  it.each(['Common', 'Ultra Rare'])('does not turn original %s screenshot metadata into a visual Match when the target image is missing', async rarity => {
    useMagikarpWailord(rarity); const result = await route(source, null);
    held(result); expect(offline.model).not.toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
    if (rarity === 'Common') commonRarityEvidence(result);
  });
  it.each([
    { name: 'different named expansion', targetPatch: { setName: 'Lost Thunder' }, patch: {}, field: 'setName' },
    { name: 'opposing original expansion alias', targetPatch: {}, patch: { cardSet: 'Pokémon Sun & Moon Lost Thunder' }, field: 'setName' },
    { name: 'opposing original mechanic alias', targetPatch: {}, patch: { mechanic: 'VMAX' }, field: 'cardType' },
    { name: 'opposing original foil alias', targetPatch: {}, patch: { finishVariant: 'Reverse Holo' }, field: 'finish' },
    { name: 'different original physical grade', targetPatch: {}, patch: { grade: '9' }, field: 'grade' },
  ].flatMap(conflict => ['Common', 'Ultra Rare'].map(rarity => ({ ...conflict, rarity }))))('retains genuine $name with original $rarity despite controlled Match availability', async ({ targetPatch, patch, field, rarity }) => {
    useMagikarpWailord(rarity); targetDetails(targetPatch); details(patch);
    const result = await route(source); held(result);
    expect(offline.model).not.toHaveBeenCalled();
    expect(pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === field)).toBe(false);
    expect(JSON.parse(target.itemDetails).rarity).toBe(rarity);
    expect(provider.itemDetails.rarity).toBe('Ultra Rare');
  });
});

describe.each(['Common', 'Ultra Rare'])('Pokémon screenshot original %s signed and financial controls, controlled offline responses', rarity => {
  it.each([
    { name: 'unconfirmed completed amount', patch: { price_confirmed: false } },
    { name: 'missing completed currency', patch: { currency: null } },
  ])('keeps $name held independently of non-blocking rarity metadata', async ({ patch }) => {
    useMagikarpWailord(rarity); Object.assign(sale, patch);
    const result = await route('completed'); held(result);
    expect(JSON.parse(target.itemDetails).rarity).toBe(rarity);
  });
  it('rejects unsigned browser Match authority after a real controlled completed route approval', async () => {
    useMagikarpWailord(rarity); const result = await route('completed');
    matched(result, 'completed', false, Math.round(sale.price));
    const changed = wire(result.row); delete changed.provenanceToken;
    changed.visualReviewFinalDecision = 'match'; changed.evidenceDisposition = 'valuation_eligible';
    const normalized = normalizeAnalysisMarketSales([changed], NOW, { target: result.auditTarget as any, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], result.auditTarget as any)).toBeNull();
    const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
    const audit = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});

describe('Pokémon native bounds, Unicode box identity and signed authority', () => {
  it.each(['Brand New', 'New/Factory Sealed'])('does not compare Mint box quality directly with %s marketplace state', async condition => {
    useBoosterBox(); target.condition = 'Mint'; provider.condition = condition;
    const result = await route('active'); nativeScore(result); matched(result, 'active');
    expect(target.condition).toBe('Mint'); expect(provider.condition).toBe(condition);
  });
  it('uses original Year Manufactured and target-title English with Unicode Pokémon/Pokemon, without changing the 60 floor', async () => {
    useBoosterBox(); const result = await route('active');
    const score = nativeScore(result);
    expect(score.awards!.find(award => award.field === 'productName')?.awardedPoints,
      JSON.stringify({ score, row: result.row })).toBe(15);
    expect(score.awards!.find(award => award.field === 'year')?.awardedPoints).toBe(10);
    expect(score.awards!.find(award => award.field === 'language')?.awardedPoints).toBe(10);
    matched(result, 'active');
    expect(provider.localizedAspects[0]).toEqual({ name: 'Year Manufactured', value: '1999' });
    expect(JSON.parse(target.itemDetails).language).toBeUndefined();
  });
  it('keeps 36 enclosed booster packs as one completed box product through signing and final audit', async () => {
    useBoosterBox();
    changeTitle('1999 Pokémon Base Set 1st Edition Booster Box Sealed WOTC 36 Sealed Booster packs English');
    sale.price = sale.price_usd = 15000;
    sale.year = '1999';
    const result = await route('completed'); nativeScore(result); matched(result, 'completed');
    expect(result.row.lotQuantity == null || result.row.lotQuantity === 1).toBe(true);
    expect(result.normalized[0].lotQuantity == null || result.normalized[0].lotQuantity === 1).toBe(true);
    expect(result.packet.raw.sales.data[0].title).toContain('36 Sealed Booster packs');
  });
  it('keeps a native 55-point unopened candidate below the unchanged 60-point floor without dispatch', async () => {
    useBoosterBox(); targetDetails({ setName: 'Unknown', factorySealed: 'Unknown' });
    const result = await route('active');
    const score = pokemonVisualScore(result.row, buildVisualTargetMetadata(target as any));
    expect(score.score).toBe(55); expect(result.row.metadataMatchScore).toBe(55);
    expect(pokemonVisualCap(55)).toBe(0); expect(offline.model).not.toHaveBeenCalled();
    expect(result.row.visualReviewStatus).toBe('not_reviewed'); held(result);
  });
  it('retains all nine high-score observations but leaves the ninth beyond the unchanged eight-candidate cap unreviewed', async () => {
    // Exact component agreement isolates the native >=90 eight-row cap from
    // the separate broad-series/foil dimension eligibility correction above.
    targetDetails({ setName: 'Brilliant Stars', finish: 'Holo' });
    details({ cardName: 'Charizard V' });
    providers = [...Array.from({ length: 8 }, (_, index) => ({ ...wire(provider),
      itemId: `v1|1760000002${String(index).padStart(2, '0')}|0`,
      itemWebUrl: `https://www.ebay.com/itm/1760000002${String(index).padStart(2, '0')}`,
      image: { imageUrl: `https://example.test/pokemon-audit/other-${index}.jpg` } })), provider];
    decision = 'inconclusive'; modelLimit = 16;
    const result = await route('active'); const score = nativeScore(result);
    expect(score.score).toBeGreaterThanOrEqual(90); expect(pokemonVisualCap(score.score)).toBe(8);
    expect(result.row.metadataMatchRank).toBe(9); expect(result.row.visualReviewStatus).toBe('not_reviewed');
    expect(result.row.visualReviewRationale).toMatch(/cap/i);
    expect(offline.model.mock.calls.some(([request]) => parts(request).some(part => part.type === 'image_url' && part.image_url.url === IMAGE))).toBe(false);
    held(result);
  });
  it('keeps a verified old matching completed sale historic, never current valuation', async () => {
    sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    const result = await route('completed'); nativeScore(result); matched(result, 'completed', true);
  });
  it.each([
    { name: 'unconfirmed sale', patch: { price_confirmed: false } },
    { name: 'missing currency', patch: { currency: null } },
    { name: 'invalid sale date', patch: { sold_at: 'not-a-date', sale_date: 'not-a-date' } },
  ])('preserves independent financial/source gate: $name', async ({ patch }) => {
    Object.assign(sale, patch); const result = await route('completed'); held(result);
  });
  it('does not let an unsigned browser Match replace required source authority', async () => {
    const result = await route('completed'); matched(result, 'completed');
    const changed = wire(result.row); delete changed.provenanceToken;
    changed.visualReviewFinalDecision = 'match'; changed.evidenceDisposition = 'valuation_eligible';
    const normalized = normalizeAnalysisMarketSales([changed], NOW, { target: result.auditTarget as any, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], result.auditTarget as any)).toBeNull();
    const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
    const audit = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});
