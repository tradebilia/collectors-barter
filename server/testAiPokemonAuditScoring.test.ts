import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Offline Pokémon scoring forbids model calls'); } }));
import { buildVisualTargetMetadata, pokemonVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, buildDeclaredIdentityReviews, isMultiItemLot, multiItemLotReason } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { canonicalPokemonGradingCompany, comparePokemonMetadataField } from '../shared/testAiPokemonSemanticIdentity';

const single = (details: Record<string, unknown> = {}) => buildVisualTargetMetadata({ title: '2022 Charizard', category: 'pokemon', itemType: 'single_card', grade: '10.00', certificationCompany: 'PSA', fullItemDetails: { cardName: 'Charizard', cardNumber: '154', setName: 'Brilliant Stars', mechanic: 'V', finishVariant: 'Full Art', language: 'English', year: '2022', isGraded: 'yes', ...details } });
const box = () => buildVisualTargetMetadata({ title: 'Pokémon TCG Base Set 1st Edition Booster Box 36 Packs English 1999 WOTC', category: 'pokemon', itemType: 'unopened_product', fullItemDetails: { productName: 'Pokemon', productType: 'Booster Box', setName: 'Base Set', releaseYear: '1999', year: '1999', factorySealed: 'yes', quantity: '1' } });
const points = (candidate: Record<string, unknown>, target: string, field: string) => pokemonVisualScore(candidate, target).awards.filter(a => a.field === field).reduce((sum, a) => sum + a.awardedPoints, 0);

const duoTarget = (details: Record<string, unknown> = {}) => buildVisualTargetMetadata({ title: 'Magikarp & Wailord', category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'PSA', fullItemDetails: { cardName: 'Magikarp & Wailord', cardNumber: '161', setName: 'Sun & Moon', language: 'English', finish: 'Normal', cardType: 'GX', rarity: 'Common', editionEra: 'Sun & Moon', isGraded: 'yes', ...details } });
const duoCandidate = () => ({ title: 'Pokemon Magikarp & Wailord GX English Sun & Moon Team Up #161 Gem Mint PSA 10', sourceId: 'ebay_active', fullItemDetails: { cardName: 'Magikarp & Wailord GX', cardNumber: '161', setName: 'Pokemon Sun & Moon Team Up', language: 'English', finish: 'Normal', finishVariant: 'GX', cardType: 'Unknown', grade: '10' } });

