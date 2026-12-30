import { describe, expect, it } from 'vitest';
import type { ComicConnectSale } from './comicConnectMarketData';
import { prepareComicConnectDescriptionEvidence } from './comicConnectDescriptionEvidence';

const SIGNED = 'Publication year 1987. Issue 221. Signed by Stan Lee. Autographed single comic.';
const LOT = 'Lot of 2 comics; two copies';
function sale(description: string | null, extra: Partial<ComicConnectSale> = {}): ComicConnectSale {
  return { sourceId: 'comicconnect', provider: 'ComicConnect Sold Archive', title: 'UNCANNY X-MEN #221',
    grade: 'Marvel CGC NM/M: 9.8', lotId: '800221', url: 'https://www.comicconnect.com/item/800221',
    imageUrl: 'https://www.comicconnect.com/photos/800221.jpg', description, rawMetadata: { description },
    itemDetails: { year: '1987', issueNumber: '221' }, saleStatus: 'completed', completed: true,
    price: 106.7, currency: 'USD', date: 'September 15, 2026', timeWindow: 'current_12_months',
    publicationYears: ['1987'], targetPublicationYear: '1987', priceBasis: 'sold', buyerPremiumIncluded: null,
    identityMatched: true, matchedTokens: ['uncanny', 'x-men', '221'], valuationEligible: true, ...extra };
}
function noInventedPositive(description: string) {
  const result = prepareComicConnectDescriptionEvidence(sale(description));
  expect(result.itemDetails.autograph).not.toBe('Yes');
  expect(result.itemDetails.signed).not.toBe('Yes');
  expect(result.lotQuantity).toBeUndefined();
  expect(result.itemDetails.quantity).toBeUndefined();
  return result;
}

