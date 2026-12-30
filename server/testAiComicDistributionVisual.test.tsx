import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn() }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));

import {
  buildVisualTargetMetadata, comicsSingleVisualScore, filterVisualSourceCandidates,
  normalizeSingleCandidateVisualReview, reconcileStructuredVisualReview,
  type VisualSourceReview,
} from './testAiVisualSourceFilter';
import { TestAiVisualComparison } from '../client/src/components/TestAiMetadataComparisonTable';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
const newsstand = { distribution: 'newsstand', indicator: 'uncrossed_upc',
  observation: 'Actual target lower-left cover box contains a normal uncrossed UPC; CGC holder barcode is separate.' };
const direct = { distribution: 'direct', indicator: 'art_box',
  observation: 'Actual candidate lower-left cover box contains the Spider-Man face instead of the cover UPC.' };
const unknown = { distribution: 'unknown', indicator: 'unreadable',
  observation: 'Glare and cropping obscure this actual cover distribution box; holder barcode cannot establish distribution.' };
const notApplicable = { distribution: 'not_applicable', indicator: 'no_distinct_editions',
  observation: 'This identified Golden Age issue predates distinct direct/newsstand distribution editions.' };
const pair = (target: Row = newsstand, candidate: Row = direct) => ({ target: { ...target }, candidate: { ...candidate } });
const sameEdition = () => pair(newsstand, { ...newsstand,
  observation: 'Independent candidate cover lower-left box has a clear uncrossed UPC; holder tracking ID differs.' });
const gradedEvidence = { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
  numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const review = (assessment: unknown = pair(), decision: Decision = 'match', patch: Row = {}): VisualSourceReview => ({
  candidateIndex: 0, finalDecision: decision,
  verdict: decision === 'no_match' ? 'mismatch' : decision === 'inconclusive' ? 'unreadable' : 'match',
  confidence: 'high', rationale: 'Controlled model decision: actual comic identity, cover, CGC grader and numeric grade inspected.',
  visualDifferences: [], visualEvidence: { ...gradedEvidence,
    ...(assessment === undefined ? {} : { comicDistributionAssessment: assessment }) },
  ...patch,
} as VisualSourceReview);
const missingReview = (decision: Decision = 'match', patch: Row = {}) => {
  const value = review(undefined, decision, patch);
  // Explicitly remove the assessment rather than using a default-parameter fixture.
  delete (value.visualEvidence as Row).comicDistributionAssessment;
  return value;
};
const normalize = (value: Row) => normalizeSingleCandidateVisualReview({ reviews: [value] }, 1, 0, true)[0];
const reply = (value: unknown) => ({ choices: [{ message: { content: JSON.stringify({ reviews: [value] }) } }] });
const requestText = (ordinal: number) => offline.model.mock.calls[ordinal - 1][0].messages
  .flatMap((message: Row) => Array.isArray(message.content) ? message.content : [])
  .filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');

function fixture(series = 'The Uncanny X-Men', issue = '221', grade = '9.8', year = '1987', publisher = 'Marvel') {
  const title = `${year} ${publisher} ${series} #${issue} CGC ${grade}`;
  const details = { comicTitle: series, issueNumber: issue, grade, gradingCompany: 'CGC',
    isGraded: 'Yes', publisher, publicationYear: year, printing: '1st Printing', quantity: 1 };
  const target = { title, category: 'comics', itemType: 'single_comic', grade,
    certificationCompany: 'CGC', fullItemDetails: { ...details, certificationNumber: 'TARGET-111111' } };
  const metadata = buildVisualTargetMetadata(target);
  const listing: Row = { title, category: 'comics', itemType: 'single_comic',
    imageUrl: 'https://example.test/comic-candidate.jpg', url: 'https://www.ebay.com/itm/336940169929',
    sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', price: 419.99, currency: 'USD',
    itemDetails: { ...details, certificationNumber: 'CANDIDATE-999999' } };
  return { target, metadata, listing };
}
const standard = fixture();
async function run(options: { fixture?: ReturnType<typeof fixture>; listing?: Row;
  metadata?: string; provider?: 'openai' | 'manus_forge'; sourceLabel?: string } = {}) {
  const context = options.fixture ?? standard;
  const listing = options.listing ?? context.listing;
  const original = structuredClone(listing);
  const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace',
    sourceLabel: options.sourceLabel ?? 'Offline eBay Active', visualProvider: options.provider ?? 'manus_forge',
    targetImageUrl: 'https://example.test/comic-target.jpg', targetMetadata: options.metadata ?? context.metadata,
    listings: [listing] });
  expect(listing).toEqual(original);
  const rows = [...result.listings, ...(result.contextListings ?? [])];
  expect(rows).toHaveLength(1);
  return { result, row: rows[0] as Row };
}
const renderVisual = (row: Row) => renderToStaticMarkup(<TestAiVisualComparison listing={row} />);
const renderCard = (row: Row) => renderToStaticMarkup(
  <TestAiCandidateMasterList listings={[row]} sourceLabel="Offline Comics" reconciled />,
);
function expectLatest(row: Row, ordinal: number, outcome = 'usable_review') {
  expect(row.visualExecution.attempts.at(-1)).toMatchObject({ ordinal, outcome });
  expect(row.visualExecution.identity.decidingAttemptOrdinal).toBe(ordinal);
}
function expectHeld(row: Row) {
  expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(row).code).not.toMatch(/^(?:ACTIVE_MARKET_CONTEXT|CURRENT_SALES_PRIMARY|HISTORIC_MARKET_CONTEXT|MATCH_BEFORE_ANALYSIS)/);
  expect(renderCard(row)).not.toContain('USED IN VALUATION');
}
function expectDistributionConflict(row: Row) {
  expect(row).toMatchObject({ visualReviewFinalDecision: 'no_match', visualReviewStatus: 'mismatch',
    hardException: true, valuationEligible: false, evidenceDisposition: 'rejected_objective_conflict',
    visualExecution: { hardExclusion: true, identity: { origin: 'visual', result: 'mismatch', finalDecision: 'no_match' } } });
  expect(row.visualDifferences).toEqual(expect.arrayContaining([expect.objectContaining({
    field: 'comic_distribution_edition', impact: expect.stringMatching(/material.*distribution.*conflict/i),
  })]));
  expect(row.visualReviewRationale).toMatch(/distribution.*differs.*target.*(?:Direct Edition|Newsstand).*candidate.*(?:Direct Edition|Newsstand)/i);
  expect(row.visualAdmissionReason).toMatch(/distribution.*differs/i);
  expect(candidateFinalDecision(row)).toMatchObject({ code: 'VISUAL_MATERIAL_CONFLICT', label: 'NOT USED — HARD EXCLUSION' });
  expectHeld(row);
}

