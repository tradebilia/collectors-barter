import { describe, expect, it, vi, afterEach } from 'vitest';
import fixtures from './fixtures/sports-card-audit-confirmed.json';
import { buildVisualTargetMetadata, buildDeclaredIdentityReviews, buildMetadataFieldComparisons, prepareUniversalVisualCandidates, multiItemLotReason, sportsCardSingleVisualScore, sportsCardSetVisualScore, sportsCardAdmissionInstruction } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { assessSportsCardOfferedProduct } from '../shared/testAiSportsCardOfferedProduct';
import { assessSportsCardAutograph, assessSportsCardSeal } from '../shared/testAiSportsCardSubjectEvidence';
import { parseSportsCardNumberFromTitle, assessSportsCardSerialFromTitle } from '../shared/testAiSportsCardTitleEvidence';
import { isExplicitMultiItemListing, extractMarketplaceLotQuantity } from '../shared/testAiMarketplaceCandidate';

// No internal function mocks: an unexpected network request is always denied.
const deny = () => { throw new Error('External I/O denied in core-admission regression'); };
vi.stubGlobal('fetch', deny);
afterEach(() => { vi.stubGlobal('fetch', deny); });
const target = (details: Record<string, unknown> = {}, itemType = 'single_card', title = '1980 Topps Rickey Henderson Rookie') => buildVisualTargetMetadata({ category: 'sports_cards', itemType, title, fullItemDetails: { player: 'Rickey Henderson', year: '1980', manufacturer: 'Topps', setName: 'Topps', cardNumber: '482', ...details } });
const originalFixture = (id: string) => {
  const fixture = fixtures.records.find(row => row.fixtureId === id)!;
  const candidate: Record<string, unknown> = { ...fixture.candidate };
  // The portable fixture retains physical provider bodies separately, not fabricated gate outputs.
  const originals = fixture.candidate.providerFacts.map(fact => fact.fields);
  for (const raw of originals) for (const [key, value] of Object.entries(raw)) if (candidate[key] === undefined) candidate[key] = value;
  return { fixture, candidate, metadata: buildVisualTargetMetadata({ ...fixture.target, fullItemDetails: fixture.target.itemDetails }) };
};

