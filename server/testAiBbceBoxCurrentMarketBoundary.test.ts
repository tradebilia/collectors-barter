import { describe, expect, it } from 'vitest';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { currentMarketContextAdmission, currentMarketContextGradingHold } from '../shared/testAiMarketContext';
import { buildMetadataFieldComparisons, buildVisualTargetMetadata } from './testAiVisualSourceFilter';

type Row = Record<string, any>;
const TITLE = '1987 Topps Baseball Wax Box (BBCE)';
const target = (patch: Row = {}, details: Row = {}) => buildVisualTargetMetadata({
  title: '1987 Topps Baseball Wax Box', category: 'sports_cards', itemType: 'unopened_product', isGraded: 'Unknown',
  fullItemDetails: { productFormat: 'Box', productType: 'Wax', year: '1987', authenticationCompany: 'BBCE', ...details },
  ...patch,
});
function row(metadata = target(), patch: Row = {}): Row {
  const candidate: Row = {
    sourceId: 'ebay_active', category: 'sports_cards', saleStatus: 'active', priceBasis: 'asking',
    title: TITLE, price: 143.95, currency: 'USD', isGraded: 'No', metadataMatchScore: 65, metadataMatchRank: 119,
    evidenceDisposition: 'context_only', imageUrl: 'https://example.test/bbce-box.jpg', visualReviewStatus: 'match',
    visualReviewFinalDecision: 'match', visualExecution: {
      version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
      identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
    },
    visualEvidence: { identityMatches: true, artworkMatches: true, boxIdentityAssessment: 'same_product',
      slabVisible: false, graderVisible: false, numericGradeVisible: false, rawOrLooseVisible: false },
    ...patch,
  };
  candidate.metadataFieldComparisons = buildMetadataFieldComparisons(metadata, candidate);
  return candidate;
}
const held = (candidate: Row) => {
  expect(currentMarketContextAdmission(candidate)).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(candidate).code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
  expect(summarizeCurrentMarketPrices([candidate])).toEqual({ count: 0, low: null, high: null, average: null });
};

