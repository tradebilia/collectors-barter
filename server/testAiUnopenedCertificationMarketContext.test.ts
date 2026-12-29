import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { currentMarketContextAdmission, currentMarketContextGradingHold } from '../shared/testAiMarketContext';
import { isCertificationOnlyUnopenedProduct } from '../shared/testAiUnopenedProductCertification';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiEvidenceReview, summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';

const comparison = (fieldKey: string, targetValue: string, candidateValue = 'Unknown', status = 'unknown'): any => ({ fieldKey, targetField: fieldKey, targetValue, candidateValue, status });
const candidate = (patch: Record<string, any> = {}): any => ({
  sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', currency: 'USD', price: 40,
  title: 'Pokemon TCG SV01 Scarlet & Violet Base Build and Battle Box Sealed/New',
  comparisonTargetCategory: 'pokemon', imageUrl: 'https://example.test/build-battle.jpg',
  metadataMatchScore: 80, evidenceDisposition: 'context_only', visualRequirement: 'required',
  visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
  visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
    identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] },
  visualEvidence: { identityMatches: true, artworkMatches: true },
  metadataFieldComparisons: [comparison('itemType', 'unopened_product'), comparison('isGraded', 'no'),
    comparison('grade', 'Unknown'), comparison('gradingCompany', 'Unknown')],
  ...patch,
});

