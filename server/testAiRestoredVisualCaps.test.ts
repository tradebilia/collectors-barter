import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const denied = vi.hoisted(() => ({ model: vi.fn(), db: vi.fn(() => { throw new Error('Cap tests forbid database access'); }) }));
vi.mock('./_core/llm', () => ({ invokeLLM: denied.model }));
vi.mock('./db', () => ({ getDb: denied.db, requireDb: denied.db }));
import {
  annotatePreVisualComparableScores, buildVisualTargetMetadata, filterVisualSourceCandidates,
  coinsSingleVisualCap, coinsSetVisualCap, comicsSingleVisualCap, disneyPinsVisualCap,
  moviesVisualCap, musicVisualCap, paperMoneyVisualCap, pokemonVisualCap,
  sportsCardSetVisualCap, sportsCardSingleVisualCap, sportsCardUnopenedVisualCap,
  stampsSingleVisualCap, stampsSetVisualCap, videoGameVisualCap, vintageToyVisualCap,
} from './testAiVisualSourceFilter';
import { bindMetadataRankingPopulation, freezeMetadataRankingPopulation } from '../shared/testAiRankingPopulation';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';

type Row = Record<string, any>;
const input = (count = 24): Row[] => Array.from({ length: count }, (_, index) => ({
  title: 'Example collectible', saleId: `restored-${index}`, imageUrl: `https://example.test/restored/${index}.jpg`,
}));
const run = (listings = input(), patch: Row = {}) => filterVisualSourceCandidates({
  sourceRole: 'marketplace', sourceLabel: 'Offline restored-cap fixture', visualProvider: 'openai',
  targetImageUrl: 'https://example.test/restored/target.jpg', targetMetadata: 'title=Example collectible; category=other', listings, ...patch,
});
const rows = (result: Awaited<ReturnType<typeof run>>) => [...result.listings, ...(result.contextListings ?? [])];
const indexOf = (request: Row) => Number(JSON.stringify(request.messages).match(/CANDIDATE (\d+)(?::|\s)/)![1]);
const response = (index: number, match: boolean) => ({ choices: [{ message: { content: JSON.stringify({ reviews: [{
  candidateIndex: index, finalDecision: match ? 'match' : 'no_match', verdict: match ? 'match' : 'mismatch', confidence: 'high',
  rationale: match ? 'The inspected item identity matches.' : 'The artwork belongs to a different item.',
  visualDifferences: [], visualEvidence: { identityMatches: match, artworkMatches: match, rawOrLooseVisible: true, slabVisible: false },
}] }) } }] });

