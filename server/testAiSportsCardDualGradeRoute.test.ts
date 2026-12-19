import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Real acquisition, scoring, review policy, signing, transport, audit and React SSR.
// Only external HTTP, the model boundary, DB access and signing configuration are mocked.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Dual-grade route fixtures forbid database access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'dual-grade-route-key', appId: 'dual-grade-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, sportsCardSingleVisualScore } from './testAiVisualSourceFilter';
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
type Decision = 'match' | 'no_match' | 'inconclusive';
const SOURCES: Source[] = ['active', 'completed'];
const NOW = new Date('2026-12-18T12:00:00Z');
const TITLE_GRADE = 'PSA 7 AUTO 10';
const TITLE = `1980 Topps #482 Rickey Henderson Signed Rookie Card RC NM NR-MINT ${TITLE_GRADE}`;
const REVERSED_TITLE = 'Topps 1980 Topps Rickey Henderson Athletics #482 Signed Auto 10/PSA 7(115013135)';
const AUTHENTIC_TITLE = '1980 Topps - Rickey Henderson #482 (RC) PSA 7 Auto Authentic';
const AUTHENTICATION_TITLES = [
  { name: 'exact reported Auto Authentic title', title: AUTHENTIC_TITLE },
  ...['Auto Authenticated', 'Autograph Authentic', 'Signature Authentication',
    '/ Auto Authentic', '- Auto Authentic', '(Auto Authentic)'].map(wording => ({
    name: wording, title: AUTHENTIC_TITLE.replace('Auto Authentic', wording),
  })),
];
const REVERSED_TITLES = [
  { name: 'exact reported nine-digit identifier', title: REVERSED_TITLE },
  { name: 'same reversed grades without an identifier', title: REVERSED_TITLE.replace('(115013135)', '') },
  { name: 'six-digit terminal identifier', title: REVERSED_TITLE.replace('(115013135)', '(115013)') },
  { name: 'twelve-digit terminal identifier', title: REVERSED_TITLE.replace('(115013135)', '(115013135000)') },
] as const;
const TARGET_IMAGE = 'https://example.test/dual-grade/target-auto10.jpg';
const IMAGE = 'https://example.test/dual-grade/candidate-auto10.jpg';
const KEY = 'dual-grade-route-key';
const CLIENT = 'dual-grade-client', SECRET = 'dual-grade-secret', TOKEN = 'dual-grade-token', API_KEY = 'dual-grade-cardapi';
const DETAILS = { year: '1980', sport: 'Baseball', manufacturer: 'Topps', setName: 'Topps',
  player: 'Rickey Henderson', cardNumber: '482', rookieCard: 'yes', autograph: 'yes' };
const SIGNED = { signature: 'hand_signed', label: 'autograph_authenticated',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7 AUTO 10',
  observation: 'An added blue-ink hand autograph crosses the card image, separate from the printed facsimile; the label gives physical card grade NM 7 and authenticates the autograph AUTO 10.' };
const AUTHENTIC_SIGNED = { signature: 'hand_signed', label: 'autograph_authenticated',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7 AUTO AUTHENTIC',
  observation: 'Controlled fixture: added hand ink is distinct from the printed facsimile; the label gives physical card grade NM 7 and qualitative AUTO AUTHENTIC authentication, with no numeric autograph grade.' };
const AUTHENTICATION_CLAIMS = { autographGrade: 'Authentic', autographAuthentication: 'PSA/DNA',
  authenticationNumber: 'fixture-unverified-authentication', authenticated: 'Unknown' };
