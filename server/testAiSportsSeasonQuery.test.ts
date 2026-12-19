import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { QueryClient } from '@tanstack/react-query';
import ts from 'typescript';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

const source = ts.createSourceFile('TestAI.tsx', readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function readVersion(name: string): string {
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
function countVersionInputs(name: string): number {
  let count = 0;
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'visualReviewVersion'
      && ts.isIdentifier(node.initializer) && node.initializer.text === name) count++;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

describe('sports-audit v7 actual cache input contract', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'leftEbayQuery', 'rightEbayQuery', 'ebay-visual-final-v20-pokemon-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'leftSoldCompsQuery', 'rightSoldCompsQuery', 'sold-comps-visual-final-v20-pokemon-sports-season-v4-ba8'],
  ])('%s is evaluated from the actual page and wired to both target/empty inputs', (version, left, right, expected) => {
    expect(readVersion(version)).toBe(expected);
    expect(readVersion(version).length).toBeLessThanOrEqual(80);
    for (const queryName of [left, right]) {
      let query: ts.VariableDeclaration | undefined;
      const find = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === queryName) query = node;
        ts.forEachChild(node, find);
      };
      find(source);
      expect(query, `Actual query ${queryName}`).toBeDefined();
      const versions: ts.PropertyAssignment[] = [];
      const inputs = (node: ts.Node) => {
        if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'visualReviewVersion') versions.push(node);
        ts.forEachChild(node, inputs);
      };
      inputs(query!);
      expect(versions).toHaveLength(2);
      expect(versions.map(node => node.initializer.getText(source))).toEqual([version, version]);
      expect(query!.getText(source)).toContain("title: '', category: ''");
    }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-decision-v6-sports-box-bottom-sports-season-v4-bbce-box-v6'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-decision-v6-sports-box-bottom-sports-season-v4-ba7'],
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v6`],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba7`],
  ])('%s does not relabel or reuse the immediate prior cache %s/%s', (name, endpoint, previous) => {
    const input = { title: '1990 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const current = readVersion(name);
    expect(current).not.toBe(previous);
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const stale = { visualReviewFinalDecision: 'match', cachePolicy: 'prior-sports-audit' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      cache.setQueryData(key(current), { visualReviewFinalDecision: 'inconclusive', cachePolicy: 'fresh-review-required' });
      expect(cache.getQueryData(key(previous))).toEqual(stale);
      expect(cache.getQueryData(key(current))).toEqual({ visualReviewFinalDecision: 'inconclusive', cachePolicy: 'fresh-review-required' });
    } finally { cache.clear(); }
  });
});