beforeEach(() => {
  vi.clearAllMocks();
  offline.model.mockReset();
  offline.fetch.mockImplementation(() => { throw new Error('No external fetch permitted in comic distribution tests'); });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => { expect(offline.fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe('actual native comic distribution normalization and reconciliation', () => {
  it('preserves complete literal per-image evidence and pins the response to the actual candidate', () => {
    const input = review(pair(), 'match', { candidateIndex: 938 });
    const before = structuredClone(input);
    const normalized = normalize(input);
    expect(normalized.candidateIndex).toBe(0);
    expect((normalized.visualEvidence as Row).comicDistributionAssessment).toEqual(pair());
    expect(normalized.finalDecision).toBe('match');
    expect(reconcileStructuredVisualReview(normalized, standard.metadata).finalDecision).toBe('no_match');
    expect(input).toEqual(before);
  });

  it.each([
    ['missing candidate', { target: newsstand }],
    ['missing target', { candidate: direct }],
    ['nonliteral distribution', pair(newsstand, { ...direct, distribution: 'Direct' })],
    ['blank observation', pair(newsstand, { ...direct, observation: '   ' })],
    ['overlong observation', pair(newsstand, { ...direct, observation: 'x'.repeat(401) })],
    ['array instead of pair', [newsstand, direct]],
  ])('holds malformed %s without manufacturing a distribution conflict', (_label, assessment) => {
    const normalized = normalize(review(assessment));
    expect((normalized.visualEvidence as Row).comicDistributionAssessment).toBeUndefined();
    const reconciled = reconcileStructuredVisualReview(normalized, standard.metadata);
    expect(reconciled).toMatchObject({ finalDecision: 'inconclusive', verdict: 'unreadable' });
    expect(reconciled.visualDifferences ?? []).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'comic_distribution_edition' }),
    ]));
  });

  it('holds unknown, incompatible basis and one-sided not-applicable in either direction, not as hard opposition', () => {
    for (const assessment of [pair(newsstand, unknown), pair(unknown, direct), pair(newsstand, notApplicable),
      pair(notApplicable, direct), pair(newsstand, { ...direct, indicator: 'uncrossed_upc' }),
      pair({ ...newsstand, indicator: 'art_box' }, direct), pair(direct, { ...direct, indicator: 'other' })]) {
      const reconciled = reconcileStructuredVisualReview(normalize(review(assessment)), standard.metadata);
      expect(reconciled).toMatchObject({ finalDecision: 'inconclusive', verdict: 'unreadable' });
      expect(reconciled.visualDifferences ?? []).toEqual([]);
    }
  });

  it.each([['newsstand to direct', pair()], ['direct to newsstand', pair(direct, newsstand)]])
  ('uses independent %s observations even when the provider says Match', (_label, assessment) => {
    const value = reconcileStructuredVisualReview(normalize(review(assessment)), standard.metadata);
    expect(value).toMatchObject({ finalDecision: 'no_match', verdict: 'mismatch' });
    expect(value.visualDifferences?.[0]).toMatchObject({ field: 'comic_distribution_edition',
      targetObservation: expect.stringContaining(assessment.target.observation),
      candidateObservation: expect.stringContaining(assessment.candidate.observation) });
  });

  it.each(['no_match', 'inconclusive'] as const)('compatible evidence never upgrades provider %s', decision => {
    expect(reconcileStructuredVisualReview(normalize(review(sameEdition(), decision)), standard.metadata).finalDecision).toBe(decision);
  });
});

