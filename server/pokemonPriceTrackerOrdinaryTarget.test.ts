import { describe, expect, it } from 'vitest';
import type { PokemonPriceTrackerLookupInput } from './pokemonPriceTracker';
import {
  assessPokemonPriceTrackerIdentity as assessIdentity,
  assessPokemonPriceTrackerDetail as assessDetail,
  pokemonPriceTrackerCatalogRowsAgree as sameIdAgree,
} from './pokemonPriceTrackerIdentity';
import { pokemonPriceTrackerSetMatches as setMatches } from '../shared/testAiPokemonPriceTracker';

type Row = Record<string, unknown>;
// Identity-grammar fixtures, not claims about actual catalog cards/printings.
// The same deliberately synthetic ID/number is used across independent names:
// no production card ID, private inventory, certificate, photo or market packet.
const names = ['Charizard', 'Blastoise', 'Venusaur', 'Clefable', 'Mr. Mime'];
const metadata = (name: string): Row => ({
  cardName: name, cardNumber: '31/102', cardType: 'Regular', setName: 'Shadowless',
  edition: 'Shadowless', finish: 'Holo', language: 'English', year: '1999',
  isGraded: 'Yes', grade: '10', gradingCompany: 'PSA',
});
const target = (name = 'Charizard', patch: Row = {}, title = `Pokemon ${name}`): PokemonPriceTrackerLookupInput => ({
  title, category: 'pokemon', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ ...metadata(name), ...patch }),
});
const provider = (name = 'Charizard', patch: Row = {}): Row => ({
  tcgPlayerId: 9100001, setId: 9200001, name, cardNumber: '31/102',
  setName: 'Shadowless', cardType: 'Pokemon', edition: 'Shadowless',
  year: '1999', language: 'English', prices: { primaryPrinting: 'Holofoil' },
  ...patch,
});
const missingType = (name = 'Charizard', title = `Pokemon ${name}`, patch: Row = {}) =>
  target(name, { cardType: undefined, ...patch }, title);

// Read the new public assessment field without a cast that falsely asserts it
// exists on the RED source, and without mocking the production assessor.
const diagnostics = (assessment: ReturnType<typeof assessIdentity>): unknown =>
  Reflect.get(assessment, 'identityDiagnostics');
const expectMissingTypeDiagnostic = (assessment: ReturnType<typeof assessIdentity>) => {
  const actual = diagnostics(assessment);
  expect(Array.isArray(actual)).toBe(true);
  expect(actual).toEqual(expect.arrayContaining([expect.stringMatching(/missing target card\s*type/i)]));
  expect(actual).not.toEqual(expect.arrayContaining([expect.stringMatching(/(?:mechanic|card\s*type)\s+(?:differs|conflict|opposition)/i)]));
};
const expectUnchanged = (originals: unknown[], operation: () => void) => {
  const before = JSON.stringify(originals);
  try { operation(); } finally { expect(JSON.stringify(originals)).toBe(before); }
};

const equivalentSets = [
  { targetSet: 'Shadowless', providerSet: 'Base Set (Shadowless)' },
  { targetSet: 'Base Set (Shadowless)', providerSet: 'Shadowless' },
];
const shadowlessCases = names.flatMap(name => equivalentSets.map(labels => ({ name, ...labels })));

