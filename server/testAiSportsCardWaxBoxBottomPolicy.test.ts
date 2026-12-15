import { describe, expect, it } from 'vitest';
import { SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION } from '../shared/testAiSportsCardBoxPolicy';
import { buildVisualTargetMetadata, reconcileStructuredVisualReview, sportsCardBoxInstruction } from './testAiVisualSourceFilter';

const metadata = (category = 'sports_cards', itemType = 'unopened_product', format = 'Box') => buildVisualTargetMetadata({
  title: '1987 O-Pee-Chee Hockey Box', category, itemType, certificationCompany: 'BBCE',
  itemDetails: JSON.stringify({ year: '1987', sport: 'Hockey', manufacturer: 'O-Pee-Chee', productFormat: format, isGraded: 'No' }) });
const evidence = { identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
  rawOrLooseVisible: true, slabVisible: false, gradingLabelVisible: false, boxIdentityAssessment: 'same_product' as const };
const review = { candidateIndex: 0, finalDecision: 'match' as const, verdict: 'match' as const, confidence: 'high' as const,
  rationale: 'Same year, manufacturer and sealed box product; different random bottom player printing is irrelevant.',
  visualEvidence: evidence, visualDifferences: [{ field: 'box-bottom printing', targetObservation: 'Patrick Roy bottom illustration',
    candidateObservation: 'Wayne Gretzky bottom illustration', impact: 'Random bottom printing within the same product, not a material identity difference.' }] };

describe('same-year wax-box bottom printing policy', () => {
  it('tells the reviewer random bottom printing is irrelevant to the identified box product', () => {
    expect(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION).toContain('WAX BOX BOTTOM PRINTING POLICY');
    expect(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION).toContain('random');
    expect(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION).toContain('BOX BOTTOM');
    expect(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION).toContain('inconclusive');
    expect(sportsCardBoxInstruction(metadata())).toContain(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION);
  });
  it.each([['comics', 'unopened_product', 'Box'], ['sports_cards', 'single_card', 'Box'], ['sports_cards', 'unopened_product', 'Pack']])('keeps the policy scoped to Sports Card boxes, not %s/%s/%s', (category, type, format) => {
    expect(sportsCardBoxInstruction(metadata(category, type, format))).not.toContain('WAX BOX BOTTOM PRINTING POLICY');
  });
  it('preserves the actual model MATCH with same_product despite bottom illustration differences', () => {
    expect(reconcileStructuredVisualReview(review, metadata())).toMatchObject({ finalDecision: 'match', verdict: 'match' });
  });
  it('never converts genuine unresolved or different contents to an automatic Match', () => {
    expect(reconcileStructuredVisualReview({ ...review, finalDecision: 'inconclusive', verdict: 'unreadable', visualEvidence: { ...evidence, boxIdentityAssessment: 'unresolved' } }, metadata()).finalDecision).toBe('inconclusive');
    expect(reconcileStructuredVisualReview({ ...review, finalDecision: 'no_match', verdict: 'mismatch', visualEvidence: { ...evidence, boxIdentityAssessment: 'different_identity_or_contents' } }, metadata()).finalDecision).toBe('no_match');
  });
  it('retains independently contradictory structured issue, identity and product-artwork facts', () => {
    for (const field of ['identityMatches', 'artworkMatches', 'dateMatches', 'varietyMatches'] as const) {
      expect(reconcileStructuredVisualReview({ ...review, visualEvidence: { ...evidence, [field]: false } }, metadata()).finalDecision).toBe('inconclusive');
    }
  });
});