const PRINTED = { signature: 'printed_facsimile_only', label: 'ordinary_card_grade',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7',
  observation: 'Only the factory-printed facsimile signature is visible, with no added hand ink; the ordinary PSA NM 7 label grades the physical card, not an autograph.' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, provider: Row, sale: Row, providers: Row[];
let responses: Array<Row | null | Error>;
let modelLimit: number;

function review(decision: Decision = 'match', candidate = SIGNED): Row {
  return { candidateIndex: 0, finalDecision: decision,
    verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
    rationale: decision === 'match'
      ? 'Controlled fixture images confirm the same 1980 Topps Rickey Henderson #482, PSA physical card grade 7, and added hand autograph with AUTO 10 authentication. Holder layout is presentation only.'
      : decision === 'no_match'
        ? 'The target has an added blue-ink hand autograph and AUTO 10 authentication; the candidate has only factory-printed facsimile and an ordinary PSA NM 7 label. This is a material signature difference.'
        : 'The deciding image review cannot establish compatible identity and autograph evidence; retain Inconclusive.',
    visualDifferences: decision === 'no_match' ? [{ field: 'autograph', targetObservation: SIGNED.observation,
      candidateObservation: candidate.observation, impact: 'Material added-hand-autograph identity difference.' }] : [],
    visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
      numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
      identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
      autographAssessment: { target: wire(SIGNED), candidate: wire(candidate) } } };
}
function parts(request: Row): Row[] {
  return request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
}
function field(row: Row, key: string): Row {
  const found = row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === key);
  expect(found).toHaveLength(1);
  return found[0];
}
function absentProviderGrades(value: unknown) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    expect(['grade', 'numericgrade', 'finalgrade', 'professionalgrade', 'isgraded'].includes(key.toLowerCase()), key).toBe(false);
    absentProviderGrades(child);
  }
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; modelLimit = 2;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  vi.stubEnv('THE_CARD_API_KEY', API_KEY); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = { title: '1980 Topps Rickey Henderson #482', category: 'sports_cards', itemType: 'single_card',
    grade: '7.00', certificationCompany: 'PSA', itemDetails: JSON.stringify({ ...DETAILS, isGraded: 'yes' }) };
  // Deliberately no provider Grade/IsGraded aliases, including nested metadata.
  // Serial-numbered/relic evidence is also absent; this exact scorer fixture is 86 + 10 = 96.
  const metadata = { ...DETAILS, gradingCompany: 'PSA', certificationCompany: 'PSA' };
  provider = { itemId: 'v1|176198004482|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/176198004482',
    price: { value: '175', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], image: { imageUrl: IMAGE },
    condition: 'Used', itemDetails: wire(metadata), itemSpecifics: wire(metadata) };
  providers = [provider];
  sale = { id: '176198004482', listing_id: '176198004482', listing_url: provider.itemWebUrl, title: TITLE,
    player: 'Rickey Henderson', year: 1980, manufacturer: 'Topps', card_number: '482', sport: 'Baseball',
    grader: 'PSA', platform: 'eBay', listing_type: 'auction', price: 175, price_usd: 175,
    price_confirmed: true, currency: 'USD', sold_at: '2026-11-30T00:00:00Z',
    sale_date: '2026-11-30T00:00:00Z', image_url: IMAGE };
  responses = [review()];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`
      && String(init.body) === 'grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope')
      return new Response(JSON.stringify({ access_token: TOKEN }));
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search'
        && url.searchParams.get('q')?.includes('Henderson') && url.searchParams.get('limit') === '40'
        && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}')
        return new Response(JSON.stringify({ total: providers.length,
          itemSummaries: wire(providers.slice(Number(url.searchParams.get('offset')), Number(url.searchParams.get('offset')) + 40)) }));
      const item = providers.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
      if (item) return new Response(JSON.stringify(wire(item)));
    }
    if (get && url.origin === 'https://thecardapi.com' && url.pathname === '/api/v1/market/sales'
      && headers.get('x-market-api-key') === API_KEY && url.searchParams.get('limit') === '20'
      && url.searchParams.get('sort') === 'date_desc')
      return new Response(JSON.stringify({ data: [wire(sale)] }));
    if (get && url.origin === 'https://www.thecardapi.com' && url.pathname === '/api/v1/catalog'
      && headers.get('x-api-key') === API_KEY && url.searchParams.get('limit') === '5')
      return new Response(JSON.stringify({ data: [] }));
    offline.denied.push(`Unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('No live HTTP allowed in dual-grade route tests');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), text = content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const images = content.filter((part: Row) => part.type === 'image_url');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const allowedImages = new Set([IMAGE, ...providers.map(item => item.image.imageUrl)]);
    if (index === undefined || !text.includes('Henderson') || images.length !== 2
      || images[0].image_url?.url !== TARGET_IMAGE || !allowedImages.has(images[1].image_url?.url)) {
      offline.denied.push('Unconfigured model request');
      throw new Error('Only controlled target/candidate fixture reviews are allowed');
    }
    const response = responses[Math.min(offline.model.mock.calls.length - 1, responses.length - 1)];
    if (response instanceof Error) throw response;
    return { choices: [{ message: { content: JSON.stringify({ reviews: response === null ? [] : [{ ...wire(response), candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(modelLimit);
    const perCandidate = new Map<string, number>();
    for (const [request] of offline.model.mock.calls) {
      const image = parts(request).filter((part: Row) => part.type === 'image_url')[1].image_url.url;
      perCandidate.set(image, (perCandidate.get(image) ?? 0) + 1);
    }
    for (const count of perCandidate.values()) expect(count).toBeLessThanOrEqual(2); // existing single independent retry
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(source: Source, targetImage: string | null = TARGET_IMAGE, structuredGradeControl = false) {
  const originalTarget = wire(target), originalProviders = wire(providers), originalSale = wire(sale);
  if (!structuredGradeControl) { absentProviderGrades(providers); absentProviderGrades(sale); }
  const input = { ...target, ...(targetImage ? { imageUrl: targetImage } : {}),
    includeVisualReview: true, visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION };
  const packet = wire(source === 'active' ? await caller().getEbayData(input as any) : await caller().getTheCardApiData(input as any)) as Row;
  expect(packet.error ?? null).toBeNull();
  const runId = `dual-grade-real-${source}`;
  const intake = buildItemAuditSubmission([{ id: source === 'active' ? 'ebay_active' : 'the_card_api',
    label: source === 'active' ? 'eBay Active' : 'The Card API', kind: source === 'active' ? 'market_current' : 'market_completed', packet }], runId);
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(source === 'active' ? providers.length : 1);
  const row = source === 'active' ? rows.find(entry => JSON.stringify([entry.itemId, entry.itemUrl, entry.itemWebUrl, entry.url]).includes(provider.itemId.split('|')[1]))! : rows[0];
  expect(row).toBeDefined(); expect(row.title).toBe(source === 'active' ? provider.title : sale.title);
  if (source === 'active') {
    expect(packet.sourcePopulation.retainedIngressCount).toBe(providers.length);
    expect(intake.submitted).toEqual([]);
  } else {
    expect(packet.raw.sales.data).toEqual([originalSale]); expect(intake.submitted).toHaveLength(1);
  }
  const auditTarget = { ...target, ...(targetImage ? { approvalTargetImageReference: targetImage } : {}) };
  const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const normalized = normalizeAnalysisMarketSales(wire(source === 'active' ? [row] : intake.submitted), NOW,
    { target: auditTarget as any, signingKey: KEY });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    ...(source === 'completed' ? { outcome: { side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted),
      analysisRunId: audit.analysisRunId, finalRows: profile.comparables } } : {}),
    children: createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: source === 'active' ? 'eBay Active' : 'The Card API',
      targetImageUrl: targetImage ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(rows.length);
  expect(providers).toEqual(originalProviders); expect(sale).toEqual(originalSale); expect(target).toEqual(originalTarget);
  return { packet, row, rows, intake, normalized, auditTarget, profile, html };
}
type Result = Awaited<ReturnType<typeof route>>;
function titleGradeEvidenceAndTable(result: Result) {
  expect(field(result.row, 'grade')).toMatchObject({ candidateValue: '7', titleDerivedValue: '7',
    candidateResolution: { state: 'resolved', source: 'title', originalValue: 'Unknown', value: '7' },
    titleDerivedStatus: 'match', status: 'match', scoreComponent: 'grade',
    rankingContribution: { awardedPoints: 10, potentialPoints: 10, structured: false, titleDerived: true } });
  // The provider independently supplies PSA company metadata (fixture lines115/122).
  // The existing state resolver therefore has a structured graded witness even
  // though physical Grade itself can only come from the separate title claim.
  expect(field(result.row, 'isGraded')).toMatchObject({ candidateValue: 'Yes', titleDerivedValue: 'Yes (inferred from title)', titleDerivedStatus: 'match',
    candidateResolution: { state: 'resolved', source: 'metadata', originalValue: 'Unknown', value: 'Yes' } });
  expect(result.row.metadataScoreAwards.filter((award: Row) => award.field === 'grade')).toEqual([
    { field: 'grade', source: 'title', awardedPoints: 10, evidence: [{ field: 'title', source: 'title', value: 'PSA 7' }] },
  ]);
  const table = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: {
    ...result.row, metadataFieldComparisons: [field(result.row, 'grade'), field(result.row, 'isGraded')] } }));
  const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1].replace(/<[^>]+>/g, ''));
  expect(cells).toHaveLength(16);
  expect(cells[3]).toBe('7Source: title'); expect(cells[4]).toMatch(/^7(?:Title evidence|$)/);
  expect(cells[6]).toBe('10'); expect(cells[7]).toBe('match');
  expect(cells[11]).toBe('YesSource: metadata'); expect(cells[12]).toContain('Yes (inferred from title)');
}
function titleGradeAward(result: Result) {
  titleGradeEvidenceAndTable(result);
  const metadata = buildVisualTargetMetadata(target as any);
  const candidate = result.row;
  const withoutPhysicalGrade = { ...candidate, title: TITLE.replace(TITLE_GRADE, 'PSA AUTO 10'),
    normalizedListingTitle: TITLE.replace(TITLE_GRADE, 'PSA AUTO 10'), marketplaceCandidate: undefined };
  expect(sportsCardSingleVisualScore(candidate, metadata).score).toBe(96);
  expect(sportsCardSingleVisualScore(withoutPhysicalGrade, metadata).score).toBe(86);
  expect(result.row.metadataMatchScore).toBe(96);
}
function reversedTitleGradeAward(result: Result, title: string, source: Source = 'completed') {
  // Reuse the ten-point, resolved-display provenance and real React table checks.
  titleGradeEvidenceAndTable(result);
  expect(result.row.title).toBe(title);
  const withoutPhysicalGrade = title.replace(/PSA 7(?:\(\d{6,12}\))?$/, 'PSA');
  expect(withoutPhysicalGrade).not.toBe(title);
  const metadata = buildVisualTargetMetadata(target as any);
  // The exact title has no RC/Rookie token. Only eBay's original structured
  // rookieCard field supplies those separate three points; Card API omits it.
  const expectedScore = source === 'active' ? 96 : 93;
  expect(sportsCardSingleVisualScore(result.row, metadata).score).toBe(expectedScore);
  expect(result.row.metadataMatchScore).toBe(expectedScore);
  expect(sportsCardSingleVisualScore({ ...result.row, title: withoutPhysicalGrade,
    normalizedListingTitle: withoutPhysicalGrade, marketplaceCandidate: undefined }, metadata).score).toBe(expectedScore - 10);
  // The opaque title identifier must not be promoted to certificate, signer or
  // authentication evidence. No certificate lookup is configured by this suite.
  for (const key of ['certificationNumber', 'certificateNumber', 'certNumber', 'authenticationNumber',
    'autographAuthenticationNumber', 'psaCertNumber']) expect(result.row[key]).toBeUndefined();
}
function compatibleSignedDestination(result: Result, source: Source) {
  expect(offline.model).toHaveBeenCalledTimes(1);
  expect(candidateVisualFinalDecision(result.row)).toBe('match');
  expect(result.row.visualEvidence?.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
  if (source === 'active') {
    expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 175, high: 175, average: 175 });
    expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.html).not.toContain('USED IN VALUATION'); expect(result.intake.submitted).toEqual([]);
  } else {
    expect(result.row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual' });
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    expect(result.normalized[0].title).toBe(result.row.title);
    expect(result.normalized[0].visualEvidence?.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
    const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.facts.title).toBe(result.row.title);
    expect(payload.facts.visualReviewFinalDecision).toBe('match');
    expect(payload.identityApproval.decidingEvidence.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
    expect(result.profile.primaryValue, JSON.stringify(result.profile.comparables[0]?.valuationUse)).toBe(175);
    expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(result.html).toContain('USED IN VALUATION');
  }
}
function held(result: Result) {
  expect(result.row.identityApproval).toBeUndefined();
  expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  expect(summarizeCurrentMarketPrices([result.row]).count).toBe(0);
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const row of result.profile.comparables)
    expect(['CURRENT_SALES_PRIMARY', 'CURRENT_MARKET_CONTEXT', 'HISTORIC_MARKET_CONTEXT']).not.toContain(row.valuationUse?.use.code);
  for (const row of result.normalized) expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
  if (result.rows.length === 1) { expect(result.html).not.toContain('MATCH CONFIRMED'); expect(result.html).not.toContain('USED IN VALUATION'); }
}

// These are controlled model responses, not claims of live pixel/model verification.
describe.each(SOURCES)('Sports Card physical/autograph dual grade through real %s route (offline)', source => {
  it('awards only the title physical PSA 7, preserves missing provider evidence with resolved display provenance, and admits an actual compatible signed Match', async () => {
    const result = await route(source); titleGradeAward(result);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(result.row.visualEvidence).toMatchObject({ slabVisible: true, gradingLabelVisible: true, graderVisible: true,
      numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
      autographAssessment: { target: SIGNED, candidate: SIGNED } });
    if (source === 'active') {
      expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
      expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
      expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 175, high: 175, average: 175 });
      expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
      expect(result.profile.primaryValue).toBeNull(); expect(result.html).not.toContain('USED IN VALUATION');
    } else {
      expect(result.row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual' });
      expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
      expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
      expect(result.normalized[0].visualEvidence?.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
      expect(result.profile.primaryValue, JSON.stringify(result.profile.comparables[0]?.valuationUse)).toBe(175);
      expect(result.profile.authoritativeSaleCount).toBe(1);
      expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
      expect(result.html).toContain('USED IN VALUATION');
    }
  });

  it.each(['no_match', 'inconclusive', 'no response'] as const)('cannot turn corrected grade points into admission after %s', async decision => {
    responses = [decision === 'no response' ? null : decision === 'no_match' ? review('no_match', PRINTED as any) : review('inconclusive')];
    const result = await route(source); titleGradeAward(result);
    expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(result.row)).toBe(decision === 'no_match' ? 'no_match' : 'inconclusive');
    if (decision === 'no_match') {
      expect(result.row.visualExecution.hardExclusion).toBe(true);
      expect(result.html).toContain('NOT USED — HARD EXCLUSION');
    }
    held(result);
  });

  it('retains the current hold without dispatch when a target image is absent', async () => {
    const result = await route(source, null); titleGradeAward(result);
    expect(offline.model).not.toHaveBeenCalled(); held(result);
  });

  it.each(['raw', 'grade 8', 'autograph only'] as const)('does not let AUTO 10 clear independent %s grading evidence', async control => {
    const suffix = control === 'raw' ? 'Raw Ungraded PSA/DNA AUTO 10' : control === 'grade 8' ? 'PSA 8 AUTO 10' : 'PSA/DNA AUTO 10';
    provider.title = sale.title = TITLE.replace(TITLE_GRADE, suffix);
    // No synthetic Match is supplied to conceal a raw/grade conflict or missing physical grade.
    responses = [review('inconclusive')];
    const result = await route(source);
    expect(field(result.row, 'grade').rankingContribution.awardedPoints).toBe(0);
    expect(field(result.row, 'grade').titleDerivedValue).not.toBe('10');
    expect(candidateVisualFinalDecision(result.row)).not.toBe('match'); held(result);
  });
});

