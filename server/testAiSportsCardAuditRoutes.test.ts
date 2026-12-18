import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Sports Cards audit routes forbid DB'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'sports-card-audit-routes-offline-key', appId: 'audit-routes-offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { canonicalizeIdentityApprovalTarget } from '../shared/testAiIdentityApprovalTarget';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
type Source = 'ebay_active' | 'sold_comps' | 'mercari' | 'goldin' | 'the_card_api' | 'cardsight_ai';
const sources: Source[] = ['ebay_active', 'sold_comps', 'mercari', 'goldin', 'the_card_api', 'cardsight_ai'];
const records = JSON.parse(readFileSync(new URL('./fixtures/sports-card-audit-confirmed.json', import.meta.url), 'utf8')).records as Row[];
const NOW = new Date('2026-12-17T02:00:00Z');
const KEY = 'sports-card-audit-routes-offline-key';
const PROVIDER_KEY = 'audit-routes-synthetic-provider-key';
const TARGET_IMAGE = 'https://example.test/audit-route-target.jpg';
const IMAGE = 'https://example.test/audit-route-candidate.jpg';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const reports: Row[] = [];
let source: Source, raw: Row, target: Row, catalog: Row, reviewMode: string, providerRequests: number, modelRequests: number;
let capture: Row | null;
const details = { player: 'Mark McGwire', cardNumber: '401', year: '1985', manufacturer: 'Topps', setName: 'Topps',
  sport: 'Baseball', autograph: 'no', isGraded: 'yes', certificationCompany: 'PSA', serialNumbered: 'no', rookieCard: 'yes' };
const syntheticTitle = '1985 Topps Mark McGwire #401 PSA 10 +50/50+';

