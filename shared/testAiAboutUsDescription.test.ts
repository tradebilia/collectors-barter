import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assessPokemonOfferedProduct, type PokemonOfferedProductInput } from './testAiPokemonOfferedProduct';
import { isExplicitMultiItemListing } from './testAiMarketplaceCandidate';
import { createSportsCardComparisonResolver } from './testAiSportsCardResolvedMetadata';
import { extractComicDescriptionMetadata, extractDescriptionMetadataWithSources } from '../server/specialistDescriptionMetadata';

vi.mock('../server/_core/llm', () => ({ invokeLLM: () => { throw new Error('About Us tests forbid model calls'); } }));
vi.mock('../server/db', () => { throw new Error('About Us tests forbid database imports'); });
const network = vi.fn(() => { throw new Error('About Us tests forbid network access'); });
beforeAll(() => vi.stubGlobal('fetch', network));
afterAll(() => { expect(network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

// Entirely synthetic fixtures: no private records, photos, provider packets or approvals.
const TITLE = '1999 Pokemon 1st Edition Base Set Booster Box Factory Sealed MINT!';
const PREFIX = '<p>Product Description:</p><br /><p>Factory sealed booster box per title.</p>';
const BOX = 'category=pokemon;itemType=unopened_product';
const CARD = 'category=pokemon;itemType=single_card';
const SELLER = '<p>We offer booster boxes and booster packs. This listing includes a lot of 4 cards. Manufacturer: Phantomforge. Condition: poor. Publisher: Imaginary Comics. Rookie Card. Complete with original box and stand. Working features: broken.</p>';
const about = (prefix = PREFIX, suffix = SELLER, heading = '<p>About Us:</p>') => `${prefix}\n${heading}\n${suffix}`;
const assess = (input: PokemonOfferedProductInput) => assessPokemonOfferedProduct({ category: 'pokemon', ...input });
const cleanBox = {
  form: 'booster_box', transactionQuantity: null, multiItem: false, conflicted: false,
  packagingOnly: false, opened: false, selector: false, restrictedProduct: false,
  completeness: 'unknown', truncated: false, malformed: false,
};

const headings = [
  '<p>About Us:</p>',
  ...Array.from({ length: 6 }, (_, index) => `<h${index + 1}>About Us</h${index + 1}>`),
  '<div>About Us:</div>', '<strong>About Us</strong>',
  '<p>  aBoUt   uS  :  </p>', 'About Us', '  ABOUT   US :  ',
];

describe('actual About Us section boundaries through existing Pokémon entry points', () => {
  it.each(headings)('ignores the heading and all seller suffix at %s', heading => {
    const description = about(PREFIX, SELLER, heading);
    const listing = Object.freeze({ title: TITLE, description });
    const before = JSON.stringify(listing);
    expect(assess({ title: TITLE, description })).toMatchObject(cleanBox);
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(false);
    expect(JSON.stringify(listing)).toBe(before);
    expect(listing.description).toBe(description);
  });

  it.each([
    ['lot', 'This listing includes a lot of 2 booster boxes.'],
    ['empty', 'This listing includes an empty booster box.'],
    ['opened', 'This listing includes an opened booster box.'],
    ['selector', 'Choose your booster box.'],
    ['complete set', 'Offered is a complete Base Set of 102 cards.'],
    ['new item heading after About Us', '<h2>Product Description:</h2>This listing includes 2 booster boxes plus 2 loose packs.'],
  ])('never resumes item parsing for seller-suffix %s', (_label, suffix) => {
    const description = about(PREFIX, suffix);
    expect(assess({ title: TITLE, description })).toMatchObject(cleanBox);
    expect(isExplicitMultiItemListing({ title: TITLE, description }, BOX)).toBe(false);
  });

  it.each([
    { title: '2000 Pokemon Neo Genesis Booster Box Factory Sealed', prefix: 'Factory sealed booster box per title.', target: BOX, form: 'booster_box', completeness: 'unknown' },
    { title: '1999 Pokemon Base Set Charizard #4 single card', prefix: 'The photographed individual card is offered.', target: CARD, form: 'single_card', completeness: 'unknown' },
    { title: '2000 Pokemon Complete Neo Genesis Set 111 cards', prefix: 'Offered is a complete card set.', target: 'category=pokemon;itemType=set', form: 'card_set', completeness: 'complete' },
  ])('is not hard-coded to the reported box: $title', ({ title, prefix, target, form, completeness }) => {
    const description = about(prefix);
    expect(assess({ title, description })).toMatchObject({ form, completeness, multiItem: false, transactionQuantity: null, conflicted: false, restrictedProduct: false });
    expect(isExplicitMultiItemListing({ title, description }, target)).toBe(false);
  });
});

describe('supported nested original description aliases retain their provider data', () => {
  const description = about();
  const carriers = [
    { label: 'rawMetadata.description', patch: { rawMetadata: { description } } },
    { label: 'details.shortDescription', patch: { details: { shortDescription: description } } },
    { label: 'JSON itemDetails.description', patch: { itemDetails: JSON.stringify({ description }) } },
    { label: 'fullItemDetails.description', patch: { fullItemDetails: { description } } },
    { label: 'originalProviderMetadata.shortDescription', patch: { originalProviderMetadata: { shortDescription: description } } },
    // Description is a supported independent sibling, not a new named-value alias.
    { label: 'named aspect description sibling', patch: { localizedAspects: [{ name: 'Number of Boxes', value: '1', description }] }, quantity: 1 },
  ];
  it.each(carriers)('cuts each supported $label channel independently without rewriting it', ({ patch, quantity }) => {
    const listing = { title: TITLE, ...patch };
    const before = JSON.stringify(listing);
    expect(assess({ raw: listing })).toMatchObject({ ...cleanBox, transactionQuantity: quantity ?? null });
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(false);
    expect(JSON.stringify(listing)).toBe(before);
  });
});

describe('real prefix evidence and original offsets are never erased', () => {
  it.each([
    { label: 'two boxes', prefix: `${PREFIX}<p>This listing includes 2 booster boxes.</p>`, expected: { multiItem: true, transactionQuantity: 2 }, token: '2 booster boxes' },
    { label: 'additive loose packs', prefix: `${PREFIX}<p>This listing includes a booster box plus 2 loose packs.</p>`, expected: { multiItem: true, transactionQuantity: 2 }, token: '2 loose packs' },
    { label: 'empty box', prefix: `${PREFIX}<p>This listing includes an empty booster box.</p>`, expected: { packagingOnly: true, restrictedProduct: true } },
    { label: 'opened box', prefix: `${PREFIX}<p>This listing includes an opened booster box.</p>`, expected: { opened: true, restrictedProduct: true } },
    { label: 'selector', prefix: `${PREFIX}<p>Choose your booster box.</p>`, expected: { selector: true, restrictedProduct: true } },
    { label: 'complete set opposed to box', prefix: `${PREFIX}<p>Offered is a complete Base Set of 102 cards.</p>`, expected: { completeness: 'complete', conflicted: true } },
  ])('retains genuine item-prefix $label', ({ prefix, expected, token }) => {
    const description = about(prefix, 'Condition: excellent.');
    const result = assess({ title: TITLE, description });
    expect(result).toMatchObject(expected);
    expect(isExplicitMultiItemListing({ title: TITLE, description }, BOX)).toBe(true);
    if (token) {
      const start = description.indexOf(token);
      expect(result.witnesses).toContainEqual(expect.objectContaining({ channel: 'description', path: 'description', raw: token, role: 'transaction_quantity', quantity: 2, start, end: start + token.length }));
    }
    for (const witness of result.witnesses.filter(w => w.channel === 'description' && w.start != null && w.end != null)) {
      expect(description.slice(witness.start, witness.end)).toBe(witness.raw);
      expect(witness.end).toBeLessThanOrEqual(prefix.length);
    }
  });
});

describe('the description boundary cannot launder independently structured originals', () => {
  it.each([
    { label: 'direct quantity two', patch: { quantity: 2 }, path: 'raw.quantity', raw: 2, role: 'transaction_quantity', quantity: 2 },
    { label: 'wrapped quantity two', patch: { rawMetadata: { quantity: 2 } }, path: 'raw.rawMetadata.quantity', raw: 2, role: 'transaction_quantity', quantity: 2 },
    { label: 'JSON quantity two', patch: { itemDetails: JSON.stringify({ quantity: 2 }) }, path: 'raw.itemDetails.quantity', raw: 2, role: 'transaction_quantity', quantity: 2 },
    { label: 'named carrier hidden original quantity two', patch: { localizedAspects: [{ name: 'Number of Boxes', value: '1', rawMetadata: { quantity: 2 } }] }, path: 'raw.localizedAspects[0].rawMetadata.quantity', raw: 2, role: 'transaction_quantity', quantity: 2 },
    { label: 'original loose pack form', patch: { rawMetadata: { form: 'Pack' } }, path: 'raw.rawMetadata.form', raw: 'Pack', role: 'form' },
    { label: 'original isLot flag', patch: { rawMetadata: { isLot: true } }, path: 'raw.rawMetadata.isLot', raw: true, role: 'restriction' },
    { label: 'original isSet flag', patch: { localizedAspects: [{ name: 'Number of Boxes', value: '1', isSet: true }] }, path: 'raw.localizedAspects[0].isSet', raw: true, role: 'restriction' },
  ])('retains $label despite irrelevant seller prose', ({ patch, path, raw, role, quantity }) => {
    const listing = { title: TITLE, description: about(), ...patch };
    const before = JSON.stringify(listing);
    const result = assess({ raw: listing });
    expect(result.witnesses).toContainEqual(expect.objectContaining({ channel: 'structured', path, raw, role, ...(quantity ? { quantity } : {}) }));
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
    expect(JSON.stringify(listing)).toBe(before);
  });
});

describe('specialist description metadata excludes fake named seller facts', () => {
  it('does not derive any seller-only named field while retaining the title year', () => {
    const result = extractDescriptionMetadataWithSources({ title: TITLE, description: about() });
    expect(result.metadata).toEqual({ year: '1999' });
    expect(result.descriptionMetadataFields).toEqual([]);
  });
  it('retains actual item-prefix metadata and its description provenance', () => {
    const prefix = 'Manufacturer: Prefixworks. Condition: excellent. Publisher: Prefix Comics. Complete with original box and stand. Non-rookie card.';
    const options = { title: 'Synthetic collectible', description: about(prefix) };
    const before = JSON.stringify(options);
    const result = extractDescriptionMetadataWithSources(options);
    expect(result.metadata).toMatchObject({ brand: 'Prefixworks', manufacturer: 'Prefixworks', condition: 'excellent', publisher: 'Prefix Comics', complete: 'yes', packagingType: 'boxed', rookieCard: 'no' });
    expect(result.descriptionMetadataFields).toEqual(expect.arrayContaining(['brand', 'condition', 'publisher', 'complete', 'packagingType', 'rookieCard']));
    expect(JSON.stringify(options)).toBe(before);
  });
  it('preserves independently supplied provider and existing metadata', () => {
    const options = { title: 'Synthetic collectible', description: about('Item description only.'), provider: { brand: 'Originalforge', year: '1988', condition: 'good', rookieCard: 'no' }, existing: { publisher: 'Original Comics' } };
    const before = JSON.stringify(options);
    const result = extractDescriptionMetadataWithSources(options);
    expect(result.metadata).toEqual({ brand: 'Originalforge', manufacturer: 'Originalforge', year: '1988', condition: 'good', rookieCard: 'no', publisher: 'Original Comics' });
    expect(result.descriptionMetadataFields).toEqual([]);
    expect(JSON.stringify(options)).toBe(before);
  });
  it('does not fill comic-safe fields from the About Us suffix', () => {
    expect(extractComicDescriptionMetadata('Synthetic comic #8', about('The offered issue is described here.', 'Publisher: Imaginary Comics. Made in 1987. Condition: restored.'))).toEqual({});
  });
  it('keeps metadata extraction unchanged for an incidental mid-sentence mention', () => {
    const description = 'Read more about us while inspecting this item. Manufacturer: Prefixworks. Condition: excellent.';
    expect(extractDescriptionMetadataWithSources({ title: 'Synthetic collectible', description }).metadata).toMatchObject({ brand: 'Prefixworks', condition: 'excellent' });
  });
});

describe('existing private sports-card description collector via its public resolver', () => {
  // Production currently calls its private collector descriptionChannels; do not
  // import an invented collectSportsCardDescriptionChannels export on the RED run.
  const title = 'Synthetic sports card #8';
  const description = about('Manufacturer: Topps.', 'Manufacturer: Fleer.');
  it.each([
    { label: 'top-level description', patch: { description }, path: 'description' },
    { label: 'nested shortDescription', patch: { rawMetadata: { shortDescription: description } }, path: 'rawMetadata.shortDescription' },
    { label: 'JSON details description', patch: { itemDetails: JSON.stringify({ description }) }, path: 'itemDetails.description' },
    { label: 'named aspect independent description sibling', patch: { localizedAspects: [{ name: 'Year', value: '1980', description }] }, path: 'localizedAspects[0].description' },
  ])('uses only the item prefix from $label with original provenance', ({ patch, path }) => {
    const listing = { title, ...patch };
    const before = JSON.stringify(listing);
    const result = createSportsCardComparisonResolver(listing, title)('manufacturer');
    expect(result).toMatchObject({ state: 'resolved', source: 'description', value: 'Topps' });
    const observations = result.observations.filter(o => o.source === 'description');
    expect(observations.map(o => o.value)).toEqual(['Topps']);
    const raw = 'Manufacturer: Topps';
    expect(observations[0]).toMatchObject({ raw, path: `${path}[0:${raw.length}]` });
    expect(JSON.stringify(listing)).toBe(before);
  });
  it('keeps original structured conflict despite removal of seller facts', () => {
    const listing = { title, manufacturer: 'Fleer', description };
    const result = createSportsCardComparisonResolver(listing, title)('manufacturer');
    expect(result.state).toBe('conflicted');
    expect(result.observations.some(o => o.source === 'metadata' && o.raw === 'Fleer')).toBe(true);
    expect(result.observations.filter(o => o.source === 'description').map(o => o.value)).toEqual(['Topps']);
  });
});

describe('boundary controls, unchanged other headings, and missing quantity', () => {
  it.each([
    ['mid-sentence plaintext', `${PREFIX}\nLearn more About Us: this listing includes 2 booster boxes.`],
    ['mid-sentence HTML paragraph', `${PREFIX}<p>Learn more about us: this listing includes 2 booster boxes.</p>`],
    ['other HTML heading', `${PREFIX}<h2>Shipping:</h2>This listing includes 2 booster boxes.`],
    ['other plaintext heading', `${PREFIX}\nReturn Policy\nThis listing includes 2 booster boxes.`],
  ])('does not truncate %s', (_label, description) => {
    expect(assess({ title: TITLE, description })).toMatchObject({ multiItem: true, transactionQuantity: 2 });
    expect(isExplicitMultiItemListing({ title: TITLE, description }, BOX)).toBe(true);
  });
  it('leaves the no-heading baseline unchanged and does not infer one box', () => {
    expect(assess({ title: TITLE, description: PREFIX })).toMatchObject(cleanBox);
    expect(isExplicitMultiItemListing({ title: TITLE, description: PREFIX }, BOX)).toBe(false);
  });
  it('never treats title text as a seller description section', () => {
    const title = `${TITLE} About Us: 2 booster boxes`;
    expect(assess({ title, description: about() }).multiItem).toBe(true);
    expect(isExplicitMultiItemListing({ title, description: about() }, BOX)).toBe(true);
  });
});
