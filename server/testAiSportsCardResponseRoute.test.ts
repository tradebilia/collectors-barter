import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Real router, normalization, visual policy, DTO, audit intake and SSR card.
// Only acquisition, model and database boundaries are mocked.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Offline sports-card route forbids DB'); }),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'sports-card-response-route-synthetic-signing-key',
  appId: 'offline-sports-card-response-route',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { loadRegressionFixtures, type RegressionFixture } from './testAiRegressionFixtures';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
const fixtures = loadRegressionFixtures();
function fixture(id: string): RegressionFixture {
  const value = fixtures.find(row => row.id === id);
  if (!value) throw new Error(`Required sports-card route fixture missing: ${id}`);
  return value;
}
const CENTERING = fixture('sports-cards-ebay-active-mcgwire-centering');
const PRESENTATION = fixture('sports-cards-ebay-active-mcgwire-label-presentation');
const REAL_LOT = fixture('sports-cards-ebay-active-mcgwire-real-lot');
const TARGET_IMAGE = 'https://example.test/sports-card-response-route/target.jpg';
const CENTERED_IMAGE = 'https://example.test/sports-card-response-route/centered.jpg';
const PRESENTATION_IMAGE = 'https://example.test/sports-card-response-route/presentation.jpg';
const CENTERED_TITLE = CENTERING.candidate.title;
const PRESENTATION_TITLE = PRESENTATION.candidate.title;
const DETAILS = structuredClone(CENTERING.target.itemDetails);
const LIVE_DETAILS = {
  autograph: 'no', cardNumber: '401', isGraded: 'yes', manufacturer: 'Topps',
  player: 'Mark McGwire', quantity: '1', relicMemorabilia: 'no', rookieCard: 'yes',
  serialNumbered: 'no', setName: 'Topps', shippingAvailable: 'yes',
  sport: 'Baseball', year: '1985', condition: 'mint',
};
const TARGET = {
  ...CENTERING.target, category: CENTERING.category, itemType: CENTERING.itemType,
  itemDetails: JSON.stringify(DETAILS),
};
const POSITIVE_METADATA = {
  ...DETAILS, serialNumbered: undefined, grade: CENTERING.candidate.grade,
  certificationCompany: CENTERING.candidate.certificationCompany,
  gradingCompany: CENTERING.candidate.certificationCompany,
};
const PRESENTATION_DIFFERENCES = [
  ...structuredClone(PRESENTATION.candidate.visualReview!.visualDifferences),
  {
    field: 'image framing',
    targetObservation: 'The card is shown smaller within the slab, with more of the front visible around it.',
    candidateObservation: 'The card fills more of the image and is shown at a larger scale within the slab.',
    impact: 'Presentation difference only; no apparent identity difference.',
  },
];
const GRADED_MATCH_EVIDENCE = {
  slabVisible: true, gradingLabelVisible: true, graderVisible: true,
  numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
  identityMatches: true, artworkMatches: true, dateMatches: true,
  varietyMatches: true, mintMarkMatches: true, denominationMatches: true,
};
const TOKEN = 'sports-card-response-route-synthetic-token';
const CLIENT = 'sports-card-response-route-synthetic-client';
const SECRET = 'sports-card-response-route-synthetic-secret';
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
let rows: Row[];

