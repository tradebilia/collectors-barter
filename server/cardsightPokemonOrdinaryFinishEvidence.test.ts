import { describe, expect, it } from 'vitest';
import type { CardsightLookupInput } from './cardsightAi';
import {
  assessCardsightPokemonDetail,
  selectCardsightPokemonPartition,
} from './cardsightPokemonIdentity';

type Row = Record<string, unknown>;
const FIRST = { id: 'synthetic-evidence-first-edition', name: '1st Edition' };
const EXACT = { ...FIRST, status: 'exact' };
const HELD = { id: null, name: null, status: 'review_required' };
const ORIGINALS = {
  cardName: 'Nidoran', cardNumber: '55', setName: 'Base', year: '1999',
  language: 'English', cardType: 'Regular', finish: 'Normal', editionEra: '1st Edition',
};
const target = (patch: Row = {}, title = '1999 Nidoran Base 55 1st Edition'): CardsightLookupInput => ({
  title, category: 'pokemon', itemDetails: JSON.stringify({ ...ORIGINALS, ...patch }),
});
const catalog = (patch: Row = {}): Row => ({
  id: 'synthetic-evidence-nidoran-base-55', name: 'Nidoran', number: '55',
  releaseName: 'Base', releaseYear: '1999', language: 'en', ...patch,
});
const detail = (patch: Row = {}): Row => ({
  ...catalog(),
  // An unselected foil market is not an affirmative claim about the selected edition.
  parallels: [FIRST, { id: 'synthetic-evidence-unselected-reverse', name: 'Reverse Holo' }],
  ...patch,
});
const expectProviderHeld = (provider: Row): void => {
  expect(selectCardsightPokemonPartition(provider, target())).toEqual(HELD);
  expect(assessCardsightPokemonDetail(target(), catalog(), provider)).toContain('printing/finish');
};
const expectCompatible = (input: CardsightLookupInput, provider: Row): void => {
  expect(selectCardsightPokemonPartition(provider, input)).toEqual(EXACT);
  expect(assessCardsightPokemonDetail(input, catalog(), provider)).toEqual([]);
};