describe.each(SOURCES)('Sports Card reversed dual grade and opaque terminal identifier through real %s route (offline)', source => {
  it.each(REVERSED_TITLES)('awards exactly the existing physical-grade points and admits controlled signed Match: $name', async ({ title }) => {
    provider.title = sale.title = title;
    const result = await route(source); reversedTitleGradeAward(result, title, source);
    compatibleSignedDestination(result, source);
  });

  it.each(REVERSED_TITLES)('retains actual printed-only No Match and hard exclusion despite ten grade points: $name', async ({ title }) => {
    provider.title = sale.title = title; responses = [review('no_match', PRINTED as any)];
    const result = await route(source); reversedTitleGradeAward(result, title, source);
    expect(offline.model).toHaveBeenCalledTimes(2); // existing bounded independent review
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    expect(result.row.visualExecution.hardExclusion).toBe(true);
    expect(result.row.visualEvidence?.autographAssessment).toEqual({ target: SIGNED, candidate: PRINTED });
    expect(result.html).toContain('NOT USED — HARD EXCLUSION'); held(result);
  });

  it.each(['inconclusive', 'no response'] as const)('does not make the exact identifier into deciding authority after %s', async decision => {
    provider.title = sale.title = REVERSED_TITLE;
    responses = [decision === 'no response' ? null : review('inconclusive')];
    const result = await route(source); reversedTitleGradeAward(result, REVERSED_TITLE, source);
    expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); held(result);
  });

  it('does not make the exact identifier an image substitute', async () => {
    provider.title = sale.title = REVERSED_TITLE;
    const result = await route(source, null); reversedTitleGradeAward(result, REVERSED_TITLE, source);
    expect(offline.model).not.toHaveBeenCalled(); held(result);
  });

  it.each([
    { name: 'known qualifier still differs from unqualified target', grade: 'PSA 7(OC)(115013135)', candidateGrade: '7 OC' },
    { name: 'unknown qualifier', grade: 'PSA 7(UNKNOWN)' },
    { name: 'unrecognized qualifier', grade: 'PSA 7(XYZ)' },
    { name: 'short numeric parenthetical', grade: 'PSA 7(11501)' },
    { name: 'overlong numeric parenthetical', grade: 'PSA 7(1150131350000)' },
    { name: 'incomplete numeric parenthetical', grade: 'PSA 7(115013135' },
    { name: 'nonterminal numeric parenthetical', grade: 'PSA 7(115013135) Card' },
    { name: 'mixed alphanumeric parenthetical', grade: 'PSA 7(11501313A)' },
    { name: 'following unknown qualifier', grade: 'PSA 7(115013135)(UNKNOWN)' },
    { name: 'independent unknown physical grade', grade: 'PSA 7(115013135) PSA unknown' },
    { name: 'independent differing physical grade', grade: 'PSA 7(115013135) PSA 8' },
    { name: 'actual physical grade eight', grade: 'PSA 8(115013135)', candidateGrade: '8' },
    { name: 'physical grade plus remains meaningful', grade: 'PSA 7+(115013135)', candidateGrade: '7+' },
  ])('keeps independent uncertainty or conflict held: $name', async ({ grade, candidateGrade }) => {
    provider.title = sale.title = REVERSED_TITLE.replace('PSA 7(115013135)', grade);
    // Supply no synthetic Match to mask qualifier uncertainty or grade conflict.
    responses = [review('inconclusive')];
    const result = await route(source);
    expect(field(result.row, 'grade').candidateValue).toBe(candidateGrade ?? 'Unknown');
    expect(field(result.row, 'grade').candidateResolution).toMatchObject({ originalValue: 'Unknown',
      ...(candidateGrade ? { state: 'resolved', source: 'title', value: candidateGrade } : {}) });
    expect(field(result.row, 'grade').rankingContribution.awardedPoints).toBe(0);
    expect(field(result.row, 'grade').titleDerivedValue).not.toBe('10');
    expect(result.row.metadataScoreAwards.filter((award: Row) => award.field === 'grade')).toEqual([]);
    expect(candidateVisualFinalDecision(result.row)).not.toBe('match'); held(result);
  });
});

