import { describe, expect, it } from 'vitest';
import { sportsCardProductFormat, isSportsCardBoxProduct } from '../shared/testAiSportsCardBoxPolicy';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { canonicalizeIdentityApprovalTarget } from '../shared/testAiIdentityApprovalTarget';
import { determineExplicitGradingState, titleCertificationCompany } from '../shared/testAiExplicitGradingState';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, withMetadataFieldComparisons, buildDeclaredIdentityReviews, sportsCardBoxTarget, sportsCardBoxInstruction, reconcileStructuredVisualReview, sportsCardUnopenedVisualScore, type VisualSourceReview } from './testAiVisualSourceFilter';

const itemDetails = { year: '1987', manufacturer: 'O-Pee-Chee', sport: 'Hockey', productFormat: 'Box', isGraded: 'No' };
const target = { title: '1987 O-Pee-Chee Hockey Box', category: 'sports_cards', itemType: 'unopened_product', itemDetails };
const metadata = buildVisualTargetMetadata(target);
const evidence = { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false,
  gradingLabelVisible: false, dateMatches: true, varietyMatches: true };
const review: VisualSourceReview = { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'Same printed box artwork, but complete offered contents have not been confirmed.', visualEvidence: evidence };

describe('Sports Card box policy and original evidence', () => {
  it.each(['Box', 'Wax Box', 'WAX-BOX', 'wax_box', 'Hobby Box', 'Retail Box', 'Blaster Box'])('canonicalizes the structured format %s without creating provider facts', format => {
    expect(sportsCardProductFormat(format)).toBe('box');
    const listing = { title: '1987 O-Pee-Chee Hockey Wax Box', itemDetails: { productFormat: format } };
    const original = structuredClone(listing);
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    const score = sportsCardUnopenedVisualScore(listing, metadata);
    expect(score.awards.filter(award => award.field === 'productFormat')).toMatchObject([{ awardedPoints: 20, source: 'structured' }]);
    const projected = withMetadataFieldComparisons(metadata, { ...listing, metadataScoreAwards: score.awards });
    expect(projected.metadataFieldComparisons.find(row => row.fieldKey === 'productFormat')).toMatchObject({
      targetValue: 'Box', candidateValue: format, status: 'match', rankingContribution: { awardedPoints: 20, sources: ['structured'] } });
    expect(withMetadataFieldComparisons(metadata, projected).metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);
    expect(listing).toEqual(original);
  });
  it.each(['Pack', 'Rack Pack', 'Case', 'Unspecified carton'])('keeps the form label %s soft for vision without awarding false box points', productFormat => {
    const listing = { title: '1987 O-Pee-Chee Hockey Product', itemDetails: { productFormat } };
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, listing).find(row => row.fieldKey === 'productFormat')?.status).toBe('soft_difference');
    expect(sportsCardUnopenedVisualScore(listing, metadata).awards.some(award => award.field === 'productFormat')).toBe(false);
  });
  it('resolves missing provider format from the independently offered box title and retains original Unknown', () => {
    const listing = { title: '1987 O-Pee-Chee Hockey Wax Box' };
    const score = sportsCardUnopenedVisualScore(listing, metadata);
    expect(score.awards.filter(award => award.field === 'productFormat')).toMatchObject([{ source: 'title', awardedPoints: 20 }]);
    const row = withMetadataFieldComparisons(metadata, { ...listing, metadataScoreAwards: score.awards }).metadataFieldComparisons.find(row => row.fieldKey === 'productFormat');
    expect(row).toMatchObject({ candidateValue: 'Box', status: 'match', titleDerivedStatus: 'match',
      candidateResolution: { state: 'resolved', source: 'title', originalValue: 'Unknown', value: 'Box' } });
    expect(row?.titleDerivedValue?.toLowerCase()).toContain('box');
    expect(listing).not.toHaveProperty('productFormat');
  });
  it.each(['sealed_box', 'box_set'])('does not disable required box identity for explicit %s without an optional format', itemType => {
    const boxed = buildVisualTargetMetadata({ ...target, title: '1987 O-Pee-Chee Hockey', itemType, itemDetails: { isGraded: 'No' } });
    expect(sportsCardBoxTarget(boxed)).toBe(true); expect(sportsCardBoxInstruction(boxed)).toContain('boxIdentityAssessment');
    expect(reconcileStructuredVisualReview(review, boxed).finalDecision).toBe('inconclusive');
  });
  it.each(['1993', '1994', '2026'])('keeps generic box terminology compatible in %s without inferring contents or sealing', year => {
    const md = buildVisualTargetMetadata({ ...target, title: `${year} Hockey Box`, itemDetails: { ...itemDetails, year } });
    expect(sportsCardBoxInstruction(md)).toContain('before 1994');
    expect(reconcileStructuredVisualReview(review, md).finalDecision).toBe('inconclusive');
  });
  it.each(['Pack', 'Case'])('does not require a box anchor for a genuine %s target', productFormat => {
    expect(isSportsCardBoxProduct('sports_cards', 'unopened_product', productFormat, '1987 Hockey Product')).toBe(false);
  });
  it.each([undefined, 'unresolved', 'form_or_presentation_only', 'invented'])('fails closed on a purported box MATCH with assessment %s', basis => {
    expect(reconcileStructuredVisualReview({ ...review, visualEvidence: { ...evidence, boxIdentityAssessment: basis as any } }, metadata).finalDecision).toBe('inconclusive');
  });
  it('does not borrow initial positive box evidence after a later deciding response omits it', () => {
    expect(reconcileStructuredVisualReview({ ...review, visualEvidence: { ...evidence, boxIdentityAssessment: 'same_product' }, visualAudit: {
      imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', retryStatus: 'performed', finalPass: 'high_resolution_retry',
      initialEvidence: { ...evidence, boxIdentityAssessment: 'same_product' }, finalEvidence: evidence,
    } }, metadata).finalDecision).toBe('inconclusive');
  });
  it('keeps independently observed artwork/issue-year conflicts negative despite framing-only prose', () => {
    expect(reconcileStructuredVisualReview({ ...review, finalDecision: 'no_match', verdict: 'mismatch',
      visualEvidence: { ...evidence, artworkMatches: false, boxIdentityAssessment: 'form_or_presentation_only' } }, metadata).finalDecision).toBe('no_match');
  });
  it.each(['BBCE AUTHENTIC', 'BBCE Authenticated', 'BBCE Authentication'])('extracts explicit box authentication from %s without inventing a numeric grade', phrase => {
    const title = `1986-87 O-PEE-CHEE WAX BOX GRETZKY BOX BOTTOM ${phrase}`;
    expect(titleCertificationCompany(title)).toBe('BBCE');
    expect(findMaterialMetadataConflicts(metadata, { title })).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'authenticationCompany', candidateValue: 'BBCE' }),
    ]));
    expect(determineExplicitGradingState({ title }, { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box', title }).state).toBe('unknown');
  });
  it.each(['BBCE tape', 'Not BBCE Authentic', 'BBCE Authentic style', 'BBCE Authenticated possible'])('does not turn packaging, negation or uncertainty into company evidence: %s', title => {
    expect(titleCertificationCompany(title)).toBe('');
  });
  it('keeps explicit BBCE authentication bound without canonical numeric/raw state and replay idempotent', () => {
    const input = { ...target, certificationCompany: 'BBCE', itemDetails: JSON.stringify(itemDetails) };
    const original = structuredClone(input);
    const canonical = canonicalizeIdentityApprovalTarget(input);
    expect(canonical.conflicts).toEqual([]);
    expect(canonical.fields).toMatchObject({ itemType: 'unopened product', certificationCompany: 'BBCE' });
    expect(canonical.fields).not.toHaveProperty('gradedState');
    expect(canonical.fields).not.toHaveProperty('isGraded');
    expect(canonical.fields).not.toHaveProperty('grade');
    const fields = canonical.fields;
    expect(canonicalizeIdentityApprovalTarget({ title: fields.title, category: fields.category, itemType: fields.itemType,
      certificationCompany: fields.certificationCompany, itemDetails: fields }).serialized).toBe(canonical.serialized);
    expect(determineExplicitGradingState({ certificationCompany: 'BBCE', isGraded: 'No' }, {
      category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box' }).state).toBe('raw');
    expect(input).toEqual(original);
  });
  it.each([
    { itemType: 'single_card', certificationCompany: 'BBCE' },
    { itemType: 'unopened_product', certificationCompany: 'PSA' },
    { itemType: 'unopened_product', certificationCompany: 'BBCE', grade: '10' },
  ])('preserves original numeric conflict observations while applying the actual target policy: %j', patch => {
    const input = { ...target, ...patch, itemDetails };
    const original = structuredClone(input);
    const canonical = canonicalizeIdentityApprovalTarget(input);
    const observed = determineExplicitGradingState({ isGraded: 'No', ...patch }, { category: 'sports_cards', itemType: patch.itemType, productFormat: 'Box' });
    expect(observed.state).toBe('conflicted');
    expect(observed.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'isGraded', state: 'raw', value: 'No' }),
      expect.objectContaining({ state: 'graded' }),
    ]));
    if (patch.itemType === 'single_card') {
      expect(canonical.conflicts).toContain('conflicting raw/graded state');
    } else {
      expect(canonical.conflicts).toEqual([]);
      expect(canonical.fields.certificationCompany).toBe(patch.certificationCompany);
      expect(canonical.fields).not.toHaveProperty('gradedState');
      expect(canonical.fields).not.toHaveProperty('isGraded');
      expect(canonical.fields).not.toHaveProperty('grade');
      const fields = canonical.fields;
      expect(canonicalizeIdentityApprovalTarget({ title: fields.title, category: fields.category, itemType: fields.itemType,
        certificationCompany: fields.certificationCompany, itemDetails: fields }).serialized).toBe(canonical.serialized);
    }
    expect(input).toEqual(original);
  });
  it.each(['single_card', 'set', undefined])('keeps independent top-level numeric contradictions blocked for non-unopened target %s', itemType => {
    const input = { ...target, itemType, grade: '10', itemDetails: { ...itemDetails, grade: '9' } };
    const original = structuredClone(input);
    const canonical = canonicalizeIdentityApprovalTarget(input);
    expect(canonical.conflicts).toContain('conflicting grade');
    expect(canonical.conflicts).toContain('conflicting raw/graded state');
    const observed = determineExplicitGradingState(input, { category: 'sports_cards', itemType, productFormat: 'Box' });
    expect(observed.state).toBe('conflicted');
    expect(observed.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'grade', value: '10', state: 'graded' }),
      expect.objectContaining({ field: 'itemDetails.grade', value: '9', state: 'graded' }),
      expect.objectContaining({ field: 'itemDetails.isGraded', value: 'No', state: 'raw' }),
    ]));
    expect(input).toEqual(original);
  });
  it.each(['unopened_product', 'Unopened Product', 'unopened-product'])('omits numerical fields for actual %s without changing opposed originals', itemType => {
    const input = { ...target, itemType, grade: '10', certificationCompany: 'BBCE',
      itemDetails: { ...itemDetails, grade: '9', gradedState: 'raw', isGraded: 'No' } };
    const original = structuredClone(input);
    const canonical = canonicalizeIdentityApprovalTarget(input);
    expect(canonical.conflicts).toEqual([]);
    expect(canonical.fields).toMatchObject({ itemType: 'unopened product', certificationCompany: 'BBCE' });
    for (const field of ['grade', 'gradedState', 'isGraded']) expect(canonical.fields).not.toHaveProperty(field);
    expect(determineExplicitGradingState(input, { category: 'sports_cards', itemType, productFormat: 'Box' }).state).toBe('conflicted');
    const fields = canonical.fields;
    expect(canonicalizeIdentityApprovalTarget({ title: fields.title, category: fields.category, itemType: fields.itemType,
      certificationCompany: fields.certificationCompany, itemDetails: fields }).serialized).toBe(canonical.serialized);
    expect(input).toEqual(original);
  });
  it('retains independent opposing authentication companies in an unopened canonical target', () => {
    const input = { ...target, certificationCompany: 'BBCE', itemDetails: { ...itemDetails, authenticationCompany: 'PSA' } };
    const original = structuredClone(input);
    expect(canonicalizeIdentityApprovalTarget(input).conflicts).toContain('conflicting certificationCompany');
    expect(input).toEqual(original);
  });
});
