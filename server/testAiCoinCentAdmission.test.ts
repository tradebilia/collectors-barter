import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only the model boundary and a synthetic signing key are mocked. Scoring,
// comparison, declared identity, selection, parsing and execution receipts are real.
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'offline-cent-signing-key', appId: 'offline-cent' } }));
import { invokeLLM } from './_core/llm';
import {
  buildVisualTargetMetadata, buildMetadataFieldComparisons, buildDeclaredIdentityReviews,
  coinsSingleVisualScore, filterVisualSourceCandidates, withMetadataFieldComparisons,
  type VisualSourceCandidate, type VisualSourceReview,
} from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';

const model = vi.mocked(invokeLLM);
const TITLE = '1886 Indian Head Cent Penny 1c - Scarce Variety 2 - Cleaned Raw Coin BN.4810';
const TARGET_IMAGE = 'https://example.invalid/offline-cent/target.jpg';
const CANDIDATE_IMAGE = 'https://example.invalid/offline-cent/candidate.jpg';
const DENOMINATIONS = ['1c', '1 cent', 'cent', 'penny', 'Small Cent'];
// Core identity is from the report; URLs, transaction and supplemental inventory
// title/variety evidence are synthetic. No live payload, image or sale is fetched.
const target = (denomination = '1c', country: string | undefined = 'United States', patch: Record<string, unknown> = {}) =>
  buildVisualTargetMetadata({ title: '1886 Indian Head Cent', category: 'coins', itemType: 'single_coin', isGraded: false,
    fullItemDetails: { country, denomination, year: '1886', variety: 'IndianHead', isGraded: 'No', ...patch } });
const metadata = target();
const candidate = (patch: VisualSourceCandidate = {}): VisualSourceCandidate => ({
  title: TITLE, saleId: 'offline-cent-sale', imageUrl: CANDIDATE_IMAGE, price: 40, currency: 'USD',
  date: '2026-11-01', itemDetails: { denomination: 'Small Cent', variety: 'IndianHead' }, ...patch,
});
const denominationRow = (listing: VisualSourceCandidate, targetMetadata = metadata) =>
  buildMetadataFieldComparisons(targetMetadata, listing).find(row => row.fieldKey === 'denomination');
const denominationAwards = (listing: VisualSourceCandidate, targetMetadata = metadata) =>
  coinsSingleVisualScore(listing, targetMetadata).awards.filter(award => award.field === 'denomination');
const project = (listing: VisualSourceCandidate, targetMetadata = metadata) => {
  const score = coinsSingleVisualScore(listing, targetMetadata);
  return withMetadataFieldComparisons(targetMetadata, { ...listing, metadataMatchScore: score.score,
    metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown, metadataScoreAwards: score.awards });
};
const rows = (result: Awaited<ReturnType<typeof filterVisualSourceCandidates>>) => [...result.listings, ...(result.contextListings ?? [])];
const run = (listings = [candidate()], patch: Partial<Parameters<typeof filterVisualSourceCandidates>[0]> = {}) =>
  filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Offline cent regression', visualProvider: 'openai',
    targetImageUrl: TARGET_IMAGE, targetMetadata: metadata, listings, ...patch });