describe('reversed dual-grade identifier recency and signed source preservation', () => {
  it('keeps the exact signed historic sale in Historic Market Context, never recent valuation', async () => {
    provider.title = sale.title = REVERSED_TITLE; sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    const result = await route('completed'); reversedTitleGradeAward(result, REVERSED_TITLE);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.facts).toMatchObject({ title: REVERSED_TITLE, visualReviewFinalDecision: 'match', date: '2024-11-30T00:00:00.000Z' });
    expect(payload.identityApproval.decidingEvidence.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT'); expect(result.html).not.toContain('USED IN VALUATION');
  });

  it('retains hard exclusion for the exact historic printed-only No Match despite ten grade points', async () => {
    provider.title = sale.title = REVERSED_TITLE; sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    responses = [review('no_match', PRINTED as any)];
    const result = await route('completed'); reversedTitleGradeAward(result, REVERSED_TITLE);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    expect(result.row.visualExecution.hardExclusion).toBe(true);
    expect(result.html).toContain('NOT USED — HARD EXCLUSION'); held(result);
  });
});

describe('dual-grade bounds and signed authority', () => {
  it('retains the eleven-row population but does not approve the exact title beyond the existing ten-candidate cap', async () => {
    providers = [...Array.from({ length: 10 }, (_, index) => ({ ...wire(provider), itemId: `v1|176198005${String(index).padStart(3, '0')}|0`,
      itemWebUrl: `https://www.ebay.com/itm/176198005${String(index).padStart(3, '0')}`,
      image: { imageUrl: `https://example.test/dual-grade/other-${index}.jpg` } })), provider];
    modelLimit = 10;
    const result = await route('active'); titleGradeAward(result);
    expect(offline.model).toHaveBeenCalledTimes(10);
    expect(result.row.metadataMatchRank).toBe(11);
    expect(result.row.visualReviewStatus).toBe('not_reviewed');
    expect(result.row.visualReviewRationale).toContain('cap'); held(result);
  });

  it('rejects a signed-payload grade edit without reusing the real completed-sale approval', async () => {
    const result = await route('completed');
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    const changed = wire(result.row);
    const [encoded, signature] = changed.provenanceToken.split('.');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    payload.facts.title = TITLE.replace(TITLE_GRADE, 'PSA 8 AUTO 10');
    changed.provenanceToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    const verification = verifyCanonicalObservation(changed, { now: NOW, signingKey: KEY });
    expect(verification.verified).toBe(false);
    expect(verification.reasons).toContain('server provenance signature is invalid');
    const normalized = normalizeAnalysisMarketSales([changed], NOW, { target: result.auditTarget as any, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], result.auditTarget as any)).toBeNull();
    const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const audit = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});

function authenticationReview(decision: Decision = 'match', candidate: Row = AUTHENTIC_SIGNED): Row {
  const response = review(decision, candidate as any);
  response.rationale = decision === 'match'
    ? 'Controlled fixture confirms the same 1980 Topps Rickey Henderson #482, PSA physical card grade 7 and added hand autograph with qualitative AUTO AUTHENTIC authentication. No numeric autograph grade is supplied.'
    : decision === 'no_match'
      ? 'Controlled target has an added hand autograph and AUTO AUTHENTIC label; candidate has only the printed facsimile and ordinary PSA 7 label. This is a material signature difference.'
      : 'Controlled review cannot establish compatible identity or autograph authentication; retain Inconclusive.';
  response.visualEvidence.autographAssessment = { target: wire(AUTHENTIC_SIGNED), candidate: wire(candidate) };
  if (decision === 'no_match') response.visualDifferences[0].targetObservation = AUTHENTIC_SIGNED.observation;
  return response;
}
function authenticationFixture(title = AUTHENTIC_TITLE) {
  provider.title = sale.title = title;
  provider.itemId = 'v1|236516742682|0';
  provider.itemWebUrl = 'https://www.ebay.com/itm/236516742682';
  provider.price = { value: '800', currency: 'USD' };
  sale.id = sale.listing_id = '236516742682';
  sale.listing_url = provider.itemWebUrl;
  sale.price = sale.price_usd = 800;
  responses = [authenticationReview()];
}
function authenticationGradeAward(result: Result, title = AUTHENTIC_TITLE) {
  titleGradeEvidenceAndTable(result);
  expect(target.grade).toBe('7.00'); expect(result.row.title).toBe(title);
  const metadata = buildVisualTargetMetadata(target as any);
  const withoutPhysicalGrade = title.replace('PSA 7', 'PSA');
  expect(withoutPhysicalGrade).not.toBe(title);
  const score = sportsCardSingleVisualScore(result.row, metadata);
  expect(result.row.metadataMatchScore).toBe(score.score);
  if (title === AUTHENTIC_TITLE) expect(score.score).toBe(96);
  expect(score.awards?.filter(award => award.field === 'grade')).toEqual([
    { field: 'grade', source: 'title', awardedPoints: 10, evidence: [{ field: 'title', source: 'title', value: 'PSA 7' }] },
  ]);
  // Removing the physical grade must remove its own ten-point award. Nearby
  // wording may independently affect autograph/company evidence, not this rule.
  expect(sportsCardSingleVisualScore({ ...result.row, title: withoutPhysicalGrade,
    normalizedListingTitle: withoutPhysicalGrade, marketplaceCandidate: undefined }, metadata)
    .awards?.filter(award => award.field === 'grade')).toEqual([]);
  // Parsing the title supplies only the physical grade witness, never a new
  // numeric autograph grade, certificate, signer or verified-authentication fact.
  for (const key of ['autographGrade', 'autoGrade', 'signatureGrade', 'autographAuthentication',
    'authenticationNumber', 'autographAuthenticationNumber', 'certificationNumber', 'certificateNumber',
    'certNumber', 'psaCertNumber', 'signer', 'authenticated', 'authenticationVerified'])
    expect(result.row[key], key).toBeUndefined();
}
function authenticationDestination(result: Result, source: Source, historic = false) {
  expect(offline.model).toHaveBeenCalledTimes(1);
  expect(candidateVisualFinalDecision(result.row)).toBe('match');
  expect(result.row.visualEvidence?.autographAssessment).toEqual({ target: AUTHENTIC_SIGNED, candidate: AUTHENTIC_SIGNED });
  expect(JSON.stringify(result.row.visualEvidence)).not.toContain('AUTO 10');
  if (source === 'active') {
    expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 800, high: 800, average: 800 });
    expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.intake.submitted).toEqual([]); expect(result.html).not.toContain('USED IN VALUATION');
  } else {
    expect(result.row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual' });
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    expect(result.normalized[0].title).toBe(result.row.title);
    expect(result.normalized[0].visualEvidence?.autographAssessment).toEqual({ target: AUTHENTIC_SIGNED, candidate: AUTHENTIC_SIGNED });
    const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.facts).toMatchObject({ title: result.row.title, price: 800, currency: 'USD',
      sourceRecordId: '236516742682', canonicalUrl: 'ebay.com/itm/236516742682',
      date: historic ? '2024-11-30T00:00:00.000Z' : '2026-11-30T00:00:00.000Z', visualReviewFinalDecision: 'match' });
    expect(payload.identityApproval.decidingEvidence.autographAssessment).toEqual({ target: AUTHENTIC_SIGNED, candidate: AUTHENTIC_SIGNED });
    for (const key of ['autographGrade', 'autoGrade', 'signatureGrade', 'authenticated', 'authenticationVerified',
      'authenticationNumber', 'autographAuthenticationNumber']) expect(payload.facts[key], key).toBeUndefined();
    expect(result.profile.primaryValue).toBe(historic ? null : 800);
    expect(result.profile.authoritativeSaleCount).toBe(historic ? 0 : 1);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe(historic ? 'HISTORIC_MARKET_CONTEXT' : 'CURRENT_SALES_PRIMARY');
    if (historic) {
      expect(result.html).toContain('HISTORIC MARKET CONTEXT'); expect(result.html).not.toContain('USED IN VALUATION');
    } else expect(result.html).toContain('USED IN VALUATION');
  }
}

