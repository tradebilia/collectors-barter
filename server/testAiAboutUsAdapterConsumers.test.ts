import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assessPokemonPriceTrackerIdentity, pokemonPriceTrackerCatalogRowsAgree } from './pokemonPriceTrackerIdentity';
import { selectCardsightPokemonPartition } from './cardsightPokemonIdentity';
import { assessGoldinSportsCardCandidate, identityReview, lookupSpecialistMarketplace, parseSpecialistMarketplaceHtml, resolveSpecialistCandidateGrade } from './specialistMarketplaceMarketData';
import { normalizeSiriusSale, parseSiriusLotHtml } from './siriusSportsAuctionMarketData';
import { parseComicConnectSoldHtml } from './comicConnectMarketData';
import { lookupHakes } from './hakesMarketData';
import { lookupLcg } from './lcgMarketData';

vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Direct adapter tests forbid model calls'); } }));
vi.mock('./db', () => ({ requireDb: () => { throw new Error('Direct adapter tests forbid database operations'); } }));
beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('Unexpected external request in direct adapter test'); }); });
afterEach(() => vi.restoreAllMocks());

// Synthetic descriptions and provider fixtures only; no captured private records.
const about = (prefix: string, suffix: string, heading = '\nAbout Us:\n') => `${prefix}${heading}${suffix}`;
const htmlAbout = (prefix: string, suffix: string) => `<p>${prefix}</p><h2>About Us:</h2><p>${suffix}</p>`;
const response = (body: string, url?: string, json = false) => {
  const result = new Response(body, { status: 200, headers: { 'content-type': json ? 'application/json' : 'text/html' } });
  if (url) Object.defineProperty(result, 'url', { value: url });
  return result;
};
const pokemonMetadata = { cardName: 'Charizard', cardNumber: '154', cardType: 'V', setName: 'Brilliant Stars', finish: 'Full Art', language: 'English', year: '2022' };
const pokemonTarget = (patch = {}) => ({ title: '2022 Charizard', category: 'pokemon', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ ...pokemonMetadata, ...patch }) });
const pokemonCard = { tcgPlayerId: 263873, name: 'Charizard V (Alternate Full Art)', setName: 'SWSH09: Brilliant Stars', cardNumber: '154/172' };
const firstEdition = { id: 'synthetic-first-edition', name: '1st Edition' };
const ordinaryTarget = (patch = {}) => ({ title: '1999 Nidoran Base 55 1st Edition', category: 'pokemon', itemDetails: JSON.stringify({ cardName: 'Nidoran', cardNumber: '55', setName: 'Base', year: '1999', language: 'English', cardType: 'Regular', finish: 'Normal', editionEra: '1st Edition', ...patch }) });
const ordinaryCard = (patch = {}) => ({ id: 'synthetic-nidoran', name: 'Nidoran', number: '55', releaseName: 'Base', releaseYear: '1999', language: 'en', parallels: [firstEdition], ...patch });
const sportsTarget = { sourceId: 'goldin' as const, title: '1985 Topps Mark McGwire #401 PSA 10', category: 'sports_cards', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ player: 'Mark McGwire', year: '1985', setName: 'Topps', cardNumber: '401' }) };
const sportsTitle = sportsTarget.title;
const comicTarget = { title: 'Star Wars #1', category: 'comics', grade: '9.8', certificationCompany: 'CGC', itemDetails: JSON.stringify({ comicTitle: 'Star Wars', issueNumber: '1' }) };