describe('Sports season response query cache invalidation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', 'v2'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', 'v3'],
  ])('does not reuse a pre-fix hard hold for %s', (name, endpoint, prefix, previous) => {
    const current = readVersion(name);
    expect(current).toBe(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4${prefix === 'ebay' ? '-bbce-box-v7' : '-ba8'}`);
    expect(current.length).toBeLessThanOrEqual(80); // The real tRPC input contract, not just cache separation.
    // Both sides and their disabled/empty input branches carry the same version.
    expect(countVersionInputs(name)).toBeGreaterThanOrEqual(4);
    const input = { title: '1987 O-Pee-Chee Hockey Box BBCE', category: 'sports_cards', itemType: 'unopened_product',
      itemDetails: JSON.stringify({ year: '1987', sport: 'Hockey' }) };
    const key = (version: string) => [[ 'testAI', endpoint ], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-${previous}`);
    const fresh = key(current);
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    try {
      cache.setQueryData(old, { visualExecution: { reasonCode: 'outer_metadata_hold', hardExclusion: true } });
      expect(cache.getQueryData(fresh)).toBeUndefined();
      const corrected = { yearStatus: 'soft_difference', visualExecution: { hardExclusion: false } };
      cache.setQueryData(fresh, corrected);
      expect(cache.getQueryData(fresh)).toEqual(corrected);
      expect(cache.getQueryData(old)).toEqual({ visualExecution: { reasonCode: 'outer_metadata_hold', hardExclusion: true } });
    } finally { cache.clear(); }
  });

  it('does not reuse the old eBay BBCE Certified grading exclusion', () => {
    const input = { title: '1987 Topps Baseball Wax Box', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', 'getEbayData'], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4`);
    const fresh = key(readVersion('EBAY_VISUAL_REVIEW_VERSION'));
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const held = { visualExecution: { reasonCode: 'outer_metadata_hold', hardExclusion: true },
      reason: 'Grading status field conflicts with target ungraded state.' };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held);
      expect(readVersion('SOLD_COMPS_VISUAL_REVIEW_VERSION')).toBe(`sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba8`);
    } finally { cache.clear(); }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', '-bbce-grade-v1'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', ''],
  ])('does not reuse the old Topps authentication-company hold for %s', (name, endpoint, prefix, previousSuffix) => {
    const input = { title: '1987 Topps Baseball Wax Box BBCE/FASC', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4${previousSuffix}`);
    const fresh = key(readVersion(name));
    const cache = new QueryClient();
    const held = { reason: 'Grading company differs: target BBCE; candidate Topps.', hardExclusion: true };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held);
    } finally { cache.clear(); }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps'],
  ])('requires a fresh bottom-policy review instead of reusing the v5 response for %s', (name, endpoint, prefix) => {
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe('visual-final-v20-pokemon');
    const input = { title: '1987 O-Pee-Chee Hockey Box BBCE', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-visual-final-decision-v5-sports-certification-seal-sports-season-v4`);
    const fresh = key(readVersion(name));
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const held = { visualReviewFinalDecision: 'inconclusive', boxIdentityAssessment: 'unresolved',
      rationale: 'GRETZKY BOX BOTTOM and a cropped panel supposedly leave whole-box contents unconfirmed.' };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held); // A fresh request, not a relabeled old decision.
    } finally { cache.clear(); }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', 'bbce-auth-v2'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', 'ba2'],
  ])('does not reuse missing parenthesized BBCE/Wax or the false final grading hold for %s', (name, endpoint, prefix, suffix) => {
    const input = { title: '1987 Topps Baseball Wax Box (BBCE)', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-${suffix}`);
    const fresh = key(readVersion(name));
    const cache = new QueryClient();
    const held = { authenticationCompany: 'Unknown', productType: 'Unknown',
      reason: 'Grading status differs: target is graded, but the candidate is ungraded.' };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held);
      expect(readVersion(name).length).toBeLessThanOrEqual(80);
    } finally { cache.clear(); }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', 'bbce-box-v3'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', 'ba3'],
  ])('does not reuse the mislabeled authentication exclusion for %s', (name, endpoint, prefix, suffix) => {
    const input = { title: '1991 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-${suffix}`);
    const fresh = key(readVersion(name));
    const cache = new QueryClient();
    const held = { reason: 'Grading company differs — target None / ungraded; candidate BBCE.', hardExclusion: true };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held);
      expect(readVersion(name).length).toBeLessThanOrEqual(80);
    } finally { cache.clear(); }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', 'bbce-box-v4'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', 'ba4'],
  ])('does not reuse an old missed-BBCE Sealed match for %s', (name, endpoint, prefix, suffix) => {
    const input = { title: '1990 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-${suffix}`);
    const fresh = key(readVersion(name));
    const cache = new QueryClient();
    const stale = { authenticationCompany: 'Unknown', visualReviewFinalDecision: 'match', hardExclusion: false };
    try {
      cache.setQueryData(old, stale);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(stale);
      expect(readVersion(name).length).toBeLessThanOrEqual(80);
    } finally { cache.clear(); }
  });
});