describe('reported Pokémon set credit and GX field correction', () => {
  it('awards the existing set-name 15 points for compatible original Sun & Moon series coverage', () => {
    const target = duoTarget(), candidate = duoCandidate(), before = JSON.stringify(candidate);
    const score = pokemonVisualScore(candidate, target);
    expect(points(candidate, target, 'setName')).toBe(15);
    expect(score.awards.filter(award => award.field === 'setName')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'setName')?.evidence?.[0]?.value).toBe('Pokemon Sun & Moon Team Up');
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    expect(rows.find(row => row.fieldKey === 'setName')?.status).toBe('match');
    expect(rows.find(row => row.fieldKey === 'setName')?.rankingContribution?.awardedPoints).toBe(15);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('projects misfiled standalone GX as Card Type without a false finish conflict or duplicate mechanic award', () => {
    const target = duoTarget(), candidate = duoCandidate(), before = JSON.stringify(candidate);
    expect(findMaterialMetadataConflicts(target, candidate).filter(conflict => /finish/i.test(conflict.field))).toEqual([]);
    const rows = buildMetadataFieldComparisons(target, candidate);
    expect(rows.find(row => row.fieldKey === 'cardType')?.candidateValue).toBe('GX');
    expect(rows.filter(row => /finish/i.test(row.fieldKey ?? '')).some(row => row.candidateValue === 'GX')).toBe(false);
    expect(points(candidate, target, 'cardType')).toBe(10);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('retains original Common rarity without a hard hold and never manufactures a visual Match', () => {
    const target = duoTarget(), candidate = duoCandidate();
    expect(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(candidateFinalDecision(withMetadataFieldComparisons(target, { ...candidate, visualReviewStatus: 'not_reviewed', visualRequirement: 'required', valuationEligible: false })).label).not.toMatch(/^MATCH CONFIRMED/);
  });
  it.each(['Ultra Rare', 'Unknown', 'Common'])('keeps candidate rarity %s visible with correct points and no declared-identity hold', rarity => {
    const target = duoTarget(), candidate = duoCandidate();
    Object.assign(candidate.fullItemDetails, { rarity });
    const before = JSON.stringify(candidate);
    const score = pokemonVisualScore(candidate, target);
    const row = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards }).find(row => row.fieldKey === 'rarity');
    expect(row?.targetValue).toBe('Common');
    expect(row?.candidateValue).toBe(rarity);
    expect(row?.status).toBe(rarity === 'Unknown' ? 'unknown' : rarity === 'Common' ? 'match' : 'different');
    expect(points(candidate, target, 'rarity')).toBe(rarity === 'Common' ? 5 : 0);
    expect(points(candidate, target, 'setName')).toBe(15);
    expect(points(candidate, target, 'cardType')).toBe(10);
    expect(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('withholds rarity points for opposing original rarity aliases without a material hold', () => {
    const target = duoTarget(), candidate = { ...duoCandidate(), rarity: 'Common', itemSpecifics: [{ name: 'Rarity', values: ['Ultra Rare'] }] };
    expect(points(candidate, target, 'rarity')).toBe(0);
    expect(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
  });
  it('withholds rarity points for contradictory target rarity aliases without a material hold', () => {
    const target = duoTarget({ customRarity: 'Rare' }), candidate = { ...duoCandidate(), rarity: 'Common' };
    expect(points(candidate, target, 'rarity')).toBe(0);
    expect(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
  });
  it('does not award broad-series points over independent opposing expansions or series', () => {
    for (const candidate of [
      { title: 'Magikarp & Wailord GX Sun & Moon Team Up #161 PSA 10', setName: 'Pokemon Sun & Moon Team Up', fullItemDetails: { setName: 'Brilliant Stars' } },
      { title: 'Magikarp & Wailord GX Sword & Shield Brilliant Stars #161 PSA 10', setName: 'Sword & Shield Brilliant Stars' },
    ]) expect(points(candidate, duoTarget(), 'setName')).toBe(0);
    expect(points({ title: 'Pokemon Sun & Moon Team Up', setName: 'Brilliant Stars' }, duoTarget({ setName: 'Team Up' }), 'setName')).toBe(0);
  });
  it('keeps GX/VMAX opposition and genuine foil or mixed finish aliases restrictive', () => {
    const target = duoTarget({ rarity: 'Ultra Rare', finish: 'Holo' });
    for (const patch of [{ cardType: 'VMAX' }, { finish: 'Reverse Holo' }, { holoType: 'Reverse Holo' }, { finishVariant: 'GX Reverse Holo' }]) {
      const candidate = duoCandidate(); Object.assign(candidate.fullItemDetails, patch);
      expect(findMaterialMetadataConflicts(target, candidate).length).toBeGreaterThan(0);
    }
  });
  it('keeps array-valued finish aliases typed without an informational GX finish difference', () => {
    const target = duoTarget({ finishVariant: 'Normal' });
    const candidate = { title: duoCandidate().title, fullItemDetails: { finishVariant: ['Normal', 'GX'] } };
    const before = JSON.stringify(candidate);
    const rows = buildMetadataFieldComparisons(target, candidate);
    expect(rows.filter(row => /finish/i.test(row.fieldKey ?? '')).every(row => row.status !== 'different' && !/GX/.test(row.candidateValue))).toBe(true);
    expect(rows.find(row => row.fieldKey === 'cardType')?.candidateValue).toBe('GX');
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('retains legitimate title-only finish and mechanic matches with their native points', () => {
    const target = duoTarget({ finish: 'Holo', rarity: 'Ultra Rare' });
    const candidate = { title: 'Pokemon Magikarp & Wailord GX Holo English Sun & Moon Team Up #161 PSA 10' };
    const score = pokemonVisualScore(candidate, target);
    for (const field of ['finish', 'cardType']) {
      expect(points(candidate, target, field)).toBe(10);
      const row = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards }).find(row => row.fieldKey === field);
      expect(row?.status).toBe('match');
      expect(row?.rankingContribution?.awardedPoints).toBe(10);
    }
  });
  it.each([{ cardType: 'Pokémon', finishVariant: 'GX' }, { finishVariant: 'GX', cardType: 'Pokémon' }])('uses independently declared mechanic evidence rather than class-field order: %j', details => {
    const target = duoTarget(), candidate = { title: duoCandidate().title, fullItemDetails: details };
    expect(points(candidate, target, 'cardType')).toBe(10);
    const row = buildMetadataFieldComparisons(target, candidate).find(row => row.fieldKey === 'cardType');
    expect(row?.candidateValue).toBe('GX'); expect(row?.status).toBe('match');
    expect(points({ title: candidate.title, cardType: 'Pokémon' }, target, 'cardType')).toBe(0);
  });
  it('uses a target-owned mechanic alongside Pokémon class without erasing opposing aliases', () => {
    const target = duoTarget({ cardType: 'Pokémon', mechanic: 'GX' });
    expect(points({ title: duoCandidate().title, cardType: 'GX' }, target, 'cardType')).toBe(10);
    expect(points({ title: duoCandidate().title, cardType: 'GX', fullItemDetails: { mechanic: 'VMAX' } }, target, 'cardType')).toBe(0);
  });
});

describe('reported Pokémon card161 out of181 native comparison', () => {
  const title = '2019 Pokemon Magikarp & Wailord GX 161/181 Sm-Team Up Holo PSA 10';
  it.each([
    ['161', { cardNumber: '161/181' }],
    ['161/181', { cardNumber: '161' }],
    ['161', {}],
  ])('awards the existing15 number points for %s with original/title evidence %j', (cardNumber, original) => {
    const target = duoTarget({ cardNumber }), candidate = { title, ...original };
    const before = JSON.stringify({ target, candidate });
    const score = pokemonVisualScore(candidate, target);
    expect(points(candidate, target, 'cardNumber')).toBe(15);
    expect(score.awards.filter(a => a.field === 'cardNumber')).toHaveLength(1);
    const row = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards }).find(r => r.fieldKey === 'cardNumber');
    expect(row?.status).toBe('match');
    expect(row?.rankingContribution?.awardedPoints).toBe(15);
    expect(row?.titleDerivedValue).toContain('161/181');
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });
  it('preserves original fraction, title witness and Card Number Match while the screenshot Normal/Holo finish still holds', () => {
    const target = duoTarget(), candidate = { title, sourceId: 'ebay_active', fullItemDetails: {
      cardName: 'Magikarp & Wailord GX', cardNumber: '161/181', setName: 'Sm-Team Up',
      language: 'English', finish: 'Holo', cardType: 'Pokémon', rarity: 'Ultra Rare',
    } };
    const before = JSON.stringify(candidate), score = pokemonVisualScore(candidate, target);
    const row = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards }).find(r => r.fieldKey === 'cardNumber');
    expect(points(candidate, target, 'cardNumber')).toBe(15);
    expect(row?.candidateValue).toBe('161/181');
    expect(row?.status).toBe('match');
    expect(row?.rankingContribution?.awardedPoints).toBe(15);
    expect(findMaterialMetadataConflicts(target, candidate).some(c => c.field === 'finish')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], target)).toHaveLength(1);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it.each([
    { cardNumber: '162/181' }, { cardNumber: '161/182' },
    { cardNumber: '161/181', customCardNumber: '161/182' },
  ])('keeps genuine opposing original number evidence unawarded and held: %j', original => {
    const target = duoTarget({ cardNumber: '161/181' }), candidate = { title, ...original };
    expect(points(candidate, target, 'cardNumber')).toBe(0);
    expect(findMaterialMetadataConflicts(target, candidate).some(c => c.field === 'cardNumber')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], target).length).toBeGreaterThan(0);
  });
});

describe('approved Pokémon audit native scoring and diagnostics', () => {
  it('maps Year Manufactured with immutable original aspect evidence', () => {
    const candidate = { title: 'Pokémon Booster Box', localizedAspects: [{ name: 'Year Manufactured', value: '1999' }] };
    const before = JSON.stringify(candidate);
    expect(extractCandidateStructuredMetadata(candidate).manufactureYear).toBe('1999');
    expect(points(candidate, box(), 'year')).toBe(10);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('uses Unicode franchise, supported year and target-title language without lowering the 60 floor', () => {
    const candidate = { title: 'Wizards of the Coast Pokémon TCG Base Set 1st Edition English Booster Box', localizedAspects: [{ name: 'Year Manufactured', value: '1999' }, { name: 'Language', value: 'English' }, { name: 'Number of Boxes', value: '1' }], condition: 'New/Factory Sealed' };
    const score = pokemonVisualScore(candidate, box());
    expect(points(candidate, box(), 'productName')).toBe(15);
    expect(points(candidate, box(), 'year')).toBe(10);
    expect(points(candidate, box(), 'language')).toBeGreaterThan(0);
    expect(score.score).toBeGreaterThanOrEqual(60);
    expect(isMultiItemLot(candidate, box())).toBe(false);
  });
  it('does not erase an opposing original manufacture-year alias', () => {
    const candidate = { title: '1999 Pokémon Booster Box', year: '1999', localizedAspects: [{ name: 'Year Manufactured', value: '2000' }] };
    expect(points(candidate, box(), 'year')).toBe(0);
    expect(findMaterialMetadataConflicts(box(), candidate).some(c => /year/i.test(c.field))).toBe(true);
  });
  it('keeps target-title language opposed by an independent original target language', () => {
    const target = buildVisualTargetMetadata({ title: 'English Pokémon Booster Box', category: 'pokemon', itemType: 'unopened_product', fullItemDetails: { language: 'Japanese' } });
    expect(points({ title: 'English Pokémon Booster Box', language: 'English' }, target, 'language')).toBe(0);
  });
  it('does not turn Base Set membership or a PSA grade into multi-item quantity', () => {
    const candidate = { title: 'PSA 10 2022 Charizard V Brilliant Stars #154 Pokemon Base Set reference' };
    expect(isMultiItemLot(candidate, single())).toBe(false);
    expect(multiItemLotReason(candidate, single())).toBeNull();
  });
  it('keeps actual two-card and two-box offers restricted', () => {
    expect(isMultiItemLot({ title: 'Lot of 2 Charizard V #154 PSA 10 cards' }, single())).toBe(true);
    expect(isMultiItemLot({ title: 'Pokemon Base Set Booster Box 36 packs', itemCount: 2 }, box())).toBe(true);
  });
  it('does not compare the name suffix V or artwork Full Art to a competing species or foil finish', () => {
    const candidate = { title: '2022 Pokemon Brilliant Stars Charizard V #154/172 PSA 10 English', cardName: 'FULL ART/CHARIZARD V', finish: 'Holo' };
    expect(findMaterialMetadataConflicts(single(), candidate).filter(c => /cardName|finish/.test(c.field))).toEqual([]);
    expect(points(candidate, single(), 'cardName')).toBeGreaterThan(0);
    const row = buildMetadataFieldComparisons(single(), candidate).find(r => r.fieldKey === 'cardName');
    expect(row?.status).not.toBe('different');
  });
  it('preserves VMAX, opposing species, reverse holo, grade and grader controls', () => {
    for (const candidate of [
      { title: '2022 Charizard VMAX #154 PSA 10', cardName: 'Charizard VMAX' },
      { title: '2022 Blastoise V #154 PSA 10', cardName: 'Blastoise V' },
      { title: '2022 Charizard V #154 PSA 9', grade: '9' },
      { title: '2022 Charizard V #154 BGS 10', gradingCompany: 'BGS' },
    ]) expect(findMaterialMetadataConflicts(single(), candidate).length).toBeGreaterThan(0);
    expect(findMaterialMetadataConflicts(single({ finishVariant: 'Holo' }), { title: 'Charizard', finish: 'Reverse Holo' }).some(c => /finish/i.test(c.field))).toBe(true);
  });
  it('uses the Character aspect value, not its carrier label, as native name evidence', () => {
    const candidate = { title: '2022 Pokemon Charizard V #154 Brilliant Stars PSA 10 English', localizedAspects: [{ name: 'Character', value: 'FULL ART/CHARIZARD V' }] };
    const before = JSON.stringify(candidate);
    expect(points(candidate, single(), 'cardName')).toBe(20);
    expect(findMaterialMetadataConflicts(single(), candidate).filter(c => /cardName/.test(c.field))).toEqual([]);
    const row = buildMetadataFieldComparisons(single(), candidate).find(r => r.fieldKey === 'cardName');
    expect(row?.status).not.toBe('different');
    expect(JSON.stringify(candidate)).toBe(before);
    expect(points({ ...candidate, cardName: 'Blastoise V' }, single(), 'cardName')).toBe(0);
    expect(findMaterialMetadataConflicts(single(), { ...candidate, cardName: 'Blastoise V' }).length).toBeGreaterThan(0);
  });
  it('awards the existing grader points once for the expanded PSA name and retains PSA/DNA opposition', () => {
    const candidate = { title: '2022 Charizard V #154 English PSA 10', gradingCompany: 'Professional Sports Authenticator', certificationCompany: 'PSA', grade: '10' };
    expect(points(candidate, single(), 'gradingCompany')).toBe(5);
    expect(findMaterialMetadataConflicts(single(), candidate).filter(c => /Company|grader/.test(c.field))).toEqual([]);
    expect(findMaterialMetadataConflicts(single(), { ...candidate, gradingCompany: 'PSA/DNA' }).length).toBeGreaterThan(0);
  });
  it('retains canonical PSA and distinct PSA/DNA in final identity extraction', () => {
    const target = extractIdentityState({ category: 'pokemon', title: 'Charizard', certificationCompany: 'PSA', grade: '10' });
    const candidate = extractIdentityState({ actualCategory: 'pokemon', title: 'Charizard Professional Sports Authenticator 10', itemDetails: JSON.stringify({ gradingCompany: 'Professional Sports Authenticator' }) });
    expect(candidate.grader).toBe('psa');
    expect(candidate.grade).toBe('10');
    expect(identityStateConflicts(target, candidate, false, 'pokemon')).toEqual([]);
    const dna = extractIdentityState({ actualCategory: 'pokemon', title: 'Charizard PSA/DNA 10', certificationCompany: 'PSA/DNA' });
    expect(dna.grader).not.toBe('psa');
    expect(identityStateConflicts(target, dna, false, 'pokemon').join(' ')).toMatch(/grading company differs/);
    expect(extractIdentityState({ actualCategory: 'pokemon', title: 'Charizard PSA 10', itemDetails: JSON.stringify({ gradingCompany: 'BGS', grader: 'PSA' }) }).negativeSignals).toContain('conflicting Pokémon grading companies');
  });
  it.each(['PSA/DNA', 'PSA DNA'])('does not collapse title-only %s into physical PSA at native or final gates', company => {
    const candidate = { title: `2022 Pokemon Brilliant Stars Charizard V #154/172 ${company} 10 English`, cardName: 'Charizard V', cardNumber: '154', setName: 'Brilliant Stars', mechanic: 'V', finish: 'Full Art', language: 'English', grade: '10', isGraded: 'yes' };
    expect(findMaterialMetadataConflicts(single(), candidate).some(c => c.field === 'gradingCompany')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], single()).length).toBeGreaterThan(0);
    expect(points(candidate, single(), 'gradingCompany')).toBe(0);
    const target = extractIdentityState({ category: 'pokemon', title: 'Charizard PSA 10', certificationCompany: 'PSA', grade: '10' });
    const state = extractIdentityState({ actualCategory: 'pokemon', title: candidate.title });
    expect(state.grader).toBe('psa dna');
    expect(identityStateConflicts(target, state, false, 'pokemon').join(' ')).toMatch(/grading company differs/);
  });
  it.each(['pulled from booster box', 'from my collection'])('does not infer an offered product from %s provenance', provenance => {
    const candidate = { title: `2022 Pokemon Brilliant Stars Charizard V #154 PSA 10 English ${provenance}`, cardName: 'Charizard V', cardNumber: '154', setName: 'Brilliant Stars', mechanic: 'V', finish: 'Full Art', language: 'English', grade: '10', gradingCompany: 'PSA' };
    expect(isMultiItemLot(candidate, single())).toBe(false);
    expect(buildDeclaredIdentityReviews([candidate], single())).toEqual([]);
    expect(buildDeclaredIdentityReviews([{ ...candidate, title: candidate.title + ' plus one booster box', lotQuantity: 2 }], single()).length).toBeGreaterThan(0);
  });
  it('does not award mechanic points for independently supplied Pokémon class', () => {
    const candidate = { title: '2022 Pokemon Charizard V #154 PSA 10', cardName: 'FA/CHARIZARD V', cardType: 'Pokémon' };
    expect(findMaterialMetadataConflicts(single(), candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], single())).toEqual([]);
    expect(points(candidate, single(), 'cardName')).toBe(20);
    expect(points(candidate, single(), 'cardType')).toBe(0);
  });
  it('does not let an extra original Certification Company row recreate a false rendered grader hold', () => {
    const row = withMetadataFieldComparisons(single(), { title: '2022 Charizard V #154 PSA 10 English', sourceId: 'ebay_active', grade: '10', gradingCompany: 'Professional Sports Authenticator', visualReviewStatus: 'not_reviewed', visualRequirement: 'required', valuationEligible: false });
    expect(row.metadataFieldComparisons?.filter(f => /gradingCompany|certificationCompany/.test(f.fieldKey ?? '')).every(f => f.status === 'match')).toBe(true);
    expect(candidateFinalDecision(row).code).not.toBe('ACTIVE_GRADING_CONFLICT');
    expect(candidateFinalDecision(row).label).not.toMatch(/^MATCH CONFIRMED/);
    const different = withMetadataFieldComparisons(single(), { ...row, gradingCompany: 'PSA/DNA' });
    expect(different.metadataFieldComparisons?.some(f => /gradingCompany|certificationCompany/.test(f.fieldKey ?? '') && f.status === 'different')).toBe(true);
  });
  it('does not reintroduce enclosed box contents as a final transaction lot', () => {
    const state = extractIdentityState({ actualCategory: 'pokemon', itemType: 'unopened_product', title: '1999 Pokemon Base Set Booster Box 36 packs 360 cards', itemDetails: JSON.stringify({ numberOfBoxes: 1, numberOfPacks: 36 }) });
    expect(state.lot).toBe(false);
    expect(state.transactionQuantity).toBe(1);
    expect(state.negativeSignals).not.toContain('lot/bundle');
    expect(extractIdentityState({ actualCategory: 'pokemon', itemType: 'unopened_product', title: '1999 Pokemon Base Set Booster Box 36 packs', itemDetails: JSON.stringify({ numberOfBoxes: 2 }) }).lot).toBe(true);
  });
  it('keeps one sealed Pokémon tin or box eligible while preserving explicit displays and quantities', () => {
    const tinTarget = buildVisualTargetMetadata({ title: 'Pokémon GO Eevee Mini Tin', category: 'pokemon', itemType: 'unopened_product', fullItemDetails: { productType: 'Tin', quantity: '1' } });
    const boxTarget = buildVisualTargetMetadata({ title: 'Scarlet & Violet Stellar Crown Booster Box', category: 'pokemon', itemType: 'unopened_product', fullItemDetails: { productType: 'Booster Box', quantity: '1' } });
    expect(isMultiItemLot({ title: 'Pokémon GO Eevee Mini Tin Booster Pack Sealed', itemType: 'unopened_product' }, tinTarget)).toBe(false);
    expect(isMultiItemLot({ title: 'Scarlet & Violet Base Set Build & Battle Box New Factory Sealed', itemType: 'unopened_product' }, boxTarget)).toBe(false);
    expect(isMultiItemLot({ title: 'Sealed Stellar Crown Booster Box 36 Packs', itemType: 'unopened_product' }, boxTarget)).toBe(false);
    expect(isMultiItemLot({ title: 'Pokémon GO Mini-Tin Display Box (10 Mini Tins)' }, tinTarget)).toBe(true);
    expect(isMultiItemLot({ title: 'Scarlet & Violet Booster Box', quantity: 2 }, boxTarget)).toBe(true);
    expect(isMultiItemLot({ title: 'Scarlet & Violet Booster Box Case Sealed' }, boxTarget)).toBe(true);
  });
  it('treats provider card counts as enclosed contents for one configured box', () => {
    const target = buildVisualTargetMetadata({ title: 'Pokémon GO Eevee Mini Tin', category: 'pokemon', itemType: 'unopened_product', fullItemDetails: { productType: 'Tin', quantity: '1' } });
    const candidate = {
      title: 'Pokemon Trading Card Game Pokémon GO EEVEE Mini Tin Booster Pack Sealed',
      localizedAspects: [
        { name: 'Configuration', value: 'Box' },
        { name: 'Number of Cards', value: '20' },
        { name: 'Language', value: 'English' },
      ],
    };
    expect(isMultiItemLot(candidate, target)).toBe(false);
  });
  it('does not turn malformed one-box provider details into a lot without restrictive wording', () => {
    const target = buildVisualTargetMetadata({ title: 'Scarlet & Violet Stellar Crown Booster Box', category: 'pokemon', itemType: 'unopened_product', fullItemDetails: { productType: 'Booster Box', quantity: '1' } });
    const candidate = {
      title: 'Pokémon TCG Scarlet & Violet Stellar Crown Booster Box Sealed',
      localizedAspects: [{ name: 'Configuration', value: 'Box' }, { name: 'Number of Boxes', value: '1' }],
      itemDetails: '{malformed',
    };
    expect(isMultiItemLot(candidate, target)).toBe(false);
    expect(isMultiItemLot({ ...candidate, title: 'Empty Booster Box Only' }, target)).toBe(true);
  });
  it('matches only constrained Pokémon release aliases and preserves unrelated set conflicts', () => {
    expect(comparePokemonMetadataField('setName', 'Scarlet & Violet', 'Scarlet & Violet Base Set')).toBe('match');
    expect(comparePokemonMetadataField('setName', 'Scarlet & Violet—Stellar Crown', 'Stellar Crown')).toBe('match');
    expect(comparePokemonMetadataField('setName', 'Shining Fates Shiny Vault', 'Sword & Shield Shining Fates')).toBe('match');
    expect(comparePokemonMetadataField('setName', 'Base Set', 'Base')).toBe('match');
    expect(comparePokemonMetadataField('setName', 'Stellar Crown', 'Temporal Forces')).toBe('conflict');
  });
  it('treats bilingual English and CGC labels as equivalent without merging true conflicts', () => {
    expect(comparePokemonMetadataField('language', 'English', 'English(英语)')).toBe('match');
    expect(comparePokemonMetadataField('language', 'English', 'German')).toBe('conflict');
    expect(canonicalPokemonGradingCompany('CGC Cards')).toBe('cgc');
    expect(comparePokemonMetadataField('gradingCompany', 'CGC', 'CGC Cards')).toBe('match');
    expect(comparePokemonMetadataField('gradingCompany', 'CGC', 'BGS')).toBe('conflict');
  });
  it('does not turn generic Pokémon category labels into card-type conflicts', () => {
    expect(comparePokemonMetadataField('cardType', 'Regular', 'Pokémon')).toBe('independent');
    expect(comparePokemonMetadataField('cardType', 'VMAX', 'GX')).toBe('conflict');
  });
});
