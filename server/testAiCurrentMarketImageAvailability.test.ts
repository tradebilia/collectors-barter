import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('No model calls permitted'); } }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'image-availability-test-only', appId: 'offline' } }));
import { candidateImageReferences, hasCandidateImageReference } from '../shared/testAiCandidateImages';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { createNotDispatchedVisualExecution } from '../shared/testAiVisualExecution';
import { normalizeVisualSourceCandidate } from './testAiVisualSourceFilter';

const image = 'https://example.test/available.jpg';
const noImage = (fields: Record<string, any> = {}) => ({ sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking',
  price: 200, currency: 'USD', visualReviewStatus: 'not_reviewed',
  visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable'), ...fields });

const aliases: Array<[string, Record<string, any>]> = [
  ['imageUrl', { imageUrl: image }], ['imageUrls', { imageUrls: [image] }],
  ['thumbnailUrl', { thumbnailUrl: image }], ['image', { image: { imageUrl: image } }],
  ['images', { images: [{ src: image }] }], ['galleryImages', { galleryImages: [{ url: image }] }],
  ['image_url', { image_url: image }], ['normalized metadata', { normalizedStructuredMetadata: { images: [image] } }],
  ['full details', { fullItemDetails: { thumbnailUrl: image } }],
  ['JSON item details', { itemDetails: JSON.stringify({ imageUrl: image }) }],
  ['details', { details: { imageUrls: [image] } }],
];

describe('Current Market Context uses candidate image references, not fetch success', () => {
  it.each(aliases)('shares canonical visual preparation aliases: %s', (_name, fields) => {
    const row = noImage(fields);
    expect(candidateImageReferences(row)).toContain(image);
    expect(normalizeVisualSourceCandidate(row).imageUrls).toEqual([image]);
    expect(hasCandidateImageReference(row)).toBe(true);
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it.each(['https://example.test/broken-404.jpg', 'http://example.test/rejected.jpg', 'ftp://example.test/rejected.jpg', 'not-a-valid-url'])('does not turn a present but unusable reference into the exception: %s', imageUrl => {
    expect(hasCandidateImageReference(noImage({ imageUrl }))).toBe(true);
    expect(currentMarketContextAdmission(noImage({ imageUrl })).eligible).toBe(false);
  });
  it('keeps existing eBay image promotion and eight-image cap unchanged', () => {
    const row = { imageUrls: Array.from({ length: 10 }, (_, i) => `http://i.ebayimg.com/images/g/test${i}/s-l225.jpg`) };
    expect(normalizeVisualSourceCandidate(row).imageUrls).toEqual(row.imageUrls.slice(0, 8).map(url => url.replace('http:', 'https:').replace('s-l225', 's-l1600')));
  });
  it.each([
    { normalizedStructuredMetadata: { imageUrl: null }, itemDetails: { imageUrl: image } },
    { normalizedStructuredMetadata: { imageUrls: [] }, fullItemDetails: JSON.stringify({ imageUrls: [image] }) },
  ])('does not infer absence when an empty primary metadata image hides another recorded candidate image: %j', fields => {
    // Visual preparation keeps its original presentation precedence. Availability
    // must be stricter: an existing secondary photo is not genuinely absent.
    expect(hasCandidateImageReference(noImage(fields))).toBe(true);
    expect(currentMarketContextAdmission(noImage(fields)).eligible).toBe(false);
  });
  it.each([{ imageUrl: null }, { imageUrl: '  ', images: [] }, { imageUrls: [], thumbnailUrl: undefined }, { itemDetails: '{}' }])('permits actual absent or empty image references: %j', fields => {
    expect(hasCandidateImageReference(noImage(fields))).toBe(false);
    expect(currentMarketContextAdmission(noImage(fields))).toEqual({ eligible: true, basis: 'candidate_image_unavailable' });
  });
});
