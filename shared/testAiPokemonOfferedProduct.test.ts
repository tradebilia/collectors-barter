import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assessPokemonOfferedProduct, type PokemonOfferedProductInput } from './testAiPokemonOfferedProduct';
import { extractMarketplaceLotQuantity, isExplicitMultiItemListing } from './testAiMarketplaceCandidate';
import { buildVisualTargetMetadata, isMultiItemLot } from '../server/testAiVisualSourceFilter';
import { extractIdentityState } from '../server/testAiIdentityState';

vi.mock('../server/_core/llm', () => ({ invokeLLM: () => { throw new Error('Pokémon offered-product tests forbid model calls'); } }));
vi.mock('../server/db', () => { throw new Error('Pokémon offered-product tests forbid database imports'); });

const CARD = 'category=pokemon;itemType=single_card;title=1999 Base Set Shadowless Charizard #4';
const BOX = 'category=pokemon;itemType=unopened_product;title=Pokémon TCG Base Set 1st Edition Booster Box 36 Packs English 1999 WOTC';
const assess = (input: PokemonOfferedProductInput) => assessPokemonOfferedProduct({ category: 'pokemon', ...input });
const network = vi.fn(() => { throw new Error('Pokémon offered-product tests forbid network access'); });
beforeAll(() => vi.stubGlobal('fetch', network));
afterAll(() => { expect(network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

// Minimal exact audited titles only. No saved source rows, approvals, tokens,
// prices, private packets or provider response bodies are embedded here.
const auditedSingleTitles = [
  'PSA 9 Mint 1999 Base set Shadowless Charizard #4 Pokemon WOTC',
  '1999 Base Set 4/102 Charizard Shadowless Holo Rare Pokemon TCG Card PSA 9 MINT',
  'PSA 9 MINT Charizard 4 Base Set Shadowless Holo Pokemon Card',
  'Pokemon PSA 9 Mint 1999 Base set Shadowless Charizard #4 Clean Copy Grail!!!',
  'PSA 9 Shadowless CHARIZARD Pokemon Base Set 4/102 Holo Holo Rare MINT 1999 CLEAN',
  '1999 POKEMON BASE SET SHADOWLESS #4 CHARIZARD-HOLO PSA 9',
  'Charizard - 4/102 - Holo Base set SHADOWLESS Edition PSA 9 Pokemon card (MINT)',
  'Charizard 4/102 Base Set SHADOWLESS Holo Rare 1999 English 120 HP Stage 2',
  'Charizard 4/102 Base Set shadowless Holo Rare 1999 English 120 HP Pokémon Card',
  'Charizard 4/102 Base Set Shadowless Holo Rare 1999 English',
  'Wizards of the Coast Charizard 4/102 Base Set Shadowless Holo Rare English',
  'Shadowless Base Set Charizard Holo Rare 4/102 English 1999',
  'Charizard 4/102 Base Set Holo shadowless Rare 120 HP Eng 1999',
  '1999 Pokémon Charizard 4/102 Base Set Holo Shadowless Near mint',
  'CHARIZARD 1999 POKEMON BASE SET SHADOWLESS 4/102 RARE HOLO Q7217',
  '1999 Pokémon Shadowless Base Set Charizard #4/102 Holographic Rare',
  'Wizards of the Coast Charizard Shadowless 4/102 Base Set Holo Rare Stage 2 1999',
  'Charizard 4/102 Base Set Holo Rare Pokemon TCG 120 HP 1999 WOTC  (shadowless)',
  'Pokemon Base Set Shadowless Charizard 4/102 Holo',
  'Charizad Base Set Shadowless #4/102 (1999)',
  '1999 Pokemon Base Set Shadowless Holo #4 Charizard - PSA MINT 9',
];
const auditedBoxTitles = [
  'Wizards of the Coast Pokémon TCG Base Set 1st Edition English Booster Box',
  '1999 Pokémon Base Set 1st Edition Booster Box Sealed WOTC 36 SealedBooster packs',
  'Pokémon TCG Base Set 1st Edition Booster Box 36 Packs English 1999 WOTC',
];

describe('Pokémon named release versus actual offered transaction', () => {
  it.each(auditedSingleTitles)('does not turn audited Base Set release into a lot: %s', title => {
    expect(assess({ title })).toMatchObject({ multiItem: false, conflicted: false, transactionQuantity: null, restrictedProduct: false });
    expect(extractMarketplaceLotQuantity(title, CARD)).toBeNull();
    expect(isExplicitMultiItemListing({ title }, CARD)).toBe(false);
  });
  it.each(auditedBoxTitles)('does not turn audited booster-box contents into transaction count: %s', title => {
    expect(assess({ title })).toMatchObject({ form: 'booster_box', multiItem: false, transactionQuantity: null, restrictedProduct: false });
    expect(extractMarketplaceLotQuantity(title, BOX)).toBeNull();
    expect(isExplicitMultiItemListing({ title }, BOX)).toBe(false);
  });
  it('retains original Number of Boxes=1 and 36 enclosed packs from named aspects', () => {
    const listing = { title: auditedBoxTitles[0], localizedAspects: [
      { name: 'Set', value: 'Base Set' }, { name: 'Number of Boxes', value: '1' },
      { name: 'Number of Packs', value: '36' }, { name: 'Configuration', value: 'Pack' },
    ] };
    expect(assess({ title: listing.title, raw: listing })).toMatchObject({ form: 'booster_box', multiItem: false, transactionQuantity: 1 });
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(false);
    expect(assess({ raw: listing }).contents).toContainEqual(expect.objectContaining({ quantity: 36, role: 'contents', path: 'raw.localizedAspects[2].value' }));
  });
  it('preserves enclosed card counts without making 396 separately priced products', () => {
    const title = '1999 Pokémon Base Set Booster Box 36 sealed packs 396 cards 11 cards per pack';
    const result = assess({ title });
    expect(result).toMatchObject({ form: 'booster_box', transactionQuantity: null, multiItem: false });
    expect(result.contents.map(witness => witness.quantity)).toEqual([36, 396, 11]);
    expect(result.quantityTitle.length).toBe(title.length);
    for (const witness of result.contents) expect(title.slice(witness.start, witness.end)).toBe(witness.raw);
    expect(extractMarketplaceLotQuantity(title, BOX)).toBeNull();
  });
  it.each(['one', '1'])('retains explicit %s offered box but does not infer it from singular grammar', number => {
    expect(assess({ title: `${number} Pokémon booster box 36 packs` }).transactionQuantity).toBe(1);
    expect(assess({ title: 'Pokémon booster box 36 packs' }).transactionQuantity).toBeNull();
  });
  it('retains zero legacy lotSize as unknown rather than inventing one', () => {
    expect(assess({ title: auditedBoxTitles[0], raw: { lotSize: 0 } })).toMatchObject({ transactionQuantity: null, multiItem: false, malformed: false });
  });
  it('binds the audited candidate-original description configuration to its actual box', () => {
    const description = 'Year: 1999; Set: Original Base Set; Edition: 1st Edition Limited Printing; Language: English; Original configuration: 36 booster packs; Original pack configuration: 11 cards per pack.';
    const listing = { title: auditedBoxTitles[0], description };
    expect(assess({ raw: listing })).toMatchObject({ form: 'booster_box', multiItem: false, transactionQuantity: null });
    expect(assess({ raw: listing }).contents.map(witness => witness.quantity)).toEqual([36, 11]);
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(false);
    expect(isExplicitMultiItemListing({ ...listing, description: `${description} Offered separately: 2 loose packs.` }, BOX)).toBe(true);
  });
  it('does not use target-side Base Set or contents language to disable candidate restrictions', () => {
    expect(isExplicitMultiItemListing({ title: 'Pokémon Base Set Booster Box 36 packs', quantity: 2 }, BOX)).toBe(true);
    expect(isExplicitMultiItemListing({ title: 'Pokémon Base Set lot of 2 cards' }, BOX)).toBe(true);
  });
});

describe('genuine Pokémon product restrictions remain independent', () => {
  it.each([
    '1999 Pokémon Complete Base Set 102 Cards',
    '1999 Pokémon Base Set Complete Set 102 Cards',
    'Pokémon Master Set 102 cards',
    'Pokémon Partial Base Set 80 cards',
    'Pokémon 102-card set',
    'Pokémon Base Set card collection',
    'Pokémon Base Set lot of 2 cards',
    'Pokémon Base Set bundle',
    'Pokémon Base Set assortment',
    'Pokémon Base Set Charizard pair',
    'Pokémon Base Set 2 booster boxes 36 packs each',
    'Pokémon Base Set booster boxes',
    'Pokémon Base Set booster box plus 2 loose packs',
    'Pokémon Base Set booster box and 2 sealed packs',
    'Pokémon Base Set booster box with 2 bonus cards',
    'Pokémon Base Set booster box + one card',
    'Pokémon Base Set 36 loose booster packs',
    'Pokémon Base Set 36 sealed booster packs',
    '1999 Pokemon 1st Edition & Base Set , Vintage Holo pokemon cards 100% Authentic',
  ])('retains real set, loose, multiple or additive products: %s', title => {
    expect(isExplicitMultiItemListing({ title }, BOX)).toBe(true);
    const result = assess({ title });
    expect(result.multiItem || result.form === 'card_set').toBe(true);
  });
  it.each([
    ['Pokémon Base Set booster box empty', 'packagingOnly'],
    ['Pokémon Base Set empty booster box', 'packagingOnly'],
    ['Pokémon Base Set booster box only', 'packagingOnly'],
    ['Pokémon Base Set booster box opened', 'opened'],
    ['Pokémon Base Set opened booster box', 'opened'],
    ['Pokémon Base Set unsealed booster box', 'opened'],
    ['Pokémon Base Set Charizard from booster box', 'referenceOnly'],
    ['Pokémon Base Set booster box for reference', 'referenceOnly'],
    ['Pokémon Base Set booster box not included', 'referenceOnly'],
    ['Not a Pokémon Base Set booster box', 'referenceOnly'],
    ['Pokémon Base Set: Choose Your Card! All Cards Available - 100% Authentic', 'selector'],
  ])('keeps product restrictions separate from quantity: %s', (title, flag) => {
    expect(assess({ title })).toMatchObject({ [flag]: true, restrictedProduct: true, transactionQuantity: null });
    expect(isExplicitMultiItemListing({ title }, BOX)).toBe(true);
  });
  it.each(['lotQuantity', 'quantity', 'itemCount', 'numberOfItems', 'Number of Boxes', 'productCount', 'lotSize'])('retains opposing original %s greater than one', key => {
    const listing = { title: auditedBoxTitles[2], itemDetails: { quantity: 1 }, rawMetadata: { [key]: 2 } };
    const result = assess({ title: listing.title, raw: listing });
    expect(result).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null });
    expect(result.witnesses).toContainEqual(expect.objectContaining({ quantity: 2, role: 'transaction_quantity', path: `raw.rawMetadata.${key}` }));
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
  });
  it('retains every named sibling value channel and independent aspect alias', () => {
    const listing = { title: auditedBoxTitles[2], localizedAspects: [
      { name: 'Number of Boxes', value: '1', values: ['2'], propertyValue: '3' },
    ] };
    expect(assess({ raw: listing })).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null });
    expect(assess({ raw: listing }).witnesses.filter(witness => witness.role === 'transaction_quantity').map(witness => witness.quantity)).toEqual([1, 2, 3]);
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
  });
  it.each([
    { itemDetails: { quantity: 1 }, details: { quantity: 2 } },
    { itemDetails: { quantity: 1 }, item_specifics: [{ name: 'Number of Boxes', value: '2' }] },
    { itemDetails: JSON.stringify({ quantity: 1, details: { quantity: 2 } }) },
    { title: auditedBoxTitles[2], itemTitle: 'Pokémon lot of 2 boxes' },
    { title: auditedBoxTitles[2], rawMetadata: { listingTitle: 'Pokémon 3 booster boxes' } },
    { isLot: true }, { isSet: true }, { bundle: true },
    { form: 'collection' }, { saleForm: 'lot' }, { productType: 'card_set' },
    { items: [{ name: 'one' }, { name: 'two' }] },
  ])('keeps independent original aliases or forms restrictive: %j', facts => {
    expect(isExplicitMultiItemListing({ title: auditedBoxTitles[2], ...facts }, BOX)).toBe(true);
  });
  it('does not launder original loose-pack counts into contents using a different box title alias', () => {
    const listing = { title: auditedBoxTitles[2], itemTitle: 'Pokémon 36 loose booster packs' };
    expect(assess({ raw: listing })).toMatchObject({ multiItem: true, transactionQuantity: 36 });
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
  });
  it('does not erase original raw/graded, identity or visual facts', () => {
    const listing = Object.freeze({ title: auditedSingleTitles[0], isGraded: false, grade: '8', visualReviewFinalDecision: 'no_match' });
    const original = JSON.stringify(listing);
    assess({ title: listing.title, raw: listing });
    expect(JSON.stringify(listing)).toBe(original);
  });
  it.each(['itemType', 'form', 'saleForm', 'productType'])('preserves independent original %s=Pack against a box title', key => {
    expect(isExplicitMultiItemListing({ title: auditedBoxTitles[2], rawMetadata: { [key]: 'Pack' } }, BOX)).toBe(true);
  });
  it.each(['Pokémon Base Set booster box never opened 36 packs', 'Pokémon Base Set not opened booster box 36 packs'])('does not reverse negated opening: %s', title => {
    expect(assess({ title })).toMatchObject({ opened: false, restrictedProduct: false, multiItem: false, transactionQuantity: null });
    expect(isExplicitMultiItemListing({ title }, BOX)).toBe(false);
  });
  it.each(['quantity', 'form', 'Number of Boxes'])('retains unsupported object-valued %s as unresolved', key => {
    expect(assess({ title: auditedBoxTitles[2], raw: { [key]: { unsupported: 2 } } })).toMatchObject({ malformed: true, restrictedProduct: true, transactionQuantity: null });
  });
});

