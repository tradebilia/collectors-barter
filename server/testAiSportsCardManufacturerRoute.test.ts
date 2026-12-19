import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Manufacturer route fixtures forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'manufacturer-route-offline-key', appId: 'manufacturer-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Row = Record<string, any>;
type Source = 'active' | 'completed';
type Decision = 'match' | 'no_match' | 'inconclusive';
const TITLE = '1979 TOPPS #18 WAYNE GRETZKY ROOKIE RC PSA 9';
const NOW = new Date('2026-12-19T13:00:00Z');
const TARGET_IMAGE = 'https://example.test/manufacturer/target.jpg', IMAGE = 'https://example.test/manufacturer/candidate.jpg';
const KEY = 'manufacturer-route-offline-key';
const CLIENT = 'manufacturer-fixture-client', SECRET = 'manufacturer-fixture-secret', TOKEN = 'manufacturer-fixture-token';
const API_KEY = 'manufacturer-fixture-cardapi';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, provider: Row, sale: Row, decision: Decision;

const field = (row: Row, key: string): Row => {
  const rows = row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === key);
  expect(rows, key).toHaveLength(1); return rows[0];
};
function parts(request: Row): Row[] {
  return request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match';
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  vi.stubEnv('THE_CARD_API_KEY', API_KEY); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = { title: '1979 O-Pee-Chee Wayne Gretzky #18 PSA 9', category: 'sports_cards', itemType: 'single_card',
    grade: '9.00', certificationCompany: 'PSA', itemDetails: JSON.stringify({ player: 'Wayne Gretzky', year: '1979',
      manufacturer: 'O-Pee-Chee', setName: 'O-Pee-Chee', cardNumber: '18', sport: 'Hockey',
      rookieCard: 'yes', autograph: 'no', relicMemorabilia: 'no', serialNumbered: 'no', isGraded: 'yes' }) };
  const details = { player: 'WAYNE GRETZKY', manufacturer: 'Unknown', setName: '1979 TOPPS', cardSet: '1979 TOPPS',
    cardNumber: '18', sport: 'Hockey', gradingCompany: 'PSA', grade: '9', rookieCard: 'yes' };
  provider = { itemId: 'v1|176197900018|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/176197900018',
    price: { value: '55000', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], image: { imageUrl: IMAGE },
    condition: 'Used', itemDetails: wire(details), itemSpecifics: wire(details) };
  sale = { id: '176197900018', listing_id: '176197900018', listing_url: provider.itemWebUrl, title: TITLE,
    player: 'WAYNE GRETZKY', manufacturer: 'Unknown', set_name: '1979 TOPPS', card_number: '18', sport: 'Hockey',
    grader: 'PSA', grade: '9', features: ['Rookie'], platform: 'eBay', listing_type: 'auction',
    price: 55000, price_usd: 55000, price_confirmed: true, currency: 'USD',
    sold_at: '2026-12-01T00:00:00Z', sale_date: '2026-12-01T00:00:00Z', image_url: IMAGE };
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`)
      return new Response(JSON.stringify({ access_token: TOKEN }));
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('q')?.includes('Gretzky')
        && url.searchParams.get('limit') === '40' && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}')
        return new Response(JSON.stringify({ total: 1, itemSummaries: url.searchParams.get('offset') === '0' ? [wire(provider)] : [] }));
      if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(provider.itemId)}`)
        return new Response(JSON.stringify(wire(provider)));
    }
    if (get && url.origin === 'https://thecardapi.com' && url.pathname === '/api/v1/market/sales'
      && headers.get('x-market-api-key') === API_KEY && url.searchParams.get('limit') === '20')
      return new Response(JSON.stringify({ data: [wire(sale)] }));
    if (get && url.origin === 'https://www.thecardapi.com' && url.pathname === '/api/v1/catalog'
      && headers.get('x-api-key') === API_KEY && url.searchParams.get('limit') === '5')
      return new Response(JSON.stringify({ data: [] }));
    offline.denied.push(`Unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('Manufacturer route fixtures allow only controlled native provider requests');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = content.filter(part => part.type === 'image_url'), index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || !text.includes('Gretzky') || images.length !== 2
      || images[0].image_url?.url !== TARGET_IMAGE || images[1].image_url?.url !== IMAGE) {
      offline.denied.push('Unconfigured model call'); throw new Error('Unexpected manufacturer review');
    }
    const surface = { signature: 'unsigned', label: 'ordinary_card_grade', labelText: '1979 TOPPS #18 WAYNE GRETZKY PSA 9',
      observation: 'Controlled fixture shows an ordinary graded card with no added hand autograph.' };
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index), finalDecision: decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: decision === 'match' ? 'Controlled fixture confirms the same 1979 Topps Wayne Gretzky #18 PSA 9 issue; holder layout is presentation only.'
        : decision === 'no_match' ? 'Controlled fixture identifies different card artwork and material issue identity.'
        : 'Controlled fixture cannot confirm the required card identity; retain Inconclusive.',
      visualDifferences: [], visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
        numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false, identityMatches: decision === 'match',
        artworkMatches: decision === 'match', dateMatches: true, varietyMatches: true,
        autographAssessment: { target: wire(surface), candidate: wire(surface) } } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); expect(offline.model.mock.calls.length).toBeLessThanOrEqual(2); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

function useToppsTarget() {
  target.title = target.title.replace('O-Pee-Chee', 'Topps');
  target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), manufacturer: 'Topps', setName: 'Topps' });
}
async function route(source: Source, image: string | null = TARGET_IMAGE) {
  const originals = wire({ target, provider, sale });
  const input = { ...target, ...(image ? { imageUrl: image } : {}), includeVisualReview: true,
    visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION };
  const packet = wire(source === 'active' ? await caller().getEbayData(input as any) : await caller().getTheCardApiData(input as any)) as Row;
  expect(packet.error ?? null).toBeNull();
  const intake = buildItemAuditSubmission([{ id: source === 'active' ? 'ebay_active' : 'the_card_api',
    label: source === 'active' ? 'eBay Active' : 'The Card API', kind: source === 'active' ? 'market_current' : 'market_completed', packet }], 'manufacturer-offline-run');
  const rows = intake.sources[0].rows as Row[]; expect(rows, JSON.stringify(packet)).toHaveLength(1);
  const row = rows[0], auditTarget = { ...target, ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  const normalized = normalizeAnalysisMarketSales(wire(source === 'active' ? [row] : intake.submitted), NOW,
    { target: auditTarget as any, signingKey: KEY });
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    ...(source === 'completed' ? { outcome: { side: 'item_a', requestRunId: 'manufacturer-offline-run',
      submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: audit.snapshot.profile?.comparables } } : {}), children:
    createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: source === 'active' ? 'eBay Active' : 'The Card API', targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(field(row, 'manufacturer').candidateResolution).toMatchObject({ state:'resolved',source:'title',originalValue:'Unknown',value:'Topps' });
  expect(field(row, 'grade').candidateResolution).toMatchObject({ state:'resolved',source:'metadata',originalValue:'9',value:'9' });
  expect(field(row, 'year').candidateResolution).toMatchObject({ state:'resolved',source:'title',originalValue:'Unknown',value:'1979' });
  expect(wire(row.metadataFieldComparisons)).toEqual(row.metadataFieldComparisons);
  expect(html).toContain('data-candidate-value-source="title"');
  expect(wire({ target, provider, sale })).toEqual(originals);
  return { row, packet, intake, normalized, auditTarget, audit, html };
}

describe.each<Source>(['active', 'completed'])('actual %s manufacturer title route', source => {
  it('retains Topps title completion and the real O-Pee-Chee exclusion through JSON, intake, audit, and React', async () => {
    const result = await route(source), { row } = result;
    expect(row.title).toBe(TITLE);
    expect(field(row, 'manufacturer')).toMatchObject({ candidateValue: 'Topps', status: 'different', titleDerivedValue: 'Topps (detected in title)' });
    expect(row.metadataScoreAwards.some((award: Row) => award.field === 'manufacturerOrSet')).toBe(false);
    expect(candidateFinalDecision(row).reason).toContain('candidate “Topps”');
    expect(candidateFinalDecision(row).label).toBe('NOT USED — HARD EXCLUSION');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.html).toContain('Topps'); expect(result.html).not.toContain('candidate “”.');
    // A signature authenticates source facts, not visual approval or valuation.
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(source === 'completed');
    expect(row.identityApproval).toBeUndefined();
    expect(result.audit.snapshot.profile?.primaryValue).toBeNull();
    expect(result.normalized.every((sale: Row) => !getVerifiedIdentityApproval(sale, result.auditTarget as any))).toBe(true);
    if (source === 'active') expect(row.metadataMatchScore).toBe(78);
  });

  it('keeps a compatible Topps title worth exactly the existing fifteen points and requires real signed visual completion', async () => {
    useToppsTarget(); const result = await route(source), { row } = result;
    expect(field(row, 'manufacturer')).toMatchObject({ candidateValue: 'Topps', status: 'match', titleDerivedValue: 'Topps (detected in title)' });
    expect(row.metadataScoreAwards.filter((award: Row) => award.field === 'manufacturerOrSet'))
      .toMatchObject([{ awardedPoints: 15, source: 'title' }]);
    expect(offline.model).toHaveBeenCalled();
    if (source === 'active') { expect(currentMarketContextAdmission(row).eligible).toBe(true); expect(result.intake.submitted).toHaveLength(0); }
    else {
      expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
      expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
      expect(result.audit.snapshot.profile?.comparables[0]?.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    }
    expect(result.html).toContain(source === 'active' ? 'MATCH CONFIRMED' : 'USED IN VALUATION');
    const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
    expect(table).toContain('Topps (detected in title)');
    expect(row.itemDetails?.manufacturer ?? row.raw?.manufacturer ?? 'Unknown').toBe('Unknown');
  });

  it.each<Decision>(['no_match', 'inconclusive'])('title completion cannot override actual visual %s', async value => {
    useToppsTarget(); decision = value; const result = await route(source);
    expect(field(result.row, 'manufacturer').candidateValue).toBe('Topps');
    expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
    expect(verifyCanonicalObservation(result.row, { now: NOW, signingKey: KEY }).verified).toBe(source === 'completed');
    expect(result.row.identityApproval).toBeUndefined();
    expect(result.audit.snapshot.profile?.primaryValue).toBeNull();
    expect(result.html).not.toContain('MATCH CONFIRMED');
    expect(result.normalized.every((sale: Row) => !getVerifiedIdentityApproval(sale, result.auditTarget as any))).toBe(true);
  });

  it('does not manufacture visual approval when the target photo is missing', async () => {
    useToppsTarget(); const result = await route(source, null);
    expect(field(result.row, 'manufacturer').candidateValue).toBe('Topps');
    expect(offline.model).not.toHaveBeenCalled();
    expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
    expect(verifyCanonicalObservation(result.row, { now: NOW, signingKey: KEY }).verified).toBe(source === 'completed');
    expect(result.row.identityApproval).toBeUndefined();
    expect(result.audit.snapshot.profile?.primaryValue).toBeNull();
  });
});