function configure(which: Source, mode = 'match', historical = false) {
  source = which; capture = null; reviewMode = mode; providerRequests = 0; modelRequests = 0;
  target = { title: '1985 Topps Mark McGwire Rookie', category: 'sports_cards', itemType: 'single_card', grade: '10',
    certificationCompany: 'PSA', itemDetails: JSON.stringify({ ...details, quantity: '1' }) };
  catalog = { id: 'synthetic-mcgwire', name: 'Mark McGwire', number: '401', setName: 'Topps', releaseName: 'Topps', releaseYear: '1985' };
  const date = historical ? '2024-11-30T00:00:00Z' : '2026-11-30T00:00:00Z';
  if (which === 'ebay_active') raw = { itemId: 'v1|176198504001|0', itemWebUrl: 'https://www.ebay.com/itm/176198504001',
    title: syntheticTitle, price: { value: '125', currency: 'USD' }, image: { imageUrl: IMAGE }, buyingOptions: ['FIXED_PRICE'],
    itemSpecifics: { ...details, grade: '10' }, itemDetails: { ...details, grade: '10' }, condition: 'Graded' };
  else if (which === 'sold_comps') raw = { itemId: '176198504001', url: 'https://www.ebay.com/itm/176198504001', title: syntheticTitle,
    soldPrice: '125', soldCurrency: 'USD', endedAt: date, thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE,
    buyingFormat: 'auction', listingType: 'sold', itemDetails: { ...details, grade: '10' } };
  else if (which === 'mercari') raw = { itemId: 'm176198504001', url: 'https://www.mercari.com/us/item/m176198504001/',
    title: syntheticTitle, price: '125', currency: 'USD', imageUrl: IMAGE, thumbnailUrl: IMAGE, marketplace: 'mercari', status: 'sold',
    brand: 'Topps', condition: 'Like New', itemDetails: { ...details, grade: '10' } };
  else if (which === 'goldin') raw = { lot_id: '202611-synthetic-mcgwire', meta_slug: 'synthetic-mcgwire', title: syntheticTitle,
    description: 'Offered is this one 1985 Topps Mark McGwire #401 rookie card graded PSA 10.', current_price: 125,
    final_price: 125, buyer_premium: '20', end_timestamp: date, status: 'Completed_Sold', grade: '10', grading_company: 'PSA',
    primary_image_name: 'synthetic.jpg', image_url: IMAGE };
  else if (which === 'the_card_api') raw = { id: '176198504001', listing_id: '176198504001', listing_url: 'https://www.ebay.com/itm/176198504001',
    title: syntheticTitle, price: 125, price_usd: 125, original_price: 150, price_confirmed: true, currency: 'USD',
    sold_at: date, sale_date: date, platform: 'eBay', image_url: IMAGE, grader: 'PSA', grade: '10', card_number: '401',
    card_set: 'Topps', manufacturer: 'Topps', player: 'Mark McGwire', year: 1985, sport: 'Baseball', listing_type: 'auction' };
  else raw = { title: syntheticTitle, url: 'https://showme.cards/synthetic-mcgwire', price: 125, date, image_url: IMAGE,
    source: 'ebay', listing_type: 'auction' };
}
function configureCapture(record: Row) {
  configure(record.source, 'inconclusive'); capture = record;
  target = { title: record.target.title, category: record.target.category, itemType: record.target.itemType,
    ...(record.target.grade ? { grade: record.target.grade } : {}),
    ...(record.target.certificationCompany ? { certificationCompany: record.target.certificationCompany } : {}),
    itemDetails: JSON.stringify(record.target.itemDetails) };
  raw = Object.assign({}, ...record.candidate.providerFacts.map((fact: Row) => structuredClone(fact.fields)));
  // Each added field is a provider-native URL/image transport channel, never an
  // identity field. The exact captured title, description and native price stay.
  raw.title = record.candidate.title;
  if (record.source === 'goldin') raw.meta_slug = new URL(record.candidate.url).pathname.split('/').pop();
  const ownCatalog = record.candidate.providerFacts.find((fact: Row) => fact.fields.card_id || fact.fields.releaseName)?.fields;
  if (ownCatalog) catalog = structuredClone(ownCatalog);
  else if (record.source === 'cardsight_ai') catalog = { id: 'synthetic-rickey-catalog', name: 'Rickey Henderson', number: '482', setName: 'Topps', releaseName: 'Topps', releaseYear: '1980' };
}
const response = (body: Row) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; configure('sold_comps');
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  for (const key of ['SOLD_COMPS_API_KEY', 'THE_CARD_API_KEY', 'CARDSIGHT_API_KEY']) vi.stubEnv(key, PROVIDER_KEY);
  vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'audit-routes-ebay-client'); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'audit-routes-ebay-secret');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers);
    if (source === 'ebay_active' && url.origin === 'https://api.ebay.com') {
      if (url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') return response({ access_token: 'audit-routes-ebay-token', expires_in: 7200 });
      if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('limit') === '40'
        && headers.get('Authorization') === 'Bearer audit-routes-ebay-token') {
        providerRequests++; return response({ itemSummaries: providerRequests === 1 ? [wire(raw)] : [] });
      }
      if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(raw.itemId)}`
        && headers.get('Authorization') === 'Bearer audit-routes-ebay-token') return response(wire(raw));
    }
    if (['sold_comps', 'mercari'].includes(source) && url.origin === 'https://api.sold-comps.com'
      && headers.get('Authorization') === `Bearer ${PROVIDER_KEY}` && (init?.method === undefined || init.method === 'GET')) {
      if ((source === 'sold_comps' && url.pathname === '/v1/scrape' && url.searchParams.get('count') === '100')
        || (source === 'mercari' && url.pathname === '/v1/mercari' && url.searchParams.get('sold') === 'true' && url.searchParams.get('page') === '1' && url.searchParams.get('count') === '100')) {
        providerRequests++; return response({ items: providerRequests === 1 ? [wire(raw)] : [] });
      }
    }
    if (source === 'goldin') {
      if (url.href === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)); expect(body.search.size).toBe(50); expect(body.search.from).toBe(0);
        providerRequests++; return response({ searchalgolia: { lots: [wire(raw)] } });
      }
      if (url.origin === 'https://lot-retrieval-bidder.api.prod.goldin.com'
        && url.pathname === `/api/meta_slug/${encodeURIComponent(raw.meta_slug)}`) return response({ lot: wire(raw) });
    }
    if (source === 'the_card_api') {
      if (url.origin === 'https://thecardapi.com' && url.pathname.startsWith('/api/v1/market/')
        && headers.get('x-market-api-key') === PROVIDER_KEY) { providerRequests++; return response({ data: [wire(raw)] }); }
      if (url.origin === 'https://www.thecardapi.com' && (url.pathname === '/api/v1/catalog' || url.pathname.startsWith('/api/v1/catalog/'))
        && headers.get('x-api-key') === PROVIDER_KEY) return response({ data: [] });
    }
    if (source === 'cardsight_ai' && url.origin === 'https://api.cardsight.ai' && headers.get('X-API-Key') === PROVIDER_KEY) {
      if (url.pathname === '/v1/catalog/cards') { expect(url.searchParams.get('take')).toBe('5'); return response({ cards: [wire(catalog)] }); }
      if (url.pathname === `/v1/catalog/cards/${catalog.id}`) return response({ ...wire(catalog), parallels: [] });
      const company = capture?.candidate.providerFacts.find((fact: Row) => fact.fields.company_name)?.fields.company_name ?? 'PSA';
      const grade = capture?.candidate.providerFacts.find((fact: Row) => fact.fields.grade_value)?.fields.grade_value ?? '10';
      if (url.pathname === `/v1/marketplace/${catalog.id}`) return response({ graded: [{ company_name: company, grades: [{ grade_value: grade, grade_id: 'synthetic-grade', records: [] }] }] });
      if (url.pathname === `/v1/pricing/${catalog.id}`) { providerRequests++; return response({ graded: [{ company_name: company,
        grades: [{ grade_value: grade, records: [wire(raw)] }] }] }); }
      if (url.pathname === `/v1/pricing/${catalog.id}/timeseries` || url.pathname === `/v1/population/card/${catalog.id}`) return response({});
    }
    offline.denied.push(`unconfigured HTTP ${url.origin}${url.pathname}`); throw new Error('No unconfigured HTTP permitted');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    modelRequests++;
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const images = parts.filter((part: Row) => part.type === 'image_url');
    if (!capture) { expect(images.length).toBeGreaterThanOrEqual(2); expect(images.some((part: Row) => part.image_url?.url === TARGET_IMAGE)).toBe(true); }
    const imageRetry = parts.some((part: Row) => part.type === 'image_url') && /INDEPENDENT|ADJUDICATION|retry/i.test(text);
    if ((!index && !imageRetry) || (!compact(text).includes(compact(raw.title)) && !imageRetry)) {
      offline.denied.push('unconfigured model prompt'); throw new Error('Only configured synthetic/captured candidate prompts allowed');
    }
    if (!imageRetry) expect(compact(text)).toContain(compact(target.title));
    if (reviewMode === 'failed_retry' && modelRequests > 1) throw new Error('Synthetic failed deciding retry');
    if (reviewMode === 'malformed') return { choices: [{ message: { content: '{not-json' } }] };
    if (reviewMode === 'missing') return { choices: [{ message: { content: JSON.stringify({ reviews: [] }) } }] };
    const decision = ['no_match', 'failed_retry'].includes(reviewMode) ? 'no_match' : reviewMode === 'inconclusive' ? 'inconclusive' : 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index ?? '0'), finalDecision: decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: capture ? 'Controlled Inconclusive response for original capture; no claim that original pixels establish a Match.'
        : decision === 'match' ? 'Synthetic deciding pixels confirm this one 1985 Topps Mark McGwire #401 PSA 10 card, visible slab, numeric grade and matching artwork.'
          : 'Synthetic deciding review does not establish the same card identity; retain for review.', visualDifferences: [],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: decision !== 'no_match', artworkMatches: decision !== 'no_match',
        dateMatches: true, varietyMatches: true, boxIdentityAssessment: decision === 'match' ? 'same_product' : 'form_or_presentation_only',
        ...(!capture ? { autographAssessment: {
          target: { signature: 'unsigned', label: 'ordinary_card_grade', labelText: 'PSA 10',
            observation: 'Synthetic target card surface has no added hand autograph.' },
          candidate: { signature: 'unsigned', label: 'ordinary_card_grade', labelText: 'PSA 10',
            observation: 'Synthetic candidate card surface has no added hand autograph.' },
        } } : {}) } }] }) } }] };
  });
});
afterEach(() => {
  reports.push({ source, captureFixtureId: capture?.fixtureId ?? null, reviewMode, httpCalls: offline.fetch.mock.calls.length,
    modelCalls: offline.model.mock.calls.length, dbCalls: offline.db.mock.calls.length, denied: [...offline.denied] });
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
afterAll(() => {
  if (!process.env.SPORTS_CARD_AUDIT_RESULTS_DIR) return;
  mkdirSync(process.env.SPORTS_CARD_AUDIT_RESULTS_DIR, { recursive: true });
  writeFileSync(`${process.env.SPORTS_CARD_AUDIT_RESULTS_DIR}/route-boundaries.json`, JSON.stringify(reports, null, 2) + '\n');
});

async function run(options: { targetImage?: string | null; targetPatch?: Row; directGoldin?: boolean } = {}) {
  const original = wire(raw), originalTarget = wire(target);
  const image = options.targetImage === undefined ? TARGET_IMAGE : options.targetImage;
  const effectiveTarget = { ...target, ...options.targetPatch };
  const input = { ...effectiveTarget, ...(image ? { imageUrl: image, approvalTargetImageReference: image } : {}),
    visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION };
  let result: any;
  if (source === 'ebay_active') result = await caller().getEbayData({ ...input, includeVisualReview: true } as any);
  else if (source === 'sold_comps') result = await caller().getSoldCompsData({ ...input, approvalTarget: effectiveTarget } as any);
  else if (source === 'mercari') result = await caller().getMercariSoldCompsData({ ...input, approvalTarget: effectiveTarget } as any);
  else if (source === 'goldin') result = await caller().getSpecialistMarketplaceData({ ...input, sourceId: 'goldin', historyWindow: 'all',
    ...(options.directGoldin ? { sourceUrl: `https://goldin.co/item/${raw.meta_slug}` } : {}) } as any);
  else if (source === 'the_card_api') result = await caller().getTheCardApiData(input as any);
  else result = await caller().getCardsightAiData(input as any);
  const packet = wire(result);
  expect(raw).toEqual(original); expect(target).toEqual(originalTarget);
  if (!['0', '-1', 'null'].includes(String(raw.soldPrice))) expect(packet.error ?? null).toBeNull();
  const sourceId = source === 'mercari' ? 'mercari_sold_comps' : source;
  const runId = `audit-route-${source}-${reviewMode}`;
  const intake = buildItemAuditSubmission([{ id: sourceId, label: source, kind: source === 'ebay_active' ? 'market_current' : 'market_completed', packet }], runId);
  const rows = intake.sources[0].rows as Row[];
  const invalidPriceRejected = source === 'sold_comps' && (raw.soldPrice == null || Number(raw.soldPrice) <= 0);
  expect(rows, JSON.stringify(packet)).toHaveLength(invalidPriceRejected ? 0 : 1);
  if (rows.length) expect(rows[0].title.toLowerCase().replace(/[^a-z0-9]/g, '')).toBe(raw.title.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const auditTarget: Row = { ...effectiveTarget, ...(image ? { approvalTargetImageReference: image } : {}) };
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  expect(normalized).toHaveLength(intake.submitted.length);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: source, targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g)?.length ?? 0).toBe(invalidPriceRejected ? 0 : 1);
  reports.push({ source, fixtureId: capture?.fixtureId ?? null, reviewMode, result: { row: rows[0], profile: profile.comparables, primaryValue: profile.primaryValue, html } });
  expect(raw).toEqual(original); expect(target).toEqual(originalTarget);
  return { packet, row: rows[0], intake, profile, html, normalized, auditTarget };
}
function held(result: Awaited<ReturnType<typeof run>>) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  for (const row of result.profile.comparables) expect(row.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
}