describe('named offered-product carriers retain independent original siblings (review finding 2)', () => {
  const title = '1999 Pokemon Base Set sealed booster box 36 packs';
  const target = () => buildVisualTargetMetadata({
    title, category: 'pokemon', itemType: 'unopened_product',
    fullItemDetails: { productName: 'Pokemon', productType: 'Booster Box', setName: 'Base Set', year: '1999', factorySealed: 'yes' },
  });
  it.each([
    { label: 'direct', sibling: { quantity: 2 }, path: 'quantity' },
    { label: 'wrapped', sibling: { rawMetadata: { quantity: 2 } }, path: 'rawMetadata.quantity' },
  ])('closes the exact $label quantity-two fixture through shared, native and final identity gates', ({ sibling, path }) => {
    const listing = { title, localizedAspects: [{ name: 'Number of Boxes', value: '1', ...sibling }] };
    const before = JSON.stringify(listing);
    const result = assess({ raw: listing });
    expect(result).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null, truncated: false, malformed: false });
    expect(result.witnesses.filter(witness => witness.role === 'transaction_quantity')).toEqual([
      expect.objectContaining({ raw: '1', quantity: 1, path: 'raw.localizedAspects[0].value' }),
      expect.objectContaining({ raw: 2, quantity: 2, path: `raw.localizedAspects[0].${path}` }),
    ]);
    expect(result.contents).toContainEqual(expect.objectContaining({ raw: '36 packs', quantity: 36, path: 'raw.title' }));
    expect(isExplicitMultiItemListing(listing, target())).toBe(true);
    expect(isMultiItemLot(listing, target())).toBe(true);
    const final = extractIdentityState({ category: 'pokemon', itemType: 'unopened_product', title, itemDetails: JSON.stringify({ localizedAspects: listing.localizedAspects }) });
    expect(final).toMatchObject({ lot: true, transactionQuantity: null });
    expect(final.negativeSignals).toContain('lot/bundle');
    expect(JSON.stringify(listing)).toBe(before);
  });
  it.each([
    { label: 'direct', sibling: { quantity: 1 } },
    { label: 'wrapped', sibling: { rawMetadata: { quantity: 1 } } },
  ])('keeps the matched $label one-box control unrestricted through the same gates', ({ sibling }) => {
    const listing = { title, localizedAspects: [{ name: 'Number of Boxes', value: '1', ...sibling }] };
    expect(assess({ raw: listing })).toMatchObject({ form: 'booster_box', multiItem: false, conflicted: false, transactionQuantity: 1, restrictedProduct: false });
    expect(isExplicitMultiItemListing(listing, target())).toBe(false);
    expect(isMultiItemLot(listing, target())).toBe(false);
    const final = extractIdentityState({ category: 'pokemon', itemType: 'unopened_product', title, itemDetails: JSON.stringify({ localizedAspects: listing.localizedAspects }) });
    expect(final).toMatchObject({ lot: false, transactionQuantity: 1 });
    expect(final.negativeSignals).not.toContain('lot/bundle');
  });
  it.each(['lotQuantity', 'lotSize', 'quantity', 'qty', 'itemCount', 'numberOfItems', 'numberOfBoxes', 'boxCount', 'numberOfProducts', 'productCount'])('retains direct and wrapped %s count siblings with their actual paths', key => {
    for (const wrapped of [false, true]) {
      const sibling = wrapped ? { rawMetadata: { [key]: 2 } } : { [key]: 2 };
      const listing = { title, localizedAspects: [{ name: 'Number of Boxes', value: '1', ...sibling }] };
      const result = assess({ raw: listing });
      expect(result).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null });
      expect(result.witnesses).toContainEqual(expect.objectContaining({ raw: 2, quantity: 2, role: 'transaction_quantity', path: `raw.localizedAspects[0].${wrapped ? 'rawMetadata.' : ''}${key}` }));
      expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
    }
  });
  it.each(['itemType', 'productType', 'form', 'saleForm', 'configuration'])('retains direct and wrapped %s form siblings', key => {
    for (const wrapped of [false, true]) {
      const sibling = wrapped ? { rawMetadata: { [key]: 'collection' } } : { [key]: 'collection' };
      const listing = { title, localizedAspects: [{ name: 'Number of Boxes', value: '1', ...sibling }] };
      const result = assess({ raw: listing });
      expect(result.multiItem).toBe(true);
      expect(result.witnesses).toContainEqual(expect.objectContaining({ raw: 'collection', role: 'form', path: `raw.localizedAspects[0].${wrapped ? 'rawMetadata.' : ''}${key}` }));
      expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
    }
  });
  it.each(['isLot', 'isSet', 'bundle', 'isBundle', 'isMultiItem'])('retains opposing direct and wrapped %s flag siblings', key => {
    for (const wrapped of [false, true]) {
      const sibling = wrapped ? { rawMetadata: { [key]: true } } : { [key]: true };
      const listing = { title, localizedAspects: [{ name: key, value: false, ...sibling }] };
      const result = assess({ raw: listing });
      expect(result.conflicted).toBe(true);
      expect(result.witnesses).toContainEqual(expect.objectContaining({ raw: true, role: 'restriction', path: `raw.localizedAspects[0].${wrapped ? 'rawMetadata.' : ''}${key}` }));
      expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
    }
  });
  it.each(['name', 'key', 'label', 'propertyName'])('keeps every value channel and a quantity sibling for a %s carrier', label => {
    const listing = { title, localizedAspects: [{ [label]: 'Number of Boxes', value: '1', values: ['2'], propertyValue: '3', quantity: 4 }] };
    const result = assess({ raw: listing });
    expect(result).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null });
    expect(result.witnesses.filter(witness => witness.role === 'transaction_quantity').map(({ quantity, path }) => ({ quantity, path }))).toEqual([
      { quantity: 1, path: 'raw.localizedAspects[0].value' },
      { quantity: 2, path: 'raw.localizedAspects[0].values[0]' },
      { quantity: 3, path: 'raw.localizedAspects[0].propertyValue' },
      { quantity: 4, path: 'raw.localizedAspects[0].quantity' },
    ]);
  });
  it.each(['lot', 'collection', 'booster box', 'Complete Base Set'])('does not reinterpret carrier label %s as an offered title', name => {
    const listing = { title: auditedSingleTitles[0], localizedAspects: [{ name, value: 'Base Set', quantity: 1 }] };
    const result = assess({ raw: listing });
    expect(result).toMatchObject({ form: 'single_card', multiItem: false, conflicted: false, restrictedProduct: false, transactionQuantity: 1 });
    expect(result.witnesses.some(witness => witness.path.endsWith('.name'))).toBe(false);
    expect(isExplicitMultiItemListing(listing, CARD)).toBe(false);
  });
  it('retains real title and contents siblings instead of suppressing the entire carrier', () => {
    const listing = { title, localizedAspects: [{ name: 'Number of Boxes', value: 1, itemTitle: 'Pokemon lot of 2 boxes', numberOfPacks: 36 }] };
    const result = assess({ raw: listing });
    expect(result).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null });
    expect(result.witnesses).toContainEqual(expect.objectContaining({ quantity: 2, role: 'transaction_quantity', path: 'raw.localizedAspects[0].itemTitle' }));
    expect(result.contents).toContainEqual(expect.objectContaining({ quantity: 36, path: 'raw.localizedAspects[0].numberOfPacks' }));
  });
  it('does not read quantity or named-value entries beyond the object-entry bound', () => {
    const carrier = { name: 'Number of Boxes', value: 1, ...Object.fromEntries(Array.from({ length: 510 }, (_, index) => [`ignored${index}`, null])), quantity: 2, values: [3] };
    const result = assess({ title, raw: { localizedAspects: [carrier] } });
    expect(result).toMatchObject({ truncated: true, restrictedProduct: true, transactionQuantity: null });
    expect(result.witnesses.filter(witness => witness.role === 'transaction_quantity').map(witness => witness.quantity)).toEqual([1]);
  });
  it('fails closed at the existing depth bound on wrapped carrier siblings', () => {
    let sibling: Record<string, unknown> = { quantity: 2 };
    for (let depth = 0; depth < 8; depth++) sibling = { rawMetadata: sibling };
    const result = assess({ title, raw: { localizedAspects: [{ name: 'Number of Boxes', value: 1, ...sibling }] } });
    expect(result).toMatchObject({ truncated: true, restrictedProduct: true, transactionQuantity: null });
    expect(result.witnesses.some(witness => witness.quantity === 2)).toBe(false);
  });
  it('keeps cycle protection while visiting independent carrier siblings', () => {
    const carrier: Record<string, unknown> = { name: 'Number of Boxes', value: 1, quantity: 2 };
    carrier.rawMetadata = carrier;
    const result = assess({ title, raw: { localizedAspects: [carrier] } });
    expect(result).toMatchObject({ multiItem: true, conflicted: true, transactionQuantity: null, truncated: false });
    expect(result.witnesses.filter(witness => witness.role === 'transaction_quantity').map(witness => witness.quantity)).toEqual([1, 2]);
  });
});