// Exact source identity/price are reported facts; the images and model replies
// remain controlled offline fixtures, not live eBay, certificate or pixel proof.
describe.each(SOURCES)('Sports Card separate autograph authentication through real %s route (offline)', source => {
  it.each(AUTHENTICATION_TITLES)('awards physical PSA 7 only and admits controlled compatible signed Match: $name', async ({ title }) => {
    authenticationFixture(title);
    const result = await route(source); authenticationGradeAward(result, title);
    authenticationDestination(result, source);
  });

  it.each(['no_match', 'inconclusive', 'no response'] as const)('retains the exact USD 800 listing hold after %s despite physical-grade points', async decision => {
    authenticationFixture();
    responses = [decision === 'no response' ? null : authenticationReview(decision, decision === 'no_match' ? PRINTED : AUTHENTIC_SIGNED)];
    const result = await route(source); authenticationGradeAward(result);
    expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(result.row)).toBe(decision === 'no_match' ? 'no_match' : 'inconclusive');
    if (decision === 'no_match') {
      expect(result.row.visualExecution.hardExclusion).toBe(true);
      expect(result.row.visualEvidence?.autographAssessment).toEqual({ target: AUTHENTIC_SIGNED, candidate: PRINTED });
      expect(result.html).toContain('NOT USED — HARD EXCLUSION');
    }
    held(result);
  });

  it('does not treat exact Auto Authentic wording as a substitute for the missing target image', async () => {
    authenticationFixture();
    const result = await route(source, null); authenticationGradeAward(result);
    expect(offline.model).not.toHaveBeenCalled(); held(result);
  });

  it.each([
    { grade: 'PSA 7 Auto', targetGrade: '7.00' },
    { grade: 'PSA 10 Auto', targetGrade: '10.00' },
    { grade: 'PSA/DNA 7 Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA Autograph 7 Auto Authentic', targetGrade: '7.00' },
    { grade: 'Auto Grade PSA 7 Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA Auto Grade: 7 Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA Auto Grade= 7 Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA Auto Grade- 7 Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA Auto Authentic', targetGrade: '7.00' },
    { grade: 'Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA 7 Auto AuthenticXYZ', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic) (unknown)', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic) qualifier unknown', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic) )', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic). qualifier unknown', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic). (unknown)', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic); / qualifier unknown', targetGrade: '7.00' },
    { grade: 'PSA 7 (Auto Authentic) qualifier N/A', targetGrade: '7.00' },
    { grade: 'PSA 7 Auto Authentic N/A', targetGrade: '7.00' },
    { grade: 'PSA 7 Auto Authentic OC', targetGrade: '7.00' },
    { grade: 'PSA 7 Auto Authentic / PSA 8', targetGrade: '7.00' },
    { grade: 'PSA 8 Auto Authentic', targetGrade: '7.00' },
    { grade: 'PSA 7 (UNKNOWN) Auto Authentic', targetGrade: '7.00' },
  ])('does not award physical grade or bypass the hold for $grade', async ({ grade, targetGrade }) => {
    authenticationFixture(AUTHENTIC_TITLE.replace('PSA 7 Auto Authentic', grade)); target.grade = targetGrade;
    responses = [authenticationReview('inconclusive')];
    const result = await route(source);
    const candidateGrade = grade === 'PSA 8 Auto Authentic' ? '8' : 'Unknown';
    expect(field(result.row, 'grade').candidateValue).toBe(candidateGrade);
    expect(field(result.row, 'grade').candidateResolution).toMatchObject({ originalValue: 'Unknown',
      ...(candidateGrade !== 'Unknown' ? { state: 'resolved', source: 'title', value: candidateGrade } : {}) });
    expect(field(result.row, 'grade').rankingContribution.awardedPoints).toBe(0);
    expect(result.row.metadataScoreAwards.filter((award: Row) => award.field === 'grade')).toEqual([]);
    expect(candidateVisualFinalDecision(result.row)).not.toBe('match'); held(result);
  });

  it.each(['structured grade eight', 'opposing structured aliases'] as const)('does not erase %s with exact title-derived PSA 7', async control => {
    authenticationFixture();
    if (control === 'structured grade eight') {
      provider.itemDetails.grade = provider.itemSpecifics.grade = '8'; sale.grade = '8';
    } else {
      provider.itemDetails.grade = '7'; provider.itemSpecifics.numericGrade = '8';
      sale.grade = '7'; sale.itemDetails = { numericGrade: '8' };
    }
    responses = [authenticationReview('inconclusive')];
    const result = await route(source, TARGET_IMAGE, true);
    expect(field(result.row, 'grade').rankingContribution.awardedPoints).toBe(0);
    expect(result.row.metadataScoreAwards.filter((award: Row) => award.field === 'grade')).toEqual([]);
    expect(candidateVisualFinalDecision(result.row)).not.toBe('match'); held(result);
  });

  it('preserves original qualitative authentication claims without converting them to numeric grades or verified facts', async () => {
    authenticationFixture();
    Object.assign(provider.itemDetails, wire(AUTHENTICATION_CLAIMS));
    Object.assign(provider.itemSpecifics, wire(AUTHENTICATION_CLAIMS));
    Object.assign(sale, wire(AUTHENTICATION_CLAIMS));
    responses = [authenticationReview('inconclusive')];
    const result = await route(source);
    titleGradeEvidenceAndTable(result);
    const originalClaims = source === 'active' ? provider.itemDetails : result.packet.raw.sales.data[0];
    expect(originalClaims).toMatchObject(AUTHENTICATION_CLAIMS);
    expect(JSON.stringify(result.row)).toContain('fixture-unverified-authentication');
    const collect = (value: unknown, fieldKey: string): unknown[] => {
      if (!value || typeof value !== 'object') return [];
      return Object.entries(value).flatMap(([key, child]) => [
        ...(key === fieldKey ? [child] : []), ...collect(child, fieldKey),
      ]);
    };
    for (const [key, original] of Object.entries(AUTHENTICATION_CLAIMS)) {
      const transported = collect(result.row, key);
      expect(transported.length, key).toBeGreaterThan(0);
      for (const claim of transported) expect(claim, key).toEqual(original);
      // Canonical normalization may omit raw source metadata, but must not
      // convert an unknown authentication claim into a verified assertion.
      for (const claim of collect(result.normalized, key)) expect(claim, key).toEqual(original);
    }
    expect(JSON.stringify(result.row)).not.toContain('AUTO 10');
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); held(result);
  });
});