describe('explicit unopened-product certification-only current-market cohort', () => {
  it.each(['unopened_product', 'Unopened Product', 'UNOPENED-PRODUCT'])('recognizes only formatting-equivalent explicit target type %s', itemType => {
    expect(isCertificationOnlyUnopenedProduct(itemType)).toBe(true);
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', itemType), comparison('isGraded', 'No')] });
    expect(currentMarketContextGradingHold(row)).toBeNull();
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 40, high: 40, average: 40 });
  });
  it('does not require raw/loose or numerical-label pixels for the sealed box', () => {
    const row = candidate({ visualEvidence: { identityMatches: true, slabVisible: true, rawOrLooseVisible: false,
      gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false, gradeMatches: false } });
    expect(currentMarketContextGradingHold(row)).toBeNull();
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
  });
  it('does not treat legacy Is Graded or numeric Grade as unopened-product matching requirements', () => {
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'),
      comparison('isGraded', 'Yes', 'No', 'different'), comparison('grade', '10', '8', 'different')] });
    expect(currentMarketContextGradingHold(row)).toBeNull();
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('keeps original metadata intact while changing the cohort policy', () => {
    const row = candidate(); const before = JSON.stringify(row);
    currentMarketContextGradingHold(row); currentMarketContextAdmission(row); candidateFinalDecision(row);
    expect(JSON.stringify(row)).toBe(before);
  });
  it.each(['single_card', 'individual_game', '', 'Unknown', 'sealed_box', 'unopened_product_extra'])('does not exempt target type %s using the candidate box title', itemType => {
    expect(isCertificationOnlyUnopenedProduct(itemType)).toBe(false);
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', itemType), comparison('isGraded', 'No')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('review');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it('does not exempt an individual target because the candidate itself says unopened_product', () => {
    const row = candidate({ itemType: 'unopened_product', metadataFieldComparisons: [comparison('itemType', 'single_card'), comparison('isGraded', 'No')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('review');
  });
  it('does not allow contradictory target item-type declarations to scope an exemption', () => {
    const row = candidate({ identityApproval: { targetFields: { category: 'pokemon', itemType: 'single card' } },
      metadataFieldComparisons: [comparison('itemType', 'unopened_product'), comparison('isGraded', 'No')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('review');
  });
  it.each(['authenticationCompany', 'gradingCompany', 'certificationCompany'])('retains genuine %s company opposition', field => {
    const row = candidate({ comparisonTargetCategory: 'sports_cards', metadataFieldComparisons: [comparison('itemType', 'unopened_product'),
      comparison('isGraded', 'No'), comparison(field, 'BBCE', 'Other Authenticator', 'different')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('conflict');
    expect(candidateFinalDecision(row).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row]).count).toBe(0);
  });
  it('retains required unknown certification as a review hold, not an invented match', () => {
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'), comparison('authenticationCompany', 'BBCE')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('review');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it('retains actual authentication-state opposition', () => {
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'), comparison('authenticated', 'Yes', 'No', 'different')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('conflict');
  });
  it.each(['authenticationIncluded', 'authenticationStatus', 'isAuthenticated'])('retains actual %s opposition', field => {
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'), comparison(field, 'Yes', 'No', 'different')] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('conflict');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it.each(['malformed', 'conflicted', 'unresolved', 'bounded_out'])('cannot use a title company match to erase %s original evidence', state => {
    const company = { ...comparison('certificationCompany', 'CGC', 'Malformed'),
      titleDerivedValue: 'CGC', titleDerivedStatus: 'match', candidateResolution: { state } };
    const row = candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'), company] });
    expect(currentMarketContextGradingHold(row)?.kind).toBe('review');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it.each(['ambiguous', 'conflicted'])('holds typed %s company originals even if projected strings say Match', state => {
    const company = { ...comparison('authenticationCompany', 'CGC', 'CGC', 'match'),
      titleDerivedValue: 'CGC', titleDerivedStatus: 'match', candidateResolution: { state } };
    expect(currentMarketContextGradingHold(candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'), company] }))?.kind).toBe('review');
  });
  it('allows title evidence to fill genuinely missing certification company evidence', () => {
    const company = { ...comparison('certificationCompany', 'CGC'), titleDerivedValue: 'CGC', titleDerivedStatus: 'match', candidateResolution: { state: 'missing' } };
    expect(currentMarketContextAdmission(candidate({ metadataFieldComparisons: [comparison('itemType', 'unopened_product'), company] })).eligible).toBe(true);
  });
  it('does not make missing images and all absent review markers optional for an unopened target', () => {
    const row = candidate({ imageUrl: undefined, visualRequirement: undefined, visualReviewStatus: undefined,
      visualReviewFinalDecision: undefined, visualExecution: undefined, visualEvidence: undefined, visualAudit: undefined });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  });
  it('accepts independently matching certification without grading-state proof', () => {
    const row = candidate({ comparisonTargetCategory: 'sports_cards', metadataFieldComparisons: [comparison('itemType', 'unopened_product'),
      comparison('isGraded', 'No'), comparison('authenticationCompany', 'BBCE', 'BBCE', 'match')] });
    expect(currentMarketContextGradingHold(row)).toBeNull();
    expect(currentMarketContextAdmission(row).eligible).toBe(true);
  });
  it.each(['no_match', 'inconclusive'])('does not replace an actual deciding %s with Match', decision => {
    const row = candidate({ visualReviewFinalDecision: decision, visualExecution: { ...candidate().visualExecution,
      identity: { ...candidate().visualExecution.identity, finalDecision: decision } } });
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it('retains missing, failed or skipped visual reviews at an eighty-point score', () => {
    for (const state of ['not_dispatched', 'failed']) {
      const row = candidate({ visualReviewStatus: 'not_reviewed', visualReviewFinalDecision: undefined,
        visualExecution: { version: 1, state, reasonCode: 'candidate_image_unavailable', attempts: [] } });
      expect(currentMarketContextAdmission(row).eligible).toBe(false);
    }
  });
  it('retains independent hard, signing and financial holds', () => {
    for (const patch of [{ evidenceDisposition: 'rejected_objective_conflict' },
      { valuationUse: { identityAdmission: { accepted: false, blockerCodes: ['CATEGORY_IDENTITY_CONFLICT'] } } },
      { valuationUse: { sourceAdmission: { blockerCodes: ['HIGH_VALUE_PRICE_TOO_LOW'] } } }]) {
      expect(currentMarketContextAdmission(candidate(patch)).eligible).toBe(false);
    }
  });
  it('retains graded individual-card and sealed game grading requirements', () => {
    for (const [category, type] of [['pokemon', 'single_card'], ['video_games', 'individual_game']]) {
      const row = candidate({ comparisonTargetCategory: category, metadataFieldComparisons: [comparison('itemType', type),
        comparison('isGraded', 'Yes'), comparison('grade', '10'), comparison('gradingCompany', 'PSA')] });
      expect(currentMarketContextGradingHold(row)?.kind).toBe('review');
      expect(currentMarketContextAdmission(row).eligible).toBe(false);
    }
  });
  it('renders the actual matched active ask as current context, never as completed-sale valuation', () => {
    const row = candidate();
    const item = { title: 'Pokemon Scarlet & Violet Build & Battle Box', category: 'pokemon', itemType: 'unopened_product' };
    const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item, side: 'left',
      summary: normalizeTestAiEvidence(item, []), sources: [{ id: 'ebay_active', label: 'eBay Active', packet: { listings: [row] } }] }));
    expect(html).toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"');
    expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(html).not.toContain('USED IN VALUATION');
  });
});
