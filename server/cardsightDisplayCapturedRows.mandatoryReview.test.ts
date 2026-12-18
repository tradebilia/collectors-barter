import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { sourceVisualDisplayGroups } from '../shared/testAiSourceDisplay';
import { TestAiCandidateStatus, selectTestAiVisualDisplayRows } from '../client/src/components/TestAiCandidateStatus';

const base = { sourceId: 'cardsight_ai', id: 'captured-id', url: 'https://synthetic.invalid/listing',
  metadataOriginOccurrenceKey: 'cardsight:run:occ:1', imageUrl: 'https://synthetic.invalid/image.jpg' };
describe('Cardsight captured deciding receipt through real rendered display chain', () => {
  it('renders completed image mismatch rather than an unreviewed positive pricing overlay', () => {
    const pricing = { ...base, sourceEndpoint: 'pricing', completed: true, listingType: 'auction', visualReviewFinalDecision: 'match', evidenceDisposition: 'valuation_eligible' };
    const actual = { ...base, sourceEndpoint: 'marketplace', visualReviewFinalDecision: 'no_match', visualReviewStatus: 'mismatch', evidenceDisposition: 'context_only',
      visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
        identity: { origin: 'visual', result: 'mismatch', reviewVerdict: 'mismatch', finalDecision: 'no_match', decidingAttemptOrdinal: 1 },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review', candidateBinding: 'bound_to_request' }] } };
    const data = JSON.parse(JSON.stringify({ sales: [pricing], context: [actual], visualReviewListings: [pricing] }));
    const rows = selectTestAiVisualDisplayRows(sourceVisualDisplayGroups(data));
    expect(rows).toHaveLength(1);
    expect(rows[0].visualReviewFinalDecision).toBe('no_match');
    const html = renderToStaticMarkup(React.createElement(TestAiCandidateStatus, { listing: rows[0] }));
    expect(html).toContain('Image mismatch');
    expect(html).toContain('Completed response');
    expect(html).not.toContain('Source eligible — final analysis not run');
  });
});