describe('Price Tracker finite Shadowless release equivalence, independently of target-type repair', () => {
  it.each(equivalentSets)('matches only the qualified finite label $targetSet / $providerSet', ({ targetSet, providerSet }) => {
    expect(setMatches(targetSet, providerSet)).toBe(true);
  });
  it.each(shadowlessCases)('accepts catalog $name: $targetSet / $providerSet', ({ name, targetSet, providerSet }) => {
    const request = target(name, { setName: targetSet });
    const row = provider(name, { setName: providerSet });
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    });
  });
  it.each(shadowlessCases)('accepts independent detail $name: $targetSet / $providerSet', ({ name, targetSet, providerSet }) => {
    const request = target(name, { setName: targetSet });
    const selected = provider(name, { setName: targetSet });
    const detail = provider(name, { setName: providerSet });
    expectUnchanged([request, selected, detail], () => {
      expect(assessDetail(request, selected, detail, [], 'English')).toEqual([]);
    });
  });
  it.each(shadowlessCases)('coalesces same-ID $name: $targetSet / $providerSet', ({ name, targetSet, providerSet }) => {
    const left = provider(name, { setName: targetSet });
    const right = provider(name, { setName: providerSet, cardType: 'Regular' });
    expectUnchanged([left, right], () => {
      expect(sameIdAgree([left, right])).toBe(true);
      expect(sameIdAgree([right, left])).toBe(true);
    });
  });
  it.each(names)('retains all matching independent release aliases for $name', name => {
    const request = target(name, { rawMetadata: { setName: 'Base Set (Shadowless)' } });
    const row = provider(name, { setName: 'Base Set (Shadowless)',
      rawMetadata: { itemSpecifics: [{ name: 'Set Name', value: 'Shadowless', values: ['Base Set (Shadowless)'] }] } });
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
      expect(assessDetail(request, row, { ...row })).toEqual([]);
      expect(sameIdAgree([row, provider(name)])).toBe(true);
    });
  });
  it.each(['Base Set', 'Base Set 2', 'Base Set2', 'Unlimited', '1st Edition', 'Jungle',
    'Base Set (Unlimited)', 'Base Set (1st Edition)', 'Base Set (Shadowless) Unlimited',
    'Shadowless / Base Set', 'Arbitrary: Shadowless'])('does not collapse release %s into Shadowless', setName => {
    const request = target();
    const selected = provider();
    const opposing = provider('Charizard', { setName });
    expectUnchanged([request, selected, opposing], () => {
      expect(setMatches('Shadowless', setName)).toBe(false);
      expect(setMatches(setName, 'Base Set (Shadowless)')).toBe(false);
      expect(assessIdentity(request, opposing).failingDimensions).toContain('setName');
      expect(assessDetail(request, selected, opposing)).toContain('setName');
      expect(sameIdAgree([selected, opposing])).toBe(false);
    });
  });
  it.each(['Base Set', 'Base Set 2', 'Unlimited', '1st Edition', 'Jungle'])('preserves an opposing original Set Name alias %s', setName => {
    const request = target();
    const selected = provider();
    const opposing = provider('Charizard', { rawMetadata: { itemSpecifics: [
      { name: 'Set Name', value: 'Shadowless', values: ['Base Set (Shadowless)'], propertyValue: setName },
    ] } });
    expectUnchanged([request, selected, opposing], () => {
      expect(assessIdentity(request, opposing).failingDimensions).toContain('setName');
      expect(assessDetail(request, selected, opposing)).toContain('setName');
      expect(sameIdAgree([selected, opposing])).toBe(false);
      expect(assessIdentity(target('Charizard', { rawMetadata: { setName } }), selected).failingDimensions).toContain('setName');
    });
  });
});

const envelopes = [
  { name: 'Charizard', title: 'Pokemon Charizard' },
  { name: 'Blastoise', title: 'Pokémon Blastoise' },
  { name: 'Venusaur', title: 'Pokemon TCG Venusaur' },
  { name: 'Clefable', title: 'Pokémon TCG Clefable' },
  { name: 'Mr. Mime', title: 'Pokemon Card Mr. Mime' },
].flatMap(example => [example, { ...example, title: `1999 ${example.title}` }]);
const envelopeCases = envelopes.flatMap(example => ['Pokemon', 'Regular'].map(cardType => ({ ...example, cardType })));

