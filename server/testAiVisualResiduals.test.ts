import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
import { invokeLLM } from './_core/llm';
import { buildVisualTargetMetadata, filterVisualSourceCandidates } from './testAiVisualSourceFilter';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';

type Row = Record<string, any>;
const model = vi.mocked(invokeLLM);
const targetImageUrl = 'https://example.test/residual/target.jpg';
const imageUrl = 'https://example.test/residual/candidate.jpg';
const run = (targetMetadata: string, listings: Row[], targetImage: string | null = targetImageUrl, reviewAllImageBearingCandidates = false) => filterVisualSourceCandidates({
  sourceRole: 'marketplace', sourceLabel: 'Offline residual regression', targetMetadata, targetImageUrl: targetImage, listings, reviewAllImageBearingCandidates,
});
const allRows = (result: Awaited<ReturnType<typeof run>>) => [...result.listings, ...(result.contextListings ?? [])];

beforeEach(() => {
  model.mockReset();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('External network forbidden by residual tests'); }));
  vi.stubEnv('DATABASE_URL', '');
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('confirmed mandatory visual residuals', () => {
  it.each(['autographs', 'sports_cards'])('keeps %s Collection/Lot context-only with no visual or image-recovery calls', async category => {
    const target = buildVisualTargetMetadata({ title: 'Collectible collection', category, itemType: 'collection_lot' });
    const listings = [{ title: 'Collectible collection', saleId: 'collection', imageUrl,
      url: 'https://example.test/residual/listing', metadataMatchScore: 100, metadataMatchRank: 1 }];
    const original = structuredClone(listings);
    const result = await run(target, listings);
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(result.contextListings).toHaveLength(1);
    const row = result.contextListings![0];
    expect(row).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false,
      visualReviewStatus: 'not_reviewed', visualExecution: { reasonCode: 'workflow_context_only',
        state: 'not_dispatched', selectedForReview: false, attempts: [], identity: { result: 'not_established', origin: 'none' } },
      metadataRanking: { scorerRole: 'unranked', score: null, rank: null } });
    expect(row.metadataMatchScore).toBeUndefined();
    expect(row.metadataMatchRank).toBeUndefined();
    expect(row.visualReviewFinalDecision).toBeUndefined();
    expect(result.reviews).toEqual([]);
    expect(result.visualExecutionCounts?.dispatchedCandidateCount).toBe(0);
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(listings).toEqual(original);
  });

  it.each(['match', 'no_match', 'inconclusive'] as const)('retains a completed model %s separately from deterministic UPC reasons', async decision => {
    const verdict = decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable';
    const rationale = `Actual model rationale: ${decision}.`;
    model.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      finalDecision: decision, verdict, confidence: 'high', rationale,
      visualEvidence: { identityMatches: decision === 'match', artworkMatches: decision === 'match' },
    }] }) } }] } as never);
    const listings = [{ title: 'Super Mario Bros. 3', saleId: 'upc', imageUrl, itemDetails: { upc: '999999999999' } }];
    const original = structuredClone(listings);
    // Explicit specialist audit selection can review held rows; ordinary routes
    // do not dispatch these deterministic conflicts. Neither mode admits them.
    const result = await run('title=Super Mario Bros. 3; category=video_games; upc=123456789012', listings, targetImageUrl, true);
    expect(model).toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(result.contextListings).toHaveLength(1);
    const row = result.contextListings![0];
    expect(row.visualReviewStatus).toBe(verdict);
    expect(row.visualReviewFinalDecision).toBe(decision);
    expect(row.visualReviewRationale).toBe(rationale);
    expect(row.evidenceReasons.join(' ')).toContain('upc differs in explicit provider metadata');
    expect(row.preVisionExclusionReasons.join(' ')).toContain('upc differs in explicit provider metadata');
    expect(row.visualAudit?.decidingRationale).toBe(rationale);
    expect(row.visualExecution).toMatchObject({ hardExclusion: true, state: 'completed', identity: {
      result: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'manual_unknown',
      origin: 'visual', finalDecision: decision,
    } });
    expect(row.visualExecution.attempts.length).toBeGreaterThan(0);
    expect(row.visualExecution.attempts.every((attempt: Row) => attempt.outcome === 'usable_review')).toBe(true);
    expect(row.valuationEligible).toBe(false);
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(listings).toEqual(original);
  });

  it('keeps CAS/raw holds undispatched alongside provider-failed candidates, preserving actual attempts', async () => {
    model.mockRejectedValue(new Error('Controlled provider unavailable'));
    const target = buildVisualTargetMetadata({ title: '1977 Kenner Star Wars Darth Vader Action Figure',
      category: 'vintage_toys', itemType: 'action_figure', fullItemDetails: {
        toyNameCharacter: 'Darth Vader', brand: 'Kenner', franchise: 'Star Wars', year: '1977', isGraded: 'No',
      } });
    const result = await run(target, [
      { title: '1977 Kenner Star Wars Darth Vader Action Figure CAS 80+', saleId: 'held', imageUrl },
      { title: '1977 Kenner Star Wars Darth Vader Action Figure', saleId: 'unresolved', imageUrl },
    ]);
    expect(result.status).toBe('provider_unavailable');
    expect(result.preVisualExcludedCount).toBe(1);
    expect(result.listings.map(row => row.saleId)).toEqual(['unresolved']);
    expect(result.contextListings?.map(row => row.saleId)).toEqual(['held']);
    const held = result.contextListings![0];
    expect(held).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false,
      visualReviewStatus: 'not_reviewed', visualExecution: { hardExclusion: true, state: 'not_dispatched', attempts: [],
        identity: { result: 'mismatch', origin: 'deterministic' } } });
    expect(held.visualReviewRationale).toContain('Grading state differs');
    expect(held.evidenceReasons.join(' ')).toContain('Grading state differs');
    expect(held.preVisionExclusionReasons.join(' ')).toContain('Grading state differs');
    const attempts = allRows(result).flatMap(row => row.visualExecution.attempts);
    expect(attempts).toHaveLength(model.mock.calls.length);
    expect(attempts.every(attempt => attempt.outcome === 'error')).toBe(true);
    expect(result.visualExecutionCounts).toMatchObject({ inputOccurrenceCount: 2, emittedOccurrenceCount: 2,
      dispatchedCandidateCount: 1, responseReviewedCandidateCount: 0 });
    expect(result.reviews).toEqual([]);
    for (const row of allRows(result)) expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it.each([true, false])('explicitly retains imageless Sports Card status, ranks and hard holds (target image %s)', async hasTargetImage => {
    const target = buildVisualTargetMetadata({ title: '1989 Upper Deck Ken Griffey Jr #1', category: 'sports_cards',
      itemType: 'single_card', fullItemDetails: { player: 'Ken Griffey Jr', year: '1989', manufacturer: 'Upper Deck', cardNumber: '1', isGraded: 'No' } });
    const result = await run(target, [
      { title: '1989 Upper Deck Ken Griffey Jr #1 PSA 9', saleId: 'imageless-held', isGraded: 'Yes', gradingCompany: 'PSA', grade: '9' },
      { title: 'Unidentified card', saleId: 'imageless' },
    ], hasTargetImage ? targetImageUrl : null);
    expect(model).not.toHaveBeenCalled();
    expect(result.listings).toEqual([]);
    expect(result.contextListings).toHaveLength(2);
    const held = result.contextListings!.find(row => row.saleId === 'imageless-held')!;
    expect(held).toMatchObject({ metadataMatchRank: 1, evidenceDisposition: 'context_only',
      visualExecution: { hardExclusion: true, attempts: [], identity: { origin: 'deterministic' } } });
    expect(held.evidenceReasons.join(' ')).toContain('Grading state differs');
    expect(held.preVisionExclusionReasons.join(' ')).toContain('Grading state differs');
    for (const row of allRows(result)) {
      expect(row.visualReviewStatus).not.toBe('match');
      expect(row.visualReviewRationale).toMatch(/Grading state differs|below the visual-review minimum|visual cap reached/);
      expect(row.visualReviewFinalDecision).toBeUndefined();
      expect(currentMarketContextAdmission(row).eligible).toBe(false);
    }
  });
});
