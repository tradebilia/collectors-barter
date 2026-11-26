import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-core-identity-key', appId: 'offline-core' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
vi.mock('./db', () => ({ getDb: () => { throw new Error('DB forbidden'); }, requireDb: () => { throw new Error('DB forbidden'); } }));
import { invokeLLM } from './_core/llm';
import { buildVisualTargetMetadata, coinsSingleVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, buildDeclaredIdentityReviews, filterVisualSourceCandidates, type VisualSourceCandidate } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
const TITLE = '1886 Indian Head Small Cent 1C BN Bronze Business Strike Philadelphia';
const TARGET_TITLE = 'Antique 1886 Type 2 Indian Head Cent';
const DETAILS = { year: '1886', composition: 'Bronze', denomination: '1c', country: 'United States', variety: 'Indian Head', mintMark: 'Philadelphia', isGraded: 'No' };
const metadata = (details: Record<string, unknown> = {}, title = TARGET_TITLE, category = 'coins', itemType = 'single_coin') => buildVisualTargetMetadata({ title, category, itemType, fullItemDetails: { ...DETAILS, ...details } });
const candidate = (patch: VisualSourceCandidate = {}): VisualSourceCandidate => ({ title: TITLE, price: 11.99, currency: 'USD', saleId: 'offline-core-sale', imageUrl: 'https://example.test/core-candidate.jpg', itemDetails: { year: '1886', composition: 'Bronze', denomination: 'Small Cent', variety: 'Indian Head', series: 'Indian Head', mintMark: 'Philadelphia' }, ...patch });
const model = vi.mocked(invokeLLM);
const pipeline = (input = candidate(), target = metadata()) => {
  const before = structuredClone(input);
  const score = coinsSingleVisualScore(input, target);
  const scored = { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards, metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown };
  const direct = buildMetadataFieldComparisons(target, scored);
  const listing = withMetadataFieldComparisons(target, { ...scored, metadataFieldComparisons: direct });
  expect(input).toEqual(before);
  return { score, direct, listing, rows: listing.metadataFieldComparisons };
};
const row = (rows: ReturnType<typeof buildMetadataFieldComparisons>, key = 'coinTitleSeriesType') => {
  const found = rows.filter(value => value.fieldKey === key); expect(found).toHaveLength(1); return found[0]!;
};
const identityAward = (input = candidate(), target = metadata()) => coinsSingleVisualScore(input, target).awards.filter(award => award.field === 'coinTitleSeriesType');
beforeEach(() => { model.mockReset(); vi.stubGlobal('fetch', () => { throw new Error('No network'); }); });