describe('Price Tracker target-owned affirmative complete ordinary-card title', () => {
  it.each(envelopeCases)('accepts catalog $title with candidate $cardType without inventing target metadata', ({ name, title, cardType }) => {
    const request = missingType(name, title);
    const row = provider(name, { cardType });
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
      expect(JSON.parse(request.itemDetails!).cardType).toBeUndefined();
    });
  });
  it.each(envelopeCases)('accepts independent detail $title with candidate $cardType', ({ name, title, cardType }) => {
    const request = missingType(name, title);
    const selected = provider(name, { cardType });
    const detail = provider(name, { cardType: cardType === 'Regular' ? 'Pokemon' : 'Regular' });
    expectUnchanged([request, selected, detail], () => {
      expect(assessDetail(request, selected, detail, [], 'English')).toEqual([]);
      expect(sameIdAgree([selected, detail])).toBe(true);
    });
  });
  it.each(names)('keeps catalog, detail and same-ID generic classes coherent for %s', name => {
    const request = target(name);
    const rows = ['Pokemon', 'Pokemon TCG', 'Pokemon Card', 'Regular'].map(cardType => provider(name, { cardType }));
    expectUnchanged([request, ...rows], () => {
      for (const row of rows) {
        expect(assessIdentity(request, row)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
        expect(assessDetail(request, rows[0], row)).toEqual([]);
      }
      expect(sameIdAgree(rows)).toBe(true);
    });
  });
  it.each(envelopes)('combines target envelope and finite Shadowless alias for $title', ({ name, title }) => {
    const request = missingType(name, title);
    const row = provider(name, { setName: 'Base Set (Shadowless)' });
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
      expect(assessDetail(request, provider(name), row)).toEqual([]);
    });
  });
});

describe('missing target Card Type is unresolved, never defaulted or borrowed', () => {
  it.each(['Charizard', 'reference Pokemon Charizard', 'not Pokemon Charizard', 'Pokemon Charizard style',
    'maybe Pokemon Charizard', 'Pokemon Charizard arbitrary residue', 'Pokemon Charizard GX',
    'Pokemon Charizard?', 'Pokemon Charizard /', 'Pokemon Charizard +', 'Pokemon Charizard: ;',
    'Pokemon (Charizard)', 'Pokemon [Charizard]', 'Pokemon Charizard ???',
    'Pokemon Charizard V', 'Pokemon Charizard ex', 'Pokemon Charizard and Blastoise', 'Pokemon Char',
    'Pokemon', 'Pokemon Card', 'Pokemon TCG', '1998 Pokemon Charizard'])('holds incomplete, opposing or nonaffirmative title %s', title => {
    const request = missingType('Charizard', title);
    const selected = provider();
    expectUnchanged([request, selected], () => {
      expect(assessIdentity(request, selected).exactIdentity).toBe(false);
      expect(assessDetail(request, selected, { ...selected })).not.toEqual([]);
      expect(assessIdentity(request, provider('Charizard', { cardType: 'Regular' })).exactIdentity).toBe(false);
    });
  });
  it('preserves the existing BaseType test69 complex Rayquaza missing-target-type hold', () => {
    const request: PokemonPriceTrackerLookupInput = {
      title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', category: 'pokemon',
      itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10',
        editionEra: 'Other', finish: 'Holo', language: 'English', year: '2011', setName: 'Call of Legends' }),
    };
    const selected = { tcgPlayerId: 9100001, setId: 9200001, name: 'Rayquaza (Shiny)',
      cardNumber: 'SL10', setName: 'Call of Legends', cardType: 'Regular',
      prices: { primaryPrinting: 'Holofoil' } };
    expectUnchanged([request, selected], () => {
      expect(assessIdentity(request, selected).exactIdentity).toBe(false);
      expect(assessDetail(request, selected, { ...selected }, [], 'English')).not.toEqual([]);
    });
  });
  it.each(['Unknown', 'Other', 'Unrecognized Class', 'Pokemon creature', 'Regular GX',
    'Pokemon / Regular', { value: 'Pokemon' }, ['Pokemon', {}]])('does not replace a supplied unresolved or malformed Card Type %j with title evidence', cardType => {
    const request = target('Charizard', { cardType });
    const row = provider();
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row).exactIdentity).toBe(false);
      expect(assessDetail(request, row, { ...row })).not.toEqual([]);
    });
  });
  it.each([
    { cardName: '' }, { cardName: undefined }, { cardName: {} },
    { cardName: 'Char' }, { cardName: 'Charizard GX' },
    { rawMetadata: { cardName: 'Blastoise' } },
    { rawMetadata: { cardName: ['Charizard', {}] } },
    { rawMetadata: { cardType: 'Unknown' } },
    { rawMetadata: { cardType: {} } },
    { rawMetadata: { itemSpecifics: [{ name: 'Card Type', value: 'Pokemon', values: ['GX'] }] } },
    { rawMetadata: { itemSpecifics: [{ name: 'Card Type', value: 'Pokemon', propertyValue: {} }] } },
  ])('does not use the title to hide incomplete names or mixed original aliases %j', patch => {
    const request = missingType('Charizard', 'Pokemon Charizard', patch);
    const row = provider();
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row).exactIdentity).toBe(false);
      expect(assessDetail(request, row, { ...row })).not.toEqual([]);
    });
  });
  it.each([
    { title: 'Pokemon Blastoise' }, { title: 'not Pokemon Charizard' },
    { rawMetadata: { title: 'Pokemon Charizard GX' } },
    { rawMetadata: { title: ['Pokemon Charizard', {}] } },
  ])('does not affirm a generic envelope over opposing or malformed original titles %j', patch => {
    const request = missingType('Charizard', 'Pokemon Charizard', patch);
    const row = provider();
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row).exactIdentity).toBe(false);
      expect(assessDetail(request, row, { ...row })).not.toEqual([]);
    });
  });
  it.each([undefined, 'Unknown', 'Other', {}])('does not borrow target title evidence into missing or malformed provider class %j', cardType => {
    const request = missingType();
    const selected = provider('Charizard', { cardType });
    expect(assessIdentity(request, selected).exactIdentity).toBe(false);
    expect(assessDetail(request, provider(), selected)).not.toEqual([]);
  });
});