function reply(verdict: VisualSourceReview['verdict'] = 'match', patch: Partial<VisualSourceReview> = {}): Awaited<ReturnType<typeof invokeLLM>> {
  return { id: 'offline-cent-review', created: 0, model: 'offline-cent', choices: [{ index: 0, finish_reason: 'stop',
    message: { role: 'assistant', content: JSON.stringify({ reviews: [{
      // The real single-candidate parser must bind the response to its request.
      candidateIndex: 999, verdict, confidence: 'high', rationale: verdict === 'match'
        ? 'Synthetic deciding image result confirms the same raw coin.' : 'Synthetic image result shows a different coin.',
      visualDifferences: [], visualEvidence: { identityMatches: verdict === 'match', artworkMatches: verdict === 'match',
        dateMatches: true, varietyMatches: true, denominationMatches: true, mintMarkMatches: true,
        rawOrLooseVisible: true, slabVisible: false }, ...patch,
    }] }) } }] };
}
const deniedFetch = vi.fn(() => { throw new Error('Cent regression forbids real HTTP/provider/database access'); });
beforeEach(() => {
  model.mockReset(); deniedFetch.mockClear();
  vi.stubGlobal('fetch', deniedFetch);
  model.mockImplementation(async request => {
    const text = JSON.stringify(request.messages);
    if (!text.includes('CANDIDATE 0:') || !text.includes(TITLE)) throw new Error('Unexpected offline model request');
    return reply();
  });
});
afterEach(() => {
  expect(deniedFetch).not.toHaveBeenCalled();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('U.S. cent aliases agree across actual score, comparison and hard-identity gates', () => {
  it.each(DENOMINATIONS)('accepts structured %s against inventory 1c with one actual 15-point witness', denomination => {
    const listing = candidate({ itemDetails: { denomination, variety: 'IndianHead' } });
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(denominationAwards(listing)).toEqual([{ field: 'denomination', awardedPoints: 15, source: 'structured',
      evidence: [{ field: 'denomination', value: denomination, source: 'structured' }] }]);
    expect(denominationRow(listing)).toMatchObject({ targetValue: '1c', candidateValue: denomination,
      titleDerivedValue: '1c (detected in title)', status: 'match', titleDerivedStatus: 'match' });
  });

  it.each(DENOMINATIONS)('supports inventory target alias %s without a false material or declared hold', denomination => {
    const targetMetadata = target(denomination);
    expect(findMaterialMetadataConflicts(targetMetadata, candidate())).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate()], targetMetadata)).toEqual([]);
    expect(denominationAwards(candidate(), targetMetadata)).toHaveLength(1);
    expect(denominationRow(candidate(), targetMetadata)).toMatchObject({ targetValue: denomination,
      candidateValue: 'Small Cent', titleDerivedValue: '1c (detected in title)', status: 'match' });
  });

  it('independently displays explicit 1c in the full reported title while preserving the structured Small Cent witness', () => {
    const listing = project(candidate());
    const row = listing.metadataFieldComparisons.find(value => value.fieldKey === 'denomination');
    expect(listing.metadataFieldComparisons.filter(value => value.fieldKey === 'denomination')).toHaveLength(1);
    expect(row).toMatchObject({ candidateValue: 'Small Cent', titleDerivedValue: '1c (detected in title)',
      status: 'match', titleDerivedStatus: 'match', rankingContribution: {
        awardedPoints: 15, potentialPoints: 15, structured: true,
      } });
    expect(listing.metadataScoreAwards?.filter(award => award.field === 'denomination')).toHaveLength(1);
    expect(JSON.stringify(row?.rankingContribution?.scoringEvidence)).toContain('Small Cent');
  });

  it.each(['Cent', 'Penny', '1c'])('captures actual title-only %s rather than relabeling a full title as structured evidence', unit => {
    const listing = { title: `1886 Indian Head ${unit} Raw Coin` };
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(denominationAwards(listing)).toEqual([{ field: 'denomination', awardedPoints: 15, source: 'title',
      evidence: [{ field: 'denomination', value: unit, source: 'title' }] }]);
    expect(denominationRow(project(listing))).toMatchObject({ candidateValue: 'Unknown',
      titleDerivedValue: `${unit} (detected in title)`, status: 'match', titleDerivedStatus: 'match',
      rankingContribution: { awardedPoints: 15, potentialPoints: 15, structured: false, titleDerived: true } });
  });

  it('does not invent a title unit when only structured Small Cent exists', () => {
    const listing = { title: '1886 Indian Head Raw Coin', itemDetails: { denomination: 'Small Cent' } };
    expect(denominationRow(listing)).toMatchObject({ candidateValue: 'Small Cent', titleDerivedValue: 'Unknown',
      titleDerivedStatus: 'unknown', status: 'match' });
    expect(denominationAwards(listing)).toHaveLength(1);
    expect(denominationAwards(listing)[0].source).toBe('structured');
  });

  it('adds exactly 15, never twice, when both title and provider declare the same one-cent identity', () => {
    // Omit Cent from this synthetic target title so removing the denomination
    // does not also change the informational core identity observation.
    const scoreMetadata = buildVisualTargetMetadata({ title: '1886 Indian Head', category: 'coins', itemType: 'single_coin',
      isGraded: false, fullItemDetails: { country: 'United States', denomination: '1c', year: '1886', variety: 'IndianHead', series: 'IndianHeadCent', isGraded: 'No' } });
    const both = candidate({ itemDetails: { denomination: 'Small Cent', variety: 'IndianHead', series: 'IndianHeadCent' } });
    const absent = candidate({ title: '1886 Indian Head Raw Coin', itemDetails: { variety: 'IndianHead', series: 'IndianHeadCent' } });
    expect(coinsSingleVisualScore(both, scoreMetadata).score - coinsSingleVisualScore(absent, scoreMetadata).score).toBe(15);
    expect(denominationAwards(absent)).toEqual([]);
    expect(denominationAwards(both)).toHaveLength(1);
  });
});

