import { describe, expect, it } from 'vitest';
import { itemDescriptionForParsing } from './testAiItemDescription';
import { pokemonSemanticMetadataConflicts } from './testAiPokemonSemanticIdentity';
import { extractDescriptionMetadataWithSources } from '../server/specialistDescriptionMetadata';
import { assessPokemonPriceTrackerIdentity } from '../server/pokemonPriceTrackerIdentity';
import { selectCardsightPokemonPartition } from '../server/cardsightPokemonIdentity';

describe('About Us boundary retains genuine prefix evidence and actual delimiters at read limits', () => {
  it('preserves a genuine Pokémon prefix mechanic conflict despite a long ignored seller suffix', () => {
    const prefix = 'Mechanic: GX\n';
    const candidate = { mechanic: 'V', description: prefix + 'About Us:\n' + 'x'.repeat(220000) };
    const before = JSON.stringify(candidate);
    const expected = pokemonSemanticMetadataConflicts({ mechanic: 'V' }, { mechanic: 'V', description: prefix });
    expect(expected).toContainEqual(expect.objectContaining({ field: 'mechanic' }));
    expect(pokemonSemanticMetadataConflicts({ mechanic: 'V' }, candidate)).toEqual(expected);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('does not treat the artificial scan cutoff as a heading delimiter', () => {
    const description = 'x'.repeat(199991) + '\nAbout Us is printed on the card. Manufacturer: Topps.';
    expect(itemDescriptionForParsing(description)).toBe(description);
    expect(extractDescriptionMetadataWithSources({ title: 'Synthetic collectible', description }).metadata).toMatchObject({ manufacturer: 'Topps' });
  });
  it.each(['\n', '\r\n', ':'])('recognizes an actual %j heading delimiter at the same scan boundary', delimiter => {
    const prefix = 'x'.repeat(199991) + '\n';
    expect(itemDescriptionForParsing(prefix + 'About Us' + delimiter + 'Seller-only text.')).toBe(prefix);
  });
  it('leaves an oversized no-heading description unchanged for existing consumer limits', () => {
    const description = 'Factory sealed booster box. ' + 'x'.repeat(220000);
    expect(itemDescriptionForParsing(description)).toBe(description);
  });
  it.each(['V', 'GX'])('Price Tracker retains the real %s mechanic despite a long seller suffix', mechanic => {
    const target = { title: '2022 Charizard', category: 'pokemon', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '154', cardType: 'V', setName: 'Brilliant Stars', finish: 'Full Art', language: 'English', year: '2022' }) };
    const card = { tcgPlayerId: 263873, name: 'Charizard V (Alternate Full Art)', setName: 'SWSH09: Brilliant Stars', cardNumber: '154/172', description: `Mechanic: ${mechanic}\nAbout Us:\n${'x'.repeat(220000)}` };
    const before = JSON.stringify(card);
    const result = assessPokemonPriceTrackerIdentity(target, card);
    expect(result.exactIdentity).toBe(mechanic === 'V');
    expect(result.failingDimensions.includes('mechanic')).toBe(mechanic === 'GX');
    expect(JSON.stringify(card)).toBe(before);
  });
  it.each(['Normal', 'Reverse Holo'])('Cardsight retains real %s finish despite a long seller suffix', finish => {
    const target = { title: '1999 Nidoran Base 55 1st Edition', category: 'pokemon', itemDetails: JSON.stringify({ cardName: 'Nidoran', cardNumber: '55', setName: 'Base', year: '1999', language: 'English', cardType: 'Regular', finish: 'Normal', editionEra: '1st Edition' }) };
    const card = { id: 'synthetic-nidoran', name: 'Nidoran', number: '55', releaseName: 'Base', releaseYear: '1999', language: 'en', parallels: [{ id: 'synthetic-first-edition', name: '1st Edition' }], rawMetadata: { description: `Finish: ${finish}\nAbout Us:\n${'x'.repeat(220000)}` } };
    const before = JSON.stringify(card);
    expect(selectCardsightPokemonPartition(card, target).status).toBe(finish === 'Normal' ? 'exact' : 'review_required');
    expect(JSON.stringify(card)).toBe(before);
  });
});
