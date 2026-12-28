import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const model = vi.hoisted(() => vi.fn());
vi.mock('./_core/llm', () => ({ invokeLLM: model }));
import { buildVisualTargetMetadata, filterVisualSourceCandidates, pokemonVisualCap,
  pokemonVisualScore, prepareVisualSourceReviewOpportunity, type VisualSourceCandidate } from './testAiVisualSourceFilter';

const metadata = buildVisualTargetMetadata({ title: 'Charizard Base Set #4/102', category: 'pokemon',
  itemType: 'single_card', fullItemDetails: { cardName: 'Charizard', cardNumber: '4/102', setName: 'Base Set',
    finish: 'Normal', rarity: 'Common', language: 'English' } });
const row = (id = 'one', patch: Record<string, unknown> = {}): VisualSourceCandidate => ({ id,
  title: 'Charizard Base Set #4/102', cardName: 'Charizard', cardNumber: '4/102', setName: 'Base Set',
  imageUrl: `https://example.test/mercari-minimum/${id}.jpg`, ...patch });
const prepare = (listings: VisualSourceCandidate[], sourceId?: 'mercari_sold_comps', targetMetadata = metadata) =>
  prepareVisualSourceReviewOpportunity({ listings, targetMetadata, ...(sourceId ? { sourceId } : {}) });
const allRows = (result: Awaited<ReturnType<typeof filterVisualSourceCandidates>>) => [...result.listings, ...(result.contextListings ?? [])];
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No provider/database/network in minimum tests'); }));
  model.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
    verdict: 'match', finalDecision: 'match', confidence: 'high', rationale: 'Synthetic same card identity.',
    visualEvidence: { rawOrLooseVisible: true, identityMatches: true, artworkMatches: true } }] }) } }] });
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe('Mercari-only Pokemon metadata minimum', () => {
  it.each([50, 55, 60])('selects actual native score %i for Mercari without manufacturing points', score => {
    const candidate = row('one', score === 55 ? { rarity: 'Common' } : score === 60 ? { finish: 'Normal' } : {});
    expect(pokemonVisualScore(candidate, metadata).score).toBe(score);
    const originals = structuredClone(candidate);
    expect(prepare([candidate], 'mercari_sold_comps')).toMatchObject({ supported: true, minimumMetadataScore: 50,
      eligibleCount: 1, cap: 4 });
    expect(candidate).toEqual(originals);
  });
  it('keeps other Pokemon sources at sixty, including spoofed candidate source IDs and labels', () => {
    const result = prepare([row('one', { sourceId: 'mercari_sold_comps', sourceLabel: 'Mercari', marketplace: 'Mercari' })]);
    expect(result).toMatchObject({ minimumMetadataScore: 60, eligibleCount: 0, cap: 0 });
    expect(result.heldCandidates[0].reason).toContain('60');
  });
  it('retains below-fifty and missing-image rows, without selecting them', () => {
    const low = row('low', { title: 'Charizard Base Set', cardNumber: undefined });
    const result = prepare([low, row('no-image', { imageUrl: undefined })], 'mercari_sold_comps');
    expect(result).toMatchObject({ minimumMetadataScore: 50, eligibleCount: 0 });
    expect(result.preparedListings).toHaveLength(2);
    expect(result.heldCandidates.find(entry => entry.item.id === 'low')?.reason).toContain('50');
    expect(result.heldCandidates.find(entry => entry.item.id === 'no-image')?.reason).toMatch(/image unavailable/);
  });
  it('keeps four native slots and all retained occurrences for the newly eligible band', () => {
    const result = prepare(Array.from({ length: 7 }, (_, index) => row(String(index))), 'mercari_sold_comps');
    expect(result).toMatchObject({ minimumMetadataScore: 50, eligibleCount: 4, cap: 4 });
    expect(result.selectedCandidates.map(entry => entry.item.id)).toEqual(['0', '1', '2', '3']);
    expect(result.preparedListings).toHaveLength(7);
  });
  it('does not let the lower minimum erase independent identity or quantity conflicts', () => {
    const result = prepare([row('number', { number: '5/102' }), row('lot', { lotQuantity: 2 })], 'mercari_sold_comps');
    expect(result.eligibleCount).toBe(0); expect(result.preparedListings).toHaveLength(2);
    expect(result.heldCandidates).toHaveLength(2);
  });
  it.each(['single_card', 'set', 'unopened_product'])('reports fifty only for supported Mercari Pokemon %s', itemType => {
    const targetMetadata = buildVisualTargetMetadata({ title: 'Synthetic target', category: 'pokemon', itemType });
    expect(prepare([], 'mercari_sold_comps', targetMetadata)).toMatchObject({ supported: true, minimumMetadataScore: 50 });
    expect(prepare([], undefined, targetMetadata)).toMatchObject({ supported: true, minimumMetadataScore: 60 });
  });
  it('keeps other Mercari categories and collection-only workflows unchanged', () => {
    expect(prepare([], 'mercari_sold_comps', buildVisualTargetMetadata({ title: 'Alien', category: 'movies', itemType: 'individual_movie' })))
      .toMatchObject({ minimumMetadataScore: 60 });
    expect(prepare([], 'mercari_sold_comps', buildVisualTargetMetadata({ title: 'Collection', category: 'pokemon', itemType: 'collection_lot' })))
      .toMatchObject({ supported: false, minimumMetadataScore: null, eligibleCount: 0 });
  });
  it.each([49, 50, 59, 60, 70, 80, 90])('preserves default caps and scopes the new band at %i', score => {
    expect(pokemonVisualCap(score)).toBe(score >= 90 ? 8 : score >= 80 ? 6 : score >= 60 ? 4 : 0);
    expect(pokemonVisualCap(score, 50)).toBe(score >= 90 ? 8 : score >= 80 ? 6 : score >= 50 ? 4 : 0);
  });
  it.each([undefined, 'mercari_sold_comps'] as const)('actual dispatch uses the same source policy: %s', async sourceId => {
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Mercari label is not authority',
      ...(sourceId ? { sourceId } : {}), targetMetadata: metadata, targetImageUrl: 'https://example.test/target.jpg', listings: [row()] });
    expect(model).toHaveBeenCalledTimes(sourceId ? 1 : 0);
    expect(allRows(result)).toHaveLength(1);
    expect(allRows(result)[0].metadataMatchScore).toBe(50);
    expect(allRows(result)[0].visualExecution?.attempts).toHaveLength(sourceId ? 1 : 0);
  });
});