describe('ComicConnect candidate-owned description evidence', () => {
  it('projects the exact signed single-comic report into BOTH native Boolean guards with provenance', () => {
    const result = prepareComicConnectDescriptionEvidence(sale(SIGNED));
    expect(result.itemDetails).toMatchObject({ year: '1987', issueNumber: '221', autograph: 'Yes', signed: 'Yes' });
    expect(result.descriptionMetadataFields).toEqual(expect.arrayContaining(['autograph', 'signed']));
    expect(result.itemDetails.quantity).toBeUndefined(); expect(result.lotQuantity).toBeUndefined();
    expect(result.evidenceDisposition).toBeUndefined(); expect(result.valuationEligible).toBeUndefined();
  });
  it('projects the exact real two-comic lot into quantity and numeric transaction quantity', () => {
    const result = prepareComicConnectDescriptionEvidence(sale(LOT));
    expect(result.itemDetails.quantity).toBe('2'); expect(result.lotQuantity).toBe(2);
    expect(result.descriptionMetadataFields).toContain('quantity');
    expect(result.evidenceDisposition).toBeUndefined();
  });
  it('copies details and never returns rewritten raw, identity, image or economic fields', () => {
    const row = sale(SIGNED); const before = structuredClone(row);
    const result = prepareComicConnectDescriptionEvidence(row);
    expect(row).toEqual(before); expect(result.itemDetails).not.toBe(row.itemDetails);
    expect(Object.keys(result).every(key => ['itemDetails', 'descriptionMetadataFields', 'lotQuantity',
      'evidenceReasons', 'evidenceDisposition', 'valuationEligible'].includes(key))).toBe(true);
    const spread = { ...row, ...result };
    for (const key of ['title', 'description', 'rawMetadata', 'price', 'currency', 'date', 'lotId', 'url', 'imageUrl',
      'sourceId', 'provider', 'grade', 'publicationYears', 'targetPublicationYear'] as const) expect(spread[key]).toBe(row[key]);
  });
  it('prefers original raw HTML to flattened presentation description', () => {
    const result = prepareComicConnectDescriptionEvidence(sale('Signed by Stan Lee. Lot of 2 comics.',
      { rawMetadata: { description: '<p>White pages.</p><h2>About Us</h2><p>Signed by Stan Lee. Lot of 2 comics.</p>' } }));
    expect(result.itemDetails.autograph).toBeUndefined(); expect(result.itemDetails.quantity).toBeUndefined();
  });
  it('uses fallback description only when the original string is absent', () => {
    expect(prepareComicConnectDescriptionEvidence(sale(SIGNED, { rawMetadata: {} })).itemDetails.signed).toBe('Yes');
    expect(prepareComicConnectDescriptionEvidence(sale(LOT, { rawMetadata: { description: null } })).lotQuantity).toBe(2);
    expect(prepareComicConnectDescriptionEvidence(sale(SIGNED, { rawMetadata: { description: '' } })).itemDetails.signed).toBeUndefined();
  });
  it('preserves existing provenance and does not relabel structured originals', () => {
    const row = { ...sale(SIGNED, { itemDetails: { autograph: 'Yes', signed: 'Yes' } }), descriptionMetadataFields: ['year'] };
    const result = prepareComicConnectDescriptionEvidence(row);
    expect(result.descriptionMetadataFields).toEqual(['year']); expect(result.itemDetails).toEqual(row.itemDetails);
  });
  it.each([
    '<h2>About Us</h2><p>Signed by Stan Lee. Lot of 2 comics.</p>',
    'White pages.\nAbout Us\nSigned by Stan Lee. Lot of 2 comics.',
    '<div>White pages</div><p><b>ABOUT&nbsp; US:</b></p>Signed by Stan Lee. Lot of 2 comics.',
  ])('ignores seller-only HTML/plain-text claims: %s', description => { noInventedPositive(description); });
  it('retains real prefix claims before seller-only opposing facts', () => {
    const result = prepareComicConnectDescriptionEvidence(sale(`<p>${SIGNED} ${LOT}.</p><h2>About Us</h2><p>Unsigned. No autograph. Lot of 20 comics.</p>`));
    expect(result.itemDetails.signed).toBe('Yes'); expect(result.lotQuantity).toBe(2); expect(result.evidenceDisposition).toBeUndefined();
  });
  it('does not discard incidental About Us prose', () => {
    const result = prepareComicConnectDescriptionEvidence(sale('Read more about us on our website. Signed by Stan Lee. Lot of 2 comics.'));
    expect(result.itemDetails.signed).toBe('Yes'); expect(result.lotQuantity).toBe(2);
  });
  it.each(['Unsigned single comic.', 'No autograph on this comic.', 'This comic is not signed.', 'Comic without a signature.'])
    ('projects explicit offered-comic negative states without defaulting absence: %s', description => {
      const result = prepareComicConnectDescriptionEvidence(sale(description));
      expect(result.itemDetails.autograph).toBe('No'); expect(result.itemDetails.signed).toBe('No');
      expect(result.descriptionMetadataFields).toEqual(expect.arrayContaining(['autograph', 'signed']));
      expect(result.evidenceDisposition).toBeUndefined();
    });
  it.each([
    'Maybe signed by Stan Lee.', 'Possibly autographed single comic.', 'Signed by Stan Lee?',
    'Printed signature only on this comic.', 'Facsimile autograph on this comic.',
    'Reference photo of a signed comic; actual comic is unverified.',
    'Shipping signature required.', 'Signed delivery receipt required for shipping.',
    'A signed poster is shown for reference only.', 'We sell signed comics and autographs.',
  ])('never invents signed or quantity positives from uncertainty, reference or service prose: %s', description => {
    noInventedPositive(description);
  });
  it('never defaults missing autograph or quantity to No or one', () => {
    const result = prepareComicConnectDescriptionEvidence(sale('White pages. Issue 221 Comic Book.'));
    expect(result.itemDetails).toEqual({ year: '1987', issueNumber: '221' });
    expect(result.descriptionMetadataFields).toEqual([]); expect(result.evidenceDisposition).toBeUndefined();
  });
  it.each(['Unsigned.', 'No autograph.', 'Not an autographed single comic.'])('retains a narrow explicit negative item clause: %s', description => {
    const result = prepareComicConnectDescriptionEvidence(sale(description));
    expect(result.itemDetails.autograph).toBe('No'); expect(result.itemDetails.signed).toBe('No');
  });
  it('accepts a standalone affirmative offered Quantity label without inventing an issue count', () => {
    const result = prepareComicConnectDescriptionEvidence(sale('Issue 221 Comic Book. Quantity: 2.'));
    expect(result.itemDetails.quantity).toBe('2'); expect(result.lotQuantity).toBe(2);
  });
  it.each(['Includes 3 comics.', 'Three copies of this comic are offered.', 'Quantity: 4 comics.', 'Bundle of 5 comic books.'])
    ('projects an affirmative offered count: %s', description => {
      const expected = description.startsWith('Includes') || description.startsWith('Three') ? 3 : description.startsWith('Quantity') ? 4 : 5;
      const result = prepareComicConnectDescriptionEvidence(sale(description));
      expect(result.itemDetails.quantity).toBe(String(expected)); expect(result.lotQuantity).toBe(expected);
      expect(result.descriptionMetadataFields).toContain('quantity');
    });
  it.each([
    'Not a lot of 2 comics.', 'Reference listing: lot of 2 comics.', 'Price compared with 2 comics sold elsewhere.',
    'Shipping for 2 comics costs $10.', 'Issue 221 Comic Book.',
  ])('does not turn negation, reference, prices, shipping or an issue into count: %s', description => {
    noInventedPositive(description);
  });
  it('retains opposing original Boolean aliases and independently restricts contradictory description evidence', () => {
    const row = sale(SIGNED, { itemDetails: { autograph: 'No', isSigned: 'No', year: '1987' }, rawMetadata: { description: SIGNED, isAutographed: false } });
    const before = structuredClone(row); const result = prepareComicConnectDescriptionEvidence(row);
    expect(result.itemDetails).toEqual(row.itemDetails); expect(row).toEqual(before);
    expect(result.descriptionMetadataFields).not.toContain('autograph'); expect(result.descriptionMetadataFields).not.toContain('signed');
    expect(result).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
    expect(result.evidenceReasons?.join(' ')).toMatch(/contradict|conflict|oppos/i);
    expect(result).not.toHaveProperty('visualFinalDecision'); expect(result).not.toHaveProperty('hardException');
  });
  it('holds independent opposing originals even without description claims', () => {
    const result = prepareComicConnectDescriptionEvidence(sale('White pages.', { itemDetails: { signed: 'Yes' }, rawMetadata: { autograph: 'No' } }));
    expect(result.itemDetails).toEqual({ signed: 'Yes' });
    expect(result).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
  });
  it('preserves opposing original count aliases rather than replacing them with description quantity', () => {
    const row = sale(LOT, { itemDetails: { quantity: '1', itemCount: '1' }, rawMetadata: { description: LOT, numberOfItems: 1 } });
    const before = structuredClone(row); const result = prepareComicConnectDescriptionEvidence(row);
    expect(result.itemDetails).toEqual(row.itemDetails); expect(result.lotQuantity).toBeUndefined(); expect(row).toEqual(before);
    expect(result).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
  });
  it('does not overwrite meaningful undecidable originals with affirmative text', () => {
    const result = prepareComicConnectDescriptionEvidence(sale(SIGNED, { itemDetails: { autograph: 'Maybe', signed: 'Unverified' } }));
    expect(result.itemDetails).toEqual({ autograph: 'Maybe', signed: 'Unverified' });
    expect(result.descriptionMetadataFields).toEqual([]);
    expect(result).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
  });
  it('holds independently contradictory description counts without choosing the first', () => {
    const result = prepareComicConnectDescriptionEvidence(sale('Lot of 2 comics. Quantity: 3 comics.'));
    expect(result.lotQuantity).toBeUndefined(); expect(result.itemDetails.quantity).toBeUndefined();
    expect(result).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
  });
  it('does not invent prefix evidence from oversized item prose that may hide later opposition', () => {
    const result = prepareComicConnectDescriptionEvidence(sale(`${SIGNED} ${'x'.repeat(8300)}. Unsigned single comic.`));
    expect(result.itemDetails.signed).toBeUndefined(); expect(result.descriptionMetadataFields).toEqual([]);
    expect(result).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
    expect(result.evidenceReasons?.join(' ')).toMatch(/bound|truncat|incomplete/i);
  });
  it('accepts a short item prefix even when the discarded seller section is oversized', () => {
    const result = prepareComicConnectDescriptionEvidence(sale(`${SIGNED}\nAbout Us\n${'x'.repeat(9000)}`));
    expect(result.itemDetails.signed).toBe('Yes'); expect(result.evidenceDisposition).toBeUndefined();
  });
});