describe('exact autograph-authentication recency and signed authority', () => {
  it('admits a controlled exact historic signed Match only as Historic Market Context', async () => {
    authenticationFixture(); sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    const result = await route('completed'); authenticationGradeAward(result);
    authenticationDestination(result, 'completed', true);
  });

  it('retains exact historic printed-only No Match as a hard exclusion', async () => {
    authenticationFixture(); sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    responses = [authenticationReview('no_match', PRINTED)];
    const result = await route('completed'); authenticationGradeAward(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    expect(result.row.visualExecution.hardExclusion).toBe(true);
    expect(result.html).toContain('NOT USED — HARD EXCLUSION'); held(result);
  });

  it('rejects a changed signed authentication title without manufacturing approval for a numeric autograph grade', async () => {
    authenticationFixture();
    const result = await route('completed'); authenticationGradeAward(result);
    authenticationDestination(result, 'completed');
    const changed = wire(result.row), [encoded, signature] = changed.provenanceToken.split('.');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    payload.facts.title = AUTHENTIC_TITLE.replace('Auto Authentic', 'Auto 10');
    changed.provenanceToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    const verification = verifyCanonicalObservation(changed, { now: NOW, signingKey: KEY });
    expect(verification.verified).toBe(false);
    expect(verification.reasons).toContain('server provenance signature is invalid');
    const normalized = normalizeAnalysisMarketSales([changed], NOW, { target: result.auditTarget as any, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], result.auditTarget as any)).toBeNull();
    const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const audit = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});
