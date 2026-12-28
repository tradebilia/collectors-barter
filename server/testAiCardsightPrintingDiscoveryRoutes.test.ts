import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// External HTTP/model responses and signing configuration only. The actual adapter,
// native reviewer, canonical issuer/verifier, JSON intake, audit and React stay real.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Printing discovery route fixtures forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'cardsight-printing-discovery-offline-key', appId: 'cardsight-printing-discovery-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { getVerifiedCurrentMarketContextApproval, getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { pokemonVisualCap } from './testAiVisualSourceFilter';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { buildApprovalTargetInput } from '../shared/testAiSoldCompsTransport';
import { reconcileCandidateFinalUse } from '../shared/testAiCandidateLedger';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { collectOriginalMetadataObservations } from '../shared/testAiMetadataValues';

type Row = Record<string, any>;
const KEY = 'cardsight-printing-discovery-offline-key';
const NOW = new Date('2026-12-24T03:00:00Z');
const CARD_ID = '40fdc0ae-9ad6-4562-9a97-310000000001';
const PARALLEL_ID = '40fdc0ae-9ad6-4562-9a97-320000000001';
const TARGET_IMAGE = 'https://example.test/cardsight-printing-discovery/target.jpg';
const SALE_IMAGE = 'https://example.test/cardsight-printing-discovery/sale.jpg';
const SALE_URL = 'https://www.ebay.com/itm/176000000231';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, catalog: Row[], detail: Row, pricing: Row, discovery: Row, marketplace: Row, requests: URL[];
let decision: 'match' | 'no_match' | 'inconclusive';
let pricingStatus: number;