describe('native single-comic distribution source controls and compatible copies', () => {
  it.each([
    ['eBay Active', 'ebay_active', 'active', 'asking'],
    ['Mercari', 'mercari_sold_comps', 'completed', 'sold'],
    ['Sold', 'sold_comps', 'completed', 'sold'],
    ["Hake's", 'hakes', 'completed', 'closed'],
    ['Goldin', 'goldin', 'completed', 'closed'],
  ])('hard-excludes the actual 1987 Marvel Uncanny X-Men 221 CGC 9.8 opposition through %s', async (label, sourceId, saleStatus, priceBasis) => {
    offline.model.mockResolvedValue(reply(review(pair())));
    const listing: Row = { ...standard.listing, sourceId, saleStatus, priceBasis,
      ...(sourceId === 'mercari_sold_comps'
        ? { title: 'Marvel CGC 9.8 The Uncanny X-Men 221 Comic Book' } : {}) };
    const { result, row } = await run({ listing, sourceLabel: `Offline ${label}` });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expectDistributionConflict(row);
    expectLatest(row, 1);
    expect(row.visualAudit).toMatchObject({ finalPass: 'initial', retryStatus: 'not_needed' });
    expect(result.listings).toEqual([]);
    expect(result.contextListings).toHaveLength(1);
    expect(row).toMatchObject({ title: listing.title, price: 419.99, currency: 'USD', sourceId });
    expect(row.itemDetails).toEqual(listing.itemDetails);
    expect(row.metadataMatchScore).toBe(comicsSingleVisualScore(listing, standard.metadata).score);
    expect(row.metadataScoreAwards).toEqual(comicsSingleVisualScore(listing, standard.metadata).awards);
    expect(row.identityApproval).toBeUndefined();
    expect(row.itemDetails.distributionType).toBeUndefined();
    expect((row.visualEvidence as Row).comicDistributionAssessment).toEqual(pair());
  });

  it.each([
    ['reverse X-Men 221', fixture(), pair(direct, newsstand)],
    ['different series and both actual numeric grades 9.6', fixture('Batman', '423', '9.6', '1988', 'DC'),
      pair({ ...direct, observation: 'Actual target DC cover has an era-appropriate direct art/logo box.' }, newsstand)],
  ])('does not hardcode issue, series, direction or grade: %s', async (_label, context, assessment) => {
    offline.model.mockResolvedValue(reply(review(assessment)));
    const { row } = await run({ fixture: context });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expectDistributionConflict(row);
    expect(row.itemDetails.grade).toBe(context.target.grade);
    expect(row.visualEvidence.gradeMatches).toBe(true);
    expect(row.visualReviewRationale).toMatch(new RegExp(`target is ${assessment.target.distribution === 'direct' ? 'Direct Edition' : 'Newsstand'}`));
    expectLatest(row, 1);
  });

  it('accepts a medium-confidence confirmed opposition in one call, not a forced grading retry', async () => {
    offline.model.mockResolvedValue(reply(review(pair(), 'match', { confidence: 'medium' })));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(1);
    expectDistributionConflict(row);
  });

  it('accepts same edition and different CGC holder tracking IDs only after actual usable model Match', async () => {
    const value = review(sameEdition(), 'match', { visualDifferences: [{ field: 'grading-holder tracking ID',
      targetObservation: 'TARGET-111111', candidateObservation: 'CANDIDATE-999999',
      impact: 'Non-material individual specimen tracking presentation.' }] });
    offline.model.mockResolvedValue(reply(value));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(row.visualReviewFinalDecision).toBe('match');
    expect(row.visualExecution).toMatchObject({ state: 'completed', hardExclusion: false });
    expectLatest(row, 1);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(renderVisual(row)).toContain('Visual decision: MATCH');
    expect(requestText(1)).toContain('grading-holder barcodes');
    expect(requestText(1)).toContain('Ignore differences in those identifiers');
    expect(row.itemDetails.certificationNumber).toBe('CANDIDATE-999999');
    expect(row.identityApproval).toBeUndefined();
  });

  it.each([
    ['later Direct Edition UPC', { ...direct, indicator: 'direct_marked_upc', observation: 'Actual cover UPC is explicitly marked Direct Edition.' }, fixture('The Amazing Spider-Man', '400', '9.8', '1995')],
    ['struck UPC', { ...direct, indicator: 'struck_upc', observation: 'Actual era-appropriate cover UPC is visibly struck through.' }, fixture()],
    ['confirmed blank direct box', { ...direct, indicator: 'blank_box', observation: 'Entire era-appropriate direct cover box is visible and deliberately blank, not cropped.' }, fixture()],
    ['Golden Age no distinct editions', notApplicable, fixture('Action Comics', '10', '9.8', '1939', 'DC')],
  ])('allows actual compatible %s without equating every UPC or absent box to newsstand', async (_label, side, context) => {
    offline.model.mockResolvedValue(reply(review(pair(side, { ...side, observation: `Independently inspected candidate: ${side.observation}` }))));
    const { row } = await run({ fixture: context });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(row.visualReviewFinalDecision).toBe('match');
    expect(row.visualExecution.hardExclusion).toBe(false);
    expect(currentMarketContextAdmission(row).eligible).toBe(true);
    expectLatest(row, 1);
  });
});

