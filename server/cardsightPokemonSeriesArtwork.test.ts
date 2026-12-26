import { describe, expect, it } from 'vitest';
import { assessCardsightPokemonIdentity, assessCardsightPokemonDetail, assessCardsightPokemonCatalogSiblings,
  selectCardsightPokemonPartition } from './cardsightPokemonIdentity';

// Original owner identity; public provider facts have synthetic IDs only.
// Independent artwork catalog: pokemon.com/.../series/swsh9/154 and TCGplayer263873.
const details = { cardName: 'Charizard', cardNumber: '154', cardType: 'V', setName: 'Pokemon Sword & Shield',
  editionEra: 'Sword & Shield', finish: 'Full Art', year: '2022', language: 'English' };
const target = { title: '2022 Charizard', category: 'pokemon', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify(details) };
const card = { id: 'synthetic-charizard-154', name: 'Charizard V', number: '154', releaseName: 'Brilliant Stars',
  setName: 'Checklist', releaseYear: '2022', attributes: ['pokemon-v', 'pokemon-ultra-rare'], fields: [
    { key: 'SERIES', value: 'Sword & Shield' }, { key: 'RELEASE_CODE', value: 'BRS' },
    { key: 'LANGUAGE', value: 'en' }, { key: 'PRINTED_TOTAL', value: '172' }, { key: 'ARTIST', value: 'Ryota Murayama' },
  ], parallels: [{ id: 'synthetic-reverse', name: 'Reverse Holo' }] };
const input = (patch: Record<string, unknown> = {}) => ({ ...target, itemDetails: JSON.stringify({ ...details, ...patch }) });
const field = (key: string, value?: string) => ({ ...card,
  fields: [...card.fields.filter(f => f.key !== key), ...(value === undefined ? [] : [{ key, value }])] });
const base = { id: null, name: null, status: 'base' };
const held = { id: null, name: null, status: 'review_required' };

describe('Cardsight bounded whole series presentation labels', () => {
  it.each(['Sword & Shield', 'SWSH', 'Pokemon Sword & Shield', 'Pokémon Sword and Shield',
    'Pokemon TCG Sword & Shield', 'Pokémon TCG SWSH'])('retains exact independent identity for %s', setName => {
    const original = JSON.stringify({ target, card });
    expect(assessCardsightPokemonIdentity(input({ setName }), card).exactIdentity).toBe(true);
    expect(JSON.stringify({ target, card })).toBe(original);
  });
  it.each(['Pokemon Sword & Shield', 'Pokémon TCG Sword and Shield', 'Pokemon SWSH'])(
    'normalizes explicit provider SERIES %s in catalog, detail and siblings', value => {
      const candidate = field('SERIES', value);
      expect(assessCardsightPokemonIdentity(input({ setName: 'Sword & Shield' }), candidate).exactIdentity).toBe(true);
      expect(assessCardsightPokemonDetail(target, card, candidate)).toEqual([]);
      expect(assessCardsightPokemonCatalogSiblings([card, candidate])).toEqual([]);
    });
  it.each(['Pokemon Sun & Moon', 'Pokémon TCG Sun and Moon', 'Pokemon SM'])(
    'uses the same bounded normalization for %s', setName => {
      const candidate = { ...field('SERIES', 'Sun & Moon'), name: 'Magikarp & Wailord-GX', number: '161',
        releaseName: 'Team Up', releaseYear: '2019', attributes: ['pokemon-gx'] };
      const item = input({ cardName: 'Magikarp & Wailord', cardNumber: '161', cardType: 'GX', year: '2019',
        setName, editionEra: 'Sun & Moon' });
      expect(assessCardsightPokemonIdentity(item, candidate).exactIdentity).toBe(true);
    });
  it.each(['Pokemon Sword & Shield Brilliant Stars', 'Pokemon TCG Brilliant Stars', 'Pokemon Sword',
    'Pokemon Sword & Shield reference', 'Not Sword & Shield', 'Sun & Moon'])(
    'does not collapse a named, incomplete or opposing release %s', setName => {
      expect(assessCardsightPokemonIdentity(input({ setName }), card).exactIdentity).toBe(false);
    });
  it.each([
    field('SERIES'), field('SERIES', 'Sun & Moon'), { ...field('SERIES'), fields: [...card.fields, { key: 'SERIES', value: 'Sun & Moon' }] },
    { ...card, name: 'Charmeleon V' }, { ...card, name: 'Charizard VMAX' }, { ...card, number: '153' },
    { ...card, releaseYear: '2023' }, { ...card, releaseYear: undefined }, { ...card, releaseYear: '-2022' },
  ])('never grants exact identity from series-only evidence: %j', candidate => {
    expect(assessCardsightPokemonIdentity(target, candidate).exactIdentity).toBe(false);
  });
  it('retains an opposing named expansion in an independent original wrapper', () => {
    expect(assessCardsightPokemonIdentity(input({ rawMetadata: { setName: 'Darkness Ablaze' } }), card)
      .failingDimensions).toContain('release');
  });
  it('keeps bare-number compatibility separate from known denominator and exact artwork checks', () => {
    const candidate = field('PRINTED_TOTAL', '173');
    expect(assessCardsightPokemonIdentity(target, candidate).exactIdentity).toBe(true);
    expect(assessCardsightPokemonIdentity(input({ cardNumber: '154/172' }), candidate).failingDimensions).toContain('card number');
    expect(assessCardsightPokemonDetail(target, card, candidate)).toContain('card number');
    expect(selectCardsightPokemonPartition(candidate, target)).toEqual(held);
  });
});

