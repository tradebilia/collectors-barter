import { describe, expect, it } from 'vitest';
import { assessPokemonPriceTrackerIdentity, assessPokemonPriceTrackerDetail, pokemonPriceTrackerCatalogRowsAgree } from './pokemonPriceTrackerIdentity';

const target = {
  title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', category: 'pokemon',
  itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10', cardType: 'Regular',
    editionEra: 'Other', finish: 'Holo', language: 'English', year: '2011', setName: 'Call of Legends' }),
};
const card = { id: '1234567890abcdef12345678', tcgPlayerId: '88629', setId: 1415,
  name: 'Rayquaza (Shiny)', cardNumber: 'SL10', setName: 'Call of Legends', cardType: 'Pokemon',
  stage: 'Basic', prices: { primaryPrinting: 'Holofoil' } };
const input = (patch: Record<string, unknown>) => ({ ...target,
  itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch }) });
const assess = (row: Record<string, unknown> = card, request = target) => assessPokemonPriceTrackerIdentity(request, row);

describe('Price Tracker explicit generic class versus Regular base identity', () => {
  it('accepts the real Rayquaza generic Pokemon class without rewriting either original', () => {
    const before = JSON.stringify([target, card]);
    expect(assess()).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    expect(assessPokemonPriceTrackerDetail(target, card, { ...card }, [], 'english')).toEqual([]);
    expect(JSON.stringify([target, card])).toBe(before);
  });
  it('accepts coherent Regular and generic class sibling representations', () => {
    expect(pokemonPriceTrackerCatalogRowsAgree([card, { ...card, cardType: 'Regular' }])).toBe(true);
  });
  it.each(['GX', 'V', 'VMAX', 'VSTAR', 'ex'])('retains an opposing declared %s mechanic', mechanic => {
    expect(assess({ ...card, mechanic } as typeof card).exactIdentity).toBe(false);
    expect(assess({ ...card, rawMetadata: { cardType: mechanic } } as typeof card).exactIdentity).toBe(false);
  });
  it.each(['GX', 'V', 'VMAX', 'VSTAR', 'ex'])('retains %s inside original compound finish and printing', mechanic => {
    const before = JSON.stringify([target, card]);
    const printing = `${mechanic} Holofoil`;
    expect(assess({ ...card, prices: { primaryPrinting: printing } }).exactIdentity).toBe(false);
    expect(assess({ ...card, rawMetadata: { finish: printing } } as typeof card).exactIdentity).toBe(false);
    expect(assessPokemonPriceTrackerDetail(target, card, { ...card, prices: { primaryPrinting: printing } }, [], 'english')).toContain('mechanic');
    expect(JSON.stringify([target, card])).toBe(before);
  });
  it.each(['Rayquaza V GX reference #SL10', 'Rayquaza without V #SL10', 'Rayquaza not V #SL10'])('does not infer base from unresolved enhanced title %s', title => {
    const row = { ...card, title };
    const before = JSON.stringify([target, row]);
    expect(assess(row).failingDimensions).toContain('mechanic');
    expect(assessPokemonPriceTrackerDetail(target, card, row, [], 'english')).toContain('mechanic');
    expect(pokemonPriceTrackerCatalogRowsAgree([card, row])).toBe(false);
    expect(JSON.stringify([target, row])).toBe(before);
  });
  it.each(['Rayquaza EX condition #SL10', 'Rayquaza NM/EX #SL10', 'Rayquaza condition: EX #SL10', 'Rayquaza BGS EX 7 #SL10'])('retains base identity with an actual condition label %s', title => {
    expect(assess({ ...card, title }).exactIdentity).toBe(true);
    expect(assessPokemonPriceTrackerDetail(target, card, { ...card, title }, [], 'english')).toEqual([]);
  });
  it.each([undefined, 'Unknown', 'Other', 'Regular GX'])('does not infer base identity from missing or unknown class %s', cardType => {
    expect(assess({ ...card, cardType } as typeof card).exactIdentity).toBe(false);
  });
  it('does not turn a generic Pokemon class into an enhanced target without a provider mechanic', () => {
    expect(assess(card, input({ cardType: 'V' })).exactIdentity).toBe(false);
    expect(assess(card, input({ cardType: 'GX' })).exactIdentity).toBe(false);
  });
  it('preserves an enhanced mechanic declared in the actual provider name', () => {
    const request = { ...input({ cardType: 'V' }), title: '2011 Shiny Rayquaza V #SL10' };
    expect(assess({ ...card, name: 'Rayquaza V (Shiny)' }, request).exactIdentity).toBe(true);
    expect(assess({ ...card, name: 'Rayquaza V (Shiny)' }).exactIdentity).toBe(false);
  });
  it.each(['10', '20/95', 'SL11'])('retains the genuine card-number conflict %s', cardNumber => {
    expect(assess({ ...card, cardNumber }).failingDimensions).toContain('cardNumber');
  });
  it('does not hide an independently conflicting or malformed provider name', () => {
    expect(assess({ ...card, rawMetadata: { cardName: 'Pikachu' } } as typeof card).exactIdentity).toBe(false);
    expect(assess({ ...card, name: 'Rayquaza (Unknown)' }).exactIdentity).toBe(false);
  });
  it('does not resolve missing target type by borrowing provider Regular', () => {
    expect(assess({ ...card, cardType: 'Regular' }, input({ cardType: undefined })).exactIdentity).toBe(false);
  });
});
