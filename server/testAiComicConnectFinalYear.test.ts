import { describe, expect, it } from 'vitest';
import { assessComparableCategoryIdentity, scoreComparable, type ComparableTarget, type MarketSale } from './testAiComparableEngine';

const target: ComparableTarget = { title: 'Uncanny X-Men #266 1990 CGC 9.8', category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men', issueNumber: '266', year: '1990', publicationYear: '1990' }) };
const details = JSON.parse(target.itemDetails!);
const candidate = (title: string, sourceId = 'comicconnect') => ({ title, sourceId, price: 225, date: '2026-12-01', currency: 'USD', saleStatus: 'completed', saleForm: 'single_comic' } as MarketSale);

describe('ComicConnect final-engine title-year neutrality', () => {
  it('does not award, penalize or count title years as overlap points', () => {
    const results = ['1990', '2016', '(1963-2011)', '(2016-17)', ''].map(year => scoreComparable(target, candidate(`Uncanny X-Men #266 ${year} CGC 9.8`)));
    expect(new Set(results.map(result => result.score)).size).toBe(1);
    for (const result of results) expect(result.reasons.join(' ')).not.toMatch(/year 1990 matches|sale title contains a different year/);
  });
  it('leaves CC year unknown in final category identity without inventing target agreement', () => {
    const identity = assessComparableCategoryIdentity(target, details, 'Uncanny X-Men #266 2016 CGC 9.8', '266', 'comicconnect');
    expect(identity.confirmedFields).not.toContain('Publication year');
    expect(identity.unconfirmedFields).toContain('Publication year');
    expect(identity.unconfirmedFields.join(' ')).not.toContain('2016');
  });
  it('preserves non-CC title-year scoring and differing-year observations', () => {
    const same = scoreComparable(target, candidate('Uncanny X-Men #266 1990 CGC 9.8', 'ebay'));
    const other = scoreComparable(target, candidate('Uncanny X-Men #266 2016 CGC 9.8', 'ebay'));
    expect(same.score).toBeGreaterThan(other.score);
    expect(same.reasons).toContain('year 1990 matches');
    expect(other.reasons).toContain('sale title contains a different year');
    expect(assessComparableCategoryIdentity(target, details, 'Uncanny X-Men #266 2016', '266', 'ebay').unconfirmedFields.join(' ')).toContain('2016');
  });
});