describe('actual bounded second-pass ownership', () => {
  const distributionOnlyNegative = (assessment: unknown, independentEvidence: Row = {}) => {
    const value = assessment === undefined ? missingReview('no_match') : review(assessment, 'no_match');
    value.rationale = 'Provider returned no_match.';
    value.visualDifferences = [{ field: 'comic_distribution_edition',
      targetObservation: 'Target cover distribution box is visible.',
      candidateObservation: 'Candidate cover distribution box is unreadable.',
      impact: 'Material distribution conflict claimed by provider.' }];
    value.visualEvidence = { ...value.visualEvidence, ...independentEvidence };
    return value;
  };

  it.each([
    ['unknown', pair(newsstand, unknown)],
    ['missing', undefined],
    ['malformed', { target: newsstand }],
  ])('holds an unsupported distribution-only %s No Match after the deciding retry', async (_label, assessment) => {
    offline.model.mockResolvedValue(reply(distributionOnlyNegative(assessment)));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(row.visualExecution.hardExclusion).toBe(false);
    expect(row.hardException).not.toBe(true);
    expect(row.evidenceDisposition).toBe('warning_review');
    expect(candidateFinalDecision(row).code).toBe('VISUAL_INCONCLUSIVE');
    expect(renderVisual(row)).toContain('Visual decision: INCONCLUSIVE');
    expectLatest(row, 2);
    expectHeld(row);
  });

  it.each(['identityMatches', 'artworkMatches', 'gradeMatches', 'dateMatches', 'varietyMatches'])
  ('preserves an independent material %s conflict despite unknown distribution evidence', async field => {
    offline.model.mockResolvedValue(reply(distributionOnlyNegative(pair(newsstand, unknown), { [field]: false })));
    const { row } = await run();
    expect(row.visualReviewFinalDecision).toBe('no_match');
    expect(row.visualExecution.hardExclusion).toBe(true);
    expectHeld(row);
  });

  it('preserves a separately recorded material printing conflict with unknown distribution evidence', () => {
    const value = distributionOnlyNegative(pair(newsstand, unknown));
    value.visualDifferences!.push({ field: 'printing', targetObservation: 'First printing',
      candidateObservation: 'Fifth printing', impact: 'Material printing identity conflict.' });
    expect(reconcileStructuredVisualReview(normalize(value), standard.metadata).finalDecision).toBe('no_match');
  });

  it('does not download a real eBay image when a confirmed distribution opposition needs no retry', async () => {
    offline.model.mockResolvedValue(reply(review(pair())));
    const { row } = await run({ listing: { ...standard.listing,
      imageUrl: 'https://i.ebayimg.com/images/g/controlled-comic/s-l500.jpg' } });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(offline.fetch).not.toHaveBeenCalled();
    expectDistributionConflict(row);
    expect(row.visualAudit.retryStatus).toBe('not_needed');
  });

  it('requires a second pass after initial unknown high Match and uses its fresh No Match', async () => {
    offline.model.mockResolvedValueOnce(reply(review(pair(newsstand, unknown))))
      .mockResolvedValueOnce(reply(review(pair(), 'no_match', { rationale: 'Fresh second pass independently sees uncrossed UPC versus Spider-Man face.' })));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expectDistributionConflict(row);
    expect(row.visualAudit.finalPass).toBe('high_resolution_retry');
    expect(row.visualAudit.initialEvidence.comicDistributionAssessment.candidate.distribution).toBe('unknown');
    expect(row.visualAudit.finalEvidence.comicDistributionAssessment).toEqual(pair());
    expect(row.visualReviewRationale).toContain('Fresh second pass');
    expectLatest(row, 2);
  });

  it.each(['unknown', 'missing'] as const)('does not borrow initial compatible evidence when a deciding %s assessment claims Match', async state => {
    const later = state === 'missing' ? missingReview() : review(pair(newsstand, unknown));
    offline.model.mockResolvedValueOnce(reply(review(sameEdition(), 'inconclusive'))).mockResolvedValueOnce(reply(later));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(row.visualAudit.finalPass).toBe('high_resolution_retry');
    expect(row.visualAudit.initialEvidence.comicDistributionAssessment).toEqual(sameEdition());
    expect(row.visualEvidence.comicDistributionAssessment).toEqual(state === 'missing' ? undefined : pair(newsstand, unknown));
    expect(row.visualExecution.hardExclusion).toBe(false);
    expectLatest(row, 2);
    expectHeld(row);
  });

  it('holds a failed deciding retry instead of reusing older compatible evidence or legacy Match', async () => {
    offline.model.mockResolvedValueOnce(reply(review(sameEdition(), 'inconclusive')))
      .mockRejectedValue(new Error('Controlled deciding retry unavailable'));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(row.visualAudit.retryStatus).toBe('failed');
    expect(row.visualExecution.attempts.at(-1)).toMatchObject({ ordinal: 2, stage: 'high_resolution_retry', outcome: 'error' });
    expect(row.visualExecution.identity.decidingAttemptOrdinal).toBe(2);
    expect(row.visualExecution.hardExclusion).toBe(false);
    expectHeld(row);
  });

  it('requires the live finalDecision instead of accepting a legacy Match with a complete compatible pair', async () => {
    const legacy = review(sameEdition());
    delete legacy.finalDecision;
    offline.model.mockResolvedValue(reply(legacy));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expectLatest(row, 2);
    expectHeld(row);
  });

  it('does not borrow root positive evidence when a high-resolution deciding audit lacks finalEvidence', () => {
    const value = review(sameEdition(), 'match', { visualAudit: {
      imageCount: 1, initialVerdict: 'match', initialConfidence: 'high',
      initialEvidence: { ...gradedEvidence, comicDistributionAssessment: sameEdition() },
      retryStatus: 'performed', retryVerdict: 'match', retryConfidence: 'high',
      finalPass: 'high_resolution_retry',
    } });
    const normalized = normalize(value);
    expect((normalized.visualEvidence as Row).comicDistributionAssessment).toEqual(sameEdition());
    expect(normalized.visualAudit?.finalEvidence).toBeUndefined();
    expect(reconcileStructuredVisualReview(normalized, standard.metadata)).toMatchObject({
      finalDecision: 'inconclusive', verdict: 'unreadable',
    });
  });

  it('can resolve an initial missing paired assessment only with a fresh compatible second-pass Match', async () => {
    offline.model.mockResolvedValueOnce(reply(missingReview())).mockResolvedValueOnce(reply(review(sameEdition())));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('match');
    expect(row.visualAudit.finalPass).toBe('high_resolution_retry');
    expect(row.visualAudit.initialEvidence.comicDistributionAssessment).toBeUndefined();
    expect(row.visualAudit.finalEvidence.comicDistributionAssessment).toEqual(sameEdition());
    expect(currentMarketContextAdmission(row).eligible).toBe(true);
    expectLatest(row, 2);
  });
});