describe('numbered unopened-product response cache invalidation', () => {
  it('does not reuse the older Sold-Comps ba6 boxed-card-count false lot hold', () => {
    const input = { title: '1990 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', 'getSoldCompsData'], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba6`);
    const fresh = key(readVersion('SOLD_COMPS_VISUAL_REVIEW_VERSION'));
    const cache = new QueryClient();
    const held = { candidateTitle: '1990-91 FLEER BASKETBALL WAX BOX-36 SEALED Packs-500 Cards-5th An-MICHAEL JORDAN',
      visualExecution: { state: 'not_dispatched', hardExclusion: true },
      reason: 'candidate is an explicit lot, bundle, multipack, or collection; total price is not directly comparable to one target item' };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held);
      expect(readVersion('SOLD_COMPS_VISUAL_REVIEW_VERSION').length).toBeLessThanOrEqual(80);
      expect(countVersionInputs('SOLD_COMPS_VISUAL_REVIEW_VERSION')).toBeGreaterThanOrEqual(4);
      expect(readVersion('EBAY_VISUAL_REVIEW_VERSION')).toBe(`ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7`);
    } finally { cache.clear(); }
  });

  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', 'bbce-box-v5'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', 'ba5'],
  ])('does not reuse the prior hash-number-only hard hold for %s', (name, endpoint, prefix, suffix) => {
    const input = { title: '1990 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const old = key(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-${suffix}`);
    const fresh = key(readVersion(name));
    const cache = new QueryClient();
    const held = { candidateTitle: '1990 FLEER Basketball Wax Box Jordan 36 Sealed Packs #900',
      visualExecution: { state: 'not_dispatched', hardExclusion: true },
      reason: 'Sports Cards / Unopened Product filter: candidate is an individual card, set, collection, or lot rather than unopened product.' };
    try {
      cache.setQueryData(old, held);
      expect(cache.getQueryData(fresh)).toBeUndefined();
      expect(cache.getQueryData(old)).toEqual(held); // A new request, not an invented Match.
      expect(readVersion(name).length).toBeLessThanOrEqual(80);
      expect(countVersionInputs(name)).toBeGreaterThanOrEqual(4);
    } finally { cache.clear(); }
  });
});

describe('restored visual-review cap cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v8-all-images-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v8-all-images-sports-season-v4-ba8'],
  ])('does not reuse the uncapped v8 result for %s', (name, endpoint, previous) => {
    const key = (version: string) => [['testAI', endpoint], { input: { title: '1989 Upper Deck Ken Griffey Jr PSA 10', visualReviewVersion: version }, type: 'query' }] as const;
    const cache = new QueryClient();
    const oldResult = { reviewMode: 'all_images', candidateCount: 184 };
    try {
      cache.setQueryData(key(previous), oldResult);
      expect(readVersion(name)).toContain('visual-final-v20-pokemon');
      expect(readVersion(name).length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(readVersion(name)))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(oldResult);
    } finally { cache.clear(); }
  });
});

describe('image-preserving reader response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v9-capped-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v9-capped-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v9-capped'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v9-capped'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v9-capped'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v9-capped'],
  ])('does not reuse a pre-reader missing-image result for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], {
      input: { title: '1989 Upper Deck Ken Griffey Jr PSA 10', visualReviewVersion: version }, type: 'query',
    }] as const;
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const stale = { imageUrl: null, visualReviewStatus: 'not_reviewed',
      imageRetrieval: { method: 'unavailable', reason: 'listing page returned HTTP 403' } };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});

describe('rookie metadata response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v10-reader-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v10-reader-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v10-reader'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v10-reader'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v10-reader'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v10-reader'],
  ])('requests a fresh DTO rather than relabeling cached rookie Unknown for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: { title: 'Macklin Celebrini RC', visualReviewVersion: version }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { metadataMatchScore: 70, rookieCard: 'Unknown', visualReviewFinalDecision: 'inconclusive' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});

describe('independent autograph visual response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v11-rookie-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v11-rookie-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v11-rookie'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v11-rookie'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v11-rookie'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v11-rookie'],
  ])('requires fresh per-image autograph evidence for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: { title: 'Rickey Henderson PSA 7', visualReviewVersion: version }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { visualReviewFinalDecision: 'match', visualEvidence: { gradeMatches: true } };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});

describe('separate card/autograph grade response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v12-autograph-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v12-autograph-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v12-autograph'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v12-autograph'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v12-autograph'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v12-autograph'],
  ])('does not reuse the missed physical grade for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: {
      title: '1980 Topps #482 Rickey Henderson Signed Rookie Card RC NM NR-MINT PSA 7 AUTO 10', visualReviewVersion: version,
    }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { metadataMatchScore: 86, grade: 'Unknown', isGraded: 'Unknown', decision: 'review_required' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});

