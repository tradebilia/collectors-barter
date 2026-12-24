import { describe, expect, it } from 'vitest';
import { normalizeTestAiEvidence, type EvidenceSourceObservation } from '../shared/testAiEvidenceNormalization';
const target = { title: '2022 Charizard', category: 'pokemon', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '154', cardType: 'V',
    setName: 'Pokemon Sword & Shield', finish: 'Full Art', language: 'English' }) };
const fields = { cardName: 'Charizard V (Alternate Full Art)', cardNumber: '154/172', set: 'SWSH09: Brilliant Stars', finish: 'Holofoil' };
function summary(overrides: Record<string, unknown> = {}, id = 'pokemon_price_tracker', input = target) {
  const source: EvidenceSourceObservation = { id, label: 'Pokémon Price Tracker', kind: 'reference', status: 'success', fields: { ...fields, ...overrides } };
  return normalizeTestAiEvidence(input, [source]);
}
describe('Price Tracker reference identity dimensions, never market authority', () => {
  it('keeps typed name, bare numerator, series coverage and art/foil dimensions out of false material flags', () => {
    const result = summary();
    expect(result.reviewFlags.filter(flag => flag.kind === 'material')).toEqual([]);
    expect(result.reviewFlags.some(flag => flag.kind === 'context')).toBe(true);
    expect(result.guideAnchors).toEqual([]); expect(result.evidenceSufficiency.completedSaleCount).toBe(0);
    expect(result.evidenceSufficiency.askingListingCount).toBe(0);
  });
  it.each([
    ['species', { cardName: 'Dragonite V (Alternate Full Art)' }], ['number', { cardNumber: '153/172' }],
    ['namespace', { cardNumber: 'SWSH154' }], ['expansion', { set: 'SM: Team Up' }],
    ['unknown expansion', { set: 'Unknown Release' }], ['artwork', { finish: 'Rainbow Rare' }],
    ['name mechanic', { cardName: 'Charizard VMAX (Alternate Full Art)' }],
    ['name artwork', { cardName: 'Charizard V (Rainbow Rare)' }],
  ])('retains a genuine %s material conflict', (_label, changes) => {
    expect(summary(changes).reviewFlags.some(flag => flag.kind === 'material')).toBe(true);
  });
  it('retains known opposing number totals', () => {
    const input = { ...target, itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), cardNumber: '154/172' }) };
    expect(summary({ cardNumber: '154/173' }, 'pokemon_price_tracker', input).reviewFlags.some(flag => flag.kind === 'material')).toBe(true);
  });
  it.each([
    { cardName: 'Charizard VMAX', cardType: 'V', finish: 'Full Art' },
    { cardName: 'Charizard V (Rainbow Rare)', cardType: 'V', finish: 'Holofoil' },
  ])('retains independently opposing target-name dimensions beside structured fields: %j', changes => {
    const input = { ...target, itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), ...changes }) };
    expect(summary({}, 'pokemon_price_tracker', input).reviewFlags).toContainEqual(expect.objectContaining({ kind: 'material', field: 'Card name' }));
  });
  it('keeps Full Art coverage one-way and holds an Alternate Full Art target against generic Full Art', () => {
    const input = { ...target, itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), cardName: 'Charizard V (Alternate Full Art)', finish: 'Alternate Full Art', setName: 'Brilliant Stars' }) };
    expect(summary({ cardName: 'Charizard V (Full Art)' }, 'pokemon_price_tracker', input).reviewFlags)
      .toContainEqual(expect.objectContaining({ kind: 'material', field: 'Card name' }));
  });
  it('does not extend reference-only comparison treatment to another source', () => {
    expect(summary({}, 'sold_comps').reviewFlags.some(flag => flag.kind === 'material')).toBe(true);
  });
  it('does not extend Pokemon reference semantics to another category', () => {
    expect(summary({}, 'pokemon_price_tracker', { ...target, category: 'sports_cards' }).reviewFlags.some(flag => flag.kind === 'material')).toBe(true);
  });
});