describe('real provider request contracts, without provider I/O', () => {
  it.each(['openai', 'manus_forge'] as const)('requires independent literal comic assessment consistently for %s', async provider => {
    offline.model.mockResolvedValue(reply(review(sameEdition())));
    const { row } = await run({ provider });
    expect(row.visualReviewFinalDecision).toBe('match');
    expect(offline.model).toHaveBeenCalledTimes(1);
    const request = offline.model.mock.calls[0][0];
    const text = requestText(1);
    expect(text).toContain('comicDistributionAssessment');
    expect(text).toContain('Spider-Man');
    expect(text).toContain('Direct Edition');
    expect(text).toMatch(/grading-holder.*barcodes/i);
    expect(text).toContain('publisher');
    expect(text).toContain('era');
    expect(text).toContain('not_applicable');
    expect(text).toContain('unknown');
    if (provider === 'openai') {
      expect(request.response_format.type).toBe('json_schema');
      const evidence = request.response_format.json_schema.schema.properties.reviews.items.properties.visualEvidence;
      expect(evidence.required).toContain('comicDistributionAssessment');
      const assessment = evidence.properties.comicDistributionAssessment;
      expect(assessment.required).toEqual(['target', 'candidate']);
      expect(assessment.additionalProperties).toBe(false);
      for (const side of ['target', 'candidate']) {
        const schema = assessment.properties[side];
        expect(schema.required).toEqual(['distribution', 'indicator', 'observation']);
        expect(schema.additionalProperties).toBe(false);
        expect(schema.properties.distribution.enum).toEqual(['direct', 'newsstand', 'unknown', 'not_applicable']);
        expect(schema.properties.indicator.enum).toEqual(['uncrossed_upc', 'direct_marked_upc', 'struck_upc', 'art_box', 'blank_box', 'no_distinct_editions', 'unreadable', 'other']);
        expect(schema.properties.observation).toMatchObject({ type: 'string', minLength: 1, maxLength: 400 });
      }
    } else expect(request.response_format.type).toBe('json_object');
  });

  it('retains the same distribution instruction and actual candidate title in a rebuilt focused-grading retry', async () => {
    const rawEvidence = { ...gradedEvidence, slabVisible: false, gradingLabelVisible: false,
      graderVisible: false, numericGradeVisible: false, gradeMatches: false, rawOrLooseVisible: true,
      comicDistributionAssessment: sameEdition() };
    offline.model.mockResolvedValueOnce(reply(review(sameEdition(), 'no_match', {
      rationale: 'Initial image looks raw without a readable grading label.', visualEvidence: rawEvidence,
    }))).mockResolvedValueOnce(reply(review(sameEdition(), 'no_match', {
      rationale: 'Fresh focused images confirm a raw candidate against the graded CGC target.', visualEvidence: rawEvidence,
    })));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(requestText(2)).toContain('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION');
    expect(requestText(2)).toContain('INDEPENDENT COMICS DISTRIBUTION ADJUDICATION');
    expect(requestText(2)).toContain('Spider-Man');
    expect(requestText(2)).toContain('Direct Edition');
    expect(requestText(2)).toContain(standard.listing.title);
    expect(row.visualReviewFinalDecision).toBe('no_match');
    expectLatest(row, 2);
    expectHeld(row);
  });

  it('does not require the new assessment outside actual single Comics scope or change broad Original Art/Collection Lot', async () => {
    const scopes = [['video_games', 'game'], ['comics', 'original_art'], ['comics', 'collection_lot'], ['original_art', 'original_art']];
    for (const [category, itemType] of scopes) {
      const metadata = buildVisualTargetMetadata({ title: 'Offline scope control', category, itemType });
      expect(reconcileStructuredVisualReview(normalize(missingReview()), metadata).finalDecision).toBe('match');
    }
    for (const itemType of ['single_comic', 'single_issue', 'comic']) {
      const metadata = buildVisualTargetMetadata({ ...standard.target, itemType });
      expect(reconcileStructuredVisualReview(normalize(missingReview()), metadata).finalDecision).toBe('inconclusive');
      expect(reconcileStructuredVisualReview(normalize(review(pair())), metadata).finalDecision).toBe('no_match');
    }
    const context = fixture();
    const metadata = buildVisualTargetMetadata({ title: 'Offline video game', category: 'video_games', itemType: 'game',
      grade: '9.8', certificationCompany: 'CGC' });
    offline.model.mockResolvedValue(reply(missingReview()));
    const { row } = await run({ fixture: context, metadata, provider: 'openai', listing: {
      title: 'Offline video game CGC 9.8', imageUrl: 'https://example.test/game.jpg', sourceId: 'ebay_active', price: 419.99, currency: 'USD',
    } });
    expect(row.visualReviewFinalDecision).toBe('match');
    expect(offline.model).toHaveBeenCalledTimes(1);
    const evidence = offline.model.mock.calls[0][0].response_format.json_schema.schema.properties.reviews.items.properties.visualEvidence;
    expect(evidence.required).not.toContain('comicDistributionAssessment');
    expect(requestText(1)).not.toContain('INDEPENDENT COMICS DISTRIBUTION');
    expect(requestText(1)).not.toContain('comicDistributionAssessment');
  });
});