describe('Exact, country-aware cent equivalence never hides an explicit contrary denomination', () => {
  it.each(['2c', '5c', '10c', 'Dollar', 'Large Cent'])('retains real structured %s conflict despite matching Cent/Penny/1c title', denomination => {
    const listing = candidate({ itemDetails: { denomination } });
    expect(findMaterialMetadataConflicts(metadata, listing).some(conflict => conflict.field === 'denomination')).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toHaveLength(1);
    expect(buildDeclaredIdentityReviews([listing], metadata)[0].rationale).toContain('denomination differs');
    expect(denominationRow(listing)?.status).toBe('different');
    expect(denominationAwards(listing)).toEqual([]);
  });

  it.each([undefined, 'Canada'])('does not apply U.S. 1c/Small Cent aliases for target country %s', country => {
    const targetMetadata = target('1c', 'United States', { country });
    const listing = candidate({ title: '1886 Indian Head Raw Coin', itemDetails: { denomination: 'Small Cent' } });
    expect(findMaterialMetadataConflicts(targetMetadata, listing).some(conflict => conflict.field === 'denomination')).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], targetMetadata)).toHaveLength(1);
    expect(denominationRow(listing, targetMetadata)?.status).toBe('different');
    expect(denominationAwards(listing, targetMetadata)).toEqual([]);
  });

  it.each([
    { label: 'alternate structured denomination alias', patch: { denomination: '1c', coinDenomination: '2c' } },
    { label: 'matching top-level versus contrary nested denomination', patch: { denomination: '1c', itemDetails: { denomination: '2c' } } },
    { label: 'contrary top-level versus matching nested denomination', patch: { denomination: '2c', itemDetails: { denomination: 'Small Cent' } } },
    { label: 'contradictory 2c later in a matching title', patch: { title: `${TITLE} 2c` } },
  ])('keeps $label as a real declared hold, even if matching evidence appears first', ({ patch }) => {
    const listing = candidate(patch);
    const reviews = buildDeclaredIdentityReviews([listing], metadata);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ verdict: 'mismatch', confidence: 'high' });
    expect(reviews[0].rationale).toContain('denomination differs');
    expect(reviews[0].rationale).toContain('2c');
  });

  it('keeps 2c as a complete title unit instead of extracting a false bare Cent match', () => {
    const listing = { title: '1886 Indian Head 2c Raw Coin' };
    expect(buildDeclaredIdentityReviews([listing], metadata)[0]?.rationale).toContain('2c');
    expect(denominationAwards(listing)).toEqual([]);
    expect(denominationRow(listing)?.titleDerivedStatus).not.toBe('match');
  });

  it('does not promote missing denomination to a match or award', () => {
    const listing = { title: '1886 Indian Head Raw Coin' };
    expect(denominationAwards(listing)).toEqual([]);
    expect(denominationRow(listing)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' });
    expect(coinsSingleVisualScore(listing, metadata).unknown).toContain('denomination');
  });
});

