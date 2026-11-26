import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiEvidenceReview, summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { buildMetadataFieldComparisons, buildVisualTargetMetadata, prepareUniversalVisualCandidates } from './testAiVisualSourceFilter';

const title = 'Antique US Stamp Scott #572 U.S. Capitol 1923 Mint H OG';
const receipt = (verdict = 'match', hardExclusion = false): any => ({
  version: 1, state: 'completed', reasonCode: 'review_returned', hardExclusion, selectedForReview: true,
  identity: { origin: 'visual', result: verdict === 'match' ? 'match' : 'manual_unknown', reviewVerdict: verdict },
  attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
});
const targetMetadata = (state = 'Yes', category = 'stamps') => buildVisualTargetMetadata({
  title: 'US Scott #572', category, itemType: 'single_stamp', isGraded: state,
  grade: state === 'Yes' ? '90' : undefined, certificationCompany: state === 'Yes' ? 'PSE' : undefined,
  fullItemDetails: { isGraded: state, scottNumber: '572', country: 'United States', year: 1923 },
});
const row = (patch: Record<string, any> = {}): any => ({
  sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', title, price: 30, currency: 'USD',
  metadataMatchScore: 82, evidenceDisposition: 'context_only', visualReviewStatus: 'match', visualExecution: receipt(), ...patch,
});
const excluded = (candidate: any, kind: 'conflict' | 'review', detail?: string) => {
  const decision = candidateFinalDecision(candidate);
  expect(decision.code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
  expect(decision.label).toBe(kind === 'conflict' ? 'NOT USED — HARD EXCLUSION' : 'NOT USED — REVIEW REQUIRED');
  if (detail) expect(decision.reason).toContain(detail);
  expect(summarizeCurrentMarketPrices([candidate])).toEqual({ count: 0, low: null, high: null, average: null });
};

describe('Current Market Context grading compatibility boundary', () => {
  it.each([['Yes', 'No'], ['No', 'Yes']])('blocks target graded=%s versus candidate graded=%s despite a stale visual match', (targetState, candidateState) => {
    const candidate = row({ isGraded: candidateState });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(targetState), candidate);
    excluded(candidate, 'conflict', 'Grading status');
  });
  it.each(['ebay_active', 'hipstamp_active', 'mercari_active'])('applies the same graded/raw boundary to %s active asks', sourceId => {
    const candidate = row({ sourceId, isGraded: 'No' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'conflict');
  });
  it('does not let a final REVIEW_REQUIRED projection erase the previsual grading hold', () => {
    const reason = prepareUniversalVisualCandidates([{ title, isGraded: 'No' }], targetMetadata()).contextReasons.get(0);
    excluded(row({ evidenceReasons: [reason], visualExecution: { ...receipt(), hardExclusion: true },
      valuationUse: { sourceAdmission: { verification: 'unverified' }, use: { code: 'REVIEW_REQUIRED', reasonCodes: ['PROVENANCE_UNVERIFIED'] } },
    }), 'conflict', 'target is explicitly graded');
  });
  it.each(['GRADE_ADJACENT', 'CERTIFICATION_ADJACENT'])('does not let a stale match overwrite authoritative %s', code => {
    excluded(row({ valuationUse: { sourceAdmission: { verification: 'verified' },
      identityAdmission: { accepted: false }, use: { code: 'SECONDARY_ONLY', reasonCodes: [code] } } }), 'review');
  });
  it('does not let a stale match overwrite a final hard exclusion', () => {
    excluded(row({ valuationUse: { sourceAdmission: { verification: 'verified', reasonDetails: ['Grading state differs: target is graded, candidate is raw.'] },
      use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: ['UNIVERSAL_IDENTITY_CONFLICT'] } } }), 'conflict');
  });
  it.each(['unreadable', 'rough_match'])('keeps a %s required-grade review out of the context summary and preserves the reason', verdict => {
    const rationale = 'Stamp identity matches but the required PSE numeric grade 90 cannot be verified.';
    const candidate = row({ visualReviewStatus: verdict, visualExecution: receipt(verdict), visualReviewRationale: rationale,
      valuationUse: { sourceAdmission: { verification: 'verified', reasonDetails: [rationale] }, identityAdmission: { accepted: false },
        use: { code: 'REVIEW_REQUIRED', reasonCodes: ['REQUIRED_APPROVAL_MISSING'] } } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review', rationale);
  });
  it('holds an undispatched candidate whose grading compatibility is unknown rather than inferring raw from its photo', () => {
    const candidate = row({ visualReviewStatus: 'not_reviewed', visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'candidate_image_unavailable', attempts: [] }, imageUrl: 'https://example.test/exposed-stamp.jpg' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review', 'grading');
  });
  it('does not turn a PSE date without a genuine grade into comparable context', () => {
    const candidate = row({ title: `${title} PSE (09/13)`, visualReviewStatus: 'unreadable', visualExecution: receipt('unreadable'),
      visualReviewRationale: 'PSE certificate date is stated, but the numeric grade is unknown.' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
  it('preserves a confirmed PSE certificate-grade match even when the Stamp is exposed', () => {
    const candidate = row({ title: 'US Scott #572 1923 XF 90 Grade PSE Cert',
      visualReviewRationale: 'Stamp identity matches; PSE grade 90 is explicitly declared in the title.',
      visualEvidence: { identityMatches: true, artworkMatches: true, slabVisible: false, gradingLabelVisible: false,
        graderVisible: false, numericGradeVisible: false, gradeMatches: false, rawOrLooseVisible: true } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([candidate])).toEqual({ count: 1, low: 30, high: 30, average: 30 });
  });
  it('preserves a visible graded match when title/metadata grade facts are missing', () => {
    const candidate = row({ visualReviewRationale: 'The certificate clearly shows PSE grade 90 and the Stamp identity matches.',
      visualEvidence: { identityMatches: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true,
        slabVisible: true, gradingLabelVisible: true, rawOrLooseVisible: false } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('preserves raw-versus-raw confirmed context', () => {
    const candidate = row({ isGraded: 'No' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata('No'), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('keeps excluded asking prices from changing a valid context low/high/average', () => {
    const invalid = row({ price: 1, isGraded: 'No' });
    invalid.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), invalid);
    const valid = row({ price: 300, title: 'US Scott #572 PSE 90', isGraded: 'Yes' });
    valid.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), valid);
    expect(summarizeCurrentMarketPrices([invalid, valid])).toEqual({ count: 1, low: 300, high: 300, average: 300 });
  });
  it('does not change completed-sale or historic-context decisions', () => {
    expect(candidateFinalDecision(row({ sourceId: 'sold_comps', saleStatus: 'completed', priceBasis: 'sold',
      valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } })).code).toBe('CURRENT_SALES_PRIMARY');
    expect(candidateFinalDecision(row({ valuationUse: { use: { code: 'HISTORIC_MARKET_CONTEXT', historicCurrency: 'USD', historicPrice: 100 } } })).code).toBe('HISTORIC_MARKET_CONTEXT');
  });
  it.each(['Is Graded', 'Graded', 'Grading Status', 'Grading State'])('recognizes labels-only %s with contrary title-derived state', targetField => {
    excluded(row({ metadataFieldComparisons: [{ targetField, targetValue: 'Yes', candidateValue: 'Unknown',
      titleDerivedValue: 'No (inferred from title)', titleDerivedStatus: 'different', status: 'different' }] }), 'conflict');
  });
  it('holds contradictory structured grading declarations even when a stale match exists', () => {
    excluded(row({ metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'Yes',
      candidateValue: 'Conflicted (isGraded=No; grade=90)', titleDerivedValue: 'Yes (inferred from title)', status: 'unknown' }] }), 'review', 'conflicting');
  });
  it('preserves a reason-less objective hold even when the final projection says review required', () => {
    excluded(row({ evidenceDisposition: 'rejected_objective_conflict',
      valuationUse: { sourceAdmission: { verification: 'unverified' }, use: { code: 'REVIEW_REQUIRED' } } }), 'conflict');
  });
  it('shows a recorded Stamp status conflict before an unknown-grading review', () => {
    const stampConflict = 'Stamp mint/used status differs: target explicitly declares Unused, but the candidate explicitly declares Used.';
    const candidate = row({ evidenceDisposition: 'rejected_objective_conflict', evidenceReasons: [stampConflict],
      isGraded: 'Unknown', visualReviewStatus: 'not_reviewed', visualExecution: {
        version: 1, state: 'not_dispatched', reasonCode: 'declared_identity_conflict', hardExclusion: true, attempts: [],
      }, valuationUse: { use: { code: 'REVIEW_REQUIRED' }, sourceAdmission: { verification: 'unverified' } } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata('No'), candidate);
    const decision = candidateFinalDecision(candidate);
    expect(decision.code).toBe('HARD_EXCLUDED');
    expect(decision.reason).toContain('Stamp mint/used status differs');
    expect(decision.reason).not.toContain('Required grading compatibility is not confirmed');
  });
  it('keeps a raw target with unknown candidate grading eligible for visual preparation', () => {
    const candidate = row({ title: 'Canada Stamp Scott #14 1c Queen Victoria 1859 Used', isGraded: 'Unknown' });
    const prepared = prepareUniversalVisualCandidates([candidate], targetMetadata('No'));
    expect(prepared.contextReasons.has(0)).toBe(false);
    expect(prepared.contextCodes.has(0)).toBe(false);
  });
  it('honors grading blockers stored only in the final identity admission', () => {
    excluded(row({ valuationUse: { identityAdmission: { accepted: false, blockerCodes: ['GRADE_ADJACENT'] },
      sourceAdmission: { verification: 'verified' }, use: { code: 'SECONDARY_ONLY', reasonCodes: [] } } }), 'review');
  });
  it.each(['APPROVAL_GRADED_EVIDENCE_INCOMPLETE', 'APPROVAL_UNGRADED_STATE_UNCONFIRMED'])('honors final %s instead of trusting a stale image match', code => {
    excluded(row({ valuationUse: { sourceAdmission: { verification: 'verified', approvalFailure: { code, detail: 'Required grading evidence remains unconfirmed.' } },
      identityAdmission: { accepted: false }, use: { code: 'REVIEW_REQUIRED' } } }), 'review', 'grading');
  });
  it('does not borrow an earlier grading match when the deciding high-resolution review is unreadable', () => {
    const candidate = row({ visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', retryVerdict: 'unreadable',
      initialEvidence: { gradeMatches: true, numericGradeVisible: true }, finalEvidence: { numericGradeVisible: false } } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
  it('keeps an unknown required-grade review out even when only the rationale carries the requirement', () => {
    excluded(row({ visualReviewStatus: 'unreadable', visualExecution: receipt('unreadable'),
      visualReviewRationale: 'The required grade cannot be verified from this listing.' }), 'review', 'required grade');
  });
  it('does not add a grading requirement to Disney Pins from obsolete grading fields', () => {
    const candidate = row({ category: 'disney_pins', metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'Yes', candidateValue: 'No', status: 'different' }] });
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('preserves compatible raw grading states in ordinary unreviewed asking context', () => {
    const candidate = row({ isGraded: 'No', visualReviewStatus: 'not_reviewed',
      visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'workflow_context_only', attempts: [] } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata('No'), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT');
  });
  it('renders the excluded candidate and exact conflict while current-context count and prices remain empty', () => {
    const candidate = row({ isGraded: 'No' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    const item = { title: 'US Scott #572 PSE 90', category: 'stamps', itemType: 'single_stamp' };
    const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item, side: 'left',
      summary: normalizeTestAiEvidence(item, []), sources: [{ id: 'ebay_active', label: 'eBay Active', packet: { listings: [candidate] } }] }));
    expect(html).toContain(title);
    expect(html).toContain('data-final-decision-code="ACTIVE_GRADING_CONFLICT"');
    expect(html).toContain('NOT USED — HARD EXCLUSION');
    expect(html).toContain('Grading status differs');
    expect(html).toMatch(/>0<\/p><p[^>]*>Current market context<\/p>/);
    expect(html).not.toContain('Based on 1 active listing');
    expect(html).not.toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"');
  });
  it('does not throw or infer compatibility from malformed optional metadata arrays', () => {
    expect(() => candidateFinalDecision(row({ metadataFieldComparisons: [null, false], evidenceReasons: {},
      preVisionExclusionReasons: 'not a list', valuationUse: { use: { reasonCodes: {} }, sourceAdmission: { reasonDetails: {} } } }))).not.toThrow();
  });
  it('does not treat a bare match as grading proof when the candidate declares no grade or certifier', () => {
    const candidate = row({ visualReviewRationale: 'The stamp design is the same.' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
  it('does not treat a bare match plus PSE certificate date as numeric grading proof', () => {
    const candidate = row({ title: `${title} PSE (09/13)`, visualReviewRationale: 'The stamp design is the same.' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
  it('allows a verified final approval to supply grading proof omitted from display metadata', () => {
    const candidate = row({ valuationUse: { identityAdmission: { accepted: true, serverFinalApprovalVerified: true },
      sourceAdmission: { verification: 'verified' }, use: { code: 'CONTEXT_ONLY', reasonCodes: ['NOT_COMPLETED'] } } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('does not borrow positive initial label pixels when the retry lacks grading proof', () => {
    const candidate = row({ visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', retryVerdict: 'match',
      initialEvidence: { graderVisible: true, numericGradeVisible: true, gradeMatches: true }, finalEvidence: { identityMatches: true } } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
  it('does not use unbound display grading pixels when deciding retry evidence is missing', () => {
    const pixels = { graderVisible: true, numericGradeVisible: true, gradeMatches: true };
    const candidate = row({ title: 'US Scott #572', visualEvidence: pixels,
      visualExecution: { ...receipt(), attempts: [
        { ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' },
        { ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' },
      ] },
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', retryVerdict: 'match',
        initialEvidence: pixels } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
  it('accepts required grading proof explicitly attached to the deciding retry', () => {
    const candidate = row({ visualExecution: { ...receipt(), attempts: [...receipt().attempts,
      { ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' }] },
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', retryVerdict: 'match',
      finalEvidence: { graderVisible: true, numericGradeVisible: true, gradeMatches: true } } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('preserves declared PSE certificate-grade facts after a match retry without slab pixels', () => {
    const candidate = row({ title: 'US Scott #572 1923 XF 90 Grade PSE Cert',
      visualExecution: { ...receipt(), attempts: [...receipt().attempts,
        { ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' }] },
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', retryVerdict: 'match' } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it('keeps incompatible explicitly compared grades out of matching context despite a stale match', () => {
    const candidate = row({ title: 'US Scott #572 PSE 85', isGraded: 'Yes', grade: '85', gradingCompany: 'PSE' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'conflict');
  });
  it.each(['APPROVAL_GRADED_EVIDENCE_INCOMPLETE', 'APPROVAL_UNGRADED_STATE_UNCONFIRMED'])('honors reason-only final %s', code => {
    excluded(row({ valuationUse: { sourceAdmission: { reasonDetails: [`Final approval rejected: ${code}: Required grading evidence was not confirmed.`] },
      identityAdmission: { accepted: false }, use: { code: 'REVIEW_REQUIRED', reasonCodes: ['REQUIRED_APPROVAL_MISSING'] } } }), 'review');
  });
  it('recognizes an implicitly graded target from its grade and certifier when Is Graded is missing', () => {
    const metadata = buildVisualTargetMetadata({ title: 'US Scott #572', category: 'stamps', itemType: 'single_stamp', grade: '90', certificationCompany: 'PSE' });
    const candidate = row({ isGraded: 'No' });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(metadata, candidate);
    excluded(candidate, 'conflict');
  });
  it.each([{ grade: '85', gradingCompany: 'PSE' }, { grade: '90', gradingCompany: 'ASG' }])('preserves an undispatched grade/company conflict: %j', facts => {
    const candidate = row({ ...facts, isGraded: 'Yes', title: 'US Scott #572', visualReviewStatus: 'not_reviewed',
      visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'universal_pre_visual_hold', hardExclusion: false, attempts: [] } });
    const reason = prepareUniversalVisualCandidates([candidate], targetMetadata()).contextReasons.get(0);
    candidate.evidenceReasons = [reason];
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'conflict');
  });
  it.each(['Grade', 'Certification company'])('holds a conflicted %s field even with a stale match', targetField => {
    excluded(row({ metadataFieldComparisons: [{ targetField, targetValue: targetField === 'Grade' ? '90' : 'PSE',
      candidateValue: 'Conflicted (first=90; second=85)', status: 'unknown' }] }), 'review');
  });
  it('does not use a stale initial match receipt when the actual deciding initial verdict was unreadable', () => {
    const candidate = row({ visualAudit: { finalPass: 'initial', retryStatus: 'not_needed', initialVerdict: 'unreadable' } });
    candidate.metadataFieldComparisons = buildMetadataFieldComparisons(targetMetadata(), candidate);
    excluded(candidate, 'review');
  });
});
