import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { TestAiEvidenceReview, evidenceReviewCandidates, summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { MetadataComparisonTable, TestAiVisualComparison } from '../client/src/components/TestAiMetadataComparisonTable';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { reconcileCandidateFinalUse, stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
const item = { id: 1, title: 'Target LaserDisc', category: 'movies', itemType: 'individual_movie' };
const summary = normalizeTestAiEvidence(item, []);
const review = (sources: any[]) => renderToStaticMarkup(createElement(TestAiEvidenceReview, { item, side: 'left', summary, sources }));
const auditedReview = (row: any, valuationUse: any) => {
  const submitted = stampCandidateDisplayIntake([row], 'item_a', 'request-current');
  const outcome = { side: 'item_a' as const, requestRunId: 'request-current', analysisRunId: 'server-current', submitted,
    finalRows: [{ ...submitted[0], valuationUse: { ...valuationUse, auditRef: { side: 'item_a', analysisRunId: 'server-current', intakeOrdinal: 0, displayCorrelation: submitted[0].displayCorrelation, verifiedObservationId: submitted[0].observationId ?? null, sourceCorrelation: { metadataOriginOccurrenceKey: row.metadataOriginOccurrenceKey ?? null } } } }] };
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiEvidenceReview, { item, side: 'left', summary, sources: [{ id: 'mercari_sold_comps', label: 'Mercari Sold', packet: { listings: [submitted[0]] } }] }) }));
};
const receipt = { version: 1, state: 'completed', reasonCode: 'review_returned', hardExclusion: false, selectedForReview: true, identity: { origin: 'visual', result: 'mismatch', reviewVerdict: 'mismatch' }, attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] };
describe('Evidence Review is the complete candidate decision view', () => {
  it('renders candidates from raw retained records even when no analyzer records exist', () => {
    const html = review([{ id: 'mercari_sold_comps', label: 'Mercari Sold', packet: { listings: [{ title: 'Visible rejected candidate', evidenceDisposition: 'rejected_objective_conflict', evidenceReasons: ['Wrong format: DVD versus LaserDisc'] }] } }]);
    expect(html).toContain('Visible rejected candidate'); expect(html).toContain('Wrong format: DVD versus LaserDisc');
    expect(html).toContain('Evidence Review — candidate decisions'); expect(html).toContain('Target item'); expect(html).not.toContain('AI Field Completion');
  });
  it('shows a plain-English terminology key for final decision labels', () => {
    const html = review([]);
    expect(html).toContain('Terminology key');
    expect(html).toContain('Accepted for valuation');
    expect(html).toContain('Valuation not run');
    expect(html).toContain('Not accepted');
    expect(html).toContain('Not used');
    expect(html).toContain('Candidate');
    expect(html).toContain('Unknown');
    expect(html).toContain('aria-label="Evidence review terminology key"');
  });
  it('retains raw, pre-vision excluded, visual and context records without narrowing to matches', () => {
    const candidates = evidenceReviewCandidates({ id: 'sold_comps', label: 'eBay Sold', packet: { listings: [{ title: 'Primary row' }], preVisionExcludedListings: [{ title: 'Excluded row' }], visualReviewListings: [{ title: 'Visual row' }], context: [{ title: 'Context row' }] } });
    expect(candidates.map(row => row.title)).toEqual(expect.arrayContaining(['Primary row', 'Excluded row', 'Visual row', 'Context row'])); expect(candidates).toHaveLength(4);
  });
  it('retains specialist sales, context and nested auction records', () => {
    const rows = evidenceReviewCandidates({ id: 'goldin', label: 'Goldin', packet: { sales: [{ title: 'Sale' }], context: [{ title: 'Context' }], data: { auctions: [{ title: 'Auction' }] } } });
    expect(rows.map(row => row.title)).toEqual(expect.arrayContaining(['Sale', 'Context', 'Auction']));
  });
  it('shows one authoritative Cardsight observation when sealed and stale visual projections overlap', () => {
    const sealed = { sourceId: 'cardsight_ai', sourceAdapter: 'cardsight_ai', id: 'cardsight-record-1', saleId: 'cardsight-record-1',
      title: '1996 Topps Kobe Bryant #138 PSA 10', price: 120, currency: 'USD', date: '2026-11-01T00:00:00.000Z',
      sourceEndpoint: 'pricing', listingType: 'auction', completed: true, saleStatus: 'completed', priceBasis: 'realized',
      evidenceDisposition: 'valuation_eligible', visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
      visualExecution: { state: 'completed' }, sourceEconomics: { policy: 'stage6-named-source-mapping-v1' },
      provenance: { payloadHash: 'sealed-observation' } };
    const stale = { ...sealed, visualReviewStatus: 'not_reviewed', visualReviewFinalDecision: undefined,
      visualExecution: undefined, evidenceDisposition: 'context_only', provenance: undefined };
    const rows = evidenceReviewCandidates({ id: 'cardsight_ai', label: 'Cardsight.ai', packet: {
      sales: [sealed], context: [], visualReviewListings: [stale], visualFilter: { contextListings: [stale] },
    } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'cardsight-record-1', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible' });
  });
  it('shows one Cardsight row when an active listing is repeated in mapped, visual, and active-listing channels', () => {
    const active = { sourceId: 'cardsight_ai', id: 'cardsight-active-1', url: 'https://showme.cards/jeogFW2O',
      title: '1985 Topps Mark McGwire ROOKIE #401 PSA 10 GEM MINT', price: 6500, currency: null,
      sourceEndpoint: 'marketplace', listingType: 'fixed', completed: false, saleStatus: 'active',
      visualReviewStatus: 'match', visualReviewFinalDecision: 'match', visualExecution: { state: 'completed' } };
    const stale = { ...active, visualReviewStatus: 'not_reviewed', visualReviewFinalDecision: undefined, visualExecution: undefined };
    const rows = evidenceReviewCandidates({ id: 'cardsight_ai', label: 'Cardsight.ai', packet: {
      sales: [], context: [active], activeListings: [stale],
      visualReviewListings: [stale], visualFilter: { listings: [active], contextListings: [stale] },
    } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'cardsight-active-1', url: 'https://showme.cards/jeogFW2O', visualReviewStatus: 'match' });
  });
  it.each(['left', 'right'] as const)('renders all 59 Cardsight candidates by assigned rank on %s without changing intake order or receipts', (side) => {
    const ranks = [31, 32, ...Array.from({ length: 59 }, (_, index) => index + 1).filter(rank => rank !== 31 && rank !== 32)];
    const rows = ranks.map(rank => ({ sourceId: 'cardsight_ai', id: `rank-fixture-${rank}`,
      title: `Controlled ranked card ${rank}`, price: rank, currency: 'USD', completed: false,
      sourceEndpoint: 'pricing', listingType: 'fixed', saleStatus: 'active',
      metadataMatchRank: rank, metadataMatchScore: rank <= 30 ? 85 : 65,
      imageUrl: `https://example.test/ranked-card-${rank}.jpg`,
      visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'selection_excluded',
        selectedForReview: false, hardExclusion: false, attempts: [] },
    }));
    const source = { id: 'cardsight_ai', label: 'Cardsight.ai', packet: JSON.parse(JSON.stringify({
      context: rows, activeListings: [rows[0]], visualReviewListings: [rows[0], rows[1]],
    })) };
    const before = JSON.stringify(source);
    const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item, side, summary, sources: [source] }));
    const displayedRanks = [...html.matchAll(/Rank #(\d+)/g)].map(match => Number(match[1]));
    expect(displayedRanks).toEqual(Array.from({ length: 59 }, (_, index) => index + 1));
    expect((html.match(/data-candidate-card="true"/g) ?? []).length).toBe(59);
    expect(html).toContain('Final decisions — ranked candidates (59)');
    expect(html).toContain('Visual decision:');
    expect(html).toContain('No completed visual comparison');
    expect(html).not.toContain('USED IN VALUATION');
    expect(JSON.stringify(source)).toBe(before);
    // The same builder feeds the bounded audit intake, which must not be reordered.
    expect(evidenceReviewCandidates(source).map(row => row.metadataMatchRank)).toEqual(ranks);
  });
  it('uses the existing Cardsight rank, score and stable tie rules without dropping unranked records', () => {
    const row = (id: string, rank: unknown, score: number) => ({ sourceId: 'cardsight_ai', id,
      title: id, metadataMatchRank: rank, metadataMatchScore: score });
    const source = { id: 'cardsight_ai', label: 'Cardsight.ai', packet: { context: [
      row('Unranked card', null, 100), row('Third card', '3', 65), row('Second lower score', 2, 60),
      row('Second higher score', 2, 85), row('Second stable tie', 2, 85), row('Invalid rank card', 0, 10),
    ] } };
    const html = review([source]);
    const titles = [...html.matchAll(/<h4\b[^>]*>(.*?)<\/h4>/g)].map(match => match[1]);
    expect(titles).toEqual(['Second higher score', 'Second stable tie', 'Second lower score', 'Third card', 'Unranked card', 'Invalid rank card']);
    expect(evidenceReviewCandidates(source).map(row => row.id)).toEqual(source.packet.context.map(row => row.id));
  });
  it('preserves Hake’s completed visual receipt on the context-only final card path', () => {
    const reviewed = {
      sourceId: 'hakes', sourceLabel: 'Hake’s Auctions',
      title: 'TEENAGE MUTANT NINJA TURTLES (1988) - SHREDDER SERIES 1/10 BACK AFA 85 NM+',
      lotId: 'hakes-tmnt-shredder-1988', imageUrl: 'https://example.test/hakes-shredder.jpg',
      price: 750, currency: 'USD', evidenceDisposition: 'context_only', valuationEligible: false,
      visualReviewStatus: 'match', visualReviewRationale: 'The Shredder figure and AFA 85 holder match.',
      visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', hardExclusion: false,
        selectedForReview: true, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] },
    };
    const packet = { sales: [], context: [reviewed], visualReviewListings: [reviewed],
      visualFilter: { contextListings: [reviewed], status: 'completed', reviewedCount: 1 } };
    const candidates = evidenceReviewCandidates({ id: 'hakes', label: 'Hake’s Auctions', packet });
    expect(candidates).toHaveLength(1);
    const reconciled = reconcileCandidateFinalUse(candidates, null, { side: 'item_a', sourceId: 'hakes' });
    expect(reconciled[0]).toMatchObject({ price: 750, currency: 'USD', evidenceDisposition: 'context_only', valuationEligible: false,
      visualReviewStatus: 'match', visualExecution: { state: 'completed', identity: { result: 'match' } } });
    const html = review([{ id: 'hakes', label: 'Hake’s Auctions', packet }]);
    expect(html).toContain('USD 750');
    expect(html).not.toContain('No completed visual comparison');
    expect(html).toContain('Image match');
  });
  it('labels a completed visual match with no differences as reviewed', () => {
    const html = renderToStaticMarkup(createElement(TestAiVisualComparison, { listing: {
      visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
        identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] },
      visualReviewStatus: 'match', visualDifferences: [],
    } }));
    expect(html).toContain('No specific visual differences were recorded.');
    expect(html).not.toContain('No completed visual comparison');
  });
  it('collapses equivalent Hake’s sale projections when provider IDs disagree', () => {
    const base = { title: 'TEENAGE MUTANT NINJA TURTLES (1988) - SHREDDER SERIES 1/10 BACK AFA 85 NM+', price: 750, currency: 'USD', imageUrl: 'https://example.test/hakes-shredder.jpg' };
    const rows = evidenceReviewCandidates({ id: 'hakes', label: 'Hake’s Auctions', packet: { sales: [
      { ...base, lotId: 'lot-a', sourceRecordId: 'record-a' },
      { ...base, title: `  ${base.title}  `, lotId: 'lot-b', sourceRecordId: 'record-b' },
    ] } });
    expect(rows).toHaveLength(1);
  });
  it('shows Hake’s completed rows retained as context after the visual gate', () => {
    const rows = evidenceReviewCandidates({ id: 'hakes', label: 'Hake’s Auctions', packet: {
      sales: [],
      context: [{ title: 'Amazing Spider-Man #300 CGC 9.6 Signed by Stan Lee', price: 2580, currency: 'USD', evidenceDisposition: 'context_only', valuationEligible: false }],
      messages: ['3 passed completed-sale and identity checks; retained context-only after visual admission.'],
    } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: 'Amazing Spider-Man #300 CGC 9.6 Signed by Stan Lee', price: 2580, evidenceDisposition: 'context_only' });
  });
  it('does not collapse same-title independent rows into one', () => {
    expect(evidenceReviewCandidates({ id: 'mercari_sold_comps', label: 'Mercari', packet: { listings: [{ title: 'Same', price: 11 }, { title: 'Same', price: 11 }] } })).toHaveLength(2);
  });
  it('uses the authoritative Mercari final ledger instead of stale raw projections', () => {
    const final = { title: 'U2 - Rattle And Hum 2xLP Vinyl 1988', price: 21.79, saleId: 'server-row:0123456789abcdef0123456789abcdef', valuationEligible: true, evidenceDisposition: 'valuation_eligible', provenanceToken: 'signed-final' };
    const stale = { title: final.title, price: 21.79, saleId: null, valuationEligible: false, evidenceDisposition: 'context_only', mercariAdmissionBlockers: ['PROVENANCE_UNVERIFIED'] };
    const rows = evidenceReviewCandidates({ id: 'mercari_sold_comps', label: 'Mercari', packet: { audit: { ledger: [final] }, listings: [stale], visualFilter: { listings: [stale] } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ saleId: final.saleId, valuationEligible: true, evidenceDisposition: 'valuation_eligible', provenanceToken: 'signed-final' });
    expect(rows[0].mercariAdmissionBlockers).toBeUndefined();
  });
  it('does not display source-stage eligibility as actual valuation use', () => {
    const html = review([{ id: 'sold_comps', label: 'eBay Sold', packet: { listings: [{ title: 'Eligible', evidenceDisposition: 'valuation_eligible' }] } }]);
    expect(html).toContain('VALUATION NOT RUN'); expect(html).not.toContain('USED IN VALUATION'); expect(html).toContain('Final valuation analysis has not run yet; current valuation counts are 0.');
  });
  it('renders the reconciled final blocker on the card instead of stale Mercari date-exemption wording', () => {
    const html = auditedReview({ sourceId: 'mercari_sold_comps', requestedMode: 'sold', metadataOriginOccurrenceKey: 'mercari_sold_comps:run:occ:0', observationId: 'mercari-observation-0', title: 'Moonlighting', price: 11, currency: 'USD', visualExecution: { ...receipt, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } } }, {
      sourceAdmission: { verification: 'verified', blockerCodes: ['REQUIRED_APPROVAL_MISSING', 'INVALID_DATE'] },
      identityAdmission: { accepted: false },
      use: { code: 'REVIEW_REQUIRED', reasonCodes: ['MERCARI_UNDATED_QUALIFIED_EXCEPTION', 'REQUIRED_APPROVAL_MISSING', 'INVALID_DATE'] },
    });
    expect(html).toContain('Required server-final identity approval is missing or not bound to this target and image');
    expect(html).not.toContain('The sale date is missing, invalid, or future-dated');
    expect(html).not.toContain('No server-issued date-exception approval is attached');
  });
  it('states explicitly when final approval is missing visual identity confirmation', () => {
    const html = auditedReview({ sourceId: 'sold_comps', title: 'US Scott #595 1923 Unused', price: 170,
      metadataOriginOccurrenceKey: 'sold_comps:run:occ:0', observationId: 'sold-observation-0' }, {
      sourceAdmission: { verification: 'verified', blockerCodes: ['SOURCE_DISPOSITION_RESTRICTIVE', 'REQUIRED_APPROVAL_MISSING'],
        reasonDetails: ['Final approval rejected: APPROVAL_FACTS_OR_REVIEW_INVALID: visual identity confirmation was not established.'] },
      identityAdmission: { accepted: false },
      use: { code: 'REVIEW_REQUIRED', reasonCodes: ['SOURCE_DISPOSITION_RESTRICTIVE', 'REQUIRED_APPROVAL_MISSING'] },
    });
    expect(html).toContain('visual identity confirmation is missing, so this candidate cannot be used for valuation');
    expect(html).not.toContain('the sale record or visual review did not contain all required verified facts for approval');
  });
  it('summarizes only final primary-sales rows for the run-summary prices', () => {
    expect(summarizeUsedValuationPrices([
      { price: 11, currency: 'USD', valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } },
      { price: 25, currency: 'USD', valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } },
      { price: 999, currency: 'USD', valuationUse: { use: { code: 'CURRENT_SALES_DIAGNOSTIC_ONLY' } } },
      ])).toEqual({ count: 2, low: 11, high: 25, average: 18 });
  });
  it('summarizes active asking prices separately from sold valuation prices', () => {
    expect(summarizeCurrentMarketPrices([
      { sourceId: 'ebay_active', price: 19.99, currency: 'USD', visualReviewStatus: 'match', visualExecution: { ...receipt, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } } },
      { sourceId: 'ebay_active', price: 24.99, currency: 'USD', visualReviewStatus: 'mismatch' },
      { sourceId: 'sold_comps', price: 999, currency: 'USD' },
    ])).toEqual({ count: 1, low: 19.99, high: 19.99, average: 19.99 });
  });
  it('uses the card price fallbacks when an active listing supplies only currentPrice', () => {
    expect(summarizeCurrentMarketPrices([
      { sourceId: 'ebay_active', currentPrice: { value: '19.99', currency: 'USD' }, currency: 'USD', visualReviewStatus: 'match', visualExecution: { ...receipt, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } } },
    ])).toEqual({ count: 1, low: 19.99, high: 19.99, average: 19.99 });
  });
  it('includes an undispatched active asking price as context when the card labels it current-market context', () => {
    expect(summarizeCurrentMarketPrices([
      { sourceId: 'ebay_active', price: 200, currency: 'USD', saleStatus: 'active', evidenceDisposition: 'valuation_eligible', visualReviewStatus: 'not_reviewed' },
      { sourceId: 'ebay_active', price: 999, currency: 'USD', saleStatus: 'active', evidenceDisposition: 'valuation_eligible', visualReviewStatus: 'mismatch' },
    ])).toEqual({ count: 1, low: 200, high: 200, average: 200 });
  });
  it('counts confirmed active matches but excludes rough matches from current-market context', () => {
    expect(summarizeCurrentMarketPrices([
      { sourceId: 'ebay_active', price: 19.99, currency: 'USD', saleStatus: 'active', visualReviewStatus: 'match', visualExecution: { ...receipt, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } } },
      { sourceId: 'ebay_active', price: 24.99, currency: 'USD', saleStatus: 'active', visualReviewStatus: 'rough_match', visualExecution: { ...receipt, identity: { origin: 'visual', result: 'rough_match', reviewVerdict: 'rough_match' } } },
    ])).toEqual({ count: 1, low: 19.99, high: 19.99, average: 19.99 });
  });
  it('uses the signed sourceRole when a stale generic role says the row is sold evidence', () => {
    const active = {
      sourceId: 'ebay_active', sourceRole: 'asking_price_context', role: 'completed_sale',
      price: 29.99, currency: 'USD', saleStatus: 'active',
      visualReviewStatus: 'match',
      visualExecution: { ...receipt, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } },
    };
    expect(summarizeCurrentMarketPrices([active])).toEqual({ count: 1, low: 29.99, high: 29.99, average: 29.99 });
  });
  it('renders the current-market count and asking-price summary for active listings', () => {
    const html = review([{ id: 'ebay_active', label: 'eBay Active', packet: { listings: [{ title: 'Active listing', price: 19.99, currency: 'USD', saleStatus: 'active', visualReviewStatus: 'match', visualExecution: { ...receipt, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } } }, { title: 'Unmatched active listing', price: 24.99, currency: 'USD', saleStatus: 'active', visualReviewStatus: 'mismatch' }] } }]);
    expect(html).toContain('Current market context');
    expect(html).toContain('Prices from current market context');
    expect(html).toContain('Low Asking Price'); expect(html).toContain('$19.99');
    expect(html).toContain('High Asking Price'); expect(html).toContain('$19.99');
    expect(html).toContain('Average Asking Price'); expect(html).toContain('$19.99');
    expect(html).toContain('Based on 1 active listing');
    expect(html).toContain('These prices are context only');
  });
  it('renders the three valuation price labels and keeps them unavailable before final use', () => {
    const html = review([]);
    expect(html).toContain('Prices from items used in valuation'); expect(html).toContain('Low Price'); expect(html).toContain('High Price'); expect(html).toContain('Average Price'); expect(html).toContain('Based only on 0 candidates');
  });
  it('shows an explicit no-record state and source failure instead of a blank page', () => {
    const html = review([{ id: 'sold_comps', label: 'eBay Sold', status: 'error', message: 'Provider failed' }]);
    expect(html).toContain('No candidate records are available yet'); expect(html).toContain('Provider request failed — candidate count unavailable'); expect(html).toContain('Provider failed'); expect(html).not.toContain('zero marketplace matches');
  });
  it('shows the failure reason once in Source Results, not buried in a closed dropdown', () => {
    const message = 'The source request was not sent because it exceeded the client request-size limit.';
    const html = review([{ id: 'mercari_sold_comps', label: 'Mercari Sold', status: 'error', message }]);
    expect(html.split(message)).toHaveLength(2);
    expect(html.indexOf(message)).toBeGreaterThan(html.indexOf('Source results'));
    expect(html.indexOf(message)).toBeLessThan(html.indexOf('Evidence diagnostics'));
  });
  it('keeps source diagnostics collapsed by default', () => {
    const html = review([]); expect(html).toContain('Evidence diagnostics'); expect(html).not.toMatch(/<details[^>]*\sopen(?:=|\s|>)/);
  });
  it('actually replaces the old Evidence Review render path and mounts old source panels behind a closed audit', () => {
    const page = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
    expect(page).toContain('<TestAiEvidenceReview item={item}'); expect(page).toContain('Source and technical audit — queries, retrieval and provider details');
    expect(page).not.toContain('P0 evidence sufficiency ·'); expect(page).not.toContain('Source-stage treatment of selected sources');
    expect(page).not.toContain('function FieldCompletionPanel'); expect(page).not.toContain('<FieldCompletionPanel');
    expect(page).toContain('onSummaryChange?.(summary)'); expect(page).toContain('onCandidatePacket?.(source.id, data)');
    expect(page).toContain('Discogs reference selection');
  });
});
describe('Metadata and visual evidence are separate expandable sections', () => {
  it('keeps the metadata dropdown visible even when no fields were returned', () => {
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: {} }));
    expect(html).toContain('Full metadata comparison'); expect(html).toContain('No field comparison was returned');
  });
  it('keeps the full eight-column table while showing specific target/candidate visual observations below it', () => {
    const listing = { visualExecution: receipt, metadataFieldComparisons: [{ targetField: 'Format', targetValue: 'LaserDisc', candidateField: 'Format', candidateValue: 'DVD', titleDerivedValue: 'DVD', status: 'different' }], visualDifferences: [{ field: 'Disc format', targetObservation: 'LaserDisc sleeve', candidateObservation: 'DVD case', impact: 'Different physical format' }] };
    const metadata = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
    const visual = renderToStaticMarkup(createElement(TestAiVisualComparison, { listing }));
    expect((metadata.match(/<th /g) ?? []).length).toBe(8); expect(metadata).toContain('Potential Points'); expect(metadata).not.toContain('Visual comparison');
    expect(visual).toContain('Visual comparison'); expect(visual).toContain('LaserDisc sleeve'); expect(visual).toContain('DVD case'); expect(visual).not.toContain('Scored field');
  });
  it('does not claim a visual match or show stale differences when no visual response exists', () => {
    const html = renderToStaticMarkup(createElement(TestAiVisualComparison, { listing: { visualDifferences: [{ field: 'STALE', targetObservation: 'STALE OBSERVATION' }] } }));
    expect(html).toContain('No completed visual comparison'); expect(html).not.toContain('STALE'); expect(html).not.toContain('Visual match');
  });
  it('does not invent detailed differences for a vague mismatch', () => {
    const html = renderToStaticMarkup(createElement(TestAiVisualComparison, { listing: { visualExecution: receipt, visualReviewRationale: 'Different product somehow' } }));
    expect(html).toContain('did not record specific visual differences'); expect(html).not.toContain('Different product somehow');
  });
});