describe('Single Coin core identity actual scorer → builder → projector → SSR', () => {
  it('keeps the supported screenshot at 73 from year20+denomination15+mint15+variety20+metal3, with informational core and unconfirmed Type 2', () => {
    const { score, direct, listing, rows } = pipeline();
    expect(score.score).toBe(73);
    expect(score.matched).toEqual(['yearDate', 'denomination', 'mintMark', 'variety', 'compositionMetal']);
    expect(identityAward()).toEqual([]);
    expect(score.unknown).not.toContain('coinTitleSeriesType');
    for (const comparisons of [direct, rows]) {
      expect(row(comparisons)).toMatchObject({ targetValue: TARGET_TITLE, candidateValue: 'Indian Head', titleDerivedValue: 'Indian Head Cent (detected in title)', status: 'match', titleDerivedStatus: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, structured: false, titleDerived: false, matched: false, awards: [], sources: [], scoringEvidence: [] } });
      expect(row(comparisons, 'coinSubtype')).toMatchObject({ targetValue: 'Type 2', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false } });
      expect(comparisons.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
      expect(comparisons.reduce((sum, value) => sum + (value.rankingContribution?.awardedPoints ?? 0), 0)).toBe(73);
      expect(row(comparisons, 'year').rankingContribution?.awardedPoints).toBe(20);
      expect(row(comparisons, 'composition').rankingContribution?.awardedPoints).toBe(3);
    }
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
    expect(html).toContain('data-ranking-score-total="true">73<');
    expect(html).toContain('Coin subtype'); expect(html).toContain('Type 2');
    const renderedRows = [...(html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)];
    const coreCells = renderedRows[rows.findIndex(value => value.fieldKey === 'coinTitleSeriesType')]![1]!;
    expect(coreCells).toContain(TARGET_TITLE);
    expect(coreCells).not.toContain('bg-cyan');
    expect(coreCells).not.toContain('bg-violet');
    expect(findMaterialMetadataConflicts(metadata(), candidate())).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate()], metadata())).toEqual([]);
  });

  it.each(['Antique', 'Rare', 'Vintage', 'Scarce', 'Beautiful'])('does not require the target sales word %s', word => {
    const { score, rows } = pipeline(candidate(), metadata({}, `${word} 1886 Type 2 Indian Head Cent`));
    expect(score.score).toBe(73); expect(row(rows).status).toBe('match'); expect(row(rows, 'coinSubtype').status).toBe('unknown');
  });

  it('keeps a title-only identity witness genuinely title-derived rather than inventing structured series', () => {
    const { score, rows } = pipeline(candidate({ itemDetails: {} }));
    expect(score.awards.filter(value => value.field === 'coinTitleSeriesType')).toEqual([]);
    expect(row(rows)).toMatchObject({ candidateValue: 'Unknown', status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    expect(row(rows, 'coinSubtype').status).toBe('unknown');
  });

  it.each(['Type 2', 'Type II'])('reports the independently observed matching subtype %s without extra points', type => {
    const input = candidate({ title: `${TITLE} ${type}` }); const { score, rows } = pipeline(input);
    expect(score.score).toBe(73); expect(row(rows).status).toBe('match');
    expect(row(rows, 'coinSubtype')).toMatchObject({ titleDerivedValue: 'Type 2 (detected in title)', status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
  });

  it.each([
    ['title Type 1', { title: `${TITLE} Type 1` }],
    ['structured Type 1', { itemDetails: { series: 'Indian Head', denomination: 'Small Cent', coinSubtype: 'Type 1' } }],
    ['matching structured Type 2 but contrary title Type 1', { title: `${TITLE} Type 1`, itemDetails: { series: 'Indian Head', denomination: 'Small Cent', coinSubtype: 'Type 2' } }],
    ['matching title Type 2 but contrary raw Type 1', { title: `${TITLE} Type 2`, rawMetadata: { subtype: 'Type 1' } }],
  ] as const)('blocks %s in score, Result, shared material and declared identity', (_label, patch) => {
    const input = candidate(patch); const { score, rows } = pipeline(input);
    expect(score.awards.some(value => value.field === 'coinTitleSeriesType')).toBe(false);
    expect(row(rows)).toMatchObject({ status: 'different', rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
    expect(row(rows, 'coinSubtype').status).toBe('different');
    expect(findMaterialMetadataConflicts(metadata(), input).some(value => value.field === 'coinSubtype')).toBe(true);
    expect(buildDeclaredIdentityReviews([input], metadata())[0]?.rationale).toMatch(/subtype|coinSubtype/);
  });

  it.each([
    ['contrary structured Lincoln', { itemDetails: { series: 'Lincoln', denomination: 'Small Cent' } }],
    ['contrary title Lincoln', { title: '1886 Lincoln Cent' }],
    ['contrary coinSeries alias', { coinSeries: 'Lincoln' }],
    ['contrary nested raw family', { rawMetadata: { series: 'Lincoln' } }],
    ['contrary raw denomination', { rawMetadata: { denomination: 'Dollar' } }],
  ] as const)('never lets matching evidence hide %s', (_label, patch) => {
    const input = candidate(patch); const { rows } = pipeline(input);
    expect(identityAward(input)).toEqual([]); expect(row(rows).status).toBe('different');
    expect(findMaterialMetadataConflicts(metadata(), input).length).toBeGreaterThan(0);
    expect(buildDeclaredIdentityReviews([input], metadata())).toHaveLength(1);
  });

  it('requires a supported full core, not just the partial Indian Head family', () => {
    const input = candidate({ title: '1886 Indian Head', itemDetails: { series: 'Indian Head' } });
    const { score, rows } = pipeline(input);
    expect(identityAward(input)).toEqual([]); expect(score.unknown).not.toContain('coinTitleSeriesType');
    expect(row(rows).status).toBe('unknown'); expect(buildDeclaredIdentityReviews([input], metadata())).toEqual([]);
  });

  it('can resolve a Type-only structured field from the actual target title without treating Type 2 as a family', () => {
    const { rows } = pipeline(candidate(), metadata({ type: 'Type 2' }));
    expect(row(rows).status).toBe('match'); expect(row(rows, 'coinSubtype').status).toBe('unknown');
  });

  it('retains core and subtype diagnostics under the existing 40-row cap without duplicate potential', () => {
    const extras = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`extra${index}`, `value${index}`]));
    const { rows } = pipeline(candidate({ itemDetails: { ...candidate().itemDetails as object, ...extras } }), metadata(extras));
    expect(rows).toHaveLength(40); expect(row(rows).status).toBe('match'); expect(row(rows, 'coinSubtype').status).toBe('unknown');
    expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  });

  it.each(['coin_set', 'paper_money', 'collection_lot'])('does not add the Single Coin subtype policy to %s', itemType => {
    const target = metadata({}, TARGET_TITLE, 'coins', itemType);
    const comparisons = buildMetadataFieldComparisons(target, candidate({ title: `${TITLE} Type 1` }));
    expect(comparisons.some(value => value.fieldKey === 'coinSubtype')).toBe(false);
    expect(findMaterialMetadataConflicts(target, candidate({ title: `${TITLE} Type 1` })).some(value => value.field === 'coinSubtype')).toBe(false);
  });

  it('applies consistently to the existing legacy empty-type Coins target', () => {
    // The current builder writes "unknown" for a blank input. Legacy stored
    // metadata instead has a genuinely empty field; keep that scope distinct.
    const target = metadata({}, TARGET_TITLE, 'coins', '').replace('itemType=unknown;', 'itemType=;');
    const { rows } = pipeline(candidate(), target);
    expect(identityAward(candidate(), target)).toHaveLength(0); expect(row(rows).status).toBe('match');
    expect(findMaterialMetadataConflicts(target, candidate({ title: `${TITLE} Type 1` })).some(value => value.field === 'coinSubtype')).toBe(true);
  });
});

describe('actual bounded visual filter preserves first-match finality and explicit subtype holds', () => {
  const run = (input: VisualSourceCandidate) => filterVisualSourceCandidates({ targetMetadata: metadata(), targetImageUrl: 'https://example.test/core-target.jpg', listings: [input], sourceRole: 'marketplace', sourceLabel: 'Offline Coin core identity', visualProvider: 'openai' });
  it('dispatches the newly eligible identity and needs one genuine synthetic deciding visual match', async () => {
    model.mockResolvedValue({ id: 'offline-core-review', created: 0, model: 'offline-core', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ reviews: [{ candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic images confirm the same raw coin.', visualDifferences: [], visualEvidence: { identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true, denominationMatches: true, mintMarkMatches: true, rawOrLooseVisible: true, slabVisible: false } }] }) } }] });
    const result = await run(candidate());
    expect(model).toHaveBeenCalledTimes(1);
    const rows = [...result.listings, ...(result.contextListings ?? [])];
    expect(rows).toHaveLength(1); expect(rows[0]?.metadataMatchScore).toBe(73);
    expect(rows[0]?.visualReviewStatus).toBe('match');
    expect(rows[0]?.visualExecution).toMatchObject({ state: 'completed', identity: { result: 'match', origin: 'visual' }, attempts: [{ ordinal: 1, stage: 'initial', outcome: 'usable_review' }] });
    expect(rows[0]?.visualAudit).toMatchObject({ finalPass: 'initial', retryStatus: 'not_needed' });
    expect(rows[0]?.metadataFieldComparisons?.find(value => value.fieldKey === 'coinSubtype')?.status).toBe('unknown');
  });
  it('does not dispatch an explicitly contrary subtype even if the title and series otherwise match', async () => {
    const result = await run(candidate({ title: `${TITLE} Type 1` }));
    expect(model).not.toHaveBeenCalled();
    const rows = [...result.listings, ...(result.contextListings ?? [])];
    expect(rows).toHaveLength(1); expect(rows[0]?.visualReviewStatus).toBe('mismatch');
    expect(rows[0]?.visualExecution).toMatchObject({ hardExclusion: true, attempts: [] });
    expect(JSON.stringify(rows[0])).toMatch(/subtype|coinSubtype/);
  });
});
