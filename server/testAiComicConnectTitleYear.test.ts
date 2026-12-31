import { describe, expect, it } from 'vitest';
import { parseComicConnectSoldHtml } from './comicConnectMarketData';
import { buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata, comicsSingleVisualScore, normalizeVisualSourceCandidate } from './testAiVisualSourceFilter';

const target = {
  title: 'Uncanny X-Men #266 CGC 9.8', category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men', issueNumber: '266', gradingCompany: 'CGC', grade: '9.8', year: '1990', distributionType: 'direct' }),
};
const metadata = buildVisualTargetMetadata(target);
function html(title: string, description = 'White pages', id = '990001') {
  return `<div class="itempreview"><a href="/item/${id}">Lot</a><div class="titleline">${title}</div><div class="grade">Marvel CGC NM/M: 9.8</div><div class="comments wrap">${description}</div><div class="endednotice">Sold on September 15, 2026</div><span class="val prc">$106.70</span></div>`;
}
const listing = (title: string, extra: Record<string, unknown> = {}) => ({ sourceId: 'comicconnect', title, category: 'comics',
  grade: '9.8', certificationCompany: 'CGC', itemDetails: { comicTitle: 'Uncanny X-Men', issueNumber: '266' }, ...extra });
const aliases = ['publicationYear', 'year', 'originalReleaseYear', 'releaseYear', 'issueYear'];

describe('ComicConnect candidate title years are never issue-year evidence', () => {
  it.each(['UNCANNY X-MEN (1990) #266', 'UNCANNY X-MEN (1963-2011) #266', 'UNCANNY X-MEN (2016-17) #266'])('preserves %s but does not admit, reject, award or infer era from its title years', title => {
    const packet = parseComicConnectSoldHtml(html(title), target);
    const row = [...packet.sales, ...packet.context][0];
    expect(row.title).toBe(title);
    expect(row.identityMatched).toBe(true);
    expect(row.publicationYears).toEqual([]);
    expect(row.targetPublicationYear).toBe('1990');
    expect(row.itemDetails?.year).toBeUndefined();
    const raw = listing(title);
    const score = comicsSingleVisualScore(raw, metadata);
    expect(score.matched).not.toContain('publicationYear');
    expect(score.unknown).toContain('publicationYear');
    expect(score.unknown).toContain('distributionType');
    expect(score.awards.some(award => award.field === 'publicationYear')).toBe(false);
    expect(buildDeclaredIdentityReviews([raw], metadata)).toEqual([]);
    const year = buildMetadataFieldComparisons(metadata, raw).find(field => field.fieldKey === 'publicationYear');
    expect(year).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' });
  });
  it('retains explicit description years and their conflicts independently of title dates', () => {
    const matching = parseComicConnectSoldHtml(html('UNCANNY X-MEN (2016-17) #266', 'Publication year: 1990. White pages'), target);
    const match = [...matching.sales, ...matching.context][0];
    expect(match.identityMatched).toBe(true); expect(match.itemDetails?.year).toBe('1990');
    const conflicting = parseComicConnectSoldHtml(html('UNCANNY X-MEN (2016-17) #266', 'Publication year: 1980. White pages', '990002'), target);
    const conflict = [...conflicting.sales, ...conflicting.context][0];
    expect(conflict.identityMatched).toBe(false); expect(conflict.itemDetails?.year).toBe('1980');
  });
  it.each(aliases)('uses matching direct explicit %s and retains its provenance without using the title', alias => {
    const raw = listing('UNCANNY X-MEN (2016-17) #266', { [alias]: '1990' });
    expect(normalizeVisualSourceCandidate(raw).details[alias]).toBe('1990');
    const score = comicsSingleVisualScore(raw, metadata);
    expect(score.matched).toContain('publicationYear');
    expect(score.awards.find(award => award.field === 'publicationYear')?.source).toBe('structured');
    expect(buildDeclaredIdentityReviews([raw], metadata)).toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, raw).find(field => field.fieldKey === 'publicationYear')).toMatchObject({ candidateValue: '1990', status: 'match', titleDerivedValue: 'Unknown' });
  });
  it.each(aliases)('holds an opposing direct explicit %s even with an otherwise matching title', alias => {
    const raw = listing('UNCANNY X-MEN (1990) #266', { [alias]: '2015' });
    expect(comicsSingleVisualScore(raw, metadata).matched).not.toContain('publicationYear');
    expect(buildDeclaredIdentityReviews([raw], metadata).map(review => review.rationale).join(' ')).toMatch(/year/i);
    expect(buildMetadataFieldComparisons(metadata, raw).find(field => field.fieldKey === 'publicationYear')?.status).toBe('different');
  });
  it('retains every opposing original year rather than selecting a matching alias', () => {
    const raw = listing('UNCANNY X-MEN (1990) #266', { year: '1990', itemDetails: { publicationYear: '1990', originalReleaseYear: '2015', issueNumber: '266' } });
    expect(comicsSingleVisualScore(raw, metadata).matched).not.toContain('publicationYear');
    expect(buildDeclaredIdentityReviews([raw], metadata).map(review => review.rationale).join(' ')).toContain('2015');
  });
  it('preserves explicit structured pre-1978 era evidence and direct distribution when known', () => {
    const raw = listing('UNCANNY X-MEN (2016-17) #266', { originalReleaseYear: '1963' });
    expect(buildDeclaredIdentityReviews([raw], metadata).map(review => review.rationale).join(' ')).toMatch(/year|distribution/i);
    const direct = listing('UNCANNY X-MEN (1963-2011) #266', { year: '1990', itemDetails: { comicTitle: 'Uncanny X-Men', issueNumber: '266', distributionType: 'direct' } });
    expect(comicsSingleVisualScore(direct, metadata).matched).toContain('distributionType');
  });
  it('preserves title-year scoring and inferred-era behavior for other sources', () => {
    const raw = { ...listing('UNCANNY X-MEN (1990) #266'), sourceId: 'ebay_sold_comps' };
    expect(comicsSingleVisualScore(raw, metadata).matched).toContain('publicationYear');
    expect(buildDeclaredIdentityReviews([{ ...raw, title: 'UNCANNY X-MEN (1963) #266' }], metadata).length).toBeGreaterThan(0);
  });
});