describe('actual routes for every changed Sports Cards source family', () => {
  const representatives = [
    { source: 'ebay_active', fixtureId: 'SC-202', pattern: /grading status.*conflict.*ungraded|target ungraded/i },
    { source: 'sold_comps', fixtureId: 'SC-001', pattern: /explicit lot|pre.visual lot|single item versus lot|lot\/bundle/i },
    { source: 'mercari', fixtureId: 'SC-194', pattern: /manufacturer differs/i },
    { source: 'goldin', fixtureId: 'OS-011', pattern: /grade conflicts.*10.*7/i },
    { source: 'the_card_api', fixtureId: 'OS-002', pattern: /individual card.*target.*set/i },
    { source: 'cardsight_ai', fixtureId: 'OS-003', pattern: /pre.visual lot|single item versus lot|lot\/bundle/i },
  ];
  it.each(representatives)('$source original $fixtureId retains independent review and loses the confirmed false blocker through router/JSON/intake/audit/SSR', async reference => {
    const record = records.find(row => row.fixtureId === reference.fixtureId)!;
    configureCapture(record);
    const result = await run({ directGoldin: source === 'goldin' }); held(result);
    // A review-only result must not conceal an unchanged pre-visual hard hold.
    // Missing images, economics or selection can still prevent actual dispatch.
    expect(result.row.visualExecution?.hardExclusion).not.toBe(true);
    expect(result.row.preVisionExclusionReasons ?? []).toEqual([]);
    if (result.row.visualExecution?.selectedForReview === true)
      expect(result.row.visualExecution.attempts.length).toBeGreaterThan(0);
    expect(result.row.identityApproval).toBeUndefined(); expect(result.html).not.toContain('MATCH CONFIRMED');
    const reasons = [result.row.visualReviewRationale, ...(result.row.evidenceReasons ?? []), ...(result.row.preVisionExclusionReasons ?? []),
      ...result.profile.comparables.flatMap((row: Row) => row.reasons ?? [])].filter(Boolean).join('\n');
    expect(reasons).not.toMatch(reference.pattern);
    if (source === 'the_card_api') {
      expect(result.packet.raw.sales.data[0]).toMatchObject({ original_price: 150, price: null, price_confirmed: false });
      expect(result.profile.primaryValue).not.toBe(150);
      expect(new URL(`https://example.test${result.packet.request.catalogPath}`).searchParams.has('category')).toBe(false);
    }
  });

  it.each(['OS-001', 'OS-015'].flatMap(fixtureId => [false, true].map(directGoldin => ({ fixtureId, directGoldin }))))
    ('exact final-only Goldin $fixtureId direct=$directGoldin keeps original review after actual adapter/route/audit/SSR', async ({ fixtureId, directGoldin }) => {
      const record = records.find(row => row.fixtureId === fixtureId)!; configureCapture(record);
      const result = await run({ directGoldin }); held(result);
      expect(result.row.identityApproval).toBeUndefined();
      expect(result.row.visualReviewFinalDecision).not.toBe('match');
      const reasons = [...(result.row.evidenceReasons ?? []), result.row.visualReviewRationale,
        ...result.profile.comparables.flatMap((row: Row) => row.reasons ?? [])].filter(Boolean).join('\n');
      expect(reasons).not.toMatch(/single item versus lot|negative listing signal: lot\/bundle|transaction lot|pre.visual lot/i);
      expect(result.profile.comparables[0].valuationUse?.use.code).toBe('REVIEW_REQUIRED');
      expect(result.html).not.toContain('NOT USED — HARD EXCLUSION');
    });

  it.each(sources)('%s controlled recent candidate traverses real provider adapter, route ledger, signer/verifier, audit and SSR', async which => {
    configure(which); const result = await run();
    expect(offline.fetch).toHaveBeenCalled(); expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalled();
    expect(result.row.visualReviewFinalDecision).toBe('match');
    if (which === 'ebay_active') {
      expect(result.intake.submitted).toEqual([]); held(result);
      expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
      expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    } else {
      expect(result.intake.submitted).toHaveLength(1);
      expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
      const canonical = canonicalizeIdentityApprovalTarget(result.auditTarget as any);
      const targetFingerprint = createHash('sha256').update(canonical.serialized).digest('hex');
      expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any), JSON.stringify({
        signedTarget: result.row.identityApproval?.targetFields, actualTarget: canonical.fields,
        signedTargetFingerprint: result.row.identityApproval?.targetFingerprint, actualTargetFingerprint: targetFingerprint,
        final: result.profile.comparables[0]?.valuationUse })).not.toBeNull();
      expect(result.profile.primaryValue, JSON.stringify(result.profile.comparables[0])).toBe(which === 'goldin' ? 150 : 125);
      expect(result.profile.authoritativeSaleCount).toBe(1); expect(result.html).toContain('USED IN VALUATION');
    }
  });
  it.each(['sold_comps', 'goldin', 'the_card_api', 'cardsight_ai'] as Source[])('%s controlled historical verified Match is not a current valuation sale', async which => {
    configure(which, 'match', true); const result = await run(); held(result);
    expect(result.row.visualReviewFinalDecision).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT');
  });
  it.each(['no_match', 'inconclusive', 'malformed', 'missing', 'failed_retry'])('actual deciding %s never creates approval or valuation', async mode => {
    configure('sold_comps', mode); const result = await run(); held(result);
    expect(offline.model).toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.visualReviewFinalDecision).not.toBe('match');
    expect(result.html).not.toContain('MATCH CONFIRMED');
    if (mode === 'failed_retry') expect(offline.model.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
  it('missing target image stays held without model dispatch', async () => {
    configure('sold_comps'); const result = await run({ targetImage: null }); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
  });
  it('missing original candidate image stays held without invented image evidence', async () => {
    configure('sold_comps'); delete raw.thumbnailUrl; delete raw.fullResThumbnailUrl;
    const result = await run(); held(result); expect(result.row.identityApproval).toBeUndefined();
  });
  it.each([
    { label: 'real lot of 2', patch: { title: 'Lot of 2 1985 Topps Mark McGwire #401 PSA 10' } },
    { label: 'nested quantity 2', patch: { itemDetails: { ...details, grade: '10', quantity: 2 } } },
    { label: 'real other grade', patch: { title: '1985 Topps Mark McGwire #401 PSA 9', itemDetails: { ...details, grade: '9' } } },
    { label: 'real other grader', patch: { title: '1985 Topps Mark McGwire #401 SGC 10', itemDetails: { ...details, grade: '10', certificationCompany: 'SGC' } } },
    { label: 'real other athlete', patch: { itemDetails: { ...details, player: 'Barry Bonds', grade: '10' } } },
    { label: 'real other year', patch: { title: '1986 Topps Mark McGwire #401 PSA 10', itemDetails: { ...details, grade: '10', year: '1986' } } },
    { label: 'real other sport', patch: { itemDetails: { ...details, grade: '10', sport: 'Basketball' } } },
    { label: 'real autograph', patch: { title: '1985 Topps Mark McGwire #401 PSA 10 Signed', itemDetails: { ...details, grade: '10', autograph: 'yes' } } },
  ])('$label is a genuine independent route hard hold, not a positive parser exception', async ({ patch }) => {
    configure('sold_comps'); raw = { ...raw, ...patch }; const result = await run(); held(result);
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.identityApproval).toBeUndefined();
    expect(result.row.visualExecution?.hardExclusion).toBe(true);
  });
  it.each(['GBP', '', null])('original unsupported/unknown currency %s retains financial hold', async currency => {
    configure('sold_comps'); raw.soldCurrency = currency; const result = await run(); held(result);
  });
  it.each([null, '0', '-1'])('original missing/nonpositive price %s cannot support current value', async price => {
    configure('sold_comps'); raw.soldPrice = price; const result = await run(); held(result);
    expect(result.intake.submitted).toEqual([]); expect(result.packet.error).toMatch(/validation|price/i);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it.each(['not-a-date', '2027-01-01'])('invalid/future original date %s remains independently held', async date => {
    configure('sold_comps'); raw.endedAt = date; const result = await run(); held(result);
  });

  it.each(['unsigned', 'tampered', 'expired', 'image', 'source', 'price', 'date', 'target'])('%s transport/approval attack cannot reuse a real signed recent Match for valuation', async attack => {
    configure('sold_comps'); const result = await run();
    expect(result.profile.primaryValue).toBe(125);
    const sale = wire(result.intake.submitted[0]); let auditTarget = wire(result.auditTarget);
    if (attack === 'unsigned') delete sale.provenanceToken;
    if (attack === 'tampered') sale.provenanceToken = sale.provenanceToken.slice(0, -1) + (sale.provenanceToken.endsWith('a') ? 'b' : 'a');
    if (attack === 'expired') vi.setSystemTime(new Date('2026-12-20T02:00:00Z'));
    if (attack === 'image') auditTarget.approvalTargetImageReference = 'https://example.test/other-target.jpg';
    if (attack === 'target') auditTarget.itemDetails = JSON.stringify({ ...JSON.parse(auditTarget.itemDetails), cardNumber: '402' });
    if (['source', 'price', 'date'].includes(attack)) {
      const [encoded, signature] = sale.provenanceToken.split('.');
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (attack === 'source') payload.facts.sourceId = 'goldin';
      if (attack === 'price') payload.facts.price = 500;
      if (attack === 'date') payload.facts.date = '2026-12-01';
      sale.provenanceToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    }
    const calls = offline.fetch.mock.calls.length;
    const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: [sale] }) as any);
    expect(offline.fetch).toHaveBeenCalledTimes(calls);
    expect(audit.snapshot.profile.primaryValue, JSON.stringify(audit.snapshot.profile.comparables[0])).toBeNull();
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});