describe('Cardsight independently verified Charizard artwork partition', () => {
  it('selects the verified full-art catalog card base, not its Reverse Holo submarket', () => {
    expect(selectCardsightPokemonPartition(card, target)).toEqual(base);
    expect(selectCardsightPokemonPartition(card, input({ finish: 'Alternate Full Art' }))).toEqual(base);
  });
  it.each(['SERIES', 'RELEASE_CODE', 'LANGUAGE', 'ARTIST', 'PRINTED_TOTAL'])(
    'requires independent %s before deriving the exact artwork', key => {
      expect(selectCardsightPokemonPartition(field(key), target)).toEqual(held);
    });
  it.each([
    { ...card, name: 'Charizard VMAX' }, { ...card, number: '153' }, { ...card, releaseName: 'Darkness Ablaze' },
    { ...card, releaseYear: '2023' }, field('SERIES', 'Sun & Moon'), field('RELEASE_CODE', 'DAA'),
    field('LANGUAGE', 'ja'), field('ARTIST', 'Other Artist'), field('PRINTED_TOTAL', '173'),
    { ...card, fields: [...card.fields, { key: 'ARTIST', value: 'Other Artist' }] },
    { ...card, fields: [...card.fields, { key: 'PRINTED_TOTAL', value: '173' }] },
  ])('does not borrow an artwork from opposing provider facts: %j', candidate => {
    expect(selectCardsightPokemonPartition(candidate, target)).toEqual(held);
  });
  it.each(['Reverse Holo', 'Non-Holo', 'Rainbow', '1st Edition'])(
    'keeps a genuine non-base finish/edition %s held', finish => {
      expect(selectCardsightPokemonPartition(card, input({ finish }))).toEqual(held);
    });
  it('does not override an explicit opposing provider artwork', () => {
    expect(selectCardsightPokemonPartition({ ...card, artwork: 'Full Art' }, input({ finish: 'Alternate Full Art' }))).toEqual(held);
  });
  it('preserves exact parallel priority and ambiguity safeguards', () => {
    const exact = { ...card, parallels: [{ id: 'synthetic-full-art', name: 'Full Art' }] };
    expect(selectCardsightPokemonPartition(exact, target)).toEqual({ id: 'synthetic-full-art', name: 'Full Art', status: 'exact' });
    expect(selectCardsightPokemonPartition({ ...exact, parallels: [...exact.parallels, { id: 'other', name: 'Full Art' }] }, target)).toEqual(held);
  });
});

describe('Cardsight independent provider artwork claim preservation', () => {
  it.each([{ ...card, artwork: 'Rainbow' }, { ...card, fields: [...card.fields, { key: 'ARTWORK', value: 'Rainbow' }] }])(
    'retains catalog artwork omitted from detail rather than laundering it into a verified base: %j', selected => {
      const original = JSON.stringify({ selected, card });
      expect(assessCardsightPokemonDetail(target, selected, card)).toContain('printing/finish');
      expect(JSON.stringify({ selected, card })).toBe(original);
    });
  it.each([{ ...card, artwork: 'Rainbow' }, { ...card, fields: [...card.fields, { key: 'ARTWORK', value: 'Rainbow' }] }])(
    'retains conflicting same-ID sibling artwork in either order: %j', opposing => {
      const affirmative = { ...card, artwork: 'Alternate Full Art' };
      expect(assessCardsightPokemonCatalogSiblings([affirmative, opposing])).toContain('printing/finish');
      expect(assessCardsightPokemonCatalogSiblings([opposing, affirmative])).toContain('printing/finish');
    });
  it('retains opposing artwork channels within one catalog row', () => {
    const selected = { ...card, artwork: 'Alternate Full Art', fields: [...card.fields, { key: 'ARTWORK', value: 'Rainbow' }] };
    expect(assessCardsightPokemonDetail(target, selected, card)).toContain('printing/finish');
    expect(assessCardsightPokemonCatalogSiblings([card, selected])).toContain('printing/finish');
  });
  it('keeps agreeing artwork and genuinely absent artwork compatible', () => {
    const selected = { ...card, artwork: 'Alternate Full Art' };
    const detail = { ...card, fields: [...card.fields, { key: 'ARTWORK', value: 'Alternate Full Art' }] };
    expect(assessCardsightPokemonDetail(target, selected, detail)).toEqual([]);
    expect(assessCardsightPokemonDetail(target, card, card)).toEqual([]);
    expect(assessCardsightPokemonCatalogSiblings([selected, detail])).toEqual([]);
  });
  it.each([{ ...card, artwork: 'Rainbow' }, { ...card, fields: [...card.fields, { key: 'ARTWORK', value: 'Rainbow' }] }])(
    'preserves artwork supplied only by a non-selected same-ID sibling: %j', sibling => {
      expect(assessCardsightPokemonDetail(target, card, card, [card, sibling])).toContain('printing/finish');
      expect(assessCardsightPokemonDetail(target, sibling, card, [sibling, card])).toContain('printing/finish');
    });
});