describe('terminal numeric grade identifier response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v13-dualgrade-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v13-dualgrade-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v13-dualgrade'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v13-dualgrade'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v13-dualgrade'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v13-dualgrade'],
  ])('requests fresh title-grade evidence for %s/%s without relabeling cached uncertainty', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: {
      title: 'Topps 1980 Topps Rickey Henderson Athletics #482 Signed Auto 10/PSA 7(115013135)',
      visualReviewVersion: version,
    }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { grade: '7 (unknown)', gradePoints: 0, decision: 'review_required' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});

describe('autograph authentication versus physical grade response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v14-grade-id-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v14-grade-id-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v14-grade-id'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v14-grade-id'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v14-grade-id'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v14-grade-id'],
  ])('requests fresh card-grade evidence for %s/%s rather than relabeling an old result', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: {
      title: '1980 Topps - Rickey Henderson #482 (RC) PSA 7 Auto Authentic', visualReviewVersion: version,
    }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { grade: 'Unknown', isGraded: 'Unknown', gradePoints: 0, decision: 'review_required' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});


describe('auction inventory quantity response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v15-auto-auth-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v15-auto-auth-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariData', 'mercari-v5-single-coin-mint-visual-final-v15-auto-auth'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v15-auto-auth'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v15-auto-auth'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v15-auto-auth'],
  ])('does not reuse stale zero-quantity diagnostics for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: {
      title: '1980 Topps #482 Rickey Henderson Signed Rookie Card - PSA NM 7, PSA/DNA GEM MT 10',
      visualReviewVersion: version,
    }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { lotQuantity: 0, finalAudit: 'not_run' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
    } finally { cache.clear(); }
  });
});

describe('Sports Cards missing-image admission response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v16-quantity-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v16-quantity-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariSoldCompsData', 'mercari-v5-single-coin-mint-visual-final-v16-quantity'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v16-quantity'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v16-quantity'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v16-quantity'],
  ])('does not reuse unconfirmed missing-image context for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: {
      title: '1980 Topps Rickey Henderson ROOKIE #482 PSA 7 NRMT', category: 'sports_cards', visualReviewVersion: version,
    }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { imageUrl: null, metadataMatchScore: 93, visualRequirement: 'not_required_pre_visual',
      visualReviewStatus: 'not_reviewed', contextBasis: 'high_score_visual_uncertainty' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
      const inputBinding = binding === 'MERCARI_VISUAL_REVIEW_VERSION' ? 'mercariVisualReviewVersion' : binding;
      expect(readVersion(inputBinding)).toBe(current);
      expect(countVersionInputs(inputBinding)).toBeGreaterThanOrEqual(4);
    } finally { cache.clear(); }
  });
});


describe('Sports Cards independent manufacturer title response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v17-visual-required-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v17-visual-required-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariSoldCompsData', 'mercari-v5-single-coin-mint-visual-final-v17-visual-required'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v17-visual-required'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v17-visual-required'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v17-visual-required'],
  ])('requests fresh candidate-owned manufacturer evidence for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const key = (version: string) => [['testAI', endpoint], { input: {
      title: '1979 O-Pee-Chee Wayne Gretzky #18 PSA 9', category: 'sports_cards', visualReviewVersion: version,
    }, type: 'query' }] as const;
    const cache = new QueryClient();
    const stale = { manufacturer: 'Unknown', titleManufacturer: 'Unknown', reason: 'Manufacturer differs; candidate blank' };
    try {
      cache.setQueryData(key(previous), stale);
      expect(current).toContain('visual-final-v20-pokemon');
      expect(current.length).toBeLessThanOrEqual(80);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(stale);
      const inputBinding = binding === 'MERCARI_VISUAL_REVIEW_VERSION' ? 'mercariVisualReviewVersion' : binding;
      expect(readVersion(inputBinding)).toBe(current);
      expect(countVersionInputs(inputBinding)).toBeGreaterThanOrEqual(4);
    } finally { cache.clear(); }
  });
});

