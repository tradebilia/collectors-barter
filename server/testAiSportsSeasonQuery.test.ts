import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { QueryClient } from '@tanstack/react-query';
import ts from 'typescript';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

const source = ts.createSourceFile('TestAI.tsx', readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function readVersion(name: string): string {
  let result = '';
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name
      && node.initializer && ts.isTemplateExpression(node.initializer)) {
      result = node.initializer.head.text;
      for (const span of node.initializer.templateSpans) {
        expect(ts.isIdentifier(span.expression) && span.expression.text).toBe('VISUAL_DECISION_CONTRACT_VERSION');
        result += VISUAL_DECISION_CONTRACT_VERSION + span.literal.text;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  expect(result).not.toBe('');
  return result;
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

describe('Sports season response query cache invalidation', () => {
  it.each([
    ['EBAY_VISUAL_REVIEW_VERSION', 'getEbayData', 'ebay', 'v2'],
    ['SOLD_COMPS_VISUAL_REVIEW_VERSION', 'getSoldCompsData', 'sold-comps', 'v3'],
  ])('does not reuse a pre-fix hard hold for %s', (name, endpoint, prefix, previous) => {
    const current = readVersion(name);
    expect(current).toBe(`${prefix}-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4${prefix === 'ebay' ? '-bbce-box-v6' : '-ba7'}`);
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
      expect(readVersion('SOLD_COMPS_VISUAL_REVIEW_VERSION')).toBe(`sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba7`);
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
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe('visual-final-decision-v6-sports-box-bottom');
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
  it('does not reuse the immediately prior Sold-Comps boxed-card-count false lot hold', () => {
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
      expect(readVersion('EBAY_VISUAL_REVIEW_VERSION')).toBe(`ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v6`);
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