beforeEach(() => {
  denied.model.mockReset(); denied.db.mockClear();
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Cap tests forbid external network access'); }));
});
afterEach(() => { expect(denied.db).not.toHaveBeenCalled(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('restored native cap policy', () => {
  it('retains all historical score-band functions, including the unopened 70-74 band', () => {
    const bands = (cap: (score: number) => number, scores: number[], expected: number[]) => expect(scores.map(cap)).toEqual(expected);
    for (const cap of [coinsSingleVisualCap, coinsSetVisualCap, moviesVisualCap, paperMoneyVisualCap, pokemonVisualCap, vintageToyVisualCap])
      bands(cap, [100, 90, 89, 80, 79, 70, 69, 60, 59], [8, 8, 6, 6, 4, 4, 4, 4, 0]);
    for (const cap of [sportsCardSingleVisualCap, comicsSingleVisualCap])
      bands(cap, [90, 89, 80, 79, 70, 69, 60, 59, 50, 49], [10, 8, 8, 6, 6, 4, 4, 2, 2, 0]);
    bands(sportsCardSetVisualCap, [85, 84, 70, 69, 60, 59, 50, 49], [10, 6, 6, 4, 4, 2, 2, 0]);
    bands(sportsCardUnopenedVisualCap, [90, 89, 75, 74, 70, 69, 60, 59, 55, 54], [10, 6, 6, 3, 3, 4, 4, 2, 2, 0]);
    for (const cap of [musicVisualCap, stampsSingleVisualCap, stampsSetVisualCap])
      bands(cap, [90, 89, 80, 79, 70, 69, 50, 49], [8, 6, 6, 4, 4, 4, 4, 0]);
    bands(disneyPinsVisualCap, [90, 89, 80, 79, 70, 69, 40, 39], [8, 6, 6, 4, 4, 4, 4, 0]);
    bands(videoGameVisualCap, [90, 89, 80, 79, 70, 69, 50, 49, 40, 39], [8, 6, 6, 4, 4, 4, 4, 2, 2, 0]);
  });

  it.each([2, 3])('uses exactly the three-match target at the completed window boundary (%s matches)', async accepted => {
    denied.model.mockImplementation(async request => {
      const index = indexOf(request); return response(index, index < accepted);
    });
    const result = await run();
    expect(result.reviewedCount).toBe(accepted === 2 ? 24 : 20);
    expect(denied.model).toHaveBeenCalledTimes(accepted === 2 ? 24 : 20);
    expect(rows(result)).toHaveLength(24);
    const held = rows(result).filter(row => row.visualExecution?.reasonCode === 'adaptive_match_target');
    expect(held).toHaveLength(accepted === 2 ? 0 : 4);
    for (const row of held) {
      expect(row.visualExecution).toMatchObject({ attempts: [], identity: { result: 'not_established' } });
      expect(currentMarketContextAdmission({ ...row, metadataMatchScore: 100 }).eligible).toBe(false);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps intentional review-all audit selection bounded by the historical 30-candidate queue', async () => {
    denied.model.mockImplementation(async request => response(indexOf(request), false));
    const result = await run(input(35), { reviewAllImageBearingCandidates: true });
    expect(denied.model).toHaveBeenCalledTimes(30);
    expect(rows(result)).toHaveLength(35);
    const held = rows(result).filter(row => row.visualExecution?.reasonCode === 'adaptive_window_limit');
    expect(held).toHaveLength(5);
    for (const row of held) {
      expect(row.visualExecution?.attempts).toEqual([]);
      expect(currentMarketContextAdmission({ ...row, metadataMatchScore: 100 }).eligible).toBe(false);
    }
  });

  it('does not remove early-match or 120-second limits for explicit audit callers', async () => {
    denied.model.mockImplementation(async request => response(indexOf(request), true));
    const adaptive = await run(input(35), { reviewAllImageBearingCandidates: true });
    expect(adaptive.reviewedCount).toBe(20);
    expect(rows(adaptive).filter(row => row.visualExecution?.reasonCode === 'adaptive_match_target')).toHaveLength(10);
    denied.model.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(0);
    denied.model.mockImplementation(async request => { vi.setSystemTime(120_000); return response(indexOf(request), false); });
    const expired = await run(input(8), { reviewAllImageBearingCandidates: true });
    expect(denied.model).toHaveBeenCalledTimes(1);
    expect(expired.deadlineReached).toBe(true);
    expect(rows(expired).filter(row => row.visualExecution?.reasonCode === 'overall_deadline')).toHaveLength(7);
  });

  it('recovers at most 32 missing ranked photos without changing original scores, ranks or retained occurrences', async () => {
    const details = { gameTitle: 'Metroid', platform: 'NES', completeInBox: 'Yes', sealed: 'No' };
    const targetMetadata = buildVisualTargetMetadata({ title: 'Metroid NES CIB', category: 'video_games', itemType: 'game', isGraded: false, fullItemDetails: details });
    const listings = input(36).map(({ imageUrl: _image, ...row }, index) => ({ ...row, title: 'Metroid NES CIB',
      fullItemDetails: details, isGraded: false, url: `https://example.test/restored/listing-${index}` }));
    const frozen = freezeMetadataRankingPopulation(listings, { populationId: 'ranked-recovery-cap', sourceId: 'offline', scorerRole: 'exact_comparable' });
    const population = bindMetadataRankingPopulation(frozen, annotatePreVisualComparableScores(frozen.listings, targetMetadata));
    const expected = new Map(population.listings.map(row => [row.saleId, { score: row.metadataMatchScore, rank: row.metadataMatchRank, ordinal: (row.metadataRanking as Row).ordinal }]));
    const original = structuredClone(population.listings);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(`<meta property="og:image" content="${url}.jpg">`, { headers: { 'content-type': 'text/html' } })));
    denied.model.mockImplementation(async request => response(indexOf(request), true));
    const result = await run(population.listings, { targetMetadata, rankingPopulation: population });
    expect(fetch).toHaveBeenCalledTimes(32);
    expect(denied.model).toHaveBeenCalledTimes(4);
    expect(rows(result)).toHaveLength(36);
    expect(rows(result).filter(row => row.imageRetrieval?.method === 'listing_page_fallback')).toHaveLength(32);
    for (const row of rows(result)) {
      expect({ score: row.metadataMatchScore, rank: row.metadataMatchRank, ordinal: row.metadataRanking?.ordinal }).toEqual(expected.get(row.saleId));
      if (!row.visualExecution?.attempts.length) expect(currentMarketContextAdmission(row).eligible).toBe(false);
    }
    expect(population.listings).toEqual(original);
  });
});