describe('Sports Cards resolved Candidate display response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v18-maker-title-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v18-maker-title-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariSoldCompsData', 'mercari-v5-single-coin-mint-visual-final-v18-maker-title'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v18-maker-title'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v18-maker-title'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v18-maker-title'],
  ])('does not relabel the immediate-prior unresolved Candidate packet for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe('visual-final-v20-pokemon');
    expect(current).toContain(VISUAL_DECISION_CONTRACT_VERSION);
    expect(current).not.toBe(previous);
    expect(current.length).toBeLessThanOrEqual(80);
    const inputBinding = binding === 'MERCARI_VISUAL_REVIEW_VERSION' ? 'mercariVisualReviewVersion' : binding;
    expect(readVersion(inputBinding)).toBe(current);
    expect(countVersionInputs(inputBinding)).toBeGreaterThanOrEqual(4);
    const input = { title: '1980 Topps Rickey Henderson #482 PSA 7 AUTO 10', category: 'sports_cards', itemType: 'single_card' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const stale = { metadataFieldComparisons: [{ fieldKey: 'grade', candidateValue: 'Unknown', titleDerivedValue: '7' }],
      metadataMatchScore: 96, visualReviewFinalDecision: 'match', raw: { grade: 'Unknown' } };
    const fresh = { ...stale, metadataFieldComparisons: [{ fieldKey: 'grade', candidateValue: '7', titleDerivedValue: '7',
      candidateResolution: { state: 'resolved', source: 'title', originalValue: 'Unknown', value: '7' } }] };
    try {
      cache.setQueryData(key(previous), stale);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      cache.setQueryData(key(current), fresh);
      expect(cache.getQueryData(key(current))).toEqual(fresh);
      expect(cache.getQueryData(key(previous))).toEqual(stale);
      expect(fresh.raw).toEqual({ grade: 'Unknown' });
      expect(fresh.metadataMatchScore).toBe(stale.metadataMatchScore);
      expect(fresh.visualReviewFinalDecision).toBe(stale.visualReviewFinalDecision);
    } finally { cache.clear(); }
  });
});

describe('Pokémon audit semantic and offered-product response cache separation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay-visual-final-v19-resolved-sports-season-v4-bbce-box-v7'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps-visual-final-v19-resolved-sports-season-v4-ba8'],
    ['MERCARI_VISUAL_REVIEW_VERSION', 'getMercariSoldCompsData', 'mercari-v5-single-coin-mint-visual-final-v19-resolved'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getTheCardApiData', 'visual-final-v19-resolved'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getCardsightAiData', 'visual-final-v19-resolved'],
    ['VISUAL_DECISION_CONTRACT_VERSION', 'getSpecialistMarketplaceData', 'visual-final-v19-resolved'],
  ])('requires a fresh response without promoting an old hold or inventing Match for %s/%s', (binding, endpoint, previous) => {
    const current = readVersion(binding);
    const inputBinding = binding === 'MERCARI_VISUAL_REVIEW_VERSION' ? 'mercariVisualReviewVersion' : binding;
    expect(readVersion(inputBinding)).toBe(current);
    expect(countVersionInputs(inputBinding)).toBeGreaterThanOrEqual(4);
    expect(current.length).toBeLessThanOrEqual(80);
    expect(current).not.toBe(previous);
    const input = { title: 'Pokémon Charizard Base Set #4 PSA 9', category: 'pokemon', itemType: 'single_card' };
    const key = (version: string) => [['testAI', endpoint], { input: { ...input, visualReviewVersion: version }, type: 'query' }] as const;
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const original = { hardException: true, visualReviewStatus: 'not_reviewed', reason: 'Base Set false lot' };
    try {
      cache.setQueryData(key(previous), original);
      expect(cache.getQueryData(key(current))).toBeUndefined();
      expect(cache.getQueryData(key(previous))).toEqual(original);
    } finally { cache.clear(); }
  });
});
