import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('BBCE company route regression forbids DB access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'bbce-company-unused-key', appId: 'offline-bbce-company' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

function actualClientKey(name: string): string {
  const page = ts.createSourceFile('TestAI.tsx', readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const contracts = ts.createSourceFile('testAiVisualDecision.ts', readFileSync(new URL('../shared/testAiVisualDecision.ts', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const resolve = (ast: ts.SourceFile, binding: string, seen = new Set<string>()): string => {
    const key = `${ast.fileName}:${binding}`;
    if (seen.has(key)) throw new Error(`Circular cache version binding: ${key}`);
    const next = new Set(seen).add(key);
    let initializer: ts.Expression | undefined;
    let imported: string | undefined;
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === binding) {
        if (initializer) throw new Error(`Ambiguous cache version binding: ${key}`);
        initializer = node.initializer;
      }
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
        && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
        const specifier = node.importClause.namedBindings.elements.find(element => element.name.text === binding);
        if (specifier) {
          expect(node.moduleSpecifier.text).toBe('@shared/testAiVisualDecision');
          imported = specifier.propertyName?.text ?? specifier.name.text;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    if (imported) {
      if (initializer || ast === contracts) throw new Error(`Invalid imported cache binding: ${key}`);
      return resolve(contracts, imported, next);
    }
    const evaluate = (expression: ts.Expression): string => {
      if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
      if (ts.isIdentifier(expression)) return resolve(ast, expression.text, next);
      if (ts.isTemplateExpression(expression)) return expression.head.text + expression.templateSpans.map(span =>
        evaluate(span.expression) + span.literal.text).join('');
      throw new Error(`Unsupported actual cache expression: ${expression.getText(ast)}`);
    };
    if (!initializer) throw new Error(`Missing actual cache version binding: ${key}`);
    return evaluate(initializer);
  };
  const value = resolve(page, name);
  expect(value).not.toBe('');
  return value;
}

type Row = Record<string, any>;
const TITLE = '1987 Topps Baseball Wax Box BBCE/FASC. FROM A SEALED CASE! FASC!';
const CERTIFIED_TITLE = '1987 Topps Baseball Unopened Wax Box - BBCE Certified - FASC!';
const TARGET_IMAGE = 'https://example.test/bbce-company/target-box.jpg';
const CANDIDATE_IMAGE = 'https://example.test/bbce-company/candidate-box.jpg';
// The repaired current key, not the stale grading-only key. No route limit changes.
const CURRENT_EBAY_KEY = `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7`;
const REVIEW_THRESHOLD = 55;
const TARGET_DETAILS = {
  year: '1987', manufacturer: 'Topps', sport: 'Baseball', productFormat: 'Box', productType: 'Wax',
  authenticationCompany: 'BBCE', authenticated: 'Yes', fromASealedCase: 'Yes', factorySealed: 'No',
};
const TARGET = {
  title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
  itemDetails: JSON.stringify(TARGET_DETAILS), includeVisualReview: true, imageUrl: TARGET_IMAGE,
  visualReviewVersion: CURRENT_EBAY_KEY,
};
const PROVIDER = {
  itemId: 'v1|199987001139|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/199987001139',
  price: { value: '139.00', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
  image: { imageUrl: CANDIDATE_IMAGE },
  // Synthetic original provider contamination: Topps is the manufacturer, not an authenticator.
  itemDetails: { authenticationCompany: 'Topps' },
  localizedAspects: [
    { name: 'Year', value: '1987' }, { name: 'Manufacturer', value: 'Topps' },
    { name: 'Sport', value: 'Baseball' }, { name: 'Product Format', value: 'Box' },
    { name: 'Authenticated', value: 'Yes' }, { name: 'From A Sealed Case', value: 'Yes' },
  ],
  description: '<p>1987 Topps Baseball wax box.</p>',
};
// Controlled external-model JSON fixtures. These tests do not authenticate a real photo.
const AUTHENTICATION_EVIDENCE = {
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
  boxIdentityAssessment: 'same_product', rawOrLooseVisible: false,
  slabVisible: false, gradingLabelVisible: false, graderVisible: false,
  numericGradeVisible: false, gradeMatches: false,
};
const MATCH = {
  candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'The images confirm the same 1987 Topps Baseball unopened wax box product and compatible contents. BBCE is box authentication only; Topps is the manufacturer, not the authenticator. Neither box has a numerical grade, grading slab or grade label; missing grading metadata remains unknown.',
  visualDifferences: [], visualEvidence: AUTHENTICATION_EVIDENCE,
};
let provider: Row;
let responses: Row[];
let expectedModelCalls: number;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const targetWithDetails = (changes: Row) => ({ ...TARGET, itemDetails: JSON.stringify({ ...TARGET_DETAILS, ...changes }) });
const addAspect = (name: string, value: string) => provider.localizedAspects.push({ name, value });
const bare = (value: unknown) => String(value ?? '').replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+(?:target\s+)?(?:title|metadata)\)\s*$/i, '').trim();
function diagnostics(packet: Row, row: Row) {
  return JSON.stringify({ score: row.metadataMatchScore, threshold: REVIEW_THRESHOLD,
    reasons: row.preVisionExclusionReasons, execution: row.visualExecution,
    comparisons: row.metadataFieldComparisons, debug: packet.debug });
}
function companyComparison(row: Row) {
  return row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'authenticationCompany');
}
function originalProvider(packet: Row): Row {
  const candidates = [...(packet.visualFilter?.listings ?? []), ...(packet.visualFilter?.contextListings ?? []),
    ...(packet.preVisionFilter?.excludedListings ?? []), ...(packet.listings ?? [])];
  const normalized = candidates.find((candidate: Row) => candidate.marketplaceCandidate?.rawMetadata)?.marketplaceCandidate;
  expect(normalized, 'Normalized marketplace candidate must preserve original provider evidence').toBeDefined();
  return normalized.rawMetadata;
}
function expectNotSubmittedAndRender(packet: Row) {
  const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }]);
  // Real final-audit intake: an active ask is never a completed-sale valuation input.
  expect(intake.submitted).toEqual([]);
  expect(intake.omitted).toBe(0);
  expect(intake.sources[0].role).toBe('asking_price_context');
  expect(intake.sources[0].rows).toHaveLength(1);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, {
    side: 'item_a', children: createElement(TestAiCandidateMasterList, {
      listings: intake.sources[0].rows, sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE,
    }),
  }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(html).toContain(provider.title);
  expect(html).not.toContain('USED IN VALUATION');
  return html;
}
async function route(target = TARGET) {
  expect(target.visualReviewVersion.length).toBeLessThanOrEqual(80);
  const original = structuredClone(provider), targetOriginal = structuredClone(target);
  const packet = wire(await caller().getEbayData(target)) as Row;
  expect(packet.error).toBeNull();
  expect(packet.sourcePopulation.retainedIngressCount).toBe(1);
  const rows = mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(packet)]);
  expect(rows).toHaveLength(1);
  expect(provider).toEqual(original);
  expect(target).toEqual(targetOriginal);
  return { packet, row: rows[0] as Row };
}
function expectHardHeld(packet: Row, row: Row) {
  const debug = diagnostics(packet, row);
  expect(row.visualExecution, debug).toMatchObject({ state: 'not_dispatched', selectedForReview: false, hardExclusion: true });
  expect(row.visualExecution.attempts, debug).toEqual([]);
  expect(offline.model, debug).not.toHaveBeenCalled();
  expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(row).label, debug).toBe('NOT USED — HARD EXCLUSION');
  const html = expectNotSubmittedAndRender(packet);
  expect(html).toContain('NOT USED — HARD EXCLUSION');
  expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
}
function expectContextMatch(packet: Row, row: Row) {
  const debug = diagnostics(packet, row);
  expect(offline.model, debug).toHaveBeenCalledTimes(1);
  expect(row.metadataMatchScore, debug).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
  expect(row.preVisionExclusionReasons ?? [], debug).toEqual([]);
  expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
  expect(row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }]);
  expect(row.visualExecution.identity).toMatchObject({ origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 });
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(row.visualReviewStatus).toBe('match');
  expect(row.visualEvidence).toMatchObject(AUTHENTICATION_EVIDENCE);
  const comparison = companyComparison(row);
  expect(comparison, debug).toBeDefined();
  expect(bare(comparison.targetValue), debug).toBe('BBCE');
  expect(bare(comparison.candidateValue), debug).toBe('BBCE');
  expect(bare(comparison.titleDerivedValue), debug).toBe('BBCE');
  expect(comparison.status, debug).toBe('match');
  expect(comparison.scoreExplanation, debug).toMatch(/Topps/i);
  expect(comparison.scoreExplanation, debug).toMatch(/manufacturer/i);
  expect(comparison.rankingContribution, debug).toMatchObject({ potentialPoints: 10, awardedPoints: 10, sources: ['title'] });
  expect(comparison.rankingContribution.awards, debug).toMatchObject([
    { field: 'authenticationCompany', source: 'title', awardedPoints: 10 },
  ]);
  expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: true, basis: 'visual_match' });
  expect(candidateFinalDecision(row).label, debug).toBe('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  const html = expectNotSubmittedAndRender(packet);
  expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(html).toContain('Authentication Company');
  expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  expect(Number(typeof row.price === 'object' ? row.price.value : row.price)).toBe(139);
  expect(row.currency).toBe('USD');
  expect(row.completed).not.toBe(true);
  const normalized = packet.visualFilter.listings[0].marketplaceCandidate;
  expect(normalized).toMatchObject({ price: 139, currency: 'USD', priceBasis: 'asking', saleStatus: 'active' });
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; expectedModelCalls = 0;
  provider = structuredClone(PROVIDER); responses = [structuredClone(MATCH)];
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'bbce-company-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'bbce-company-secret');
  vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (url: URL) => {
    if (url.pathname === '/buy/browse/v1/item_summary/search') {
      const offset = Number(url.searchParams.get('offset') ?? '0');
      return new Response(JSON.stringify({ total: 1, itemSummaries: offset === 0 ? [structuredClone(provider)] : [] }));
    }
    if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(provider.itemId)}`) {
      return new Response(JSON.stringify(structuredClone(provider)));
    }
    offline.denied.push(`unconfigured synthetic eBay HTTP ${url.pathname}`);
    throw new Error('Unconfigured synthetic eBay HTTP');
  });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.ebay.com') {
      if (url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') {
        return new Response(JSON.stringify({ access_token: 'bbce-company-token' }));
      }
      if (new Headers(init?.headers).get('Authorization') === 'Bearer bbce-company-token') return offline.fetch(url);
    }
    offline.denied.push(`unauthorized HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only configured synthetic eBay HTTP is allowed');
  });
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages[0].content as Row[];
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = parts.filter(part => part.type === 'image_url');
    expect(images).toHaveLength(2);
    expect(images.map(part => part.image_url.url)).toEqual([TARGET_IMAGE, CANDIDATE_IMAGE]);
    expect(text).toContain(provider.title);
    expect(text).toContain('SPORTS CARD BOX IDENTITY POLICY');
    expect(text).toContain('BBCE BOX AUTHENTICATION');
    expect(text).toContain('Missing grading state remains unknown, not newly raw');
    expect(request.response_format.type).toMatch(/^json_(?:object|schema)$/);
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    expect(index).toBeDefined();
    const response = responses.length > 1 ? responses.shift()! : responses[0];
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ ...response, candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).toHaveBeenCalledTimes(expectedModelCalls);
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

