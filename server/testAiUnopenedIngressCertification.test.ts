import { describe, expect, it, vi } from 'vitest';
const forbidden = vi.hoisted(() => vi.fn(() => { throw new Error('No database allowed'); }));
vi.mock('./db', () => ({ getDb: forbidden, requireDb: forbidden }));
import { filterListingsByTargetGradingState, annotateSoldComparableCandidate } from './testAIRouter';
import { buildVisualTargetMetadata } from './testAiVisualSourceFilter';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';

const title = 'Pokemon TCG Scarlet & Violet Build & Battle Box Certified';
const row = { title, price: 40, currency: 'USD' };
const metadata = buildVisualTargetMetadata({ title, category: 'pokemon', itemType: 'unopened_product',
  certificationCompany: 'PSA', fullItemDetails: { productType: 'Build & Battle Box', isGraded: 'No' } });
const context = { category: 'pokemon', targetItemType: 'unopened_product', certificationCompany: 'PSA', targetGrade: 10,
  targetNumber: null, targetPlayer: null, targetMetadata: metadata, visualReviewRequired: true };
describe('unopened certification semantics at real source ingress', () => {
  it.each(['unopened_product', 'Unopened Product'])('does not append a legacy numeric grade but retains certification in %s search context', itemType => {
    const result = buildMarketplaceSearchDefinition({ title: 'Pokemon Scarlet Violet Box', category: 'pokemon', itemType, grade: '10', certificationCompany: 'PSA' });
    expect(result.query).not.toMatch(/\b10\b/);
    expect(result.query).toMatch(/\bPSA\b/);
  });
  it('retains numerical grade and company search anchors for individual cards', () => {
    const result = buildMarketplaceSearchDefinition({ title: 'Pokemon Charizard', category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'PSA' });
    expect(result.query).toMatch(/\bPSA 10\b/);
  });
  it.each(['pokemon', 'sports_cards'])('does not drop certified unopened %s products at the early graded-keyword filter', category => {
    expect(filterListingsByTargetGradingState([row], false, { category, itemType: 'unopened_product', title })).toEqual([row]);
  });
  it.each(['single_card', 'individual_game', '', 'Unknown'])('does not scope from candidate title for target %s', itemType => {
    expect(filterListingsByTargetGradingState([row], false, { category: 'pokemon', itemType, title })).toEqual([]);
  });
  it('does not require numeric-grade or raw/slab pixels in the real sold-comparable annotation', () => {
    const annotated = annotateSoldComparableCandidate(row, context);
    expect(annotated.evidenceReasons.join(' ')).not.toMatch(/grade is not stated|graded visual confirmation|visually raw/);
    expect(annotated.evidenceReasons.join(' ')).toContain('grading or authentication company is not stated');
  });
  it('keeps required numerical grade diagnostics for individual cards', () => {
    const annotated = annotateSoldComparableCandidate(row, { ...context, targetItemType: 'single_card', targetMetadata:
      buildVisualTargetMetadata({ title: 'Pokemon Charizard', category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'PSA' }) });
    expect(annotated.evidenceReasons.join(' ')).toContain('grade is not stated');
  });
});