describe('ordinary-target repair never relaxes enhanced mechanics or other identity dimensions', () => {
  it.each(['GX', 'ex', 'V', 'VMAX', 'VSTAR'])('retains enhanced %s from every collected original title carrier', mechanic => {
    const request = missingType();
    const selected = provider();
    const title = `Pokemon Charizard ${mechanic}`;
    const rows = [provider('Charizard', { itemTitle: title }), provider('Charizard', { listingTitle: title }),
      provider('Charizard', { rawMetadata: { title } }), provider('Charizard', { rawMetadata: { itemTitle: title } }),
      provider('Charizard', { rawMetadata: { listingTitle: title } })];
    expectUnchanged([request, selected, ...rows], () => {
      for (const row of rows) {
        expect(assessIdentity(request, row).failingDimensions).toContain('mechanic');
        expect(assessDetail(request, selected, row)).toContain('mechanic');
        expect(sameIdAgree([selected, row])).toBe(false);
      }
    });
  });
  it.each(['GX', 'ex', 'V', 'VMAX', 'VSTAR'])('retains explicit target %s versus ordinary provider opposition', cardType => {
    const request = target('Charizard', { cardType });
    const row = provider();
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row).failingDimensions).toContain('mechanic');
      expect(assessDetail(request, row, { ...row })).toContain('mechanic');
    });
  });
  it.each(['GX', 'ex', 'V', 'VMAX', 'VSTAR'])('retains enhanced %s in every provider-owned channel', mechanic => {
    const request = missingType();
    const selected = provider();
    const rows = [provider('Charizard', { cardType: mechanic }), provider('Charizard', { name: `Charizard ${mechanic}` }),
      provider('Charizard', { title: `Pokemon Charizard ${mechanic}` }),
      provider('Charizard', { rawMetadata: { cardType: mechanic } }),
      provider('Charizard', { prices: { primaryPrinting: `${mechanic} Holofoil` } }),
      provider('Charizard', { rawMetadata: { finishVariant: `${mechanic} Holofoil` } })];
    expectUnchanged([request, selected, ...rows], () => {
      for (const row of rows) {
        expect(assessIdentity(request, row).exactIdentity).toBe(false);
        expect(assessDetail(request, selected, row)).toContain('mechanic');
        expect(sameIdAgree([selected, row])).toBe(false);
      }
    });
  });
  const conflicts = [
    { dimension: 'cardName', patch: { name: 'Blastoise' } },
    { dimension: 'cardName', patch: { rawMetadata: { cardName: 'Venusaur' } } },
    { dimension: 'cardNumber', patch: { cardNumber: '32/102' } },
    { dimension: 'cardNumber', patch: { cardNumber: '31/103' } },
    { dimension: 'cardNumber', patch: { cardNumber: 'TG31/102' } },
    { dimension: 'cardNumber', patch: { cardNumber: '31a/102' } },
    { dimension: 'cardNumber', patch: { rawMetadata: { cardNo: '32/102' } } },
    { dimension: 'year', patch: { year: '2000' } },
    { dimension: 'year', patch: { year: '19-99' } },
    { dimension: 'year', patch: { rawMetadata: { year: '2000' } } },
    { dimension: 'language', patch: { language: 'Japanese' } },
    { dimension: 'language', patch: { rawMetadata: { language: 'Japanese' } } },
    { dimension: 'edition', patch: { edition: 'Unlimited' } },
    { dimension: 'edition', patch: { rawMetadata: { edition: 'Unlimited' } } },
    { dimension: 'printing', patch: { printing: 'Shadowed' } },
    { dimension: 'finish', patch: { prices: { primaryPrinting: 'Reverse Holofoil' } } },
    { dimension: 'finish', patch: { prices: { primaryPrinting: 'Non-Holo' } } },
    { dimension: 'finish', patch: { rawMetadata: { finish: 'Normal' } } },
  ];
  it.each(conflicts)('retains provider $dimension conflict $patch with an affirmative missing-type target', ({ dimension, patch }) => {
    const request = missingType('Charizard', 'Pokemon Charizard', { printing: 'Shadowless' });
    const selected = provider('Charizard', { printing: 'Shadowless' });
    const row = provider('Charizard', { printing: 'Shadowless', ...patch });
    expectUnchanged([request, selected, row], () => {
      expect(assessIdentity(request, row).exactIdentity).toBe(false);
      expect(assessIdentity(request, row).failingDimensions).toContain(dimension);
      expect(assessDetail(request, selected, row)).toContain(dimension);
      expect(sameIdAgree([selected, row])).toBe(false);
    });
  });
  it.each([
    { targetEdition: 'Unlimited', candidateEdition: '1st Edition' },
    { targetEdition: '1st Edition', candidateEdition: 'Unlimited' },
  ])('retains explicit edition opposition $targetEdition / $candidateEdition', ({ targetEdition, candidateEdition }) => {
    // Shadowless names a printing; it is not itself an assertion of Unlimited
    // versus 1st Edition. Test that independent edition dimension explicitly.
    const request = missingType('Charizard', 'Pokemon Charizard', { edition: targetEdition });
    const selected = provider('Charizard', { edition: targetEdition });
    const row = provider('Charizard', { edition: candidateEdition });
    expectUnchanged([request, selected, row], () => {
      expect(assessIdentity(request, row).failingDimensions).toContain('edition');
      expect(assessDetail(request, selected, row)).toContain('edition');
      expect(sameIdAgree([selected, row])).toBe(false);
    });
  });
  it('keeps strict target/detail denominator requirements without inventing same-ID opposition for an omitted total', () => {
    const request = missingType();
    const selected = provider();
    const row = provider('Charizard', { cardNumber: '31' });
    expectUnchanged([request, selected, row], () => {
      expect(assessIdentity(request, row).failingDimensions).toContain('cardNumber');
      expect(assessDetail(request, selected, row)).toContain('cardNumber');
      expect(sameIdAgree([selected, row])).toBe(true);
    });
  });
  it.each([
    { cardNumber: '32/102' }, { year: '2000' }, { language: 'Japanese' },
    { edition: 'Unlimited' }, { printing: 'Shadowed' }, { finish: 'Reverse Holo' },
    { rawMetadata: { finish: 'Normal' } }, { rawMetadata: { cardType: 'GX' } },
  ])('retains opposing target originals even with a complete title %j', patch => {
    const request = missingType('Charizard', 'Pokemon Charizard', { printing: 'Shadowless', ...patch });
    const row = provider('Charizard', { printing: 'Shadowless' });
    expectUnchanged([request, row], () => {
      expect(assessIdentity(request, row).exactIdentity).toBe(false);
      expect(assessDetail(request, row, { ...row })).not.toEqual([]);
    });
  });
});