describe('real React SSR final destinations from native execution rows', () => {
  it.each(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT'])('shows NO MATCH and not-used hard exclusion despite stale prior %s', async code => {
    offline.model.mockResolvedValue(reply(review(pair())));
    const { row } = await run({ listing: { ...standard.listing, valuationUse: {
      sourceAdmission: { verification: 'verified', normalizationEligible: true, historicMarketContextEligible: true, blockerCodes: [] },
      identityAdmission: { accepted: true, blockerCodes: [] },
      use: { code, reasonCodes: [], historicPrice: 419.99, historicCurrency: 'USD', historicSaleDate: '2024-01-15' },
    } } });
    expectDistributionConflict(row);
    const visual = renderVisual(row);
    const card = renderCard(row);
    expect(visual).toContain('Visual decision: NO MATCH');
    expect(visual).toContain('data-visual-decision="no_match"');
    expect(visual.indexOf('Visual decision: NO MATCH')).toBeLessThan(visual.indexOf('<details'));
    expect(visual).not.toMatch(/<details[^>]*\sopen(?:=|\s|>)/);
    expect(card).toContain('Visual decision: NO MATCH');
    expect(card).toContain('NOT USED — HARD EXCLUSION');
    expect(card).toContain('VISUAL_MATERIAL_CONFLICT');
    expect(card).toContain('distribution type differs');
    expect(card).not.toContain('USED IN VALUATION');
    expectLatest(row, 1);
  });

  it('shows unresolved distribution as review-required, never a fabricated hard mismatch or stale primary use', async () => {
    offline.model.mockResolvedValue(reply(missingReview()));
    const { row } = await run({ listing: { ...standard.listing, valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY', reasonCodes: [] } } } });
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(candidateFinalDecision(row)).toMatchObject({ code: 'VISUAL_INCONCLUSIVE', label: 'NOT USED — REVIEW REQUIRED' });
    expect(renderVisual(row)).toContain('Visual decision: INCONCLUSIVE');
    expect(renderCard(row)).toContain('NOT USED — REVIEW REQUIRED');
    expect(renderCard(row)).not.toContain('NOT USED — HARD EXCLUSION');
    expect(row.visualExecution.hardExclusion).toBe(false);
    expectLatest(row, 2);
    expectHeld(row);
  });

  it('preserves an independent actual numeric-grade conflict despite compatible distribution and provider Match', async () => {
    const listing = { ...standard.listing, itemDetails: { ...standard.listing.itemDetails, grade: '9.6' } };
    offline.model.mockResolvedValue(reply(review(sameEdition())));
    const { row } = await run({ listing });
    expect(row.itemDetails.grade).toBe('9.6');
    expect(row.metadataFieldComparisons).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'grade', status: 'different' }),
    ]));
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision(row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(renderCard(row)).not.toContain('USED IN VALUATION');
    expect(row.identityApproval).toBeUndefined();
  });
});