describe('Actual filter selects the repaired raw cent and emits real execution receipts, not economic authority', () => {
  it('reaches 60+ and one deciding first-pass visual match with completed identity and no false hard exclusion', async () => {
    const result = await run();
    expect(model).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('applied');
    expect(result.reviewedCount).toBe(1);
    expect(result.listings).toHaveLength(1);
    expect(result.contextListings ?? []).toHaveLength(0);
    const row = result.listings[0];
    expect(row.metadataMatchScore).toBeGreaterThanOrEqual(60);
    expect(row.metadataMatchRank).toBe(1);
    expect(row.metadataRanking).toMatchObject({ rank: 1, score: row.metadataMatchScore, populationSize: 1, scorerRole: 'exact_comparable' });
    expect(row.metadataScoreAwards?.filter(award => award.field === 'denomination')).toEqual(denominationAwards(candidate()));
    expect(row.visualExecution).toMatchObject({ state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
      hardExclusion: false, identity: { result: 'match', origin: 'visual', reviewVerdict: 'match' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] });
    expect(row.visualExecution?.attempts).toHaveLength(1);
    expect(row.visualAudit).toMatchObject({ initialVerdict: 'match', retryStatus: 'not_needed', finalPass: 'initial' });
    expect(result.reviews[0]).toMatchObject({ candidateIndex: 0, verdict: 'match' });
    expect(result.visualExecutionCounts).toMatchObject({ inputOccurrenceCount: 1, emittedOccurrenceCount: 1,
      selectedCandidateCount: 1, dispatchedCandidateCount: 1, responseReviewedCandidateCount: 1 });
    expect(denominationRow(row)).toMatchObject({ candidateValue: 'Small Cent', titleDerivedValue: '1c (detected in title)', status: 'match' });
    // This is a genuine filter execution receipt, not a route-issued canonical
    // observation. The unit fix cannot manufacture source/economic authority.
    expect(row.identityApproval).toBeUndefined();
    expect(row.provenanceToken).toBeUndefined();
    expect(verifyCanonicalObservation(row as any)).toMatchObject({ verified: false,
      sale: { saleStatus: 'unknown', priceBasis: 'unknown', evidenceDisposition: 'context_only' } });
  });

  it('uses redistributed 40/60/75 arithmetic without lowering the 60 minimum or filling unknown facts', async () => {
    // Core identity is informational. Variety20 + observed Raw20 =40;
    // adding an observed Year20 reaches60; denomination15 then reaches75.
    const thresholdTarget = buildVisualTargetMetadata({ title: 'Synthetic inventory cent record', category: 'coins', itemType: 'single_coin',
      isGraded: false, fullItemDetails: { country: 'United States', year: '1886', denomination: '1c', variety: 'IndianHead', isGraded: 'No' } });
    const absent = candidate({ title: 'Indian Head Raw Coin', itemDetails: { variety: 'IndianHead' } });
    const exactMinimum = candidate({ title: '1886 Indian Head Raw Coin', itemDetails: { variety: 'IndianHead' } });
    expect(coinsSingleVisualScore(absent, thresholdTarget).score).toBe(40);
    expect(coinsSingleVisualScore(exactMinimum, thresholdTarget).score).toBe(60);
    expect(coinsSingleVisualScore(candidate(), thresholdTarget).score).toBe(75);
    const held = await run([absent], { targetMetadata: thresholdTarget });
    expect(model).not.toHaveBeenCalled();
    expect(held.listings).toEqual([]);
    expect(rows(held)[0].visualExecution?.attempts).toEqual([]);
    model.mockResolvedValue(reply());
    const admittedAtMinimum = await run([exactMinimum], { targetMetadata: thresholdTarget });
    expect(model).toHaveBeenCalledTimes(1);
    expect(admittedAtMinimum.listings[0]).toMatchObject({ metadataMatchScore: 60, visualReviewStatus: 'match' });
    expect(admittedAtMinimum.listings[0].visualExecution?.identity.result).toBe('match');
    model.mockClear();
    const repaired = await run([candidate()], { targetMetadata: thresholdTarget });
    expect(model).toHaveBeenCalledTimes(1);
    expect(repaired.listings[0]).toMatchObject({ metadataMatchScore: 75, visualReviewStatus: 'match' });
    expect(repaired.listings[0].visualExecution?.identity.result).toBe('match');
  });

  it('keeps a deciding image mismatch as mismatch without any approval or signed source facts', async () => {
    model.mockResolvedValue(reply('mismatch'));
    const result = await run();
    expect(model).toHaveBeenCalled();
    expect(result.reviewedCount).toBe(1);
    const row = rows(result)[0];
    expect(row.metadataMatchScore).toBeGreaterThanOrEqual(60);
    expect(row.visualReviewStatus).toBe('mismatch');
    expect(row.visualExecution).toMatchObject({ state: 'completed', identity: { result: 'mismatch', origin: 'visual' } });
    expect(row.visualExecution?.attempts.every(attempt => attempt.outcome === 'usable_review')).toBe(true);
    expect(row.identityApproval).toBeUndefined();
    expect(verifyCanonicalObservation(row as any).verified).toBe(false);
  });

  it.each(['target', 'candidate'])('never establishes image identity when the %s image is absent', async missing => {
    const result = await run([candidate(missing === 'candidate' ? { imageUrl: null } : {})],
      missing === 'target' ? { targetImageUrl: null } : {});
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(result.reviewedCount).toBe(0);
    const row = rows(result)[0];
    expect(row.metadataMatchScore).toBeGreaterThanOrEqual(60);
    expect(row.visualExecution?.attempts).toEqual([]);
    expect(row.visualExecution?.identity.result).toBe('not_established');
    expect(row.identityApproval).toBeUndefined();
    expect(verifyCanonicalObservation(row as any).verified).toBe(false);
  });

  it('holds a contrary 2c title before dispatch despite matching Small Cent provider metadata', async () => {
    const listing = candidate({ title: `${TITLE} 2c` });
    const result = await run([listing]);
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    const row = rows(result)[0];
    expect(row.visualExecution).toMatchObject({ hardExclusion: true, identity: { result: 'mismatch', origin: 'deterministic' }, attempts: [] });
    expect(row.visualReviewRationale).toContain('denomination differs');
    expect(row.identityApproval).toBeUndefined();
  });

  it('does not weaken an explicit raw-target versus graded-candidate conflict', async () => {
    const listing = candidate({ itemDetails: { denomination: 'Small Cent', isGraded: 'Yes', grade: 'MS65', gradingCompany: 'PCGS' } });
    expect(buildDeclaredIdentityReviews([listing], metadata)).toHaveLength(1);
    const result = await run([listing]);
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(rows(result)[0].visualExecution).toMatchObject({ hardExclusion: true, identity: { result: 'mismatch', origin: 'deterministic' }, attempts: [] });
    expect(rows(result)[0].identityApproval).toBeUndefined();
  });

  it('preserves a genuine graded numerical mismatch after fixing the cent denomination', async () => {
    const gradedTarget = buildVisualTargetMetadata({ title: '1886 Indian Head Cent', category: 'coins', itemType: 'single_coin',
      isGraded: true, grade: 'MS65', certificationCompany: 'PCGS', fullItemDetails: { country: 'United States',
        denomination: '1c', year: '1886', variety: 'IndianHead', isGraded: 'Yes' } });
    const listing = candidate({ title: '1886 Indian Head Cent Penny 1c PCGS MS64',
      itemDetails: { denomination: 'Small Cent', grade: 'MS64', isGraded: 'Yes', gradingCompany: 'PCGS' } });
    expect(denominationAwards(listing, gradedTarget)).toHaveLength(1);
    expect(buildDeclaredIdentityReviews([listing], gradedTarget)).toHaveLength(1);
    const result = await run([listing], { targetMetadata: gradedTarget });
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(rows(result)[0].visualExecution?.hardExclusion).toBe(true);
    expect(rows(result)[0].identityApproval).toBeUndefined();
  });

  it('preserves a genuine mint conflict independently of a matching cent denomination', async () => {
    const mintTarget = target('1c', 'United States', { mintMark: 'Philadelphia' });
    const listing = candidate({ itemDetails: { denomination: 'Small Cent', mintMark: 'S' } });
    expect(denominationAwards(listing, mintTarget)).toHaveLength(1);
    expect(findMaterialMetadataConflicts(mintTarget, listing).some(conflict => /mint/i.test(conflict.field))).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], mintTarget)).toHaveLength(1);
    const result = await run([listing], { targetMetadata: mintTarget });
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(rows(result)[0].visualExecution).toMatchObject({ hardExclusion: true, identity: { result: 'mismatch', origin: 'deterministic' }, attempts: [] });
    expect(rows(result)[0].identityApproval).toBeUndefined();
  });
});

