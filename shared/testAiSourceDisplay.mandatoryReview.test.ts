import { describe, expect, it } from 'vitest';
import { dedupeCardsightProviderRows, removeOverlappingCardsightProviderRows, sourceVisualDisplayGroups } from './testAiSourceDisplay';
const base = { sourceId: 'cardsight_ai', id: 'provider-1', url: 'https://synthetic.invalid/one', imageUrl: 'https://synthetic.invalid/one.jpg' };
const reviewed = (decision: string, ordinal = 1) => ({ ...base, sourceEndpoint: 'marketplace', visualReviewFinalDecision: decision,
  visualReviewStatus: decision === 'no_match' ? 'mismatch' : decision, visualReviewRationale: `Actual ${decision} response`,
  evidenceDisposition: 'context_only', visualExecution: { version: 1, state: decision === 'inconclusive' ? 'dispatched_inconclusive' : 'completed',
    identity: { origin: 'visual', finalDecision: decision, decidingAttemptOrdinal: ordinal }, attempts: [{ ordinal, outcome: 'usable_review', candidateBinding: 'bound_to_request' }] } });

describe('Cardsight deciding visual fields are not economic or positivity projections', () => {
  for (const decision of ['match', 'no_match', 'inconclusive']) {
    it(`preserves completed ${decision} over an unreviewed pricing projection in either order`, () => {
      const actual = reviewed(decision);
      const pricing = { ...base, sourceEndpoint: 'pricing', listingType: 'auction', completed: true, saleStatus: 'completed',
        visualReviewFinalDecision: 'match', evidenceDisposition: 'valuation_eligible' };
      for (const rows of [[pricing, actual], [actual, pricing]]) {
        const result = dedupeCardsightProviderRows(rows);
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({ sourceEndpoint: 'pricing', completed: true, visualReviewFinalDecision: decision,
          visualExecution: actual.visualExecution, evidenceDisposition: 'context_only', visualReviewRationale: actual.visualReviewRationale });
      }
    });
  }

  it('uses later actual attempt order rather than Match positivity or pricing rank', () => {
    const match = { ...reviewed('match'), sourceEndpoint: 'pricing', completed: true };
    const later = reviewed('no_match', 2);
    expect(dedupeCardsightProviderRows([match, later])[0].visualReviewFinalDecision).toBe('no_match');
    expect(dedupeCardsightProviderRows([later, match])[0].visualReviewFinalDecision).toBe('no_match');
    expect(dedupeCardsightProviderRows([reviewed('no_match'), match])[0].visualReviewFinalDecision).toBe('no_match');
  });

  it('retains distinct image, occurrence, observation and provider IDs even with overlapping URLs', () => {
    for (const distinct of [ { imageUrl: 'https://synthetic.invalid/two.jpg' }, { imageUrls: [base.imageUrl, 'https://synthetic.invalid/back.jpg'] }, { metadataOriginOccurrenceKey: 'occurrence-b' },
      { observationId: 'observation-b' }, { id: 'provider-2' } ]) {
      const first = { ...reviewed('match'), metadataOriginOccurrenceKey: 'occurrence-a', observationId: 'observation-a' };
      const second = { ...first, ...distinct, visualReviewFinalDecision: 'no_match' };
      expect(dedupeCardsightProviderRows([first, second])).toHaveLength(2);
      expect(removeOverlappingCardsightProviderRows([first], [second])).toEqual([second]);
    }
  });

  it('does not revive a prior Match after a later real failed retry', () => {
    const first = reviewed('match');
    const failed = { ...reviewed('inconclusive', 2), visualExecution: { version: 1, state: 'timed_out', identity: { origin: 'none' },
      attempts: [{ ordinal: 1, outcome: 'usable_review', candidateBinding: 'bound_to_request' }, { ordinal: 2, outcome: 'timed_out' }] } };
    expect(dedupeCardsightProviderRows([first, failed])[0]).toMatchObject({ visualReviewFinalDecision: 'inconclusive', visualExecution: { state: 'timed_out' } });
  });

  it('does not arbitrarily merge an image-less projection into one of two conflicting image observations', () => {
    const first = reviewed('match');
    const second = { ...reviewed('no_match'), imageUrl: 'https://synthetic.invalid/other-image.jpg' };
    const unknown = { ...base, imageUrl: null, sourceEndpoint: 'pricing' };
    expect(dedupeCardsightProviderRows([first, second, unknown])).toHaveLength(3);
    expect(removeOverlappingCardsightProviderRows([first, second], [unknown])).toEqual([unknown]);
  });

  it('keeps alias chains pointing to the same merged occurrence', () => {
    const first = { ...base, recordId: 'record-a' };
    const second = { ...base, listingId: 'listing-b' };
    const third = { sourceId: 'cardsight_ai', recordId: 'record-a', imageUrl: null, title: 'Enriched title' };
    const fourth = { sourceId: 'cardsight_ai', listingId: 'listing-b', imageUrl: null, description: 'Captured description' };
    const rows = dedupeCardsightProviderRows([first, second, third, fourth]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recordId: 'record-a', listingId: 'listing-b', description: 'Captured description', title: 'Enriched title' });
  });

  it('merges actual reviewed context/legacy copies before hiding overlap in source display', () => {
    const pricing = { ...base, sourceEndpoint: 'pricing', completed: true, sourceEconomics: { policy: 'stage6-named-source-mapping-v1' } };
    const actual = reviewed('no_match');
    for (const data of [{ sales: [pricing], context: [actual] }, { sales: [pricing], visualReviewListings: [actual] }]) {
      const groups = sourceVisualDisplayGroups(data);
      expect(groups[0]).toHaveLength(1);
      expect(groups[0][0]).toMatchObject({ visualReviewFinalDecision: 'no_match', visualExecution: actual.visualExecution });
    }
  });

  it('retains all-held context-only Cardsight rows even without a mapped sales partition', () => {
    const actual = reviewed('no_match');
    expect(sourceVisualDisplayGroups({ context: [actual] }).flat()).toEqual([actual]);
  });
});