describe('quantity grammar, provenance and category isolation', () => {
  it.each([
    ['Pokémon 2 booster boxes 36 enclosed packs', 2],
    ['Pokémon two booster boxes', 2],
    ['Pokémon lot of 3 cards', 3],
    ['Pokémon 36 loose packs', 36],
    ['Pokémon quantity: 4 cards', 4],
    ['Pokémon 1,024 cards', 1024],
    ['Pokémon booster box x 2', 2],
    ['Pokémon booster box × 2', 2],
  ])('extracts actual positive transaction count from %s', (title, quantity) => {
    expect(extractMarketplaceLotQuantity(title, BOX)).toBe(quantity);
  });
  it.each([
    '1999 Pokémon card', '2008 Pokemon card', 'Pokémon PSA 9 card', 'Pokémon PSA10 card',
    'Pokémon PSA MINT 9 card', 'Pokémon #4 cards', 'Pokémon Charizard 4/102 cards',
    'Pokémon -2 cards', 'Pokémon 1.5 cards', 'Pokémon 1/2 cards', 'Pokémon 1,02 cards',
    'Pokémon 2-3 cards', 'Pokémon Lot #88436 Charizard #4',
  ])('does not invent a transaction count from identifier, grade, year or malformed number: %s', title => {
    expect(extractMarketplaceLotQuantity(title, CARD)).toBeNull();
  });
  it('keeps description collection provenance distinct from an offered collection', () => {
    expect(isExplicitMultiItemListing({ title: auditedSingleTitles[0], description: 'Offered is a Charizard from the 1999 Base Set release, a centerpiece of any Pokémon collection.' }, CARD)).toBe(false);
  });
  it.each([
    'Shipped in a box.', 'Box not included.', 'Pulled from a booster box.',
    'This card was pulled from an opened booster box.',
    'Charizard is pictured within a shadowless art box, a centerpiece of any Pokémon collection.',
    'Population report information is accurate at the time a lot is posted for auction.',
    'This card is from the Sword & Shield - Brilliant Stars set, professionally graded PSA 10 GEM MINT.',
    'Price intentionally set above market.',
    'Shipping rates and international fees are set by eBay and cannot be adjusted.',
    'This card makes a valuable addition to any Pokemon card collection.',
    'This card belongs in any high-end collection.',
    'ANY ITEM OVER $250 CAN NOT BE COMBINED AS THEY ALL MUST GO INTO SEPARATE BOX TO AUTHENTICATION GUARANTEE PROGRAM.',
    'Shipping example: if you buy 3 cards: $5.50 shipping.',
    'Pokemon game cards are set to rise further in value.',
    'Part of one of the finest runs of Pokemon cards we have brokered. Pokemon game cards are set to rise further in value. The card photographed will be the exact card that you receive.',
    'This collectible card belongs to the Pokémon TCG set.',
  ])('does not turn ordinary single-card description provenance into offered boxes/lots: %s', description => {
    expect(isExplicitMultiItemListing({ title: auditedSingleTitles[0], description }, CARD)).toBe(false);
    expect(assess({ title: auditedSingleTitles[0], description })).toMatchObject({ form: 'single_card', multiItem: false, transactionQuantity: null });
  });
  it.each(['This lot includes 2 cards.', 'Offered is a collection of 2 cards.', 'This listing includes a booster box plus 2 packs.', 'Offered is a complete Base Set of 102 cards.'])('retains genuine description-owned product offers: %s', description => {
    expect(isExplicitMultiItemListing({ title: auditedSingleTitles[0], description }, CARD)).toBe(true);
  });
  it('allows a single card extracted from a box only for a single-card target', () => {
    const listing = { title: 'Pokémon Base Set Charizard #4 single card from booster box' };
    expect(isExplicitMultiItemListing(listing, CARD)).toBe(false);
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
    expect(assess({ raw: listing })).toMatchObject({ form: 'single_card', referenceOnly: true, transactionQuantity: null });
  });
  it('distinguishes one complete-set product from multiple transaction products', () => {
    const listing = { title: '1999 Pokémon Complete Base Set 102 cards', itemType: 'set', numberOfCards: 102 };
    expect(assess({ raw: listing })).toMatchObject({ form: 'card_set', multiItem: false, completeness: 'complete', transactionQuantity: null });
    expect(extractMarketplaceLotQuantity(listing.title, CARD)).toBeNull();
    expect(isExplicitMultiItemListing(listing, CARD)).toBe(true);
    expect(isExplicitMultiItemListing(listing, BOX)).toBe(true);
    expect(isExplicitMultiItemListing(listing, 'category=pokemon;itemType=set')).toBe(false);
    expect(isExplicitMultiItemListing({ ...listing, quantity: 2 }, 'category=pokemon;itemType=set')).toBe(true);
    expect(isExplicitMultiItemListing({ title: 'Pokémon partial Base Set 80 cards' }, 'category=pokemon;itemType=set')).toBe(true);
  });
  it('keeps separately offered card identifiers restrictive, without treating one denominator as a list', () => {
    expect(isExplicitMultiItemListing({ title: 'Pokémon Base Set Charizard #4 and #5' }, CARD)).toBe(true);
    expect(isExplicitMultiItemListing({ title: 'Pokémon Base Set Charizard #4/102' }, CARD)).toBe(false);
  });
  it.each(['sports_cards', 'comics', 'video_games', 'disney_pins'])('does not apply Pokémon assessment to %s', category => {
    expect(assessPokemonOfferedProduct({ category, title: auditedBoxTitles[2] })).toMatchObject({ form: 'unknown', transactionQuantity: null, multiItem: false, witnesses: [] });
  });
  it('preserves existing Sports Cards and unrelated category branches', () => {
    const sports = 'category=sports_cards;itemType=unopened_product';
    expect(extractMarketplaceLotQuantity('1990 Fleer Wax Box 36 sealed packs 500 cards', sports)).toBeNull();
    expect(isExplicitMultiItemListing({ title: '1990 Fleer Wax Box 36 sealed packs 500 cards' }, sports)).toBe(false);
    expect(isExplicitMultiItemListing({ title: '1990 Fleer Wax Box', quantity: 2 }, sports)).toBe(true);
    expect(isExplicitMultiItemListing({ title: 'Novel League Complete Set 211 Cards #17' }, CARD)).toBe(true);
    expect(isExplicitMultiItemListing({ title: 'Nintendo NES Power Glove Accessory Set' }, 'category=video_games;itemType=accessory')).toBe(false);
    expect(isExplicitMultiItemListing({ title: 'Base Set' }, 'category=comics;itemType=single')).toBe(true);
  });
  it('fails closed on bounded-out original observations without inferring quantity', () => {
    const result = assess({ title: auditedBoxTitles[2], raw: { localizedAspects: Array.from({ length: 257 }, () => ({ name: 'Number of Boxes', value: '1' })) } });
    expect(result).toMatchObject({ truncated: true, restrictedProduct: true, transactionQuantity: null });
  });
});
