import { describe, expect, it } from 'vitest';
import { extractMarketplaceLotQuantity, isExplicitMultiItemListing } from '../shared/testAiMarketplaceCandidate';
import { assessSoldCompsPreVisionCandidates, annotateSoldComparableCandidate } from './testAIRouter';
import { buildDeclaredIdentityReviews, buildVisualTargetMetadata, multiItemLotReason, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';

const TITLE = '1990-91 FLEER BASKETBALL WAX BOX-36 SEALED Packs-500 Cards-5th An-MICHAEL JORDAN';
const target = buildVisualTargetMetadata({ title: '1990 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product',
  fullItemDetails: { year: '1990', manufacturer: 'Fleer', sport: 'Basketball', productFormat: 'Box', productType: 'Wax', factorySealed: 'Yes' } });
const assessment = (listing: Record<string, unknown>, metadata = target) => assessSoldCompsPreVisionCandidates({ listings: [listing], category: 'sports_cards', targetMetadata: metadata });

describe('Sports Card unopened box contents are not transaction quantities', () => {
  it.each([
    TITLE, TITLE.replace('500 Cards', '500 cards'), TITLE.replace('500 Cards', 'contains 500 Cards'),
    TITLE.replace('500 Cards', '500 trading cards'), TITLE.replace('500 Cards', '500-Cards'),
    '1990 Fleer Basketball Wax Box 500 Cards 36 Sealed Packs',
    '1990 Fleer Basketball 36 Sealed Packs 500 Cards Wax Box',
    '1990 Fleer Basketball Wax Box of 500 Cards',
    '1990 Fleer Basketball Wax Box with 36 Sealed Packs and 500 Cards',
    '1990 Fleer Basketball Wax Box 500 Cards, no extra boxes',
    '1990 Fleer Basketball Wax Box 500 Cards; other boxes not included',
  ])('keeps %s eligible at both real pre-visual boundaries without altering provider facts', title => {
    const listing = { title, soldPrice: 156.31, soldCurrency: 'USD', itemDetails: { numberOfCards: 500, packsPerBox: 36 } };
    const original = structuredClone(listing);
    expect(extractMarketplaceLotQuantity(title, target)).toBeNull();
    expect(isExplicitMultiItemListing(listing, target)).toBe(false);
    expect(assessment(listing).excluded).toEqual([]);
    expect(assessment(listing).eligible).toHaveLength(1);
    expect(multiItemLotReason(listing, target)).toBeNull();
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
    expect(listing).toEqual(original);
  });

  it('does not carry the internal card count into final transaction lot facts', () => {
    const annotated = annotateSoldComparableCandidate({ title: TITLE }, { category: 'sports_cards', targetItemType: 'unopened_product',
      certificationCompany: '', targetGrade: null, targetNumber: null, targetPlayer: null, targetMetadata: target });
    expect(annotated.lotQuantity == null || annotated.lotQuantity === 1).toBe(true);
    expect(annotated.evidenceReasons).toEqual([]);
  });

  it('does not add score points or manufacture a visual decision', () => {
    const listing = { title: TITLE };
    const counted = sportsCardUnopenedVisualScore(listing, target);
    const plain = sportsCardUnopenedVisualScore({ title: TITLE.replace('-500 Cards', '') }, target);
    expect(counted.score).toBe(plain.score);
    expect(counted.awards.map(({ field, awardedPoints }) => ({ field, awardedPoints })))
      .toEqual(plain.awards.map(({ field, awardedPoints }) => ({ field, awardedPoints })));
    expect(assessment(listing).eligible[0].visualReviewFinalDecision).toBeUndefined();
  });

  it.each([
    '1990 Fleer Basketball Lot of 2 Wax Boxes 500 Cards', '1990 Fleer Basketball 2 Wax Boxes 500 Cards',
    '1990 Fleer Basketball Two Wax Boxes 500 Cards', '1990 Fleer Basketball Wax Box x2 500 Cards',
    '1990 Fleer Basketball Wax Boxes 500 Cards', '1990 Fleer Basketball Wax Box Bundle 500 Cards',
    '1990 Fleer Basketball 500 loose Cards from a Wax Box', '1990 Fleer Basketball 500 Cards from a 1990 Fleer Wax Box',
    '1990 Fleer Basketball 500 Cards (Wax Box shown for reference)', '1990 Fleer Basketball 500 Cards not a Wax Box',
    '1990 Fleer Basketball empty Wax Box 500 Cards', '1990 Fleer Basketball Wax Box packaging only 500 Cards',
    '1990 Fleer Basketball 500 Cards plus Wax Box', '1990 Fleer Basketball Complete Set 500 Cards Wax Box',
    '1990 Fleer Basketball 2x Wax Box 500 Cards', '1990 Fleer Basketball Wax Box Qty. 2 500 Cards',
    '1990 Fleer Basketball 2-Box 500 Cards', '1990 Fleer Basketball Wax Box (2) 500 Cards',
    '1990 Fleer Basketball Wax Box 500 Cards plus 5 Packs', '1990 Fleer Basketball Wax Box 500 Cards + 5 bonus cards',
    '1990 Fleer Basketball Wax Box and 36 Sealed Packs',
    '1990 Fleer Basketball 500 Cards - Wax Box is not included',
    '1990 Fleer Basketball 500 Cards - Wax Box for display only',
    '1990 Fleer Basketball 500 Cards - Wax Box NOT FOR SALE',
  ])('does not excuse genuine lots, loose contents or borrowed box evidence: %s', title => {
    expect(isExplicitMultiItemListing({ title }, target)).toBe(true);
    expect(assessment({ title }).excluded).toHaveLength(1);
    expect(multiItemLotReason({ title }, target)).not.toBeNull();
  });

  it.each([
    { lotQuantity: 2 }, { itemCount: 2 }, { numberOfItems: 2 }, { quantity: 2 },
    { itemDetails: { lotQuantity: 2 } }, { itemDetails: JSON.stringify({ itemCount: 2 }) },
    { isLot: true }, { isSet: true }, { bundle: true }, { items: [{}, {}] },
    { saleForm: 'bundle' }, { itemDetails: { saleForm: 'multi_pack' } },
    { lotQuantity: 1, rawMetadata: { lotQuantity: 2 } },
    { itemDetails: { quantity: 1 }, rawMetadata: { itemDetails: { quantity: 2 } } },
    { itemSpecifics: [{ name: 'Number of Items', values: ['2'] }] },
    { itemDetails: { isLot: '1' } }, { normalizedStructuredMetadata: { bundle: true } },
    { saleForm: 'single', rawMetadata: { saleForm: 'bundle' } },
  ])('retains independently declared product quantities and forms: %j', extra => {
    const listing = { title: TITLE, ...extra };
    expect(isExplicitMultiItemListing(listing, target)).toBe(true);
    expect(assessment(listing).excluded).toHaveLength(1);
    expect(multiItemLotReason(listing, target)).not.toBeNull();
  });

  it.each([
    '', 'category=sports_cards;itemType=single_card', 'category=sports_cards;itemType=set',
    'category=comics;itemType=unopened_product', 'category=sports_cards;itemType=unopened_product;itemDetails={"productFormat":"Pack"};title=1990 Fleer Pack',
  ])('does not reinterpret counted cards without the actual box target: %s', metadata => {
    // The context-free/no-target and unrelated-category views remain conservative;
    // explicit non-box Sports Card targets do not borrow internal box contents.
    const isNonBoxSportsTarget = /category=sports_cards;itemType=(?:single_card|set)|productFormat.*Pack/i.test(metadata);
    expect(extractMarketplaceLotQuantity(TITLE, metadata)).toBe(isNonBoxSportsTarget ? null : 500);
    expect(isExplicitMultiItemListing({ title: TITLE }, metadata)).toBe(!isNonBoxSportsTarget);
  });

  it('keeps the context-free quantity parser conservative', () => {
    expect(extractMarketplaceLotQuantity(TITLE)).toBe(500);
    expect(extractMarketplaceLotQuantity('1990 Fleer 500 Cards')).toBe(500);
  });

  it('does not let target-side internal contents disable genuine lot checks', () => {
    const countedTarget = buildVisualTargetMetadata({ title: TITLE, category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { year: '1990', manufacturer: 'Fleer', sport: 'Basketball', productFormat: 'Box', productType: 'Wax' } });
    expect(multiItemLotReason({ title: TITLE, itemCount: 2 }, countedTarget)).not.toBeNull();
    expect(multiItemLotReason({ title: '1990 Fleer Basketball 2 Wax Boxes' }, countedTarget)).not.toBeNull();
  });

  it('does not borrow the single-card serial exception to erase product quantities', () => {
    const listing = { title: `${TITLE} +50/50+`, lotQuantity: 2 };
    expect(isExplicitMultiItemListing(listing, target)).toBe(true);
    expect(multiItemLotReason(listing, target)).not.toBeNull();
    expect(assessment(listing).excluded).toHaveLength(1);
  });
});
