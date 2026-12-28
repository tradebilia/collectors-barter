import { describe, expect, it } from 'vitest';
import { buildPokemonSoldCompsIdentityQuery } from './testAiPokemonSoldCompsDiscovery';
import {
  EBAY_VISUAL_REVIEW_VERSION,
  MERCARI_VISUAL_REVIEW_VERSION,
  SOLD_COMPS_VISUAL_REVIEW_VERSION,
  VISUAL_DECISION_CONTRACT_VERSION,
} from '../shared/testAiVisualDecision';

// Pure discovery coverage only. Primary-response eligibility, provider exact
// matching, model decisions, signed approval and valuation belong to route tests.
// A missing module/export is a discovery failure, not a behavioral RED result.
type DiscoveryInput = Parameters<typeof buildPokemonSoldCompsIdentityQuery>[0];

function input(
  details: Record<string, unknown>,
  overrides: Partial<Omit<DiscoveryInput, 'details'>> = {},
): DiscoveryInput {
  return { category: 'pokemon', itemType: 'single_card', details, ...overrides };
}

const mewDetails = () => ({
  cardName: 'Mew Ex',
  cardNumber: '232',
  setName: 'Paldean Fates',
  year: '2024',
  editionEra: 'Scarlet & Violet',
  edition: 'Unlimited',
  finish: 'Full Art',
  finishVariant: 'Shiny',
  cardType: 'Pokemon',
  language: 'English',
});

