import { describe, expect, it } from 'vitest';
import { buildDeclaredIdentityReviews, buildVisualTargetMetadata, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';

const target = buildVisualTargetMetadata({ title: '1990 Fleer Basketball Wax Box', category: 'sports_cards', itemType: 'unopened_product',
  fullItemDetails: { year: '1990', manufacturer: 'Fleer', sport: 'Basketball', productFormat: 'Box', productType: 'Wax', factorySealed: 'Yes' } });
const TITLE = '1990 FLEER Basketball Wax Box Jordan 36 Sealed Packs #900';
const reviews = (title: string, extra = {}) => buildDeclaredIdentityReviews([{ title, ...extra }], target);

describe('Sports Card unopened product titles with ambiguous hash-number references', () => {
  it.each([
    TITLE, TITLE.replace('#900', '# 900'), TITLE.replace('#900', '#900A'), TITLE.replace('#900', '(#900)'),
    '1990 FLEER Basketball Wax-Box Jordan 36 Sealed Packs #900',
    '1990 Fleer Basketball Box #900', '1990 Fleer Basketball Hobby Box #900',
    '1990 Fleer Basketball Sealed Pack #900', '1990 Fleer Basketball Wax Pack #900',
    '1990 Fleer Basketball Sealed Case #900', '1990 Fleer Basketball Unopened Product #900',
  ])('does not declare %s an individual card from its hash-number alone', title => {
    const listing = { title, price: 270, currency: 'USD' }, original = structuredClone(listing);
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
    expect(listing).toEqual(original); // Never erase the suffix from provider facts.
  });

  it('keeps the same native score and awards, not a new match or score bonus', () => {
    const numbered = sportsCardUnopenedVisualScore({ title: TITLE }, target);
    const plain = sportsCardUnopenedVisualScore({ title: TITLE.replace(' #900', '') }, target);
    expect(numbered.score).toBe(plain.score);
    expect(numbered.awards.map(({ field, awardedPoints }) => ({ field, awardedPoints })))
      .toEqual(plain.awards.map(({ field, awardedPoints }) => ({ field, awardedPoints })));
  });

  it.each([
    '1990 Fleer Michael Jordan #900', '1990 Fleer Michael Jordan #900 from a wax box',
    '1990 Fleer Michael Jordan #900 from a sealed wax box', '1990 Fleer Michael Jordan #900 from sealed packs',
    '1990 Fleer Michael Jordan #900 from a (wax box)', '1990 Fleer Michael Jordan #900 (Wax Box pictured for reference)',
    '1990 Fleer Michael Jordan #900 (Wax Box shown for illustration)', '1990 Fleer Basketball not (a wax box) #900',
    '1990 Fleer Basketball Michael Jordan #900 from a 1990 Fleer wax box',
    '1990 Fleer Basketball Michael Jordan #900 not a box or pack',
    '1990 Fleer Basketball Wax Box Packaging Only #900', '1990 Fleer Basketball Wax Box Wrapper Only #900',
    '1990 Fleer Basketball not a wax box #900', '1990 Fleer Basketball no wax box #900',
    '1990 Fleer Basketball empty wax box #900', '1990 Fleer Basketball replacement box #900',
    '1990 Fleer Basketball wax box only #900', '1990 Fleer Basketball wax box not included #900',
    '1990 Fleer Basketball single card #900 Wax Box', '1990 Fleer Basketball individual card #900 Wax Box',
    '1990 Fleer Basketball loose card #900 Wax Box', '1990 Fleer Basketball Complete Set #900 Wax Box',
    '1990 Fleer Basketball Partial Set #900 Wax Box', '1990 Fleer Basketball Collection #900 Wax Box',
    '1990 Fleer Basketball Lot of 2 Wax Boxes #900', '1990 Fleer Michael Jordan #900 PSA 10 Wax Box',
  ])('retains independent non-product or insufficient product evidence for %s', title => {
    expect(reviews(title)).toHaveLength(1);
  });

  it.each(['single_card', 'set'])('retains explicit structured %s against the unopened target', itemType => {
    expect(reviews(TITLE, { itemType })).toHaveLength(1);
    expect(reviews(TITLE, { normalizedStructuredMetadata: { itemType } })).toHaveLength(1);
  });

  it.each([
    [`${TITLE} Opened`, {}], [`${TITLE} BBCE`, {}], [TITLE, { normalizedStructuredMetadata: { factorySealed: 'No' } }],
    [TITLE.replace('FLEER', 'Topps'), { normalizedStructuredMetadata: { manufacturer: 'Topps' } }],
  ])('does not bypass an independent conflict in %s / %j', (title, extra) => {
    expect(reviews(title as string, extra)).toHaveLength(1);
  });

  it('does not relax the separate set-target single-card number gate', () => {
    const set = buildVisualTargetMetadata({ title: '1990 Fleer Basketball Set', category: 'sports_cards', itemType: 'set' });
    expect(buildDeclaredIdentityReviews([{ title: '1990 Fleer Michael Jordan #900' }], set)).toHaveLength(1);
  });
});
