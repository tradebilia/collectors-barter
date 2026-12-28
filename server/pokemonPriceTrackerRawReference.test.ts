import { describe, expect, it } from 'vitest';
import { buildPokemonPriceTrackerRawReference } from './pokemonPriceTrackerRawReference';

const target = { title: 'Charizard VMAX (SV107) - Shining Fates Shiny Vault', category: 'pokemon',
  condition: 'mint', itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: 'SV107',
    cardType: 'VMAX', finish: 'Holo', isGraded: 'no', language: 'English', setName: 'Shining Fates Shiny Vault' }) };
const detail = () => ({ name: 'Charizard VMAX', prices: { market: 100.57, low: 58.88, primaryPrinting: 'Holofoil' },
  ebay: { salesByGrade: { psa10: { count: 99, averagePrice: 99999 } } } });
const input = (values: Record<string, unknown> = {}) => ({ title: 'Pokemon single card', category: 'pokemon',
  itemDetails: JSON.stringify(values) });
function freeze<T>(value: T): T { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }

describe('pure display-only raw catalog projection', () => {
  it('supports the exact original Charizard request including its declared series, year and quantity', () => {
    const request = freeze({ title: 'Charizard VMAX (SV107) - Shining Fates Shiny Vault', category: 'pokemon',
      condition: 'mint', itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: 'SV107', cardType: 'VMAX',
        setName: 'Shining Fates Shiny Vault', editionEra: 'Sword & Shield', finish: 'Holo', year: '2021',
        language: 'English', isGraded: 'no', quantity: '1' }) });
    const provider = freeze({ name: 'Charizard VMAX', cardType: 'Pokemon', setName: 'Shining Fates: Shiny Vault',
      cardNumber: 'SV107/SV122', prices: { primaryPrinting: 'Holofoil', market: 100.57, low: 58.88 } });
    const before = structuredClone({ request, provider });
    expect(buildPokemonPriceTrackerRawReference(request, provider)).toEqual({ status: 'available',
      eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference', currency: 'USD',
      marketPrice: 100.57, lowestListedPrice: 58.88, printing: 'Holofoil' });
    expect({ request, provider }).toEqual(before);
  });
  it('supports a Charizard no grading request without invented provider condition', () => {
    const request = freeze(target), provider = freeze(detail()); const before = structuredClone({ request, provider });
    expect(buildPokemonPriceTrackerRawReference(request, provider)).toEqual({ status: 'available',
      eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference', currency: 'USD',
      marketPrice: 100.57, lowestListedPrice: 58.88, printing: 'Holofoil' });
    expect({ request, provider }).toEqual(before);
  });
  it.each(['Pikachu', 'Rayquaza', 'Eevee', 'Charizard'])('does not hardcode %s or provider IDs', name => {
    expect(buildPokemonPriceTrackerRawReference(input({ cardName: name, isGraded: false }),
      { name, id: 987, prices: { market: 12.34, low: 8.76 } })).toMatchObject({ marketPrice: 12.34, lowestListedPrice: 8.76 });
  });
  it.each(['isGraded', 'graded', 'gradingStatus', 'gradingState', 'Is Graded', 'customIsGraded'])('retains explicit alias %s', alias => {
    expect(buildPokemonPriceTrackerRawReference(input({ [alias]: 'no' }), detail())).not.toBeNull();
  });
  it.each(['no', false, 0, 'raw', 'ungraded', 'not-graded'])('accepts explicit raw state %s', state => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: state }), detail())).not.toBeNull();
  });
  it.each(['raw', 'ungraded', 'not professionally graded'])('accepts affirmative independent title %s', word => {
    expect(buildPokemonPriceTrackerRawReference({ title: `Pikachu ${word}`, category: 'pokemon' }, detail())).not.toBeNull();
  });
  it.each([{}, { grade: '0' }, { grade: 0 }, { isGraded: 'Unknown' }, { isGraded: 'maybe' }, { isGraded: {} },
    { isGraded: [null, 'Unknown'] }, { grade: 'raw' }, { grade: 'Unknown' }, { gradingCompany: 'Unknown' }])
    ('does not infer raw from missing, zero sentinel, unknown, or malformed grading %j', values => {
      expect(buildPokemonPriceTrackerRawReference(input(values), detail())).toBeNull();
    });
  it('accepts grade0 only alongside independent raw evidence', () => {
    expect(buildPokemonPriceTrackerRawReference({ ...target, grade: '0' }, detail())).not.toBeNull();
  });
  it.each(['isGraded', 'graded', 'gradingStatus', 'gradingState', 'customGradingState'])('preserves opposing grading alias %s', alias => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [alias]: 'yes' }), detail())).toBeNull();
  });
  it.each(['grade', 'numericGrade', 'finalGrade', 'professionalGrade', 'customNumericGrade', 'Final Grade'])
    ('preserves opposing numeric grade alias %s', alias => {
      expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [alias]: '10' }), detail())).toBeNull();
      expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [alias]: 'Unknown' }), detail())).toBeNull();
    });
  it.each(['certificationCompany', 'gradingCompany', 'grader', 'Professional Grader', 'customGradingCompany'])
    ('preserves opposing grader alias %s', alias => {
      for (const value of ['PSA', 'BGS', 'CGC Cards', 'TAG', 'mystery grader', 'Unknown'])
        expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [alias]: value }), detail())).toBeNull();
    });
  it.each(['title', 'itemTitle', 'listingTitle', 'productName'])('preserves title alias %s', alias => {
    for (const value of ['PSA 10', 'Grade 6', 'graded', 'PSA Unknown', 'raw PSA 10', 'raw Grade 6'])
      expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [alias]: value }), detail())).toBeNull();
  });
  it.each(['PSA 10', 'Grade 6', 'graded', 'slabbed', 'raw PSA 10', 'raw Grade 6', 'raw PSA Unknown', 'raw grade unknown'])
    ('cannot fallback from graded/unknown title %s', title => {
      expect(buildPokemonPriceTrackerRawReference({ ...input({ isGraded: 'no' }), title }, detail())).toBeNull();
    });
  it.each(['raw grade unavailable', 'raw grade missing', 'raw grading unknown', 'raw grade N/A',
    'raw grade is unknown', 'raw grade: unreadable', 'raw TAG 10', 'raw encapsulated'])
    ('holds independently unresolved/graded title wording %s', title => {
      expect(buildPokemonPriceTrackerRawReference({ ...input({ isGraded: 'no' }), title }, detail())).toBeNull();
    });
  it.each(['raw?', 'maybe raw', 'not raw', 'raw style', 'ungraded?', 'possibly ungraded'])('does not infer raw from uncertain title %s', title => {
    expect(buildPokemonPriceTrackerRawReference({ title, category: 'pokemon' }, detail())).toBeNull();
  });
  it.each(['not raw', 'not ungraded', 'never raw', 'not an ungraded card'])('does not erase opposing title %s with structured no', title => {
    expect(buildPokemonPriceTrackerRawReference({ ...input({ isGraded: 'no' }), title }, detail())).toBeNull();
  });
  it.each(['details', 'itemDetails', 'structuredMetadata', 'itemSpecifics', 'localizedAspects', 'metadata'])
    ('retains opposing original in wrapper %s', wrapper => {
      expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [wrapper]: { gradingState: 'yes' } }), detail())).toBeNull();
    });
  it('retains every named carrier value/values/propertyValue sibling', () => {
    expect(buildPokemonPriceTrackerRawReference(input({ itemSpecifics: [{ name: 'Is Graded', value: 'no', values: ['Unknown'], propertyValue: 'yes' }] }), detail())).toBeNull();
    expect(buildPokemonPriceTrackerRawReference(input({ itemSpecifics: [{ name: 'Is Graded', value: 'no' }] }), detail())).not.toBeNull();
  });
  it.each([
    { isGraded: 'yes' }, { gradingCompany: 'PSA' }, { grade: '10' }, { grade: 'Unknown' },
    { metadata: { isGraded: 'yes' } }, { metadata: { isGraded: {} } },
    { rawMetadata: { gradingCompany: 'Unknown' } }, { details: { gradingState: 'Unknown' } },
    { metadata: '{malformed' },
  ])('retains unrelated direct and wrapper originals beside named carrier values %j', sibling => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no',
      itemSpecifics: [{ name: 'Language', value: 'English', ...sibling }] }), detail())).toBeNull();
  });
  it.each(['name', 'key', 'label', 'propertyName'])('retains every alternate carrier descriptor %s', descriptor => {
    for (const field of ['Grade', 'Grading Company', 'Is Graded']) {
      const carrier = descriptor === 'name' ? { key: 'Language', name: field, value: 'English' }
        : { name: 'Language', [descriptor]: field, value: 'English' };
      expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', itemSpecifics: [carrier] }), detail())).toBeNull();
    }
  });
  it('processes every descriptor against every value sibling without consuming descriptor plumbing as a title', () => {
    expect(buildPokemonPriceTrackerRawReference(input({ itemSpecifics: [{ name: 'Language', label: 'Is Graded',
      value: 'no', values: ['no'], propertyValue: false }] }), detail())).not.toBeNull();
    expect(buildPokemonPriceTrackerRawReference(input({ itemSpecifics: [{ name: 'Language', label: 'Is Graded',
      value: 'no', values: ['no'], propertyValue: 'Unknown' }] }), detail())).toBeNull();
    expect(buildPokemonPriceTrackerRawReference(input({ itemSpecifics: [{ name: 'Is Graded', value: 'no',
      metadata: { grade: '0' } }] }), detail())).not.toBeNull();
  });
  it.each([null, undefined, [], 'garbage', {}, { prices: null }, { prices: [] }, { prices: 'bad' },
    { prices: { average: 100, min: 58, max: 200 } }])('rejects absent/malformed provider detail %j', provider => {
      expect(buildPokemonPriceTrackerRawReference(target, provider)).toBeNull();
    });
  it.each([0, -1, NaN, Infinity, -Infinity, '100.57', null, true, {}, [], 'Unknown'])('does not coerce invalid provider prices %j', value => {
    expect(buildPokemonPriceTrackerRawReference(target, { prices: { market: value, low: value } })).toBeNull();
  });
  it.each(['market', 'low'])('keeps only a positive finite %s without inventing companion metric', field => {
    expect(buildPokemonPriceTrackerRawReference(target, { prices: { [field]: 0.01 } })).toEqual({ status: 'available',
      eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference', currency: 'USD',
      [field === 'market' ? 'marketPrice' : 'lowestListedPrice']: 0.01 });
  });
  it('keeps invalid companion absent and never copies summary/history/cash/approval fields', () => {
    const result = buildPokemonPriceTrackerRawReference(target, { ...detail(), prices: { market: 100.57, low: NaN },
      condition: undefined, smartEstimate: 5555, cash: 100, count: 3, approval: 'Match' });
    expect(result).toEqual({ status: 'available', eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference',
      currency: 'USD', marketPrice: 100.57 });
  });
  it.each(['Unknown', 'unknown', 'Other', 'N/A', '', null, {}, [], 'x'.repeat(257)])('does not expose prices for invalid explicit primary printing %j', printing => {
    expect(buildPokemonPriceTrackerRawReference(target, { prices: { market: 100.57, primaryPrinting: printing } })).toBeNull();
  });
  it('retains known provider printing/condition only, not target condition', () => {
    expect(buildPokemonPriceTrackerRawReference({ ...target, condition: 'near mint' },
      { prices: { market: 4, primaryPrinting: 'Holofoil', condition: 'Near Mint' } })).toMatchObject({ condition: 'Near Mint', printing: 'Holofoil' });
    expect(buildPokemonPriceTrackerRawReference(target, { prices: { market: 4 }, condition: 'Unknown' })).toMatchObject({ marketPrice: 4 });
    expect(buildPokemonPriceTrackerRawReference(target, { prices: { market: 4 }, condition: 'Unknown' })).not.toHaveProperty('condition');
  });
  it.each([
    { prices: { market: 100.57, primaryPrinting: 'Reverse Holofoil' } },
    { prices: { market: 100.57, primaryPrinting: 'Non-Holo' } },
    { prices: { market: 100.57, primaryPrinting: 'Holofoil' }, finish: 'Non-Holo' },
    { prices: { market: 100.57, condition: 'Damaged' } },
    { prices: { market: 100.57, condition: 'Mint' }, condition: 'Damaged' },
  ])('preserves known provider/target printing and condition opposition %j', provider => {
    expect(buildPokemonPriceTrackerRawReference(target, provider)).toBeNull();
  });
  it('retains opposing target printing/condition aliases', () => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', finish: 'Holo', printing: 'Reverse Holo' }), detail())).toBeNull();
    expect(buildPokemonPriceTrackerRawReference({ ...input({ isGraded: 'no', condition: 'Damaged' }), condition: 'mint' },
      { prices: { market: 100.57 }, condition: 'mint' })).toBeNull();
  });
  it.each(['Sword & Shield', 'Pokemon Sword & Shield', 'SWSH', 'Sun & Moon', 'Pokemon Sun & Moon', 'SM'])
    ('keeps recognized series %s independent of foil printing in declared edition dimensions', series => {
      for (const field of ['edition', 'editionEra', 'customEditionEra']) {
        expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', [field]: series, finish: 'Holo' }), detail()))
          .toMatchObject({ printing: 'Holofoil', marketPrice: 100.57 });
        expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', finish: 'Holo' }),
          { ...detail(), [field]: series })).toMatchObject({ printing: 'Holofoil', marketPrice: 100.57 });
      }
    });
  it.each([
    { editionEra: 'Sword & Shield', edition: 'Sun & Moon' },
    { editionEra: 'First Edition', printing: 'Unlimited' },
    { finish: 'First Edition', editionEra: 'Unlimited' },
    { editionEra: 'Reverse Holo', finish: 'Holo' },
    { edition: 'Non-Holo', printing: 'Holo' },
    { editionEra: 'VMAX', finish: 'VSTAR' },
    { editionEra: 'EX Series', printing: 'VMAX' },
    { editionEra: 'Sword & Shield', finish: 'Holo', printing: 'Reverse Holo' },
    { editionEra: 'Sword & Shield', edition: 'First Edition', printing: 'Unlimited' },
    { editionEra: 'Ancient Custom Edition', finish: 'Holo' },
    { editionEra: 'Sword & Shield Reverse Holo', finish: 'Holo' },
    { editionEra: 'Sword & Shield VSTAR', printing: 'VMAX' },
  ])('retains real opposition or unresolved custom declarations across explicit dimensions %j', values => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', ...values }), detail())).toBeNull();
  });
  it.each([{}, { isGraded: 'Unknown' }, { isGraded: 'no', gradingState: 'Unknown' },
    { isGraded: 'no', customIsGraded: 'yes' }, { isGraded: 'no', grade: 'Unknown' },
    { isGraded: 'no', customGradingCompany: 'Unknown' }])
    ('does not let a recognized series grant raw eligibility or erase original grading aliases %j', values => {
      expect(buildPokemonPriceTrackerRawReference(input({ editionEra: 'Sword & Shield', finish: 'Holo', ...values }), detail())).toBeNull();
    });
  it('keeps recognized mechanic and edition declarations independent of foil, without erasing conflicts', () => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', editionEra: 'VMAX', finish: 'Holo', printing: 'VMAX' }), detail()))
      .toMatchObject({ printing: 'Holofoil' });
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', editionEra: 'EX Series', finish: 'Holo', printing: 'EX' }), detail()))
      .toMatchObject({ printing: 'Holofoil' });
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', editionEra: 'First Edition', printing: 'First Edition', finish: 'Holo' }), detail()))
      .toMatchObject({ printing: 'Holofoil' });
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', editionEra: 'Sword & Shield', finish: 'Holo' }),
      { ...detail(), editionEra: 'Sun & Moon' })).toBeNull();
  });
  it.each(['sports_cards', 'coins', '', 'video_games'])('rejects category %s', category => {
    expect(buildPokemonPriceTrackerRawReference({ ...target, category }, detail())).toBeNull();
  });
  it.each(['EUR', 'Unknown', {}, true])('does not invent USD over provider currency %j', currency => {
    expect(buildPokemonPriceTrackerRawReference(target, { prices: { market: 100.57, currency } })).toBeNull();
    expect(buildPokemonPriceTrackerRawReference(target, { ...detail(), currency })).toBeNull();
  });
  it('preserves target title printing opposition to a provider raw-price printing', () => {
    expect(buildPokemonPriceTrackerRawReference({ ...target, title: target.title + ' Reverse Holo' }, detail())).toBeNull();
  });
  it.each(['{malformed', '[]', 'null', '123', '"raw"', 'x'.repeat(200001)])('holds malformed itemDetails', itemDetails => {
    expect(buildPokemonPriceTrackerRawReference({ ...target, title: target.title + ' raw', itemDetails }, detail())).toBeNull();
  });
  it('holds over-budget aliases rather than accepting unvisited claims', () => {
    expect(buildPokemonPriceTrackerRawReference(input({ isGraded: 'no', graded: Array(257).fill('no') }), detail())).toBeNull();
  });
});