describe('Independent-review denomination edge cases', () => {
  it.each(['Large Cent', 'half cent', '2 cent'])('does not reverse-match one-cent candidate to contrary target %s', denomination => {
    const listing = candidate({ title: '1886 coin', itemDetails: { denomination: '1c' } });
    expect(denominationAwards(listing, target(denomination))).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], target(denomination))).toHaveLength(1);
  });
  it.each(['Copper-Nickel', 'Copper Nickel', 'Nickel-Copper'])('does not relabel %s composition as a Nickel denomination', composition => {
    const listing = candidate({ title: `1886 Indian Head Small Cent ${composition}` });
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(denominationAwards(listing)).toHaveLength(1);
  });
  it('retains a genuine Nickel title denomination', () => {
    expect(buildDeclaredIdentityReviews([candidate({ title: '1886 Nickel 5c' })], metadata)[0]?.rationale).toContain('denomination differs');
  });
  it('uses the same equivalence for the existing coinDenomination alias in score, display and material gates', () => {
    const aliasTarget = buildVisualTargetMetadata({ title: '1886 Indian Head Cent', category: 'coins', itemType: 'single_coin',
      fullItemDetails: { country: 'United States', coinDenomination: '1c', year: '1886' } });
    const listing = { title: '1886 Indian Head Cent 1c', itemDetails: { coinDenomination: 'Small Cent' } };
    expect(findMaterialMetadataConflicts(aliasTarget, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], aliasTarget)).toEqual([]);
    expect(denominationAwards(listing, aliasTarget)).toHaveLength(1);
    const comparisons = buildMetadataFieldComparisons(aliasTarget, listing);
    expect(comparisons.filter(row => row.fieldKey === 'denomination')).toHaveLength(1);
    expect(comparisons.some(row => row.fieldKey === 'coinDenomination')).toBe(false);
    expect(comparisons.find(row => row.fieldKey === 'denomination'))
      .toMatchObject({ candidateValue: 'Small Cent', titleDerivedValue: '1c (detected in title)', status: 'match' });
  });
  it.each([
    { normalizedStructuredMetadata: { denomination: '1c' }, rawMetadata: { denomination: '2c' } },
    { denomination: '1c', itemDetails: { denomination: '2c' } },
    { denomination: '1c', itemDetails: JSON.stringify({ denomination: '2c' }) },
    { denomination: '1c', localizedAspects: [{ name: 'Denomination', value: '2c' }] },
    { denomination: '1c', itemSpecifics: [{ name: 'Denomination', values: ['1c', '2c'] }] },
  ])('retains independent contrary raw denomination $rawMetadata $itemDetails $localizedAspects $itemSpecifics', patch => {
    const listing = { title: '1886 Indian Head 1c', ...patch };
    expect(findMaterialMetadataConflicts(metadata, listing).some(conflict => conflict.candidateValue === '2c')).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], metadata)[0]?.rationale).toContain('2c');
  });
  it.each(['2 Penny', 'Half Penny', 'Twenty Cent', '1/2 Penny', '0.5 Penny'])('retains complete contrary title amount %s', amount => {
    const listing = candidate({ title: `1886 Indian Head ${amount}` });
    expect(buildDeclaredIdentityReviews([listing], metadata)[0]?.rationale).toContain(amount);
    expect(denominationRow(listing)?.titleDerivedValue).toBe(`${amount} (detected in title)`);
    expect(denominationRow(listing)?.titleDerivedStatus).toBe('different');
    expect(denominationAwards({ title: listing.title })).toEqual([]);
  });
});