// Synthetic facts only; direct real pure functions, without production mocks,
// provider calls, browser work, database access, or generated specimen decisions.
describe('Cardsight ordinary finish: affirmative evidence, not rarity or incidental text', () => {
  it.each(['Normal', 'Regular'])('retains unique 1st Edition with whole %s finish', finish => {
    const input = target({ finish }), provider = detail();
    const before = JSON.stringify({ input, provider });
    expectCompatible(input, provider);
    expect(JSON.stringify({ input, provider })).toBe(before);
  });

  it.each([
    { label: 'attribute only', patch: { attributes: ['pokemon-holo-rare'] } },
    { label: 'RARITY only', patch: { fields: [{ key: 'RARITY', value: 'Holo' }] } },
    { label: 'attribute AND RARITY', patch: { attributes: ['pokemon-holo-rare'], fields: [{ key: 'RARITY', value: 'Holo' }] } },
  ])('does not hard-hold rarity-only $label evidence', ({ patch }) => {
    const provider = detail(patch);
    expectCompatible(target(), provider);
    expect(assessCardsightPokemonDetail(target(), catalog(patch), detail())).toEqual([]);
  });

  it.each(['Holo', 'Reverse Holo'])('holds explicit provider finish %s independently of rarity', finish => {
    expectProviderHeld(detail({ finish }));
  });

  it.each(['Holo', 'Reverse Holo'])('holds affirmative target title %s alongside ordinary finish', finish => {
    expect(selectCardsightPokemonPartition(detail(), target({}, `1999 Nidoran Base 55 1st Edition ${finish}`))).toEqual(HELD);
  });

  it.each(['Holo', 'Reverse Holo'])('holds target named description Finish: %s', finish => {
    expect(selectCardsightPokemonPartition(detail(), target({ description: `Finish: ${finish}` }))).toEqual(HELD);
  });

  it('retains opposing named Edition instead of clearing it with ordinary finish', () => {
    expect(selectCardsightPokemonPartition(detail(), target({ description: 'Edition: Unlimited' }))).toEqual(HELD);
  });
  it('resolves an independently named Edition when direct edition is absent', () => {
    expect(selectCardsightPokemonPartition(detail(), target({ editionEra: 'Other', description: 'Edition: 1st Edition' }))).toEqual(EXACT);
  });

  it.each(['not a holo card', 'holo style display only', 'holo reference only'])(
    'does not manufacture affirmative foil opposition from target title %s', prose => {
      expectCompatible(target({}, `1999 Nidoran Base 55 1st Edition; ${prose}`), detail());
    },
  );

  it.each(['description', 'shortDescription'].flatMap(channel => ['Holo', 'Reverse Holo'].map(finish => ({ channel, finish })) ))(
    'holds bounded target rawMetadata.$channel named Finish: $finish', ({ channel, finish }) => {
      expect(selectCardsightPokemonPartition(detail(), target({
        rawMetadata: { [channel]: `Card Name: Nidoran; Finish: ${finish}\nEdition: 1st Edition` },
      }))).toEqual(HELD);
    },
  );

  it.each([
    { label: 'description', wrap: (text: string): Row => ({ description: text }) },
    { label: 'shortDescription', wrap: (text: string): Row => ({ shortDescription: text }) },
    { label: 'rawMetadata.description', wrap: (text: string): Row => ({ rawMetadata: { description: text } }) },
    { label: 'rawMetadata.shortDescription', wrap: (text: string): Row => ({ rawMetadata: { shortDescription: text } }) },
  ].flatMap(channel => ['Holo', 'Reverse Holo'].map(finish => ({ ...channel, finish }))))(
    'holds provider $label named Finish: $finish in partition and detail guards', ({ wrap, finish }) => {
      expectProviderHeld(detail(wrap(`Card Name: Nidoran; Finish: ${finish}\nEdition: 1st Edition`)));
    },
  );

  it.each(['description', 'shortDescription'].flatMap(channel => ['Holo', 'Reverse Holo'].map(finish => ({ channel, finish })) ))(
    'holds selected 1st Edition parallel $channel named Finish: $finish', ({ channel, finish }) => {
      const provider = detail({ parallels: [{ ...FIRST, rawMetadata: { [channel]: `Finish: ${finish}` } }] });
      expect(selectCardsightPokemonPartition(provider, target())).toEqual(HELD);
    },
  );

  it.each(['selected', 'sibling'].flatMap(location => ['Holo', 'Reverse Holo'].map(finish => ({ location, finish })) ))(
    'retains $location catalog-only named description Finish: $finish omitted by detail', ({ location, finish }) => {
      const opposing = catalog({ rawMetadata: { shortDescription: `Finish: ${finish}` } });
      const before = JSON.stringify(opposing);
      if (location === 'selected') {
        expect(assessCardsightPokemonDetail(target(), opposing, detail())).toContain('printing/finish');
      } else {
        for (const siblings of [[catalog(), opposing], [opposing, catalog()]]) {
          expect(assessCardsightPokemonDetail(target(), catalog(), detail(), siblings)).toContain('printing/finish');
        }
      }
      expect(JSON.stringify(opposing)).toBe(before);
    },
  );

  it.each(['foil', 'foilType'].flatMap(channel => ['target', 'provider'].map(side => ({ channel, side })) ))(
    'retains nested $side rawMetadata.$channel conflict', ({ channel, side }) => {
      const patch = { rawMetadata: { [channel]: 'Reverse Holo' } };
      if (side === 'target') expect(selectCardsightPokemonPartition(detail(), target(patch))).toEqual(HELD);
      else expectProviderHeld(detail(patch));
    },
  );

  it.each(['target', 'provider'])(
    'fails closed on malformed %s named-carrier key object with value Holo', side => {
      const carrier = { key: { value: 'Finish' }, value: 'Holo' };
      if (side === 'target') {
        expect(selectCardsightPokemonPartition(detail(), target({ aspects: [carrier] }))).toEqual(HELD);
      } else expectProviderHeld(detail({ fields: [carrier] }));
    },
  );

  it.each(['target', 'provider'].flatMap(side => ['Regular', 'Holo'].map(finish => ({ side, finish })) ))(
    'preserves valid $side named-carrier Finish=$finish semantics', ({ side, finish }) => {
      // All named value/values/propertyValue siblings remain independent claims.
      const carrier = { propertyName: 'Finish', value: 'Normal', propertyValue: finish };
      if (side === 'target') {
        const input = target({ itemSpecifics: [carrier] });
        if (finish === 'Holo') expect(selectCardsightPokemonPartition(detail(), input)).toEqual(HELD);
        else expectCompatible(input, detail());
      } else {
        const provider = detail({ aspects: [carrier] });
        if (finish === 'Holo') expectProviderHeld(provider);
        else expectCompatible(target(), provider);
      }
    },
  );

  it.each(['This is not a holo card', 'holo style display only'].flatMap(prose => ['target', 'provider'].map(side => ({ prose, side })) ))(
    'does not hard-hold incidental $side description: $prose', ({ prose, side }) => {
      // Exercise each supported description channel without a named Finish clause.
      const patch = { description: prose, shortDescription: prose, rawMetadata: { description: prose, shortDescription: prose } };
      expectCompatible(side === 'target' ? target(patch) : target(), side === 'provider' ? detail(patch) : detail());
    },
  );

  it('does not hard-hold plain missing descriptions on target, detail, or same-ID catalog siblings', () => {
    expectCompatible(target(), detail());
    expect(assessCardsightPokemonDetail(target(), catalog(), detail(), [catalog(), catalog()])).toEqual([]);
  });

  it('keeps unsupported direct fields, wrappers, and valid unknown named carriers out of finish evidence', () => {
    const patch = {
      finishNotes: 'Holo', unsupportedWrapper: { finish: 'Holo', description: 'Finish: Holo' },
      aspects: [{ key: 'Unsupported attribute', value: 'Holo' }],
    };
    expectCompatible(target(patch), detail(patch));
    expect(assessCardsightPokemonDetail(target(patch), catalog(patch), detail(), [catalog(patch)])).toEqual([]);
  });
});
