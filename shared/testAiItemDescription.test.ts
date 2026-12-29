import { describe, expect, it } from 'vitest';
import { itemDescriptionForParsing, itemDescriptionEvidenceView, isItemDescriptionField } from './testAiItemDescription';
import { normalizeMarketplaceCandidate } from './testAiMarketplaceCandidate';
import { buildVisualTargetMetadata, sportsCardAdmissionInstruction } from '../server/testAiVisualSourceFilter';

const prefix = '<p>One factory sealed booster box.</p>';
const suffix = '<p>About Us:</p><p>SELLER_ONLY. This listing includes 2 booster boxes. Damaged, broken, not working, missing parts, empty box. Manufacturer: Fleer.</p>';
const description = prefix + suffix;

describe('shared item-description comparison view, never an original rewrite', () => {
  it.each(['<p>About Us:</p>', '<h2><strong>ABOUT US</strong></h2>', '<div>About&nbsp;Us:</div>', '\nAbout Us:\n', '\n about\tus \n', '<p><span>About Us</span>:</p>'])('retains the exact item prefix at %s', heading => {
    const body = prefix + heading + 'SELLER_ONLY';
    const expected = prefix + (heading.startsWith('\n') ? '\n' : '');
    expect(itemDescriptionForParsing(body)).toBe(expected);
    expect(body.slice(0, itemDescriptionForParsing(body).length)).toBe(expected);
  });
  it.each(['<p>Learn more about us: damaged box.</p>', '\nAsk about us before buying.', '<h2>Shipping</h2>Damaged box.'])('preserves non-headings: %s', text => {
    expect(itemDescriptionForParsing(prefix + text)).toBe(prefix + text);
  });
  it('ignores every later section without resuming item parsing', () => {
    expect(itemDescriptionForParsing(description + '<h2>Product Description</h2>2 boxes')).toBe(prefix);
  });
  it('does not make a long irrelevant seller suffix consume item evidence limits', () => {
    expect(itemDescriptionForParsing(description + 'x'.repeat(220000))).toBe(prefix);
  });
  it.each(['description','shortDescription','item_description','listingDescription','fullDescription','descriptionText','itemDetailsDescription','description_html'])('cuts supported %s aliases only in the view', field => {
    expect(isItemDescriptionField(field)).toBe(true);
    const original = Object.freeze({ title: 'About Us: 2 boxes', quantity: 2, [field]: description });
    const view = itemDescriptionEvidenceView(original);
    expect(view[field]).toBe(prefix);
    expect(view.title).toBe(original.title);
    expect(view.quantity).toBe(2);
    expect(original[field]).toBe(description);
  });
  it('retains unchanged JSON bytes and independent structured facts', () => {
    const unchanged = { itemDetails: '{ "quantity": 2, "description": "One box." }' };
    expect(itemDescriptionEvidenceView(unchanged)).toBe(unchanged);
    const original = { rawMetadata: { itemDetails: JSON.stringify({ description, quantity: 2, edition: 'Unlimited' }) } };
    const before = JSON.stringify(original);
    expect(JSON.parse(itemDescriptionEvidenceView(original).rawMetadata.itemDetails)).toEqual({ description: prefix, quantity: 2, edition: 'Unlimited' });
    expect(JSON.stringify(original)).toBe(before);
  });
  it('cuts root JSON metadata without changing its transport type or original bytes', () => {
    const original = JSON.stringify({ description, quantity: 2 });
    expect(JSON.parse(itemDescriptionEvidenceView(original))).toEqual({ description: prefix, quantity: 2 });
    expect(JSON.parse(original).description).toBe(description);
  });
  it('cuts every named description value while preserving unrelated original siblings', () => {
    const original = { localizedAspects: [{ name: 'Description', value: description, values: [description], propertyValue: description, quantity: 2 }] };
    const before = JSON.stringify(original);
    expect(itemDescriptionEvidenceView(original).localizedAspects[0]).toEqual({ name: 'Description', value: prefix, values: [prefix], propertyValue: prefix, quantity: 2 });
    expect(JSON.stringify(original)).toBe(before);
  });
  it('preserves raw provider descriptions while preventing seller condition flags', () => {
    const candidate = normalizeMarketplaceCandidate({ title: '1999 Pokemon Base Set Booster Box Factory Sealed', description, price: 100, currency: 'USD' });
    expect(candidate.rawMetadata).toMatchObject({ description });
    expect(candidate.conditionEvidence).toMatchObject({ damaged: false, incomplete: false, nonFunctional: false, replacementOnly: false, packagingOnly: false });
  });
  it('retains true item-prefix condition evidence', () => {
    const candidate = normalizeMarketplaceCandidate({ title: 'Booster Box', description: 'Damaged empty box.\nAbout Us:\nSeller text.', price: 100, currency: 'USD' });
    expect(candidate.conditionEvidence).toMatchObject({ damaged: true, packagingOnly: true });
  });
  it('uses only item descriptions in initial and rebuilt target metadata', () => {
    const details = { description, rawMetadata: { shortDescription: description, quantity: 2 } };
    const original = JSON.stringify(details);
    const metadata = buildVisualTargetMetadata({ title: 'Box', category: 'pokemon', itemType: 'unopened_product', itemDetails: details });
    expect(metadata).not.toContain('SELLER_ONLY');
    expect(metadata).toContain('"quantity":2');
    expect(JSON.stringify(details)).toBe(original);
  });
  it('does not reintroduce seller text in sports initial/rebuilt admission diagnostics', () => {
    const listing = { title: '1989 Topps Baseball Card #1', description: 'The offered card is unsigned.\nAbout Us:\nSELLER_ONLY. The card is hand signed.', rawMetadata: { description } };
    const original = JSON.stringify(listing);
    const instruction = sportsCardAdmissionInstruction('category=sports_cards;itemType=single_card', listing);
    expect(instruction).not.toContain('SELLER_ONLY');
    expect(instruction).not.toContain('About Us');
    expect(JSON.stringify(listing)).toBe(original);
  });
});