describe('Pokémon Sold-Comps source-local identity discovery query', () => {
  it('uses the original Mew Ex identity, set and already-normalized CGC 10 context', () => {
    const target = input(mewDetails(), { certificationCompany: 'CGC', grade: '10' });

    expect(buildPokemonSoldCompsIdentityQuery(target)).toBe('Mew Ex 232 Paldean Fates CGC 10');
  });

  it('retains both characters and the original generic Sun & Moon set label', () => {
    const target = input({
      cardName: 'Magikarp & Wailord',
      cardNumber: '161',
      setName: 'Sun & Moon',
      year: '2019',
      editionEra: 'Sun & Moon',
      finish: 'Full Art',
      cardType: 'GX',
      language: 'English',
    }, { certificationCompany: 'PSA', grade: '10' });

    expect(buildPokemonSoldCompsIdentityQuery(target)).toBe('Magikarp & Wailord 161 Sun & Moon PSA 10');
  });

  it('builds a raw Charizard Base Set query without inventing grader or grade', () => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: 'Charizard', cardNumber: '4', setName: 'Base Set', isGraded: 'No',
    }, { certificationCompany: '', grade: '' }))).toBe('Charizard 4 Base Set');
  });

  it('allows an absent optional set without dropping the known name or number', () => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: 'Pikachu', cardNumber: '025',
    }))).toBe('Pikachu 025');
  });

  it.each(['single_card', 'individual_card', 'Single Card', 'Individual Card', ' SINGLE-CARD '])(
    'accepts normalized single-card item type %s', (itemType) => {
      expect(buildPokemonSoldCompsIdentityQuery(input({
        cardName: 'Eevee', cardNumber: '188', setName: 'Twilight Masquerade',
      }, { itemType }))).toBe('Eevee 188 Twilight Masquerade');
    },
  );

  it.each(['#232', '232/091', 'SV107/SV122', 'TG05/TG30']) (
    'preserves the complete original card-number namespace %s', (cardNumber) => {
      expect(buildPokemonSoldCompsIdentityQuery(input({
        cardName: 'Mew Ex', cardNumber, setName: 'Paldean Fates',
      }))).toBe(`Mew Ex ${cardNumber} Paldean Fates`);
    },
  );

  it.each(['SV: Paldean Fates', 'Scarlet & Violet: Paldean Fates', 'Sun & Moon']) (
    'preserves the original set label %s instead of canonicalizing it for search', (setName) => {
      expect(buildPokemonSoldCompsIdentityQuery(input({
        cardName: 'Mew Ex', cardNumber: '232', setName,
      }))).toBe(`Mew Ex 232 ${setName}`);
    },
  );

  it('retains the complete Japanese card name while omitting only discovery language wording', () => {
    const details = {
      cardName: 'リザードン', cardNumber: '006', setName: 'ポケモンカード', language: 'Japanese',
    };
    const before = structuredClone(details);

    expect(buildPokemonSoldCompsIdentityQuery(input(details))).toBe('リザードン 006 ポケモンカード');
    expect(details).toEqual(before);
    expect(details.language).toBe('Japanese');
  });

  it.each([
    ['pokemonName', 'cardNo', 'set'],
    ['name', 'number', 'cardSet'],
    ['cardName', 'number', 'setName'],
  ])('uses existing scalar aliases %s / %s / %s', (nameKey, numberKey, setKey) => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      [nameKey]: 'Gengar', [numberKey]: '94', [setKey]: 'Fossil',
    }))).toBe('Gengar 94 Fossil');
  });

  it('accepts a finite numeric scalar number through the existing scalar detail-reader contract', () => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: 'Mew Ex', cardNumber: 232, setName: 'Paldean Fates',
    }))).toBe('Mew Ex 232 Paldean Fates');
  });

  it('allows valid scalar aliases when the primary keys provide no scalar identity', () => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: { value: 'Not query evidence' }, pokemonName: 'Gengar',
      cardNumber: ['Not query evidence'], cardNo: '94',
      setName: { name: 'Not query evidence' }, cardSet: 'Fossil',
    }))).toBe('Gengar 94 Fossil');
  });

  it('retains existing Other/custom scalar detail-reader behavior without querying the selector', () => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: 'Other', customCardName: 'Gengar',
      cardNumber: 'Other', customCardNumber: '94',
      setName: 'Other', customSetName: 'Fossil',
    }))).toBe('Gengar 94 Fossil');
  });

  it('trims scalar identity values without replacing the original card spelling', () => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: '  Mew Ex  ', cardNumber: '  #232  ', setName: '  Paldean Fates  ',
    }, { certificationCompany: 'CGC', grade: '10' }))).toBe('Mew Ex #232 Paldean Fates CGC 10');
  });

  it('omits optional discovery modifiers but leaves all originals available downstream', () => {
    const details = mewDetails();
    const before = structuredClone(details);
    const query = buildPokemonSoldCompsIdentityQuery(input(details));

    expect(query).toBe('Mew Ex 232 Paldean Fates');
    for (const modifier of ['2024', 'Scarlet & Violet', 'Unlimited', 'Full Art', 'Shiny', 'Pokemon', 'English']) {
      expect(query).not.toContain(modifier);
    }
    expect(details).toEqual(before);
  });

  it.each(['sports cards', 'comics', 'coins', 'video games', 'pokemon cards', 'unknown', '']) (
    'does not broaden other category %s', (category) => {
      expect(buildPokemonSoldCompsIdentityQuery(input(mewDetails(), { category }))).toBeNull();
    },
  );

  it.each(['unopened_product', 'Unopened Product', 'set', 'collection_lot', 'Collection/Lot', 'lot', 'box', '', undefined]) (
    'does not broaden non-single-card item type %s', (itemType) => {
      expect(buildPokemonSoldCompsIdentityQuery(input(mewDetails(), { itemType }))).toBeNull();
    },
  );

  it.each([
    {},
    { setName: 'Paldean Fates' },
    { cardNumber: '232', setName: 'Paldean Fates' },
    { cardName: 'Mew Ex', setName: 'Paldean Fates' },
    { title: 'Mew Ex 232 Paldean Fates CGC 10' },
    { target: { cardName: 'Mew Ex', cardNumber: '232' } },
  ])('requires original scalar name and number instead of borrowing identity from %j', (details) => {
    expect(buildPokemonSoldCompsIdentityQuery(input(details, {
      certificationCompany: 'CGC', grade: '10',
    }))).toBeNull();
  });

  it.each(['', ' ', 'Unknown', ' unknown ', 'Other', ' other ', 'N/A', 'None', 'null', 'undefined']) (
    'does not use placeholder %j as a required name or number', (placeholder) => {
      expect(buildPokemonSoldCompsIdentityQuery(input({
        cardName: placeholder, cardNumber: '232', setName: 'Paldean Fates',
      }))).toBeNull();
      expect(buildPokemonSoldCompsIdentityQuery(input({
        cardName: 'Mew Ex', cardNumber: placeholder, setName: 'Paldean Fates',
      }))).toBeNull();
    },
  );

  it.each([null, undefined, true, false, [], ['Mew Ex'], {}, { value: 'Mew Ex' }, { name: 'Mew Ex' }, NaN, Infinity].map((value) => ({ value }))) (
    'does not coerce structured or malformed required identity $value to a query string', ({ value }) => {
      expect(buildPokemonSoldCompsIdentityQuery(input({ cardName: value, cardNumber: '232' }))).toBeNull();
      expect(buildPokemonSoldCompsIdentityQuery(input({ cardName: 'Mew Ex', cardNumber: value }))).toBeNull();
    },
  );

  it.each(['Unknown', 'Other', '', null, [], ['Paldean Fates'], { value: 'Paldean Fates' }].map((setName) => ({ setName }))) (
    'omits unsupported optional set value $setName without inventing set evidence', ({ setName }) => {
      expect(buildPokemonSoldCompsIdentityQuery(input({
        cardName: 'Mew Ex', cardNumber: '232', setName,
      }))).toBe('Mew Ex 232');
    },
  );

  it.each(['Unknown', 'Other'])('does not add optional grader/grade placeholder %s', (placeholder) => {
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: 'Mew Ex', cardNumber: '232', setName: 'Paldean Fates',
    }, { certificationCompany: placeholder, grade: placeholder }))).toBe('Mew Ex 232 Paldean Fates');
  });

  it('does not invoke arbitrary object string coercion', () => {
    const poison = { toString() { throw new Error('Object identity must never be string-coerced'); } };

    expect(buildPokemonSoldCompsIdentityQuery(input({ cardName: poison, cardNumber: '232' }))).toBeNull();
    expect(buildPokemonSoldCompsIdentityQuery(input({ cardName: 'Mew Ex', cardNumber: poison }))).toBeNull();
    expect(buildPokemonSoldCompsIdentityQuery(input({
      cardName: 'Mew Ex', cardNumber: '232', setName: poison,
    }))).toBe('Mew Ex 232');
  });

  it('does not mutate frozen inputs, including non-query metadata and nested original facts', () => {
    const details = Object.freeze({
      ...mewDetails(),
      originalLanguageEvidence: Object.freeze({ value: 'English', source: 'inventory' }),
      originalFinishEvidence: Object.freeze(['Full Art', 'Shiny']),
    });
    const target = Object.freeze(input(details, { certificationCompany: 'CGC', grade: '10' }));
    const before = structuredClone(target);

    expect(buildPokemonSoldCompsIdentityQuery(target)).toBe('Mew Ex 232 Paldean Fates CGC 10');
    expect(buildPokemonSoldCompsIdentityQuery(target)).toBe('Mew Ex 232 Paldean Fates CGC 10');
    expect(target).toEqual(before);
  });
});

describe('Pokémon discovery response-cache scope', () => {
  it('retains the length-safe Sold-Comps discovery discriminator after the shared name-evidence refresh', () => {
    const previousSoldCompsVersion = `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba8`;

    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION).toBe(`${previousSoldCompsVersion}-pokemon-find-v1`);
    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION).not.toBe(previousSoldCompsVersion);
    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION.length).toBeLessThanOrEqual(80);
  });

  it('shares the approved title-field evidence version while preserving eBay Active and Mercari source-specific suffixes', () => {
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe('visual-final-v29-pokemon-compact');
    expect(EBAY_VISUAL_REVIEW_VERSION).toBe('ebay-visual-final-v29-pokemon-compact-sports-season-v4-bbce-box-v7');
    expect(MERCARI_VISUAL_REVIEW_VERSION).toBe('mercari-v6-single-coin-mint-visual-final-v29-pokemon-compact-pokemon-find-v1');
  });
});