function provider(patch: Row = {}): Row {
  return {
    itemId: 'v1|176198504001|0', title: CENTERED_TITLE,
    itemWebUrl: 'https://www.ebay.com/itm/176198504001',
    price: { value: '125', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
    image: { imageUrl: CENTERED_IMAGE }, condition: 'Used',
    itemSpecifics: { ...POSITIVE_METADATA }, itemDetails: { ...POSITIVE_METADATA },
    ...patch,
  };
}
function presentationProvider(patch: Row = {}): Row {
  return provider({
    itemId: 'v1|176198504002|0', title: PRESENTATION_TITLE,
    itemWebUrl: 'https://www.ebay.com/itm/176198504002',
    price: { value: '175', currency: 'USD' }, image: { imageUrl: PRESENTATION_IMAGE },
    ...patch,
  });
}
function fixtureProvider(reference: RegressionFixture): Row {
  const metadata = {
    ...structuredClone(reference.candidate.itemDetails), grade: reference.candidate.grade,
    certificationCompany: reference.candidate.certificationCompany,
    gradingCompany: reference.candidate.certificationCompany,
  };
  return provider({ title: reference.candidate.title, itemDetails: metadata, itemSpecifics: metadata,
    // Synthetic controls belong to the mocked provider boundary, not a forged receipt.
    __syntheticReview: reference.candidate.visualReview });
}
async function run(input: Row[], target = TARGET) {
  rows = input;
  const original = structuredClone(rows);
  const result = await caller().getEbayData({
    ...target, imageUrl: TARGET_IMAGE, includeVisualReview: true, statedTradeValue: 150,
    grade: target.grade == null ? undefined : String(target.grade),
    certificationCompany: target.certificationCompany ?? undefined,
  }) as Row;
  expect(result.error).toBeNull();
  expect(rows).toEqual(original);
  const intake = buildItemAuditSubmission([
    { id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet: result },
  ]);
  // Asking prices never become submitted completed-sale valuation evidence.
  expect(intake.submitted).toEqual([]);
  expect(intake.sources[0].rows).toHaveLength(input.length);
  return { result, intake, displayRows: intake.sources[0].rows };
}
function renderCards(displayRows: Row[]): string {
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, {
    side: 'item_a', children: createElement(TestAiCandidateMasterList, {
      listings: displayRows, sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE,
    }),
  }));
}
function expectActiveMatch(row: Row, title: string, price: number) {
  expect(row.title).toBe(title);
  expect(candidateFinalDecision(row), JSON.stringify({
    title: row.title, decision: candidateFinalDecision(row),
    status: row.visualReviewStatus, execution: row.visualExecution,
    reasons: row.preVisionExclusionReasons ?? row.evidenceReasons,
  })).toMatchObject({ code: 'ACTIVE_MARKET_CONTEXT_MATCH' });
  expect(row.visualReviewStatus).toBe('match');
  expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: price, high: price, average: price });
  const html = renderCards([row]);
  expect(html).toContain(title);
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(html).toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"');
  expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(html).not.toContain('USED IN VALUATION');
}