function fixture(otherRelease = false) {
  const cardName = otherRelease ? 'Chikorita' : 'Nidoran Male';
  const setName = otherRelease ? 'Neo Genesis' : 'Base Set';
  const cardNumber = otherRelease ? '54' : '55';
  const year = otherRelease ? '2000' : '1999';
  target = { title: `${year} Pokemon ${cardName} Normal ${setName} #${cardNumber} 1st Edition English Raw`,
    category: 'pokemon', itemType: 'single_card', grade: null, certificationCompany: null, condition: 'mint',
    itemDetails: JSON.stringify({ cardName, setName, cardNumber, year, language: 'English',
      cardType: 'Regular', finish: 'Normal', edition: '1st Edition', isGraded: 'No', rarity: 'Common' }) };
  catalog = [{ id: CARD_ID, name: cardName, number: cardNumber, setName, releaseName: setName, releaseYear: year, language: 'English' }];
  detail = { ...wire(catalog[0]), parallels: [{ id: PARALLEL_ID, name: '1st Edition' }] };
  pricing = { graded: [], raw: { records: [] } };
  marketplace = { graded: [], raw: { records: [] } };
  // Synthetic independent provider facts: deliberately NO edition in the title or
  // metadata and NO parallel identity. Never derive candidate edition from target.
  discovery = { graded: [], raw: { records: [{ id: 'synthetic-discovery-ask', saleId: '176000000231',
    title: `${year} Pokemon ${cardName} Regular ${setName} #${cardNumber} English Raw`,
    cardName, cardNumber, setName, year, language: 'English', cardType: 'Regular', finish: 'Regular',
    isGraded: 'No', rarity: 'Common', price: 37, currency: 'USD', date: '2026-12-09',
    source: 'ebay', listing_type: 'fixed', parallel_id: null, parallel_name: null, url: SALE_URL, image_url: SALE_IMAGE }] } };
}
const member = (): Row => discovery.raw.records[0];
const discoveryRequests = () => requests.filter(url => url.pathname === `/v1/pricing/${CARD_ID}` && !url.searchParams.has('parallel_id'));

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; requests = []; decision = 'match'; pricingStatus = 200;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('CARDSIGHT_API_KEY', 'cardsight-printing-discovery-provider-key'); vi.stubEnv('DATABASE_URL', '');
  fixture();
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.cardsight.ai' && (!init?.method || init.method === 'GET')
      && new Headers(init?.headers).get('X-API-Key') === 'cardsight-printing-discovery-provider-key') {
      requests.push(url);
      if (url.pathname === '/v1/catalog/cards') return Response.json({ cards: wire(catalog), total_count: catalog.length, skip: 0, take: 5 });
      if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json(wire(detail));
      if (url.pathname === `/v1/marketplace/${CARD_ID}`) return Response.json(wire(marketplace));
      if (url.pathname === `/v1/pricing/${CARD_ID}`) return url.searchParams.has('parallel_id')
        ? Response.json(wire(pricing), { status: pricingStatus }) : Response.json(wire(discovery));
      if (url.pathname === `/v1/pricing/${CARD_ID}/timeseries`) return Response.json({ series: [] });
      if (url.pathname === `/v1/population/card/${CARD_ID}`) return Response.json({ total_population: 4 });
    }
    // Real missing-image recovery runs, but no live HTTP or catalog-image substitute.
    if ((!init?.method || init.method === 'GET') && (url.href === SALE_URL
      || url.origin === 'https://r.jina.ai' && url.pathname.includes('176000000231'))) {
      return new Response('Synthetic listing has no specimen image', { status: 404 });
    }
    offline.denied.push(`Unexpected HTTP ${url.origin}${url.pathname}`);
    throw new Error('Unconfigured external HTTP is forbidden');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url');
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const indexes = [...new Set([...text.matchAll(/CANDIDATE (\d+)/g)].map(match => Number(match[1])))];
    if (!indexes.length || images.length !== indexes.length + 1 || images[0].image_url.url !== TARGET_IMAGE
      || images.slice(1).some((part: Row) => part.image_url.url !== SALE_IMAGE)) {
      offline.denied.push('Unexpected model image binding'); throw new Error('Unconfigured model request');
    }
    const match = decision === 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: indexes.map(candidateIndex => ({ candidateIndex,
      finalDecision: decision, verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match
        ? 'Controlled synthetic response, not live specimen proof: visible card identity, artwork, issue year and first-edition stamp match on both raw specimens.'
        : 'Controlled synthetic response, not live specimen proof: required specimen identity and printing are not confirmed.',
      visualDifferences: [], visualEvidence: { identityMatches: match, artworkMatches: match, dateMatches: match,
        varietyMatches: match, slabVisible: false, gradingLabelVisible: false, graderVisible: false,
        numericGradeVisible: false, gradeMatches: match, rawOrLooseVisible: true } })) }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function auditAndRender(submitted: Row[], auditTarget: Row, rows: Row[] = submitted, side: 'item_a' | 'item_b' = 'item_a') {
  const boundaries = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const normalized = normalizeAnalysisMarketSales(wire(submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: submitted }) as any);
  const profile = audit.snapshot.profile;
  const outcome = { side, requestRunId: 'printing-discovery-run', submitted: wire(submitted),
    analysisRunId: audit.analysisRunId, finalRows: profile.comparables };
  const reconciled = reconcileCandidateFinalUse(rows, outcome as any, { side, sourceId: 'cardsight_ai' });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side, outcome: outcome as any,
    children: createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'Cardsight.ai',
      targetImageUrl: auditTarget.approvalTargetImageReference }) }));
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaries);
  expect(html).not.toMatch(/<script\b|provenanceToken|identityApproval|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i);
  return { normalized, profile, reconciled, html, auditTarget };
}
async function route(options: { targetImage?: boolean; protocol?: string; side?: 'item_a' | 'item_b' } = {}) {
  const originals = wire({ target, catalog, detail, pricing, discovery, marketplace });
  const hasImage = options.targetImage !== false;
  const packet: Row = wire(await caller().getCardsightAiData({ ...target,
    ...(hasImage ? { imageUrl: TARGET_IMAGE } : {}),
    ...(options.protocol ? { displayProtocolVersion: options.protocol } : {}) } as any));
  const intake = buildItemAuditSubmission([{ id: 'cardsight_ai', label: 'Cardsight.ai', kind: 'market_completed', packet }], 'printing-discovery-run');
  const auditTarget = { ...buildApprovalTargetInput(target as any), ...(hasImage ? { approvalTargetImageReference: TARGET_IMAGE } : {}) };
  const audited = await auditAndRender(wire(intake.submitted), auditTarget, intake.sources[0].rows, options.side);
  expect({ target, catalog, detail, pricing, discovery, marketplace }).toEqual(originals);
  if (packet.raw.detail !== null) expect(packet.raw.detail).toEqual(originals.detail);
  if (packet.raw.pricing !== null) expect(packet.raw.pricing).toEqual(originals.pricing);
  if (packet.raw.marketplace !== null) expect(packet.raw.marketplace).toEqual(originals.marketplace);
  return { packet, intake, ...audited };
}
type Result = Awaited<ReturnType<typeof route>>;
type Audited = Awaited<ReturnType<typeof auditAndRender>>;
function noSaleAuthority(result: Audited) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(summarizeUsedValuationPrices(result.reconciled).count).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  for (const row of result.normalized) expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
}
function held(result: Audited) {
  noSaleAuthority(result); expect(summarizeCurrentMarketPrices(result.reconciled).count).toBe(0);
  expect(result.html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  for (const row of result.profile.comparables) expect(row.valuationUse?.use.code).not.toBe('CURRENT_MARKET_CONTEXT');
  for (const row of result.normalized) expect(getVerifiedCurrentMarketContextApproval(row, result.auditTarget as any)).toBeNull();
}
function discovered(result: Result) {
  expect(result.packet.status).toBe('success');
  expect(result.packet.parallel).toMatchObject({ id: PARALLEL_ID, name: '1st Edition', status: 'exact' });
  expect(discoveryRequests(), 'successful structurally empty exact pricing must make one same-card unfiltered GET').toHaveLength(1);
  expect(Object.fromEntries(discoveryRequests()[0].searchParams)).toEqual({ period: '90d', listing_type: 'both', limit: '500' });
  expect(result.packet.raw.pricing).toEqual(pricing);
  expect(result.packet.raw.pricingDiscovery, 'separate actual discovery body, never replace the exact primary receipt').toEqual(discovery);
  const exact = requests.filter(url => url.pathname === `/v1/pricing/${CARD_ID}` && url.searchParams.has('parallel_id'));
  expect(exact).toHaveLength(1); expect(exact[0].searchParams.get('parallel_id')).toBe(PARALLEL_ID);
  for (const url of requests.filter(url => /\/(?:marketplace|pricing)\//.test(url.pathname) && !discoveryRequests().includes(url))) {
    expect(url.searchParams.get('parallel_id')).toBe(PARALLEL_ID);
  }
  expect(requests.filter(url => url.pathname === '/v1/catalog/cards')).toHaveLength(1);
  expect(requests.filter(url => url.pathname.endsWith('/timeseries'))).toHaveLength(1);
  expect(requests.filter(url => url.pathname.startsWith('/v1/population/'))).toHaveLength(1);
}
function retained(result: Result) {
  discovered(result); expect(result.intake.submitted, 'discovered rows must traverse the existing signed candidate pipeline').toHaveLength(1);
  expect(result.profile.comparables).toHaveLength(1);
}
function context(result: Audited, price = 37, sourceEndpoint = 'pricing') {
  noSaleAuthority(result); expect(result.normalized).toHaveLength(1);
  const row = result.normalized[0];
  expect(row).toMatchObject({ price, saleStatus: 'active', listingType: 'fixed', sourceEndpoint, evidenceDisposition: 'context_only' });
  expect(row.analysisIntake?.sourceAdmission).toMatchObject({ verification: 'verified', currentMarketContextEligible: true });
  expect(getVerifiedCurrentMarketContextApproval(row, result.auditTarget as any)).toMatchObject({ purpose: 'current_market_context' });
  expect(getVerifiedCurrentMarketContextApproval(wire(row), result.auditTarget as any)).toBeNull();
  expect(result.profile.comparables[0].valuationUse?.use).toMatchObject({ code: 'CURRENT_MARKET_CONTEXT', currentMarketContext: true,
    currentMarketContextPrice: price, currentMarketContextCurrency: 'USD', primaryMarketSales: false });
  expect(currentMarketContextAdmission(result.reconciled[0])).toMatchObject({ eligible: true, basis: 'visual_match' });
  expect(summarizeCurrentMarketPrices(result.reconciled)).toEqual({ count: 1, low: price, high: price, average: price });
  expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
}
function signedContext(result: Result) {
  retained(result); expect(offline.model).toHaveBeenCalledTimes(1);
  expect(candidateVisualFinalDecision(result.intake.submitted[0])).toBe('match');
  expect(result.intake.submitted[0].identityApproval).toMatchObject({ status: 'approved', purpose: 'current_market_context' });
  expect(verifyCanonicalObservation(wire(result.intake.submitted[0]), { now: NOW, signingKey: KEY }).verified).toBe(true);
  context(result);
}

describe('Cardsight same-card printing discovery: protected route → native review → signed JSON → actual audit → React', () => {
  it('discovers an independent fixed ask, keeps edition Unknown and signs Current Market Context, not valuation', async () => {
    const original = wire(member()); const result = await route(); signedContext(result);
    expect(Object.fromEntries(requests[0].searchParams)).toEqual({ take: '5', year: '1999', name: 'Nidoran Male', number: '55' });
    expect(result.intake.submitted[0].title).toBe(original.title);
    expect(result.intake.submitted[0].metadataMatchScore).toBeGreaterThanOrEqual(60);
    expect(result.intake.submitted[0].parallel_id).toBeNull(); expect(result.intake.submitted[0].parallel_name).toBeNull();
    expect(result.intake.submitted[0].edition).toBeUndefined();
    const edition = result.intake.submitted[0].metadataFieldComparisons.find((row: Row) => /edition/i.test(row.fieldKey));
    expect(edition).toBeDefined(); expect(edition.candidateValue).toBe('Unknown'); expect(edition.status).not.toBe('match');
    expect(edition.rankingContribution?.awardedPoints ?? 0).toBe(0);
    expect(member()).toEqual(original); expect(result.html).toContain('Unknown'); expect(result.html).toContain(original.title);
  });
  it('works for independent Chikorita Neo Genesis without card-specific rules', async () => {
    fixture(true); const result = await route(); signedContext(result);
    expect(Object.fromEntries(requests[0].searchParams)).toEqual({ take: '5', year: '2000', name: 'Chikorita', number: '54' });
    expect(result.html).toContain('Chikorita'); expect(result.html).toContain('Neo Genesis');
  });
  it('does not reuse an Item A standalone final-audit receipt as Item B context authority', async () => {
    const result = await route({ side: 'item_b' }); retained(result); noSaleAuthority(result);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_MARKET_CONTEXT');
    expect(result.html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
  it('preserves the sixty-point native minimum and 8/6/4/4 caps', () => {
    expect([59, 60, 70, 80, 90].map(score => pokemonVisualCap(score))).toEqual([0, 4, 4, 6, 8]);
    expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled();
  });
  it('accepts the Pokémon-only printing-discovery-v9 protocol', async () => {
    signedContext(await route({ protocol: 'cardsight-pokemon-printing-discovery-v9' }));
  });
  it('retains the ordinary-finish-v8 server protocol', async () => {
    signedContext(await route({ protocol: 'cardsight-pokemon-ordinary-finish-v8' }));
  });
  it.each(['no_match', 'inconclusive'] as const)('holds discovered context after actual deciding %s', async value => {
    decision = value; const result = await route(); retained(result);
    expect(offline.model.mock.calls.length).toBeGreaterThan(0); expect(candidateVisualFinalDecision(result.intake.submitted[0])).toBe(value); held(result);
  });
  it.each(['target', 'candidate'] as const)('holds discovered context without the required %s specimen image', async missing => {
    if (missing === 'candidate') { delete member().image_url; detail.imageUrl = SALE_IMAGE; }
    const result = await route({ targetImage: missing !== 'target' }); retained(result);
    expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
  it.each(['Shadowless', 'Unlimited'] as const)('does not bypass explicit candidate %s printing with public visualMatch flags', async edition => {
    Object.assign(member(), { edition, parallel_name: edition, title: member().title.replace(' English ', ` ${edition} English `),
      visualMatch: true, visualReviewFinalDecision: 'match', currentMarketContextEligible: true });
    const result = await route(); retained(result); held(result);
    expect(result.intake.submitted[0].visualExecution.hardExclusion).toBe(true);
    expect(result.intake.submitted[0].marketUseHoldReasons.join(' ')).toMatch(/different printing/);
    expect(result.html).toContain(edition);
  });
  it('does not bypass independent Holo opposition with public visualMatch flags', async () => {
    Object.assign(member(), { finish: 'Holo', title: member().title.replace(' Regular ', ' Holo '), visualMatch: true,
      visualReviewFinalDecision: 'match', currentMarketContextEligible: true });
    const result = await route(); retained(result); expect(offline.model).not.toHaveBeenCalled(); held(result);
    expect(result.intake.submitted[0].visualExecution.hardExclusion).toBe(true);
  });
  it('retains a discovered other-grade row under an independent market-use hold', async () => {
    const ask = { ...wire(member()), title: member().title.replace(' Raw', ' PSA 9'), isGraded: 'Yes' };
    discovery.raw.records = []; discovery.graded = [{ company_name: 'PSA', grades: [{ grade_value: '9', grade_id: 'synthetic-psa9', records: [ask] }] }];
    const result = await route(); retained(result); held(result);
    expect(result.intake.submitted[0].cardsightGradePartition).toBe('other_grade');
    expect(result.intake.submitted[0].marketUseHoldReasons.length).toBeGreaterThan(0);
  });
  it.each([
    { originalState: 'missing', isGraded: undefined },
    { originalState: 'No', isGraded: 'No' },
  ])('holds a discovered raw-section record with original PSA 9 and original isGraded=$originalState through native review, JSON, Item A audit and React', async ({ isGraded }) => {
    // The provider raw-section wrapper is not permission to erase independent
    // top-level grade/company originals. Leave the raw title and visual response
    // unchanged so neither can repair or conceal the structured contradiction.
    Object.assign(member(), { grade: '9', certificationCompany: 'PSA' });
    if (isGraded === undefined) delete member().isGraded;
    else member().isGraded = isGraded;
    const original = wire(member());
    const result = await route(); retained(result);
    expect(result.packet.raw.pricingDiscovery.raw.records[0]).toEqual(original);
    expect(result.intake.submitted[0].title).toBe(original.title);
    expect(result.intake.submitted[0].cardsightGradePartition).toBe('raw');
    const originals = collectOriginalMetadataObservations(result.intake.submitted[0]);
    expect(originals.truncated).toBe(false);
    const recognizedCarrier = originals.observations.filter(observation =>
      /^structuredMetadata(?:\.|\[)/.test(observation.physicalPath));
    expect.soft(recognizedCarrier, 'actual recognized original carrier must retain the meaningful provider grade, not flattened null')
      .toEqual(expect.arrayContaining([expect.objectContaining({ normalizedLookupLabel: 'grade', rawScalar: '9' })]));
    expect.soft(recognizedCarrier, 'actual recognized original carrier must retain the meaningful provider grader, not flattened null')
      .toEqual(expect.arrayContaining([expect.objectContaining({ normalizedLookupLabel: 'certificationcompany', rawScalar: 'PSA' })]));
    expect.soft(result.intake.submitted[0].identityApproval?.status, 'a raw-section contradiction must not receive signed identity/context approval')
      .not.toBe('approved');
    expect.soft(getVerifiedCurrentMarketContextApproval(result.normalized[0], result.auditTarget as any)).toBeNull();
    expect.soft(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_MARKET_CONTEXT');
    // Native review is allowed under outer holds; the controlled Match must not
    // become admission, valuation or a React confirmation for this contradiction.
    held(result);
  });
  it('keeps a discovered completed auction outside exact printing review-only even with a controlled visual Match', async () => {
    member().listing_type = 'auction'; const result = await route(); retained(result); held(result);
    expect(result.intake.submitted[0].identityApproval?.status).not.toBe('approved');
    expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('REVIEW_REQUIRED');
  });
  it('reconstructs signed original asking price/status instead of browser valuation overlays', async () => {
    const result = await route(); signedContext(result);
    const changed = { ...wire(result.intake.submitted[0]), price: 1, completed: true, saleStatus: 'completed',
      listingType: 'auction', listing_type: 'auction', valuationEligible: true, evidenceDisposition: 'valuation_eligible' };
    context(await auditAndRender([changed], result.auditTarget));
  });
  it('cannot force context using unsigned actual Match plus client price/eligibility flags', async () => {
    const result = await route(); signedContext(result);
    const changed = { ...wire(result.intake.submitted[0]), price: 9999, currentMarketContextEligible: true,
      valuationEligible: true, saleStatus: 'completed', listingType: 'auction', evidenceDisposition: 'valuation_eligible' };
    delete changed.provenanceToken;
    const unsigned = await auditAndRender([changed], result.auditTarget); held(unsigned);
    expect(candidateVisualFinalDecision(changed)).toBe('match');
  });
  it('cannot force context after tampering with the signed token and displayed amount', async () => {
    const result = await route(); signedContext(result); const changed = wire(result.intake.submitted[0]);
    const parts = changed.provenanceToken.split('.'); parts[1] = `${parts[1][0] === 'A' ? 'B' : 'A'}${parts[1].slice(1)}`;
    changed.provenanceToken = parts.join('.'); changed.price = 9999; changed.currentMarketContextEligible = true;
    expect(verifyCanonicalObservation(changed, { now: NOW, signingKey: KEY }).verified).toBe(false);
    held(await auditAndRender([changed], result.auditTarget));
  });
  it('binds discovered signed context to the actual target image and cannot reuse a changed target', async () => {
    const result = await route(); signedContext(result);
    held(await auditAndRender(wire(result.intake.submitted), { ...result.auditTarget,
      approvalTargetImageReference: `${TARGET_IMAGE}?different-specimen` }));
    held(await auditAndRender(wire(result.intake.submitted), { ...result.auditTarget,
      itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), cardNumber: '56' }) }));
  });
  it('preserves successful empty discovery receipt without inventing a row or model review', async () => {
    discovery.raw.records = []; const result = await route(); discovered(result);
    expect(result.intake.submitted).toEqual([]); expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
  it('does not discover when exact marketplace already contains a priced fixed listing', async () => {
    marketplace.raw.records = [{ ...wire(member()), edition: '1st Edition', parallel_id: PARALLEL_ID, parallel_name: '1st Edition',
      title: member().title.replace(' English ', ' 1st Edition English ') }];
    const result = await route(); expect(discoveryRequests()).toEqual([]); expect(result.intake.submitted).toHaveLength(1); context(result, 37, 'marketplace');
    expect(result.normalized[0].sourceEndpoint).toBe('marketplace');
  });
  it('does not reinterpret nonempty-but-rejected exact primary records as successful empty pricing', async () => {
    pricing.raw.records = [{ ...wire(member()), price: null, edition: 'Unlimited', title: member().title + ' Unlimited' }];
    const result = await route(); expect(discoveryRequests()).toEqual([]); held(result);
    expect(result.packet.raw.pricing).toEqual(pricing); expect(offline.model).not.toHaveBeenCalled();
  });
  it('does not reinterpret malformed exact pricing records as structurally empty success', async () => {
    pricing.raw.records = { invalid: 'not-an-array' };
    const result = await route(); expect(discoveryRequests()).toEqual([]); expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
  it('does not discover after a failed exact pricing request', async () => {
    pricingStatus = 503; pricing = { error: 'Synthetic provider unavailable' };
    const result = await route(); expect(discoveryRequests()).toEqual([]); expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
  it('does not discover or query market endpoints for an unresolved target partition', async () => {
    detail.parallels = []; const result = await route(); expect(result.packet.status).toBe('review_required');
    expect(requests.some(url => /\/(?:pricing|marketplace|population)\//.test(url.pathname))).toBe(false);
    expect(result.intake.submitted).toEqual([]); expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
  it('retains existing positive-USD and date financial safeguards on a discovered ask', async () => {
    Object.assign(member(), { price: 0, currency: 'CAD', date: '2027-01-01' });
    const result = await route(); retained(result); held(result);
  });
});