describe('source-local named description consumers', () => {
  it.each(['description', 'shortDescription'])('Price Tracker ignores suffix claims in %s and preserves originals', channel => {
    const description = about('Mechanic: V', 'Mechanic: GX; Year: 2021; Card Number: 155');
    const target = pokemonTarget({ rawMetadata: { [channel]: description } });
    const card = { ...pokemonCard, rawMetadata: { [channel]: description } };
    const before = JSON.stringify({ target, card });
    expect(assessPokemonPriceTrackerIdentity(target, card)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    expect(pokemonPriceTrackerCatalogRowsAgree([pokemonCard, card])).toBe(true);
    expect(JSON.stringify({ target, card })).toBe(before);
  });
  it('Price Tracker retains genuine prefix opposition and independent structured opposition', () => {
    expect(assessPokemonPriceTrackerIdentity(pokemonTarget(), { ...pokemonCard, description: about('Mechanic: GX', 'Mechanic: V') }).failingDimensions).toContain('mechanic');
    expect(assessPokemonPriceTrackerIdentity(pokemonTarget(), { ...pokemonCard, rawMetadata: { mechanic: 'GX', description: about('Mechanic: V', 'Mechanic: GX') } }).failingDimensions).toContain('mechanic');
  });
  it.each(['description', 'shortDescription'])('Cardsight ignores named seller foil in nested %s', channel => {
    const description = about('Edition: 1st Edition', 'Finish: Reverse Holo; Edition: Unlimited');
    const target = ordinaryTarget({ rawMetadata: { [channel]: description } });
    const card = ordinaryCard({ rawMetadata: { [channel]: description } });
    const before = JSON.stringify({ target, card });
    expect(selectCardsightPokemonPartition(card, target)).toEqual({ ...firstEdition, status: 'exact' });
    expect(JSON.stringify({ target, card })).toBe(before);
  });
  it('Cardsight keeps prefix and independent structured foil holds', () => {
    expect(selectCardsightPokemonPartition(ordinaryCard({ description: about('Finish: Reverse Holo', 'Finish: Normal') }), ordinaryTarget()).status).toBe('review_required');
    expect(selectCardsightPokemonPartition(ordinaryCard({ rawMetadata: { finish: 'Reverse Holo', description: about('Finish: Normal', 'Finish: Reverse Holo') } }), ordinaryTarget()).status).toBe('review_required');
  });
});

describe('specialist direct grade and identity reads', () => {
  it.each(['\nAbout Us:\n', '<h2>About Us</h2>', '<p>About Us:</p>'])('ignores seller physical grades and lots at %s', heading => {
    const description = about('The pictured single card is offered.', 'PSA 8. This listing includes a lot of 4 cards.', heading);
    const original = { title: sportsTitle, description, grading_company: 'PSA', quantity: 1 };
    const before = JSON.stringify(original);
    expect(assessGoldinSportsCardCandidate(sportsTarget, sportsTitle, description, original)).toMatchObject({ grade: '10', gradeState: 'known', saleForm: 'single', lotQuantity: 1 });
    expect(identityReview(sportsTarget, sportsTitle, description, '10', 'PSA', original).matched).toBe(true);
    expect(JSON.stringify(original)).toBe(before);
  });
  it('preserves opposing independent grade and quantity fields', () => {
    const description = about('Single pictured card.', 'PSA 8; 4 cards');
    const assessment = assessGoldinSportsCardCandidate(sportsTarget, sportsTitle, description, { grade: '8', quantity: 4, description });
    expect(assessment.gradeState).toBe('conflicted');
    expect(assessment.product.multiItem).toBe(true);
  });
  it('does not use seller-only identity anchors or seller-only grade fallbacks', () => {
    expect(identityReview({ sourceId: 'goldin', title: 'Megatron', category: 'vintage_toys' }, 'Other toy', about('Pictured toy.', 'Megatron'), null, null).matched).toBe(false);
    expect(resolveSpecialistCandidateGrade({ sourceId: 'goldin', title: 'Toy', category: 'vintage_toys' }, 'Toy', about('Pictured toy.', 'AFA 90'))).toBeNull();
    expect(resolveSpecialistCandidateGrade({ sourceId: 'goldin', title: 'Toy', category: 'vintage_toys' }, 'Toy', about('AFA 80', 'AFA 90'))).toBe('80');
    expect(resolveSpecialistCandidateGrade({ sourceId: 'goldin', title: 'Toy', category: 'vintage_toys' }, 'Toy', about('Pictured toy.', 'AFA 90'), '80')).toBe('80');
  });
  it.each(['Read more about us: AFA 90', 'Pictured toy.\nShipping:\nAFA 90'])('leaves other labels and mid-sentence text intact: %s', description => {
    expect(resolveSpecialistCandidateGrade({ sourceId: 'goldin', title: 'Toy', category: 'vintage_toys' }, 'Toy', description)).toBe('90');
  });
  it('Goldin direct lots retain full descriptions but never derive seller-only grader or metadata', async () => {
    const description = htmlAbout('Pictured collectible.', 'CGC 9.8. Manufacturer: Sellerforge. Condition: poor.');
    const lot = { title: 'Star Wars #1', description, lot_id: 'synthetic-goldin', status: 'Completed_Sold', final_price: 100, buyer_premium: 20, end_timestamp: '2026-09-30T00:00:00Z' };
    vi.mocked(fetch).mockResolvedValueOnce(response(JSON.stringify({ lot }), undefined, true));
    const result = await lookupSpecialistMarketplace({ ...comicTarget, sourceId: 'goldin', sourceUrl: 'https://goldin.co/item/synthetic-goldin-lot' });
    const record = result.context[0];
    expect(record).toMatchObject({ description, grade: null, certificationCompany: null, price: 120, completed: true });
    expect(record.rawMetadata).toEqual(lot);
    expect(record.itemDetails?.brand).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('Goldin coin enrichment does not use a seller-only PCGS certificate or make a verification request', async () => {
    const description = htmlAbout('Pictured coin.', 'PCGS certification number 12345678, grade MS63.');
    const searchLot = { title: '1903 Morgan Dollar', lot_id: 'synthetic-coin', meta_slug: 'synthetic-goldin-coin', status: 'Completed_Sold', current_price: 100, buyer_premium: 20, end_timestamp: '2026-09-30T00:00:00Z' };
    vi.mocked(fetch)
      .mockResolvedValueOnce(response(JSON.stringify({ searchalgolia: { lots: [searchLot] } }), undefined, true))
      .mockResolvedValueOnce(response(JSON.stringify({ lot: { title: searchLot.title, description } }), undefined, true));
    const result = await lookupSpecialistMarketplace({ sourceId: 'goldin', title: searchLot.title, category: 'coins' });
    const record = result.sales[0] ?? result.context[0];
    expect(record).toMatchObject({ description, certificateNumber: null, certificationCompany: null, grade: null, price: 120 });
    expect(record.goldinOriginalObservations?.detail?.description).toBe(description);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('Theriaults clips before plainHtml and preserves provider metadata and raw descriptions', () => {
    const description = htmlAbout('Condition: excellent.', 'Manufacturer: Sellerforge. AFA 90.');
    const listing = { id: 1, title: 'Megatron', description_html: description, brand: 'Originalforge', status: 'sold', is_sold: true, sold_price: 100 };
    const html = `<div data-page='${JSON.stringify({ props: { event: { title: 'Synthetic auction' }, listings: { data: [listing] } } }).replace(/'/g, '&apos;')}'></div>`;
    const result = parseSpecialistMarketplaceHtml('theriaults', html, { sourceId: 'theriaults', title: 'Megatron', category: 'vintage_toys', itemType: 'action_figure___doll' }, 'https://www.theriaults.com/events/event/1/synthetic');
    const record = result.sales[0] ?? result.context[0];
    expect(record.itemDetails).toMatchObject({ brand: 'Originalforge', condition: 'excellent' });
    expect(record.grade).toBeNull();
    expect(record.description).toContain('Sellerforge');
    expect(record.rawMetadata?.description_html).toBe(description);
  });
  it('Weiss clips original HTML before grade, identity, and metadata parsing', async () => {
    const description = htmlAbout('Pictured issue.', 'CGC 9.8. Publisher: Seller Comics. Condition: poor.');
    const url = 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots';
    const lot = { id: 1, auction_id: 1, name: 'Star Wars #1', description_html: description, is_completed: true, leading_bid_amount_cents: 10000, auction: { id: 1, is_completed: true, completes_at: 1790726400, currency_code: 'USD' } };
    vi.mocked(fetch).mockResolvedValueOnce(response(JSON.stringify({ data: [lot] }), url, true));
    const result = await lookupSpecialistMarketplace({ ...comicTarget, sourceId: 'weiss' });
    expect(result.context[0]).toMatchObject({ grade: null, certificationCompany: null, completed: true, price: 100 });
    expect(result.context[0].description).toContain('Seller Comics');
    expect(result.context[0].itemDetails?.publisher).toBeUndefined();
    expect(result.context[0].rawMetadata?.description_html).toBe(description);
  });
});

describe('Sirius identity and grade parsing views', () => {
  const target = { title: 'Michael Jordan Finest', category: 'sports_cards', grade: '8', certificationCompany: 'PSA' };
  const summary = { auctionName: 'Synthetic auction', lotId: '1', title: 'Other card', minBid: null, finalPrice: 100, status: 'closed', url: null, auctionUrl: null };
  it('does not admit seller-only identity or grade and retains detail originals', () => {
    const description = about('Pictured individual card.', 'Michael Jordan Finest PSA 8');
    const detail = { title: summary.title, description, date: '2026-09-30', closed: true, finalPrice: 100 };
    const before = JSON.stringify(detail);
    const record = normalizeSiriusSale(summary, detail, target);
    expect(record).toMatchObject({ identityMatched: false, description, completed: true, price: 100 });
    expect(record.raw).toEqual({ summary, detail });
    expect(JSON.stringify(detail)).toBe(before);
  });
  it('recognizes an HTML heading before textContent loses its boundaries', () => {
    const description = htmlAbout('Pictured card.', 'PSA 8');
    const detail = parseSiriusLotHtml(`<div id="LotInfo"><h1>Michael Jordan Finest</h1></div><div id="Description">${description}</div><p>Bidding ended on 9/30/2026</p><p>Final Price: $100</p>`);
    const record = normalizeSiriusSale({ ...summary, title: 'Michael Jordan Finest' }, detail, target);
    expect(record.identityMatched).toBe(false);
    expect(record.description).toContain('PSA 8');
    expect(detail.descriptionHtml).toBe(description);
  });
  it('keeps real prefix identity and grade evidence', () => {
    const description = about('Michael Jordan Finest PSA 8', 'Other card PSA 9');
    expect(normalizeSiriusSale(summary, { title: 'Pictured card', description, date: '2026-09-30', closed: true, finalPrice: 100 }, target)).toMatchObject({ identityMatched: true, valuationEligible: true, description });
  });
});

describe('metadata adapters retain display and raw descriptions', () => {
  it.each([
    { label: 'seller-only metadata', prefix: 'Pictured issue.', expected: undefined },
    { label: 'real prefix metadata', prefix: 'Publisher: Prefix Comics.', expected: 'Prefix Comics' },
  ])('ComicConnect $label is parsed before stripTags', ({ prefix, expected }) => {
    const description = htmlAbout(prefix, 'Publisher: Seller Comics. Condition: poor.');
    const html = `<div class="itempreview"><a href="/item/1">lot</a><div class="titleline">STAR WARS #1</div><div class="grade">CGC 9.8</div><div class="comments wrap">${description}</div><div class="endednotice">Sold on 9/30/2026</div><span class="val prc">$100</span></div>`;
    const result = parseComicConnectSoldHtml(html, comicTarget);
    const record = result.sales[0];
    expect(record.itemDetails?.publisher).toBe(expected);
    expect(record.itemDetails?.condition).toBeUndefined();
    expect(record.description).toContain('Seller Comics');
    expect(record.rawMetadata?.description).toBe(description);
    expect(record.price).toBe(100);
  });
  it('Hakes retains seller display text but only derives prefix metadata from a captured card', async () => {
    const description = htmlAbout('Publisher: Prefix Comics.', 'Manufacturer: Sellerforge. Condition: poor.');
    const html = `<div class="gtm-visible_item" id="stl-1234567"><a class="item-title" href="/online-auctions/hakes-auctions/synthetic-1234567">STAR WARS #1</a><img src="/image.jpg">${description}<p>Sold for $100 September 30, 2026</p></div>`;
    vi.mocked(fetch).mockResolvedValueOnce(response(JSON.stringify({ items: html }), undefined, true));
    const result = await lookupHakes({ ...comicTarget, sourceId: 'hakes' });
    const record = result.sales[0];
    expect(record.itemDetails).toMatchObject({ publisher: 'Prefix Comics' });
    expect(record.itemDetails?.brand).toBeUndefined();
    expect(record.itemDetails?.condition).toBeUndefined();
    expect(record.description).toContain('Sellerforge');
    expect(record.rawMetadata?.description).toContain(description);
    expect(record.price).toBe(100);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('Hakes derives prefix metadata from fetched detail HTML, retaining the full detail snapshot', async () => {
    const description = htmlAbout('Publisher: Prefix Comics.', 'Condition: poor.');
    const card = '<div class="gtm-visible_item" id="stl-1234567"><a href="/online-auctions/hakes-auctions/synthetic-1234567">STAR WARS #1</a>Login for Price</div>';
    const detail = `<html><body><h1>STAR WARS #1</h1>${description}<p>Sold for $100 September 30, 2026</p></body></html>`;
    vi.mocked(fetch).mockResolvedValueOnce(response(JSON.stringify({ items: card }), undefined, true)).mockResolvedValueOnce(response(detail));
    const result = await lookupHakes({ ...comicTarget, sourceId: 'hakes' });
    const record = result.sales[0];
    expect(record.itemDetails).toMatchObject({ publisher: 'Prefix Comics' });
    expect(record.itemDetails?.condition).toBeUndefined();
    expect(record.description).toContain('poor');
    expect(record.rawMetadata?.description).toContain(description);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('LCG keeps real gallery metadata while excluding detail seller suffix and retaining both originals', async () => {
    const galleryDescription = htmlAbout('Manufacturer: Galleryforge.', 'Condition: poor.');
    const detailDescription = htmlAbout('Publisher: Prefix Comics.', 'Manufacturer: Sellerforge. Condition: poor.');
    const gallery = `<div><a href="/bids/bidplace.aspx?itemid=1">Megatron AFA 90</a>${galleryDescription}<p>SOLD FOR $100 September 30, 2026</p></div>`;
    const detail = `<html><body><h1>Megatron AFA 90</h1>${detailDescription}<p>SOLD FOR $120 September 30, 2026</p></body></html>`;
    vi.mocked(fetch).mockResolvedValueOnce(response(gallery)).mockResolvedValueOnce(response(detail));
    const result = await lookupLcg({ sourceId: 'lcg', title: 'Megatron', category: 'vintage_toys', grade: '90', itemDetails: JSON.stringify({ toyName: 'Megatron' }) });
    const record = result.context[0];
    expect(record.itemDetails).toMatchObject({ brand: 'Galleryforge', publisher: 'Prefix Comics' });
    expect(record.itemDetails?.condition).toBeUndefined();
    expect(record.description).toContain('Sellerforge');
    expect(record.rawMetadata?.description).toContain(detailDescription);
    expect(record.rawMetadata?.gallery).toEqual(expect.objectContaining({ description: expect.stringContaining(galleryDescription) }));
    expect(record).toMatchObject({ price: 120, completed: true, valuationEligible: false });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