describe('Sports Card audit connected core admission', () => {
  it.each(['SC-150', 'SC-163', 'SC-164', 'SC-202', 'SC-193'])('preserves original fixture %s across connected parsers and admission', id => {
    const { candidate, metadata } = originalFixture(id), before = structuredClone(candidate);
    expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(0);
    expect(multiItemLotReason(candidate, metadata)).toBeNull();
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    buildMetadataFieldComparisons(metadata, candidate);
    expect(candidate).toEqual(before);
  });
  it('owns complete-set members and internal counts without inventing transaction quantity', () => {
    const metadata = target({ player: undefined, cardNumber: undefined }, 'card_set', '1980 Topps Complete Set');
    const candidate = { title: '1980 Topps Complete Set 726 Cards including Rickey Henderson Rookie Card #482', description: 'Offered is the complete set.' };
    const offered = assessSportsCardOfferedProduct({ ...candidate, category: 'sports_cards' });
    expect(offered.form).toBe('card_set');
    expect(offered.transactionQuantity).toBeNull();
    expect(isExplicitMultiItemListing(candidate, metadata)).toBe(false);
    expect(extractMarketplaceLotQuantity(candidate.title, metadata)).toBeNull();
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
  });
  it.each([{ quantity: 2 }, { itemDetails: { quantity: 2 } }, { itemDetails: { product: 'Single' } }, { items: [{ id: 'a' }, { id: 'b' }] }])('retains independent counts/forms/items for sets: %j', original => {
    const metadata = target({}, 'card_set');
    const candidate = { title: '1980 Topps Complete Set 726 Cards', ...original };
    expect(multiItemLotReason(candidate, metadata)).not.toBeNull();
  });
  it('does not reinterpret provenance as a lot or force a review result', () => {
    const candidate = { title: '1980 Topps #482 Rickey Henderson Rookie Card PSA 7 - The Nightfall Collection', description: 'This example is from the Nightfall Collection. The one here offered is the illustrated card.' };
    const metadata = target({ isGraded: 'Yes', grade: '7', certificationCompany: 'PSA' });
    expect(multiItemLotReason(candidate, metadata)).toBeNull();
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(sportsCardAdmissionInstruction(metadata, candidate)).toContain('not pixel evidence or verdict');
  });
  it('uses structured autograph Yes independent of target title wording and rejects opposing aliases', () => {
    const metadata = target({ autograph: 'Yes' });
    const signed = { title: '1980 Topps Rickey Henderson #482 Signed', itemDetails: { autograph: 'Yes' } };
    expect(buildDeclaredIdentityReviews([signed], metadata)).toEqual([]);
    expect(sportsCardSingleVisualScore(signed, metadata).awards).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'autographStatus', awardedPoints: 3 })]));
    const opposing = { ...signed, structuredMetadata: { autograph: 'No' } };
    expect(buildDeclaredIdentityReviews([opposing], metadata)).not.toEqual([]);
    expect(sportsCardSingleVisualScore(opposing, metadata).awards.some(a => a.field === 'autographStatus')).toBe(false);
  });
  it('authentication labels and shipping are not autograph claims and absence earns no feature points', () => {
    const metadata = target({ autograph: 'No', serialNumbered: 'No' });
    const candidate = { title: '1980 Topps Rickey Henderson #482', itemDetails: { autographAuthentication: 'PSA/DNA' }, description: 'Signature confirmation required for shipment.' };
    expect(assessSportsCardAutograph({ ...candidate, raw: candidate, category: 'sports_cards' }).state).toBe('unknown');
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(sportsCardSingleVisualScore(candidate, metadata).awards.some(a => ['autographStatus', 'serialNumberedStatus'].includes(a.field))).toBe(false);
  });
  it.each(['Used', 'Pre-Owned'])('does not read %s as unsealed or award a missing seal', condition => {
    const metadata = target({ factorySealed: 'Yes', player: undefined, cardNumber: undefined }, 'card_set', '1980 Topps Complete Set');
    const candidate = { title: '1980 Topps Complete Set', condition };
    expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(0);
    expect(sportsCardSetVisualScore(candidate, metadata).awards.some(a => a.field === 'factorySealed')).toBe(false);
    expect(buildMetadataFieldComparisons(metadata, candidate).find(r => r.fieldKey === 'factorySealed')).toMatchObject({ candidateValue: 'Unknown', status: 'unknown' });
  });
  it('retains genuine opened seals and independent opposing originals', () => {
    const metadata = target({ factorySealed: 'Yes', player: undefined, cardNumber: undefined }, 'card_set');
    for (const candidate of [{ title: '1980 Topps Complete Set', description: 'This set was opened.' }, { title: '1980 Topps Complete Set Factory Sealed', itemDetails: { factorySealed: 'No' } }]) {
      expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(1);
      expect(buildDeclaredIdentityReviews([candidate], metadata)).not.toEqual([]);
    }
    expect(assessSportsCardSeal({ title: '1980 Topps Complete Set', description: 'This set has never been opened.', category: 'sports_cards' }).state).toBe('unknown');
  });
  it('PSA expanded company and contextual NM7 agree but physical grade opposites survive', () => {
    const metadata = target({ grade: '7.00', certificationCompany: 'PSA', isGraded: 'Yes' });
    const candidate = { title: '1980 Topps #482 Rickey Henderson PSA NM 7', itemDetails: { gradingCompany: 'Professional Sports Authenticator (PSA)' } };
    expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(0);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(sportsCardSingleVisualScore(candidate, metadata).awards).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'grade', awardedPoints: 10 }), expect.objectContaining({ field: 'gradingCompany', awardedPoints: 10 })]));
    expect(buildDeclaredIdentityReviews([{ ...candidate, structuredMetadata: { grade: '8' } }], metadata)).not.toEqual([]);
  });
  it('PSA/DNA autograph grade and f5 do not become physical card grades', () => {
    const metadata = target({ grade: '7', certificationCompany: 'PSA', isGraded: 'Yes' });
    for (const title of ['1980 Topps Rickey Henderson #482 PSA/DNA GEM MT 10', '1980 Topps Rickey Henderson #482 (f5)']) {
      const candidate = { title };
      expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === 'grade')).toBe(false);
      expect(sportsCardSingleVisualScore(candidate, metadata).awards.some(a => a.field === 'grade')).toBe(false);
    }
  });
  it('leading enumeration yields to candidate card clause but independent card-number alias still conflicts', () => {
    const metadata = target();
    const candidate = { title: '#4 1980 Topps #482 Rickey Henderson Rookie Card' };
    expect(parseSportsCardNumberFromTitle(candidate.title)).toBe('482');
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(sportsCardSingleVisualScore(candidate, metadata).awards.some(a => a.field === 'cardNumber')).toBe(true);
    expect(buildDeclaredIdentityReviews([{ ...candidate, itemDetails: { cardNumber: '4' } }], metadata)).not.toEqual([]);
    expect(parseSportsCardNumberFromTitle('Rickey Henderson Rookie Card 1989')).toBeNull();
    expect(parseSportsCardNumberFromTitle('Rickey Henderson #1989')).toBe('1989');
  });
  it('season-only fractions leave serial Unknown and keep the genuine marked card number', () => {
    const metadata = buildVisualTargetMetadata({ category: 'sports_cards', itemType: 'single_card', title: 'Michael Jordan Rookie', fullItemDetails: { player: 'Michael Jordan', year: '1986', sport: 'Basketball', manufacturer: 'Fleer', setName: 'Fleer', cardNumber: '57', serialNumbered: 'No' } });
    const candidate = { title: '1986/87 Fleer #57 Michael Jordan Rookie Card' };
    expect(assessSportsCardSerialFromTitle(candidate.title).state).toBe('unknown');
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    const awards = sportsCardSingleVisualScore(candidate, metadata).awards;
    expect(awards.some(a => a.field === 'serialNumberedStatus')).toBe(false);
    expect(awards.some(a => a.field === 'cardNumber')).toBe(true);
    expect(buildDeclaredIdentityReviews([{ title: candidate.title + ' Serial Numbered 23/99' }], metadata)).not.toEqual([]);
  });
  it('generic set and athlete role metadata are not named identities; mixed sports remain discrepancies', () => {
    const metadata = target({ sport: 'Baseball' });
    const candidate = { title: '1980 Topps #482 Rickey Henderson', itemDetails: { setName: 'Complete Set', athleteRole: 'Star Rookie', player: 'Rickey Henderson Star Rookie', sport: 'MLB' } };
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    const mixed = { ...candidate, itemDetails: { sport: ['Baseball', 'Basketball'] } };
    expect(findMaterialMetadataConflicts(metadata, mixed).some(c => c.field === 'sport')).toBe(true);
  });
  it('Unknown set target grading is never invented raw; explicit opposing set states remain restrictive', () => {
    const metadata = target({ isGraded: 'Unknown', player: undefined, cardNumber: undefined }, 'card_set', '1980 Topps Complete Set');
    const candidate = { title: '1980 Topps Complete Set SGC', description: 'The set includes individually graded examples.' };
    expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(0);
    expect(determineExplicitGradingState({ isGraded: 'Unknown' }, { category: 'sports_cards', itemType: 'card_set' }).state).toBe('unknown');
    expect(buildDeclaredIdentityReviews([{ title: '1980 Topps Complete Set', isGraded: 'Yes' }], target({ isGraded: 'No', player: undefined, cardNumber: undefined }, 'card_set'))).not.toEqual([]);
  });
});
