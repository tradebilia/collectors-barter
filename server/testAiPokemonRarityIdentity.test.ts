import { describe, expect, it } from 'vitest';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { scoreComparable } from './testAiComparableEngine';
import { buildDeclaredIdentityReviews, buildVisualTargetMetadata } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';

const TITLE = '2022 Charizard V Brilliant Stars #154 PSA 10';
const details = (rarity: string, finish = 'Alternate Full Art', rarityFirst = true) => ({
  ...(rarityFirst ? { rarity, finish } : { finish, rarity }),
  cardName: 'Charizard', cardNumber: '154', setName: 'Brilliant Stars', cardType: 'V',
  language: 'English', grade: '10', isGraded: 'yes',
});
const item = (value: Record<string, unknown>) => ({
  title: TITLE, category: 'pokemon', itemType: 'single_card', grade: '10',
  certificationCompany: 'PSA', itemDetails: JSON.stringify(value),
});

describe('Pokémon rarity remains descriptive at final identity boundaries', () => {
  it.each(['Holo Rare', 'Hyper Rare (Gold)', 'Ultra Rare'])('does not infer a final parallel solely from %s rarity', rarity => {
    const original = item({ rarity });
    const before = JSON.stringify(original);
    expect(extractIdentityState(original).parallel).toBeNull();
    expect(JSON.stringify(original)).toBe(before);
  });
  it.each([true, false])('keeps the same independently declared finish despite rarity field order %s', rarityFirst => {
    const target = item(details('Holo Rare', 'Alternate Full Art', rarityFirst));
    const candidate = item(details('Ultra Rare', 'Alternate Full Art', !rarityFirst));
    const before = JSON.stringify({ target, candidate });
    const a = extractIdentityState(target), b = extractIdentityState(candidate);
    expect(a.parallel).toBe('alternate');
    expect(b.parallel).toBe('alternate');
    expect(identityStateConflicts(a, b, false, 'pokemon')).toEqual([]);
    expect(findMaterialMetadataConflicts(buildVisualTargetMetadata(target), candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], buildVisualTargetMetadata(target))).toEqual([]);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });
  it('retains actual finish declarations from named nested observations, not neighboring rarity values', () => {
    const target = item({ localizedAspects: [
      { name: 'Rarity', value: 'Hyper Rare (Gold)' },
      { name: 'Finish', value: 'Alternate Full Art' },
    ] });
    expect(extractIdentityState(target).parallel).toBe('alternate');
  });
  it('does not recreate a rarity-only universal hard exclusion in the actual unsigned comparable fallback', () => {
    const target = item(details('Holo Rare'));
    const sale = {
      title: TITLE, price: 100, currency: 'USD', date: '2026-11-30',
      saleStatus: 'completed' as const, priceBasis: 'sold' as const,
      sourceId: 'the_card_api', saleId: 'pokemon-rarity-identity-fixture',
      normalizedStructuredMetadata: details('Ultra Rare'),
      visualRequirement: 'required' as const, visualReviewStatus: 'not_reviewed' as const,
    };
    const before = JSON.stringify({ target, sale });
    const result = scoreComparable(target, sale);
    expect(result.identityAdmission?.blockerCodes ?? []).not.toContain('UNIVERSAL_IDENTITY_CONFLICT');
    expect(JSON.stringify(result)).not.toMatch(/parallel\/variant differs/);
    // Removing a rarity-only hold never manufactures private visual approval.
    expect(result.accepted).toBe(false);
    expect(JSON.stringify({ target, sale })).toBe(before);
  });
  it('retains independently declared finish opposition instead of globally removing parallel guards', () => {
    const target = item(details('Common', 'Holo'));
    const candidate = item(details('Ultra Rare', 'Alternate Full Art'));
    const conflicts = identityStateConflicts(extractIdentityState(target), extractIdentityState(candidate), false, 'pokemon');
    expect(conflicts.some(reason => /parallel\/variant differs/.test(reason))).toBe(true);
  });
  it('retains actual Holo versus Reverse Holo original finish holds alongside rarity differences', () => {
    const target = item(details('Common', 'Holo'));
    const candidate = item(details('Ultra Rare', 'Reverse Holo'));
    expect(findMaterialMetadataConflicts(buildVisualTargetMetadata(target), candidate).some(conflict => /finish/.test(conflict.field))).toBe(true);
  });
  it('keeps non-Pokémon final parallel extraction unchanged', () => {
    const target = extractIdentityState({ category: 'sports_cards', title: 'PSA 10 Blue Refractor Card' });
    const candidate = extractIdentityState({ category: 'sports_cards', title: 'PSA 10 Red Refractor Card' });
    expect(identityStateConflicts(target, candidate, false, 'sports_cards')).toContain('parallel/variant differs (red refractor vs blue refractor)');
  });
});