function expectUnknownSerial(row: Row) {
  expect(row.serialNumbered, 'Unknown serial status must not be fabricated as no').toBeUndefined();
  expect(row.itemDetails?.serialNumbered).toBeUndefined();
  expect(row.itemSpecifics?.serialNumbered).toBeUndefined();
  expect(row.metadataMatchReasons ?? []).not.toContain('serialNumberedStatus');
  expect((row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'serialNumberedStatus'))
    .toEqual([]);
  const comparison = (row.metadataFieldComparisons ?? []).find((field: Row) => field.fieldKey === 'serialNumbered');
  expect(comparison, 'Unknown serial status must remain unknown with zero awarded points').toMatchObject({
    status: 'unknown', candidateValue: 'Unknown', rankingContribution: { awardedPoints: 0, matched: false },
  });
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; rows = [];
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers);
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token'
      && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`
      && String(init.body) === 'grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope') {
      return { ok: true, status: 200, json: async () => ({ access_token: TOKEN }) };
    }
    if (url.origin === 'https://api.ebay.com'
      && headers.get('Authorization') === `Bearer ${TOKEN}`
      && headers.get('X-EBAY-C-MARKETPLACE-ID') === 'EBAY_US') {
      if (url.pathname === '/buy/browse/v1/item_summary/search'
        && url.searchParams.get('q')?.includes('McGwire')
        && url.searchParams.get('limit') === '40'
        && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}') {
        return { ok: true, status: 200, json: async () => ({
          itemSummaries: url.searchParams.get('offset') === '0' ? structuredClone(rows) : [],
        }) };
      }
      const detail = rows.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
      if (detail) return { ok: true, status: 200, json: async () => structuredClone(detail) };
    }
    offline.denied.push(`unconfigured HTTP: ${url.origin}${url.pathname}`);
    throw new Error('Only exact synthetic eBay HTTP allowed; no external network');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content)
      ? content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const images = Array.isArray(content) ? content.filter((part: Row) => part.type === 'image_url') : [];
    const independentGradeRetry = text.includes('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION:');
    const candidate = rows.find(row => text.includes(`title=${row.title}`))
      ?? (independentGradeRetry ? rows.find(row => images.some((part: Row) => part.image_url?.url === row.image.imageUrl)) : undefined);
    const allowedImages = new Set([TARGET_IMAGE, ...rows.map(row => row.image.imageUrl)]);
    if (index === undefined || (!text.includes('strict visual identity reviewer') && !independentGradeRetry)
      || !text.includes(TARGET.title) || !candidate || images.length < 2
      || images.some((part: Row) => !allowedImages.has(part.image_url?.url))) {
      offline.denied.push('unconfigured model request');
      throw new Error('Only exact synthetic sports-card visual review allowed; no external model');
    }
    const review = candidate.__syntheticReview ?? {};
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: Number(index), verdict: 'match', confidence: 'high',
      finalDecision: review.verdict === 'mismatch' || review.visualEvidence?.identityMatches === false
        || review.visualEvidence?.gradeMatches === false || review.visualEvidence?.rawOrLooseVisible === true ? 'no_match'
        : review.verdict === 'unreadable' || review.verdict === 'rough_match' ? 'inconclusive' : 'match',
      rationale: 'Synthetic pixels confirm the same 1985 Topps Mark McGwire #401 card, artwork, PSA grader and grade 10. Label description and framing are presentation only.',
      visualDifferences: candidate.title === PRESENTATION_TITLE ? structuredClone(PRESENTATION_DIFFERENCES) : [],
      visualEvidence: { ...GRADED_MATCH_EVIDENCE }, ...review,
    }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.fetch).toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

const QUANTITY_ALIASES = ['quantity', 'lotQuantity', 'itemCount', 'numberOfItems'] as const;
const QUANTITY_CASES = QUANTITY_ALIASES.flatMap(alias => [
  { scope: 'root', alias }, { scope: 'nested', alias },
]);
const SERIAL_CASES = [
  { name: 'separate serial fraction 12/50', patch: { title: `${CENTERED_TITLE} 12/50` } },
  { name: 'explicit serial-numbered title', patch: { title: `${CENTERED_TITLE} Serial Numbered` } },
  ...['serialNumbered', 'serialNumber', 'printRun'].flatMap(field => {
    const value = field === 'serialNumbered' ? 'Yes' : field === 'serialNumber' ? '12/50' : '50';
    return [
      { name: `root ${field}`, patch: { [field]: value } },
      { name: `nested ${field}`, patch: { itemDetails: { ...POSITIVE_METADATA, [field]: value } } },
    ];
  }),
];

describe('actual sports-card eBay Active response to audit and SSR final card (offline)', () => {
  it.each([CENTERING, PRESENTATION, REAL_LOT])('runs the exact JSON route reference $id', async reference => {
    const target = { ...reference.target, category: reference.category, itemType: reference.itemType,
      itemDetails: JSON.stringify(reference.target.itemDetails) };
    const { displayRows } = await run([fixtureProvider(reference)], target);
    const row = displayRows[0];
    const normalizedDetails = Object.fromEntries(Object.entries(reference.target.itemDetails)
      .map(([key, value]) => [key, typeof value === 'string' ? value.toLowerCase() : value]));
    expect(normalizedDetails).toMatchObject(Object.fromEntries(Object.entries(LIVE_DETAILS)
      .map(([key, value]) => [key, value.toLowerCase()])));
    expect(reference.target).toMatchObject({ grade: '10.00', certificationCompany: 'PSA' });
    expect(reference.candidate.itemDetails.serialNumbered).toBeUndefined();
    expect(row.title).toBe(reference.candidate.title);
    const decision = candidateFinalDecision(row);
    // The immutable historical centering capture also carries independent original
    // transaction-count aliases of two. Current policy preserves those facts;
    // the separate title-only control below proves centering itself is harmless.
    const opposingOriginalCount = ['quantity', 'lotQuantity', 'itemCount', 'numberOfItems']
      .some(field => Number(reference.candidate.itemDetails[field]) > 1);
    const hardHeld = reference.kind === 'known_bad' || opposingOriginalCount;
    // The broad fixture harness supplies final-use code FINAL_HARD_EXCLUDED;
    // the actual pre-audit route card uses its producer-coded HARD_EXCLUDED.
    const expectedCode = hardHeld ? 'HARD_EXCLUDED' : reference.expected.ui.code;
    const expectedLabel = hardHeld ? 'NOT USED — HARD EXCLUSION' : reference.expected.ui.label;
    expect(decision).toMatchObject({ code: expectedCode, label: expectedLabel });
    for (const reason of opposingOriginalCount ? [] : reference.expected.ui.reasonIncludes)
      expect(decision.reason.toLowerCase()).toContain(reason);
    const html = renderCards(displayRows);
    expect(html).toContain(expectedLabel);
    expect(html).toContain(`data-final-decision-code="${expectedCode}"`);
    if (!hardHeld) {
      expectActiveMatch(row, reference.candidate.title, 125);
      expectUnknownSerial(row);
      expect(offline.model).toHaveBeenCalled();
      if (reference.candidate.visualReview)
        expect(row.visualDifferences ?? []).toEqual(reference.candidate.visualReview.visualDifferences);
    } else {
      expect(summarizeCurrentMarketPrices(displayRows).count).toBe(0);
      expect(offline.model).not.toHaveBeenCalled();
    }
  });

  it('confirms the exact +50/50+ live title as one PSA 10 card', async () => {
    const { displayRows } = await run([provider()]);
    expectActiveMatch(displayRows[0], CENTERED_TITLE, 125);
    expectUnknownSerial(displayRows[0]);
    expect(offline.model).toHaveBeenCalled();
  });
  it.each(QUANTITY_CASES)('hard-holds original $scope $alias > 1 despite +50/50+ centering', async ({ scope, alias }) => {
    const patch = scope === 'root' ? { [alias]: 2 }
      : { itemDetails: { ...POSITIVE_METADATA, [alias]: 2 } };
    const { result, displayRows } = await run([provider(patch)]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(candidateFinalDecision(displayRows[0])).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(displayRows[0].visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: true });
    expect(summarizeCurrentMarketPrices(displayRows).count).toBe(0);
    const responseRow = [...result.visualFilter.listings, ...result.visualFilter.contextListings]
      .find((row: Row) => row.title === CENTERED_TITLE);
    // Preserve original count evidence through the compact response DTO.
    expect(scope === 'root' ? responseRow[alias] : responseRow.itemDetails[alias]).toBe(2);
  });
  it('keeps minor PSA label text, specimen cert-number and image framing differences matched', async () => {
    const { displayRows } = await run([presentationProvider()]);
    expectActiveMatch(displayRows[0], PRESENTATION_TITLE, 175);
    expectUnknownSerial(displayRows[0]);
    expect(displayRows[0].visualDifferences).toEqual(PRESENTATION_DIFFERENCES);
    expect(offline.model).toHaveBeenCalled();
  });
  it('summarizes only the single-card live match while preserving the opposing-count hold', async () => {
    const { displayRows } = await run([
      provider({ quantity: 2, lotQuantity: 2, itemCount: 2, numberOfItems: 2,
        itemDetails: { ...POSITIVE_METADATA, quantity: 2, lotQuantity: 2, itemCount: 2, numberOfItems: 2 } }),
      presentationProvider(),
    ]);
    const held = displayRows.find((row: Row) => row.title === CENTERED_TITLE)!;
    expect(candidateFinalDecision(held)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expectActiveMatch(displayRows.find((row: Row) => row.title === PRESENTATION_TITLE)!, PRESENTATION_TITLE, 175);
    expect(summarizeCurrentMarketPrices(displayRows)).toEqual({ count: 1, low: 175, high: 175, average: 175 });
    expect(renderCards(displayRows).match(/data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"/g)).toHaveLength(1);
  });
  it.each(SERIAL_CASES)('hard-blocks genuine $name despite centering, without model dispatch', async ({ patch }) => {
    const { result, displayRows } = await run([provider(patch)]);
    const row = displayRows[0];
    const responseRow = [...result.visualFilter.listings, ...result.visualFilter.contextListings]
      .find((candidate: Row) => candidate.title === row.title);
    if (patch.itemDetails)
      expect(responseRow.itemDetails).toMatchObject(patch.itemDetails);
    else
      expect(responseRow).toMatchObject(patch);
    const diagnostic = JSON.stringify({ decision: candidateFinalDecision(row),
      execution: row.visualExecution, reasons: row.preVisionExclusionReasons ?? row.evidenceReasons });
    expect(offline.model, diagnostic).not.toHaveBeenCalled();
    expect(row.visualExecution, diagnostic).toMatchObject({ state: 'not_dispatched', hardExclusion: true });
    expect(candidateFinalDecision(row), diagnostic).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(candidateFinalDecision(row).reason.toLowerCase(), diagnostic).toContain('serial');
    expect(summarizeCurrentMarketPrices(displayRows).count).toBe(0);
    const html = renderCards(displayRows);
    expect(html).toContain('data-final-decision-code="HARD_EXCLUDED"');
    expect(html).toContain('NOT USED — HARD EXCLUSION');
    expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
  it('does not turn a model mismatch into a match merely because differences are nonmaterial', async () => {
    const { displayRows } = await run([presentationProvider({ __syntheticReview: {
      verdict: 'mismatch', confidence: 'high',
      rationale: 'Synthetic reviewer returned mismatch despite safe card identity and grading evidence; preserve the unresolved model verdict rather than inventing approval.',
      visualEvidence: { ...GRADED_MATCH_EVIDENCE }, visualDifferences: PRESENTATION_DIFFERENCES,
    } })]);
    expect(offline.model).toHaveBeenCalled();
    expect(displayRows[0].visualReviewStatus).not.toBe('match');
    expect(candidateFinalDecision(displayRows[0]).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices(displayRows).count).toBe(0);
  });
  it.each([
    { name: 'explicit identityMatches false', visualEvidence: { ...GRADED_MATCH_EVIDENCE, identityMatches: false },
      difference: { field: 'card identity', targetObservation: 'Mark McGwire #401', candidateObservation: 'Different player and card number', impact: 'Material card identity conflict.' } },
    { name: 'raw true and gradeMatches false', visualEvidence: { ...GRADED_MATCH_EVIDENCE,
      slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
      rawOrLooseVisible: true, gradeMatches: false },
      difference: { field: 'grading state', targetObservation: 'PSA slab grade 10', candidateObservation: 'Raw ungraded loose card', impact: 'Material graded versus raw conflict.' } },
  ])('keeps $name a hard exclusion after actual model dispatch', async ({ visualEvidence, difference }) => {
    const { displayRows } = await run([presentationProvider({ __syntheticReview: {
      verdict: 'match', confidence: 'high', rationale: difference.impact,
      visualEvidence, visualDifferences: [difference],
    } })]);
    expect(offline.model).toHaveBeenCalled();
    expect(candidateFinalDecision(displayRows[0])).toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    for (const [key, value] of Object.entries(visualEvidence))
      expect(displayRows[0].visualEvidence[key], `Preserved deciding Boolean ${key}`).toBe(value);
    expect(summarizeCurrentMarketPrices(displayRows).count).toBe(0);
    expect(renderCards(displayRows)).toContain('NOT USED — HARD EXCLUSION');
  });
  it.each([
    { name: 'real Lot of 2 with +50/50+', patch: { title: REAL_LOT.candidate.title, quantity: 2 } },
    { name: 'independent three-card-number list with +50/50+', patch: { title: `${CENTERED_TITLE} #401 + #402 + #403` } },
    { name: 'structured bundle with +50/50+', patch: { saleForm: 'bundle', itemDetails: { ...POSITIVE_METADATA, saleForm: 'bundle' } } },
    { name: 'wrong PSA grade', patch: { title: '1985 Topps Mark McGwire Rookie #401 PSA 9 GEM MINT',
      itemSpecifics: { ...POSITIVE_METADATA, grade: '9' }, itemDetails: { ...POSITIVE_METADATA, grade: '9' } } },
    { name: 'wrong SGC grader', patch: { title: '1985 Topps Mark McGwire Rookie #401 SGC 10 GEM MINT',
      itemSpecifics: { ...POSITIVE_METADATA, certificationCompany: 'SGC', gradingCompany: 'SGC' },
      itemDetails: { ...POSITIVE_METADATA, certificationCompany: 'SGC', gradingCompany: 'SGC' } } },
    { name: 'signed card against unsigned target', patch: { title: '1985 Topps Mark McGwire Rookie #401 PSA 10 Signed Autograph',
      itemSpecifics: { ...POSITIVE_METADATA, autograph: 'Yes' }, itemDetails: { ...POSITIVE_METADATA, autograph: 'Yes' } } },
    { name: 'explicit Topps Tiffany set against regular Topps target', patch: { title: '1985 Topps Tiffany Mark McGwire Rookie #401 PSA 10',
      itemSpecifics: { ...POSITIVE_METADATA, setName: 'Topps Tiffany', variant: 'Tiffany' },
      itemDetails: { ...POSITIVE_METADATA, setName: 'Topps Tiffany', variant: 'Tiffany' } } },
  ])('retains the $name as a real pre-vision hold and excludes its asking price', async ({ patch }) => {
    const { displayRows } = await run([provider(patch)]);
    expect(candidateFinalDecision(displayRows[0])).toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    expect(summarizeCurrentMarketPrices(displayRows).count).toBe(0);
    expect(offline.model).not.toHaveBeenCalled();
    expect(renderCards(displayRows)).toContain('NOT USED — HARD EXCLUSION');
  });
});
