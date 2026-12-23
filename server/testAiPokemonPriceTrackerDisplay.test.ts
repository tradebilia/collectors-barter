import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { TestAiPokemonPriceTrackerGradeReference } from '../client/src/components/test-ai/TestAiPokemonPriceTrackerGradeReference';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { sourceEvidenceStatus } from '../shared/testAiSourceDisplay';
import { POKEMON_PRICE_TRACKER_QUERY_VERSION, pokemonPriceTrackerReferenceFields } from '../shared/testAiPokemonPriceTracker';

const target = { title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', category: 'pokemon', grade: '7', certificationCompany: 'BGS',
  itemDetails: { cardName: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends', editionEra: 'Other', cardType: 'Regular', finish: 'Holo' } };
const card = { name: 'Rayquaza (Shiny)', cardNumber: 'SL10', setName: 'Call of Legends', prices: { primaryPrinting: 'Holofoil', market: 400 } };
const packet = { request: { lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION }, status: 'success', selected: { exactIdentity: true, card }, detail: card };
const observation = (data: any) => ({ id: 'pokemon_price_tracker', label: 'Pokémon Price Tracker', kind: 'reference' as const, status: sourceEvidenceStatus(data), fields: pokemonPriceTrackerReferenceFields(data) });
const reference = { label: 'BGS 7', status: 'available' as const, summary: { count: 4, averagePrice: 1744.3, medianPrice: 1652.5, minPrice: 1211, maxPrice: 2461.2 }, individualListingsStatus: 'not_returned' as const, soldListings: [], message: 'Provider grade summary only.' };

describe('Pokémon Price Tracker reference handoff and display', () => {
  it('aligns the actual catalog name/number/set/finish without a false generic variant conflict', () => {
    const original = JSON.stringify(packet);
    const fields = pokemonPriceTrackerReferenceFields(packet);
    expect(fields).toEqual({ cardName: card.name, set: card.setName, cardNumber: card.cardNumber, finish: 'Holofoil' });
    expect(fields).not.toHaveProperty('variant');
    const summary = normalizeTestAiEvidence(target, [observation(packet)]);
    expect(summary.reviewFlags.filter(flag => flag.kind === 'material')).toEqual([]);
    expect(summary.alignedSources[0].fields).toEqual(expect.arrayContaining(['Card name', 'Card #', 'Set', 'Finish']));
    expect(summary.guideAnchors).toEqual([]);
    expect(summary.marketEvidence).toEqual([]);
    expect(summary.marketEvidencePriceSummaries).toEqual([]);
    expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
    expect(summary.evidenceSufficiency.askingListingCount).toBe(0);
    expect(summary.sourceDecisions?.[0]).toMatchObject({ accepted: 0, currentValue: 0, historicalTrend: 0, context: 0 });
    expect(JSON.stringify(packet)).toBe(original);
  });

  it.each([
    ['Card name', { name: 'Rayquaza GX' }],
    ['Card #', { cardNumber: 'SL1' }],
    ['Card #', { cardNumber: '10' }],
    ['Set', { setName: 'Call of Legends 2' }],
    ['Finish', { prices: { primaryPrinting: 'Reverse Holofoil' } }],
  ])('preserves genuine reference conflict for %s: %j', (field, change) => {
    const summary = normalizeTestAiEvidence(target, [observation({ ...packet, detail: { ...card, ...change } })]);
    expect(summary.reviewFlags).toContainEqual(expect.objectContaining({ kind: 'material', field }));
  });

  it('requires independent target Shiny evidence in reference normalization as well as selection', () => {
    const summary = normalizeTestAiEvidence({ ...target, title: 'Rayquaza SL10 BGS7' }, [observation(packet)]);
    expect(summary.reviewFlags).toContainEqual(expect.objectContaining({ kind: 'material', field: 'Card name' }));
  });

  it('does not apply the source-local Shiny name convention to unrelated sources', () => {
    const summary = normalizeTestAiEvidence(target, [{ ...observation(packet), id: 'tcgdex' }]);
    expect(summary.reviewFlags).toContainEqual(expect.objectContaining({ kind: 'material', field: 'Card name' }));
  });

  it('does not project unselected catalog candidates as reference identity', () => {
    expect(pokemonPriceTrackerReferenceFields({ status: 'review_required', candidates: [{ card }] })).toEqual({});
  });

  it('keeps different EX expansions restrictive in the actual reference normalizer', () => {
    const summary = normalizeTestAiEvidence({ ...target, itemDetails: { ...target.itemDetails, setName: 'EX Dragon' } }, [observation({ ...packet, detail: { ...card, setName: 'EX Deoxys' } })]);
    expect(summary.reviewFlags).toContainEqual(expect.objectContaining({ kind: 'material', field: 'Set' }));
  });

  it('retains partial selected catalog facts without labeling the lookup a completed empty search', () => {
    const partial = { ...packet, status: 'partial', detail: null };
    expect(sourceEvidenceStatus(partial)).toBe('partial');
    const summary = normalizeTestAiEvidence(target, [observation(partial)]);
    expect(summary.reviewFlags.filter(flag => flag.kind === 'material')).toEqual([]);
    expect(summary.reviewFlags).toContainEqual(expect.objectContaining({ kind: 'coverage' }));
    expect(summary.alignedSources).toHaveLength(1);
    expect(sourceEvidenceStatus({ status: 'partial' })).toBe('error');
  });

  it('renders the exact BGS7 count/average/median/range with explicit plan and non-valuation notices', () => {
    const html = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerGradeReference, { reference }));
    for (const visible of ['BGS 7', 'Tracked sales (provider count)', '>4<', '$1,744.30', '$1,652.50', '$1,211.00', '$2,461.20', 'Business-plan-only', 'This does not mean zero sales', 'do not enter Tradebilia valuation']) expect(html).toContain(visible);
    expect(html).not.toContain('PSA 7');
  });

  it('does not render missing grade summaries as zero prices or another grade', () => {
    const html = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerGradeReference, { reference: { ...reference, label: 'BGS 6', status: 'not_returned', summary: null, message: 'Exact grade was not returned.' } }));
    expect(html).toContain('Exact grade was not returned');
    expect(html).not.toContain('$0.00'); expect(html).not.toContain('$1,744.30');
  });

  it('wires the shared adapter and fresh query version on both Item A/B query branches', () => {
    const source = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
    expect(source).toContain('fields: pokemonPriceTrackerReferenceFields(pokemonPriceTrackerData)');
    const block = source.slice(source.indexOf('  const leftPokemonPriceTrackerQuery ='), source.indexOf('  const leftTheCardApiQuery ='));
    expect(block.match(/lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION/g)).toHaveLength(4);
    expect(source).toContain('<TestAiPokemonPriceTrackerGradeReference reference={data?.gradeReference} />');
  });
});
