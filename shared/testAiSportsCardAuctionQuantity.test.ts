import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assessSportsCardOfferedProduct, type SportsCardOfferedProductInput } from './testAiSportsCardOfferedProduct';
import { extractMarketplaceLotQuantity, isExplicitMultiItemListing } from './testAiMarketplaceCandidate';

// Repository-only fixtures and pure shared dependencies: no private historical
// manifests, provider/model calls, database access or browser are needed.
const title = '1980 Topps #482 Rickey Henderson Rookie Card - PSA NM 7';
const signedTitle = '1980 Topps #482 Rickey Henderson Signed Rookie Card - PSA/DNA 10 Auto';
const auctionDescription = 'Presented is one of more than 4,000 items in our 2022 Jackie Robinson 75th Anniversary Auction, closing between April 30 and May 2, 2022.';
const assess = (input: SportsCardOfferedProductInput) => assessSportsCardOfferedProduct({ category: 'sports_cards', ...input });
const denyFetch = vi.fn(() => { throw new Error('Auction-quantity unit tests forbid external network access'); });
beforeAll(() => vi.stubGlobal('fetch', denyFetch));
afterAll(() => { expect(denyFetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

function freeze(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  Object.values(value).forEach(freeze);
}

function expectOriginalSpans(input: SportsCardOfferedProductInput): void {
  const result = assess(input);
  for (const witness of result.witnesses) {
    if (witness.start == null || witness.end == null) continue;
    const source = witness.path === 'title' ? input.title : witness.path === 'description' ? input.description : undefined;
    if (typeof source === 'string') expect(source.slice(witness.start, witness.end)).toBe(witness.raw);
  }
  for (const witness of result.witnesses.filter(row => row.role === 'transaction_quantity')) {
    expect(Number.isSafeInteger(witness.quantity)).toBe(true);
    expect(witness.quantity).toBeGreaterThan(0);
    expect(witness.quantity).toBeLessThanOrEqual(1000000);
  }
}

describe('Goldin auction-wide inventory is provenance, not offered quantity', () => {
  it.each([title, signedTitle])('preserves the exact original single-card offer: %s', candidateTitle => {
    const input = { title: candidateTitle, description: auctionDescription };
    const original = structuredClone(input);
    freeze(input);
    const result = assess(input);
    expect(result).toMatchObject({ form: 'single_card', status: 'established', transactionQuantity: null, multiItem: false, conflicted: false });
    expect(result.witnesses.filter(row => row.role === 'transaction_quantity')).toEqual([]);
    const start = auctionDescription.indexOf('4,000 items');
    expect(result.witnesses).toContainEqual(expect.objectContaining({ channel: 'description', path: 'description',
      raw: '4,000 items', role: 'provenance', quantity: 4000, unit: 'items', start, end: start + '4,000 items'.length }));
    expect(result.quantityTitle).toBe(candidateTitle.replace('#482', '    '));
    expect(input).toEqual(original);
    for (const authority of ['visualDecision', 'visualReviewFinalDecision', 'identityApproval', 'valuationEligible', 'score', 'price']) {
      expect(result).not.toHaveProperty(authority);
    }
    expectOriginalSpans(input);
  });

  it.each([
    'This card is one of 4,000 items in our auction.',
    'This card is one of the more than 4,000 items featured in our Anniversary Auction.',
    'Our 2022 Anniversary Auction features 4,000 items.',
    'The auction event contains more than 4,000 cards.',
    'Auction-wide inventory: 4,000 items.',
    'This card comes from our auction of 4,000 items.',
  ])('binds an inventory count to its own auction subject: %s', description => {
    const result = assess({ title, description });
    expect(result).toMatchObject({ form: 'single_card', transactionQuantity: null, multiItem: false, conflicted: false });
    expect(result.witnesses.some(row => row.role === 'provenance' && row.quantity === 4000)).toBe(true);
    expectOriginalSpans({ title, description });
  });

  it.each([
    `${auctionDescription} This lot includes 2 items.`,
    `${auctionDescription.slice(0, -1)}, and this lot includes 2 items.`,
    `${auctionDescription.slice(0, -1)} and 2 items in this lot are offered together.`,
    `This lot includes 2 items; ${auctionDescription}`,
    `This lot includes 2 items, and this card is one of more than 4,000 items in our Anniversary Auction.`,
    'Our auction event features 4,000 items, and this lot includes 2 items.',
    'The auction event contains more than 4,000 cards and this lot offers 2 cards.',
    'This lot includes 2 items from our auction of 4,000 items.',
    `${auctionDescription}\n\nThis lot includes 2 items.`,
  ])('does not suppress a real count in the same sentence or paragraph: %s', description => {
    const result = assess({ title, description });
    expect(result).toMatchObject({ transactionQuantity: 2, multiItem: true });
    expect(result.witnesses.some(row => row.role === 'transaction_quantity' && row.quantity === 2)).toBe(true);
    expect(result.witnesses.some(row => row.role === 'provenance' && row.quantity === 4000)).toBe(true);
    expectOriginalSpans({ title, description });
  });

  it.each([
    'This lot contains 2 items in our 2022 Anniversary Auction.',
    'Offered are 2 items from our auction.',
    'This lot includes 2 items, one from our auction.',
    'This lot offers 2 items; our auction features thousands of lots.',
    'This lot in our auction includes 2 items.',
    'Our auction offers 2 items in this lot.',
    'This lot in our auction contains 2 items, one of more than 4,000 items in our Anniversary Auction.',
  ])('auction wording alone cannot excuse offered units: %s', description => {
    expect(assess({ title, description })).toMatchObject({ transactionQuantity: 2, multiItem: true });
  });

  it('does not mistake membership in this offered lot for auction-wide membership', () => {
    const description = 'Presented is one of 4,000 items in this lot at our Anniversary Auction.';
    expect(assess({ title, description })).toMatchObject({ transactionQuantity: 4000, multiItem: true });
  });

  it.each([
    ['This eBay auction includes 2 cards.', 2],
    ['This auction includes 2 cards.', 2],
    ['Our eBay auction offers 2 cards.', 2],
    ['Our auction features 2 cards.', 2],
    ['The auction contains 2 cards.', 2],
    ['This 2022 eBay auction includes 2 cards.', 2],
    ['This eBay auction includes 4,000 cards.', 4000],
  ] as const)('preserves a marketplace auction listing count without an event anchor: %s', (description, quantity) => {
    const input = { title, description };
    const result = assess(input);
    expect(result).toMatchObject({ transactionQuantity: quantity, multiItem: true });
    expect(result.witnesses).toContainEqual(expect.objectContaining({ role: 'transaction_quantity', quantity }));
    expect(isExplicitMultiItemListing(input, 'category=sports_cards;itemType=single_card')).toBe(true);
    expectOriginalSpans(input);
  });

  it.each([
    'Our auction event includes 2 items.',
    'Our 2022 Anniversary Auction offers 2 items.',
    'Auction-wide inventory: 2 items.',
    'This card is one of 2 items in our auction.',
  ])('requires event/membership ownership rather than a large-count threshold: %s', description => {
    const result = assess({ title, description });
    expect(result).toMatchObject({ transactionQuantity: null, multiItem: false });
    expect(result.witnesses).toContainEqual(expect.objectContaining({ role: 'provenance', quantity: 2 }));
  });

  it('keeps inventory and real counted title aliases independent', () => {
    const input = { title, description: auctionDescription,
      raw: { listingTitle: 'Rickey Henderson 2 cards', description: auctionDescription } };
    const original = structuredClone(input);
    freeze(input);
    const result = assess(input);
    expect(result).toMatchObject({ transactionQuantity: 2, multiItem: true });
    expect(result.witnesses).toContainEqual(expect.objectContaining({ path: 'raw.listingTitle', role: 'transaction_quantity', quantity: 2 }));
    expect(input).toEqual(original);
  });
});

describe('full positive prose quantity tokens', () => {
  it.each([
    ['4,000 cards', 4000], ['4,000-card lot', 4000], ['Lot of 4,000 cards', 4000],
    ['Quantity: 4,000', 4000], ['Qty. 4,000 cards', 4000], ['4,000x cards', 4000],
    ['123456 items', 123456], ['123,456 items', 123456], ['1,000,000 items', 1000000],
    ['(4,000) items', 4000], ['two items', 2], ['2 items', 2], ['Wax Box x2', 2],
    ['Note,2 items', 2], ['Qty2', 2], ['Quantity: 4,000.', 4000],
  ] as const)('retains the genuine complete count %s', (phrase, quantity) => {
    const input = { title: `Rickey Henderson ${phrase}` };
    expect(assess(input)).toMatchObject({ transactionQuantity: quantity, multiItem: true });
    expectOriginalSpans(input);
  });

  it.each([
    '0 items', '000 items', '0,000 items', '-2 items', 'Qty: - 2 items', '\u22122 items',
    '0.1 items', '2.5 items', '.1 items', '1/2 items', '1 / 2 items', '2-3 items',
    '4,00 items', '1,00,000 items', '1,000,000,00 items', '1,000,001 items',
    '1000001 items', 'Qty 0', 'Qty -2', 'Qty 0.1', 'Qty 2/3', 'Qty 2-3',
    'Quantity: 4,00', 'Lot of 0 cards', 'Lot of -2 cards', 'Lot of 0.1 cards',
    'Wax Box (0)', 'Wax Box (000)', 'Wax Box (-2)', 'Wax Box (0.1)',
  ])('cannot manufacture a positive or zero witness from %s', phrase => {
    const input = { title: `Rickey Henderson ${phrase}` };
    const result = assess(input);
    expect(result.transactionQuantity).toBeNull();
    expect(result.witnesses.filter(row => row.role === 'transaction_quantity')).toEqual([]);
    expectOriginalSpans(input);
  });

  it('does not globally discard genuine quantities when malformed prose is also present', () => {
    expect(assess({ title, description: 'Catalog note: 0.1 items. This lot includes 2 items.' }))
      .toMatchObject({ transactionQuantity: 2, multiItem: true });
  });

  it.each(['1 item', '(1) card', 'Qty 1', 'Qty 1.', 'Wax Box (1)', 'Case.1SET'])('retains explicitly offered one: %s', phrase => {
    expect(assess({ title: `Rickey Henderson ${phrase}` }).transactionQuantity).toBe(1);
  });

  it.each([
    '1980 Topps #482 Rickey Henderson Rookie Card - 2 cards',
    `${title} - 2 cards`,
    'Rickey Henderson - 2 items',
    'Rickey Henderson-2 cards',
    'Rickey Henderson- 2 cards',
    'Rickey Henderson – 2 cards',
    '1980 Topps #482 Rickey Henderson Rookie Card - PSA NM-MT 8 - 2 cards',
    '1980 Topps #482 Rickey Henderson Rookie Card - PSA EX-MT 6 - 2 cards',
  ])('preserves a genuine count after a prose separator: %s', candidateTitle => {
    const input = { title: candidateTitle };
    expect(assess(input)).toMatchObject({ transactionQuantity: 2, multiItem: true });
    expect(isExplicitMultiItemListing(input, 'category=sports_cards;itemType=single_card')).toBe(true);
    expect(extractMarketplaceLotQuantity(candidateTitle, 'category=sports_cards;itemType=single_card')).toBe(2);
    expectOriginalSpans(input);
  });

  it.each(['- 2 cards', 'Qty: - 2 cards', 'Quantity = - 2 cards', 'Lot of - 2 cards', '( - 2 cards)',
    'Rickey Henderson 2 - 3 cards', 'Rickey Henderson 2–3 cards', 'Rickey Henderson -2 cards',
    'Rickey Henderson PSA NM-MT 8 - 2-3 cards',
    'Rickey Henderson PSA EX-MT 6 - Qty: - 2 cards'])('rejects clear unary negatives and numeric ranges: %s', candidateTitle => {
    const result = assess({ title: candidateTitle });
    expect(result.transactionQuantity).toBeNull();
    expect(result.witnesses.filter(row => row.role === 'transaction_quantity')).toEqual([]);
  });

  it.each(['2signed cards', '2autographed cards', '2loose cards', '2xloose cards',
    '2cards', '2x cards', '2signed trading cards', '2xautographed cards'])('retains the already-supported full modifier/unit grammar: %s', phrase => {
    const input = { title: `${title} ${phrase}` };
    expect(assess(input)).toMatchObject({ transactionQuantity: 2, multiItem: true });
    expect(isExplicitMultiItemListing(input, 'category=sports_cards;itemType=single_card')).toBe(true);
    expect(extractMarketplaceLotQuantity(input.title, 'category=sports_cards;itemType=single_card')).toBe(2);
    expectOriginalSpans(input);
  });

  it.each(['0.2signed cards', '1/2loose cards', '2-3autographed cards', '4,00signed cards',
    '2unknown cards', 'twofold cards', '2signed cardsX', '2signed cards2'])('does not recover numeric or word fragments through modifiers: %s', phrase => {
    const result = assess({ title: `${title} ${phrase}` });
    expect(result.transactionQuantity).toBeNull();
    expect(result.witnesses.filter(row => row.role === 'transaction_quantity')).toEqual([]);
  });
});

describe('local lot ownership never overrides negative or reference clauses', () => {
  it.each([
    'We are not offering 2 cards in this listing.',
    'Not 2 cards in this listing; only one is included.',
    'No 2 cards in this listing.',
    'Not 2 cards in this lot, just one.',
    'No additional 2 cards in this listing.',
    'Without 2 cards in this listing.',
    'Empty display for 2 cards in this listing.',
    'Pictured are 2 cards in this listing.',
    '2 cards for reference in this listing.',
    '2 cards in this listing are for reference.',
    '2 cards in this lot are not included.',
    'This listing in our auction includes 2 cards for reference.',
    'We are not offering this lot in our auction includes 2 cards.',
  ])('keeps the restriction attached to its count: %s', description => {
    const input = { title, description };
    const result = assess(input);
    expect(result).toMatchObject({ transactionQuantity: null, multiItem: false });
    expect(result.witnesses.filter(row => row.role === 'transaction_quantity')).toEqual([]);
    expect(isExplicitMultiItemListing(input, 'category=sports_cards;itemType=single_card')).toBe(false);
  });

  it.each([
    'This lot in our auction includes 2 cards.',
    'This listing at our Anniversary Auction contains 2 cards.',
    'This bundle from our auction offers 2 cards.',
    'We are offering 2 cards in this listing.',
    '2 cards in this lot are offered together.',
  ])('preserves the narrow affirmative auction-location exception: %s', description => {
    const input = { title, description };
    expect(assess(input)).toMatchObject({ transactionQuantity: 2, multiItem: true });
    expect(isExplicitMultiItemListing(input, 'category=sports_cards;itemType=single_card')).toBe(true);
    expectOriginalSpans(input);
  });
});

describe('original quantities, opposing aliases, contents and unknown safeguards', () => {
  it.each(['quantity', 'lotQuantity', 'itemCount', 'numberOfItems'])('retains explicit original %s despite inventory prose', key => {
    const input = { title, description: auctionDescription, details: { [key]: 2 } };
    expect(assess(input)).toMatchObject({ transactionQuantity: 2, multiItem: true });
  });

  it('retains original quantity one without fabricating an inventory disagreement', () => {
    expect(assess({ title, description: auctionDescription, details: { quantity: 1 } }))
      .toMatchObject({ transactionQuantity: 1, multiItem: false, conflicted: false });
  });

  it('retains opposing original quantities, paths and values', () => {
    const input = { title, description: auctionDescription, details: { quantity: 1, rawMetadata: { quantity: 2 } } };
    const original = structuredClone(input);
    freeze(input);
    const result = assess(input);
    expect(result).toMatchObject({ transactionQuantity: null, multiItem: true, conflicted: true });
    expect(result.conflicts).toContain('Opposing original transaction quantities');
    expect(result.witnesses).toContainEqual(expect.objectContaining({ path: 'details.quantity', raw: 1, quantity: 1 }));
    expect(result.witnesses).toContainEqual(expect.objectContaining({ path: 'details.rawMetadata.quantity', raw: 2, quantity: 2 }));
    expect(input).toEqual(original);
  });

  it.each([
    { isLot: true }, { isLot: [false, true] }, { items: [{}, {}] },
    { saleForm: 'single', rawMetadata: { saleForm: 'bundle' } },
  ])('retains independent original multiple/form evidence: %j', raw => {
    expect(assess({ title, description: auctionDescription, raw }).multiItem).toBe(true);
  });

  it('keeps an opposing No flag restrictive', () => {
    const result = assess({ title, description: `${auctionDescription} This lot includes 2 items.`, raw: { isLot: false } });
    expect(result).toMatchObject({ transactionQuantity: 2, multiItem: true, conflicted: true });
    expect(result.conflicts).toContain('Original islot=No opposes offered product evidence');
  });

  it.each([0, -2, 0.1, '0', '-2', '0.1', '4,000', '2 or 3'])('retains structured malformed quantity semantics: %s', quantity => {
    const result = assess({ title, description: auctionDescription, details: { quantity } });
    expect(result).toMatchObject({ status: 'unknown', transactionQuantity: null, reason: 'Malformed original transaction evidence' });
    expect(result.witnesses.filter(row => row.role === 'transaction_quantity')).toEqual([]);
  });

  it.each([
    ['1980 Topps Complete Set 4,000 cards', 4000, 'cards'],
    ['1980 Topps Wax Box 4,000 cards', 4000, 'cards'],
    ['1980 Topps Wax Box (36) packs', 36, 'pack'],
  ] as const)('retains internal contents rather than transaction counts: %s', (candidateTitle, quantity, unit) => {
    const input = { title: candidateTitle, description: auctionDescription };
    const result = assess(input);
    expect(result).toMatchObject({ transactionQuantity: null, multiItem: false });
    expect(result.contents).toContainEqual(expect.objectContaining({ quantity, unit }));
    expectOriginalSpans(input);
  });

  it('does not hide an additive offer behind set contents or auction inventory', () => {
    const result = assess({ title: '1980 Topps Complete Set 4,000 cards + 2 loose cards', description: auctionDescription });
    expect(result).toMatchObject({ transactionQuantity: 2, multiItem: true });
    expect(result.contents.some(row => row.quantity === 4000)).toBe(true);
  });

  it('keeps provenance recognition bounded and cannot attach an auction from a later offer', () => {
    const description = 'Presented is one of 2 items in this lot, and our auction event features 4,000 items.';
    expect(assess({ title, description })).toMatchObject({ transactionQuantity: 2, multiItem: true });
    const distant = `One of 2 items in our ${'Anniversary '.repeat(25)}Auction.`;
    expect(assess({ title, description: distant })).toMatchObject({ transactionQuantity: 2, multiItem: true });
  });

  it('never defaults missing quantity to one, including inventory-only evidence', () => {
    expect(assess({})).toMatchObject({ form: 'unknown', status: 'unknown', transactionQuantity: null });
    expect(assess({ title })).toMatchObject({ form: 'single_card', transactionQuantity: null });
    expect(assess({ description: 'Our auction event features 4,000 items.' }))
      .toMatchObject({ form: 'unknown', status: 'unknown', transactionQuantity: null, multiItem: false });
  });
});