describe('BBCE-only Sports Card box current-market grading boundary', () => {
  it('does not manufacture target grading from the native BBCE alias or rewrite original candidate No', () => {
    const candidate = row();
    const original = structuredClone(candidate);
    expect(candidate.metadataFieldComparisons).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'isGraded', targetValue: 'Unknown', candidateValue: 'No' }),
      expect.objectContaining({ fieldKey: 'certificationCompany', targetValue: 'BBCE' }),
    ]));
    expect(currentMarketContextGradingHold(candidate)).toBeNull();
    expect(currentMarketContextAdmission(candidate)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([candidate])).toEqual({ count: 1, low: 143.95, high: 143.95, average: 143.95 });
    expect(candidate).toEqual(original);
  });

  it.each(['Unknown', undefined])('does not coerce candidate grading %s to raw', isGraded => {
    const candidate = row(target(), { isGraded });
    expect(currentMarketContextGradingHold(candidate)).toBeNull();
    expect(currentMarketContextAdmission(candidate).eligible).toBe(true);
    expect(candidate.isGraded).toBe(isGraded);
    expect(candidate.metadataFieldComparisons.find((comparison: Row) => comparison.fieldKey === 'isGraded').targetValue).toBe('Unknown');
  });

  it('accepts target category from recorded metadata rather than requiring a top-level projection', () => {
    const candidate = row();
    delete candidate.category;
    candidate.metadataFieldComparisons.push({ fieldKey: 'category', targetValue: 'sports_cards', candidateValue: 'sports_cards', status: 'match' });
    expect(currentMarketContextGradingHold(candidate)).toBeNull();
  });

  it('uses actual approval target context when display context fields are omitted', () => {
    const candidate = row();
    delete candidate.category;
    candidate.metadataFieldComparisons = candidate.metadataFieldComparisons.filter((comparison: Row) => !['itemType', 'productFormat'].includes(comparison.fieldKey));
    candidate.identityApproval = { targetFields: { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box' } };
    expect(currentMarketContextGradingHold(candidate)).toBeNull();
  });

  it('does not guess Sports Cards context when the real row has no category', () => {
    const candidate = row();
    delete candidate.category;
    candidate.metadataFieldComparisons = candidate.metadataFieldComparisons.filter((comparison: Row) => comparison.fieldKey !== 'category');
    expect(currentMarketContextGradingHold(candidate)?.kind).toBe('conflict');
    held(candidate);
  });

  it('does not borrow the candidate Box title when target box context is absent', () => {
    const candidate = row();
    candidate.metadataFieldComparisons = candidate.metadataFieldComparisons.filter((comparison: Row) => !['itemType', 'productFormat'].includes(comparison.fieldKey));
    expect(currentMarketContextGradingHold(candidate)?.kind).toBe('conflict');
    held(candidate);
  });

  it.each(['box_set', 'sealed_box'])('recognizes explicit original target %s without optional format', itemType => {
    const candidate = row(target({ itemType }));
    candidate.metadataFieldComparisons = candidate.metadataFieldComparisons.filter((comparison: Row) => comparison.fieldKey !== 'productFormat');
    expect(currentMarketContextGradingHold(candidate)).toBeNull();
  });

  it('preserves original approval-target grading aliases not projected into the table', () => {
    const candidate = row();
    candidate.identityApproval = { targetFields: { isGraded: 'No', gradingStatus: 'Yes' } };
    expect(currentMarketContextGradingHold(candidate)?.kind).toBe('review');
    held(candidate);
  });

  it.each([
    ['explicit target Yes', { isGraded: 'Yes' }, {}],
    ['numeric target grade', { grade: '9' }, {}],
    ['other target grader', { certificationCompany: 'PSA' }, { authenticationCompany: 'PSA' }],
  ] as const)('preserves %s against candidate original No', (_name, patch, details) => {
    const candidate = row(target(patch, details));
    expect(currentMarketContextGradingHold(candidate)?.kind).toBe('conflict');
    held(candidate);
  });

  it.each([
    { isGraded: 'Yes' },
    { grade: '9' },
    { gradingCompany: 'PSA' },
    { details: { isGraded: 'Yes' } },
    { aspects: [{ name: 'Graded', value: 'Yes' }] },
    { localizedAspects: [{ name: 'Graded', value: 'Yes' }] },
    { structuredMetadata: [{ isGraded: 'No' }, { isGraded: 'Yes' }] },
  ])('retains independently graded or opposing original candidate evidence %j', patch => {
    held(row(target({ isGraded: 'No' }), patch));
  });

  it('retains opposing original target status aliases', () => {
    const candidate = row(target({ isGraded: 'Unknown' }, { isGraded: 'No', graded: 'Yes' }));
    held(candidate);
  });

  it.each([
    { title: '1987 Topps Wax Pack BBCE Certified', isGraded: 'Unknown' },
    { itemType: 'single_card', certificationCompany: 'BBCE', isGraded: 'Unknown' },
    { details: { itemType: 'single_card', certificationCompany: 'BBCE' }, isGraded: 'Unknown' },
    { title: `${TITLE} PSA 10`, isGraded: 'Unknown' },
    { title: `${TITLE} graded`, isGraded: 'Unknown' },
  ])('retains candidate-own non-box or independent graded evidence %j', patch => {
    expect(currentMarketContextGradingHold(row(target({ isGraded: 'No' }), patch))?.kind).toBe('conflict');
    held(row(target({ isGraded: 'No' }), patch));
  });

  it('does not treat a descriptive candidate Pack field as grading when its own title establishes Box', () => {
    const candidate = row(target({ isGraded: 'No' }), { productFormat: 'Pack', certificationCompany: 'BBCE' });
    expect(currentMarketContextGradingHold(candidate)).toBeNull();
    expect(candidate.isGraded).toBe('No');
  });

  it.each([
    ['sports single card', { itemType: 'single_card' }, {}],
    ['sports pack', { title: '1987 Topps Wax Pack' }, { productFormat: 'Pack' }],
    ['comic box', { category: 'comics', itemType: 'single_comic' }, {}],
  ] as const)('does not extend the exception to %s', (_name, patch, details) => {
    const candidate = row(target({ certificationCompany: 'BBCE', ...patch }, details),
      { category: ('category' in patch ? patch.category : undefined) ?? 'sports_cards' });
    expect(currentMarketContextGradingHold(candidate)?.kind).toBe('conflict');
    held(candidate);
  });

  it.each(['no_match', 'inconclusive'])('does not overwrite the model-owned final %s', finalDecision => {
    const candidate = row();
    candidate.visualReviewFinalDecision = finalDecision;
    candidate.visualExecution.identity.finalDecision = finalDecision;
    held(candidate);
  });

  it('does not admit a missing or failed deciding response', () => {
    const candidate = row();
    candidate.visualExecution.state = 'provider_failed';
    candidate.visualExecution.attempts[0].outcome = 'provider_failed';
    held(candidate);
  });

  it.each([
    { evidenceReasons: ['Grading state differs: target explicitly graded, candidate explicitly raw.'] },
    { valuationUse: { identityAdmission: { accepted: false, blockerCodes: ['CERTIFICATION_ADJACENT'] } } },
    { valuationUse: { sourceAdmission: { approvalFailure: { code: 'APPROVAL_GRADED_EVIDENCE_INCOMPLETE', detail: 'Required grading evidence remains unconfirmed.' } } } },
  ])('preserves independent authoritative holds %j', patch => {
    held(row(target(), patch));
  });

  it('does not clear a different actual grading-company comparison', () => {
    const candidate = row();
    candidate.metadataFieldComparisons.push({ fieldKey: 'gradingCompany', targetValue: 'PSA', candidateValue: 'BGS', status: 'different' });
    held(candidate);
  });

  it('does not remove an opposing BBCE company alias merely because target state is Unknown', () => {
    const candidate = row();
    candidate.metadataFieldComparisons.push({ fieldKey: 'gradingCompany', targetValue: 'BBCE', candidateValue: 'PSA', status: 'different' });
    expect(currentMarketContextGradingHold(candidate)?.kind).toBe('conflict');
    held(candidate);
  });
});