const COMPANY_ALIASES = [
  ['authenticationCompany', 'Authentication Company'],
  ['gradingCompany', 'Grading Company'],
  ['certificationCompany', 'Certification Company'],
] as const;
const CONTAMINATION_CASES = COMPANY_ALIASES.flatMap(([field, label]) =>
  (['top-level', 'itemDetails', 'localizedAspects'] as const).map(boundary => ({ field, label, boundary })));
function contaminate({ field, label, boundary }: typeof CONTAMINATION_CASES[number], value = 'Topps') {
  delete provider.itemDetails;
  if (boundary === 'top-level') provider[field] = value;
  else if (boundary === 'itemDetails') provider.itemDetails = { [field]: value };
  else addAspect(label, value);
}

describe('eBay Active BBCE company evidence through real route, JSON transport, audit intake and final React card', () => {
  it('uses the repaired eBay query key within the existing 80-character contract', () => {
    const actual = actualClientKey('EBAY_VISUAL_REVIEW_VERSION');
    expect(actual).toBe(CURRENT_EBAY_KEY);
    expect(actual).toBe('ebay-visual-final-v10-reader-sports-season-v4-bbce-box-v7');
    expect(actual.length).toBeLessThanOrEqual(80);
  });

  it.each([TITLE, CERTIFIED_TITLE])('admits the USD 139 authentication-only box with title %s and original Topps contamination', async title => {
    expectedModelCalls = 1; provider.title = title;
    const { packet, row } = await route();
    expectContextMatch(packet, row);
    expect(originalProvider(packet).itemDetails.authenticationCompany).toBe('Topps');
    expect(row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'isGraded')).toMatchObject({
      targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown',
    });
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=Yes');
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=No');
  });

  it.each(CONTAMINATION_CASES)('resolves manufacturer contamination in $boundary $field while preserving original evidence', async fixture => {
    expectedModelCalls = 1; contaminate(fixture);
    const { packet, row } = await route();
    expectContextMatch(packet, row);
    const original = originalProvider(packet);
    if (fixture.boundary === 'top-level') expect(original[fixture.field]).toBe('Topps');
    else if (fixture.boundary === 'itemDetails') expect(original.itemDetails[fixture.field]).toBe('Topps');
    else expect(original.localizedAspects).toContainEqual({ name: fixture.label, value: 'Topps' });
  });

  it.each(COMPANY_ALIASES)('independently blocks actual PSA in %s even when the title says BBCE/FASC', async (field, label) => {
    provider.itemDetails = { [field]: 'PSA' }; addAspect(label, 'PSA');
    const { packet, row } = await route();
    expectHardHeld(packet, row);
    expect(JSON.stringify([row.preVisionExclusionReasons, row.evidenceReasons, row.visualReviewRationale]), diagnostics(packet, row)).toMatch(/company|grading|graded/i);
  });

  it('retains an arbitrary non-manufacturer authenticator as an independent company conflict', async () => {
    provider.itemDetails = { authenticationCompany: 'Example Independent Authenticator' };
    const { packet, row } = await route();
    expectHardHeld(packet, row);
    expect(candidateFinalDecision(row).reason).toContain('Authentication company differs');
  });

  it.each([
    ['primary BBCE and conflicting Authentication Company PSA', (row: Row) => { row.itemDetails = { authenticationCompany: 'BBCE' }; addAspect('Authentication Company', 'PSA'); }],
    ['Topps primary and independent gradingCompany PSA', (row: Row) => { row.itemDetails.gradingCompany = 'PSA'; }],
    ['Topps primary and independent certificationCompany PSA', (_row: Row) => { addAspect('Certification Company', 'PSA'); }],
    ['BBCE primary certification alias and independent auth PSA', (row: Row) => { row.certificationCompany = 'BBCE'; row.itemDetails = { authenticationCompany: 'PSA' }; }],
  ] as const)('never lets title/primary company hide a conflicting original alias: %s', async (_name, change) => {
    change(provider);
    const { packet, row } = await route();
    expectHardHeld(packet, row);
  });

  it.each([undefined, 'Unknown', 'PSA', 'iCert', 'Topps'])('holds an absent or non-BBCE target company %s before dispatch', async company => {
    const { packet, row } = await route(targetWithDetails({ authenticationCompany: company }));
    expectHardHeld(packet, row);
  });

  it.each(['201.50', '299.00'])('names the Basketball wax-box BBCE exclusion as authentication, not grading, at USD %s', async price => {
    provider.title = '1990-91 Fleer Basketball Wax Box 36 Packs BBCE FASC Michael Jordan Kemp RC';
    provider.price.value = price;
    delete provider.itemDetails;
    provider.localizedAspects = [
      { name: 'Year', value: '1990-91' }, { name: 'Manufacturer', value: 'Fleer' },
      { name: 'Sport', value: 'Basketball' }, { name: 'Product Format', value: 'Box' },
      { name: 'From A Sealed Case', value: 'Yes' },
    ];
    provider.description = '<p>1990-91 Fleer Basketball wax box.</p>';
    const target = { ...TARGET, title: '1991 Fleer Basketball Wax Box', itemDetails: JSON.stringify({
      year: '1991', manufacturer: 'Fleer', sport: 'Basketball', productFormat: 'Box', productType: 'Wax',
      authenticationCompany: 'None', isGraded: 'No', fromASealedCase: 'Yes', factorySealed: 'No',
    }) };
    const { packet, row } = await route(target);
    expectHardHeld(packet, row);
    expect(JSON.stringify([row.preVisionExclusionReasons, row.evidenceReasons, row.visualReviewRationale])).toMatch(/Authentication company differs.*BBCE/);
    const decision = candidateFinalDecision(row);
    expect(decision.reason).toContain('Hard exclusion: Authentication company differs');
    const html = expectNotSubmittedAndRender(packet);
    expect(html).toContain('Authentication company differs');
    expect(html).not.toContain('Grading company differs');
    expect(companyComparison(row)).toMatchObject({ candidateValue: 'BBCE', status: 'unknown' });
  });

  it.each(['BBCE Sealed', 'BBCE', 'BBCE Wrapped', 'BBCE tape'])('hard-excludes the USD133.50 Basketball title with %s against a non-BBCE target', async claim => {
    provider.title = `1990-91 Fleer Basketball Unopened Wax Box ${claim} Michael Jordan HOF`;
    provider.price.value = '133.50';
    provider.itemDetails = { authenticationCompany: 'Topps', productType: 'Wax' };
    provider.localizedAspects = [
      { name: 'Manufacturer', value: 'Topps' }, { name: 'Sport', value: 'Basketball' },
      { name: 'Condition', value: 'New/Factory Sealed' },
    ];
    provider.description = '<p>1990-91 Fleer Basketball wax box.</p>';
    const target = { ...TARGET, title: '1990 Fleer Basketball Wax Box', itemDetails: JSON.stringify({
      year: '1990', manufacturer: 'Fleer', sport: 'Basketball', productFormat: 'Box', productType: 'Wax',
      authenticationIncluded: 'No', factorySealed: 'Yes',
    }) };
    const { packet, row } = await route(target);
    expectHardHeld(packet, row);
    // Restored pre-visual authentication holds run first; original opposing
    // manufacturer evidence must still remain in the metadata comparison.
    expect(candidateFinalDecision(row).reason).toContain('Hard exclusion: Authentication company differs');
    expect(row.metadataFieldComparisons).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'manufacturer', status: 'different' }),
    ]));
    const company = companyComparison(row);
    expect(company).toMatchObject({ candidateValue: 'BBCE' });
    expect(bare(company.titleDerivedValue)).toBe('BBCE');
    expect(company.scoreExplanation).toMatch(/Topps/);
    expect(JSON.stringify([row.preVisionExclusionReasons, row.evidenceReasons, row.visualReviewRationale])).toMatch(/Authentication company differs/i);
    const html = expectNotSubmittedAndRender(packet);
    expect(html).toContain('Authentication company differs');
    expect(Number(typeof row.price === 'object' ? row.price.value : row.price)).toBe(133.5);
  });

  it.each(['BBCE Sealed', 'BBCE', 'BBCE tape'])('uses title %s when both products are BBCE without fabricating a model decision', async claim => {
    provider.title = `1987 Topps Baseball Wax Box ${claim}`;
    expectedModelCalls = 1;
    const { packet, row } = await route();
    expectContextMatch(packet, row);
  });

  it('retains Grading company wording for a genuine single-card PSA versus BGS conflict', async () => {
    provider.title = '1990 Fleer Basketball Michael Jordan #26 BGS 10';
    provider.itemDetails = { gradingCompany: 'BGS', grade: '10', isGraded: 'Yes' };
    provider.localizedAspects = [
      { name: 'Year', value: '1990' }, { name: 'Manufacturer', value: 'Fleer' },
      { name: 'Sport', value: 'Basketball' },
    ];
    provider.description = '<p>1990 Fleer Basketball Michael Jordan #26 BGS 10.</p>';
    const target = { ...TARGET, title: '1990 Fleer Basketball Michael Jordan #26 PSA 10', itemType: 'single_card',
      certificationCompany: 'PSA', grade: '10', itemDetails: JSON.stringify({ year: '1990', manufacturer: 'Fleer',
        sport: 'Basketball', player: 'Michael Jordan', cardNumber: '26', gradingCompany: 'PSA', grade: '10', isGraded: 'Yes' }) };
    const { packet, row } = await route(target);
    expectHardHeld(packet, row);
    expect(candidateFinalDecision(row).reason).toMatch(/Grading company differs/);
    expect(expectNotSubmittedAndRender(packet)).not.toContain('Authentication company differs');
  });

  it.each(['PSA 10', 'PSA10'])('hard-holds independent title company conflict %s without dispatch', async suffix => {
    provider.title += ` ${suffix}`;
    const { packet, row } = await route();
    expectHardHeld(packet, row);
  });

  it.each(['Grade 9', 'Graded'])('retains independent actual grading %s and holds Unknown target for review', async suffix => {
    expectedModelCalls = 1;
    provider.title += ` ${suffix}`;
    const { packet, row } = await route();
    const context = { category: TARGET.category, itemType: TARGET.itemType, productFormat: 'Box' };
    expect(determineExplicitGradingState(TARGET_DETAILS, { ...context, title: TARGET.title }).state).toBe('unknown');
    expect(determineExplicitGradingState(originalProvider(packet), { ...context, title: provider.title }).state).toBe('graded');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }]);
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision(row)).toMatchObject({ code: 'ACTIVE_GRADING_REVIEW_REQUIRED', label: 'NOT USED — REVIEW REQUIRED' });
    const html = expectNotSubmittedAndRender(packet);
    expect(html).toContain('NOT USED — REVIEW REQUIRED');
    expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=No');
  });

  it.each(['PSA authenticated', 'BBCE/FASC PSA authenticated'])('retains independent company-title conflict %s without numeric grading', async suffix => {
    provider.title = `1987 Topps Baseball Wax Box ${suffix} FROM A SEALED CASE!`;
    const { packet, row } = await route();
    expectHardHeld(packet, row);
    expect(candidateVisualFinalDecision(row)).not.toBe('match');
    expect(JSON.stringify([row.preVisionExclusionReasons, row.evidenceReasons, row.visualReviewRationale])).toMatch(/company|grading|graded/i);
  });

  it.each([TITLE, '1987 Topps Baseball Wax Box BBCE Sealed', '1987 Topps Baseball Wax Box BBCE'])
  ('does not promote a controlled structured model No Match for %s', async title => {
    provider.title = title;
    expectedModelCalls = 1;
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'A different product and different contents are established by the actual candidate image. Authentication cannot erase that independent identity conflict.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    expect(row.metadataMatchScore, diagnostics(packet, row)).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
    expect(candidateVisualFinalDecision(row), diagnostics(packet, row)).toBe('no_match');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(row.visualExecution.identity).toMatchObject({ origin: 'visual', finalDecision: 'no_match', decidingAttemptOrdinal: 1 });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(bare(companyComparison(row).candidateValue)).toBe('BBCE');
    const html = expectNotSubmittedAndRender(packet);
    expect(html).toContain('NOT USED — HARD EXCLUSION');
    expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('never promotes genuinely unresolved Inconclusive after the bounded independent retry', async () => {
    expectedModelCalls = 2;
    responses = [{ ...MATCH, finalDecision: 'inconclusive', verdict: 'unreadable', confidence: 'medium',
      rationale: 'The product identity and actual contents remain unreadable in the available images. BBCE authentication and a corrected manufacturer field cannot resolve the missing identity evidence.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'unresolved' } }];
    const { packet, row } = await route();
    expect(row.metadataMatchScore, diagnostics(packet, row)).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
    expect(candidateVisualFinalDecision(row), diagnostics(packet, row)).toBe('inconclusive');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts).toMatchObject([
      { stage: 'initial', outcome: 'usable_review' }, { stage: 'high_resolution_retry', outcome: 'usable_review' },
    ]);
    expect(row.visualExecution.identity).toMatchObject({ origin: 'visual', finalDecision: 'inconclusive', decidingAttemptOrdinal: 2 });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(bare(companyComparison(row).candidateValue)).toBe('BBCE');
    expect(expectNotSubmittedAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it.each(['not BBCE Certified', 'no BBCE authentication'])('does not infer BBCE from a negative title claim: %s', async claim => {
    provider.title = `1987 Topps Baseball Wax Box ${claim} FASC!`;
    // Wax now earns its existing points and legitimately reaches the unchanged
    // review threshold; no company claim or model Match is supplied by that score.
    expectedModelCalls = 1;
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'Controlled negative visual fixture: the image shows a different box product, not the target.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    const debug = diagnostics(packet, row);
    expect(offline.model, debug).toHaveBeenCalledTimes(1);
    expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(candidateVisualFinalDecision(row), debug).toBe('no_match');
    expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: false, basis: 'held' });
    expect(bare(companyComparison(row)?.candidateValue), debug).not.toBe('BBCE');
    expect(bare(companyComparison(row)?.titleDerivedValue), debug).not.toBe('BBCE');
    expect(expectNotSubmittedAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it.each(['', 'BBCE Certified?', 'BBCE authentication style', 'maybe BBCE Certified', 'BBCE-style', '(BBCE)-like'])
  ('never creates certification or a paired seal from Topps alone with unsupported title claim %s', async claim => {
    provider.title = `1987 Topps Baseball Wax Box ${claim} FASC!`.replace(/\s+/g, ' ');
    expectedModelCalls = 1;
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'Controlled negative visual fixture: the image shows a different box product, not the target.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    const debug = diagnostics(packet, row);
    expect(offline.model, debug).toHaveBeenCalledTimes(1);
    expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(candidateVisualFinalDecision(row), debug).toBe('no_match');
    expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: false, basis: 'held' });
    const company = companyComparison(row);
    expect(bare(company?.candidateValue), debug).not.toBe('BBCE');
    expect(bare(company?.titleDerivedValue), debug).not.toBe('BBCE');
    expect(company?.rankingContribution?.awardedPoints, debug).toBe(0);
    const seal = assessSportsCardCertificationSeal(packet.visualReviewTargetMetadata, originalProvider(packet));
    expect(seal, debug).toMatchObject({ pairedCertified: false, derived: false });
    expect(seal.candidateCompany, debug).toBeUndefined();
    expect(expectNotSubmittedAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
});