describe('actual identity assessment diagnostics distinguish missing class and failed release', () => {
  it.each(names)('returns identityDiagnostics=[] on already exact explicitly typed %s', name => {
    const request = target(name);
    const row = provider(name);
    const result = assessIdentity(request, row);
    expect(result).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    expect(diagnostics(result)).toEqual([]);
    expect(result.matched).toEqual(expect.arrayContaining(['card name', 'card number', 'set', 'mechanic']));
  });
  it.each(envelopes)('returns identityDiagnostics=[] for repaired exact target $title', ({ name, title }) => {
    const result = assessIdentity(missingType(name, title), provider(name, { setName: 'Base Set (Shadowless)' }));
    expect(result).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    expect(diagnostics(result)).toEqual([]);
  });
  it.each(['Charizard', 'reference Pokemon Charizard', 'not Pokemon Charizard', 'Pokemon Charizard style',
    'Pokemon Charizard arbitrary residue'])('reports missing target Card Type rather than mechanic opposition for %s', title => {
    const result = assessIdentity(missingType('Charizard', title), provider());
    expect(result.exactIdentity).toBe(false);
    expectMissingTypeDiagnostic(result);
  });
  it.each(['GX', 'ex', 'V'])('does not diagnose explicit target %s opposition as missing Card Type', cardType => {
    const result = assessIdentity(target('Charizard', { cardType }), provider());
    expect(result.exactIdentity).toBe(false);
    expect(result.failingDimensions).toContain('mechanic');
    const actual = diagnostics(result);
    expect(Array.isArray(actual)).toBe(true);
    expect(actual).not.toEqual([]);
    expect(actual).not.toEqual(expect.arrayContaining([expect.stringMatching(/missing target card\s*type/i)]));
  });
  it('reports failed Set Name independently alongside missing target Card Type', () => {
    const result = assessIdentity(missingType('Charizard', 'Charizard'), provider('Charizard', { setName: 'Jungle' }));
    expect(result.exactIdentity).toBe(false);
    expect(result.failingDimensions).toContain('setName');
    expectMissingTypeDiagnostic(result);
    expect(diagnostics(result)).toEqual(expect.arrayContaining([expect.stringMatching(/set name/i)]));
  });
  it('reports failed Set Name when target class was explicitly supplied', () => {
    const result = assessIdentity(target(), provider('Charizard', { setName: 'Base Set' }));
    expect(result.exactIdentity).toBe(false);
    expect(result.failingDimensions).toContain('setName');
    expect(diagnostics(result)).toEqual(expect.arrayContaining([expect.stringMatching(/set name/i)]));
  });
});
