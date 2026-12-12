import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('No live model in policy regression'); }) }));
import { isExplicitMultiItemListing, isSportsCardSerialOrParallelNotation } from '../shared/testAiMarketplaceCandidate';
import { hasStrongVisualContradiction } from '../shared/testAiHighScoreAdmission';
import { hasHardVisualIdentityConflict, prepareUniversalVisualCandidates } from './testAiVisualSourceFilter';

const metadata = 'title=1985 Mark McGwire Topps Rookie; category=sports_cards; itemType=single_card; grade=10; certificationCompany=PSA; fullItemDetails={"quantity":1,"isGraded":"Yes"}';
const title = 'PSA 10 CENTERED DEAD +50/50+ 1985 TOPPS USA MARK McGWIRE ROOKIE SWEET CARD!';
const presentation = {
  field: 'grading label text', targetObservation: 'PSA label identifies 1985 Topps Mark McGwire #401.',
  candidateObservation: 'PSA label also includes 84 USA BASEBALL TEAM.',
  impact: 'Non-material label presentation; the card identity and grade match.',
};
const specimen = { field: 'certification number', targetObservation: '11111111', candidateObservation: '22222222',
  impact: 'Different specimen numbers; not a collectible identity conflict.' };
const evidence = { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
  numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true };
const review = (differences: any[], patch: any = {}) => ({ candidateIndex: 0, verdict: 'match' as const,
  confidence: 'high' as const, rationale: 'Same card identity, PSA grader and numeric grade.',
  visualEvidence: { ...evidence }, visualDifferences: differences, ...patch });

describe('Sports Card notation and presentation cross-gate policy', () => {
  it.each(['+50/50+', '/50+50/'])('recognizes %s and ignores only the authorized count aliases', notation => {
    const current = title.replace('+50/50+', notation);
    expect(isSportsCardSerialOrParallelNotation(current, metadata)).toBe(true);
    const row = { title: current, quantity: 2, lotQuantity: 2, itemCount: 2, numberOfItems: 2,
      itemDetails: { quantity: 2, lotQuantity: 2, itemCount: 2, numberOfItems: 2 } };
    expect(isExplicitMultiItemListing(row, metadata)).toBe(false);
    expect(prepareUniversalVisualCandidates([row], metadata).contextReasons.size).toBe(0);
  });
  it.each(['lot of 2', 'bundle', 'multipack', 'collection of 2', 'set of 2'])('preserves genuine %s title evidence', suffix => {
    expect(isExplicitMultiItemListing({ title: `${title} ${suffix}` }, metadata)).toBe(true);
  });
  it.each(['bundle', 'lot', 'multipack', 'collection'])('preserves structured %s form', saleForm => {
    expect(isExplicitMultiItemListing({ title, saleForm, quantity: 2 }, metadata)).toBe(true);
  });
  it('does not let centering notation hide an independent three-card number list', () => {
    expect(isExplicitMultiItemListing({ title: `${title} #401 + #402 + #403` }, metadata)).toBe(true);
  });
  it.each([{ isLot: true }, { isSet: true }, { bundle: true }, { items: [{ id: 1 }, { id: 2 }] }])('preserves explicit multi-item payload %j', fields => {
    expect(isExplicitMultiItemListing({ title, ...fields }, metadata)).toBe(true);
    expect(isExplicitMultiItemListing({ title, itemDetails: fields }, metadata)).toBe(true);
  });
  it.each(['comics', 'pokemon', 'coins', 'vintage_toys'])('does not extend count exceptions into %s', category => {
    const target = metadata.replace('category=sports_cards', `category=${category}`);
    expect(isSportsCardSerialOrParallelNotation(title, target)).toBe(false);
    expect(isExplicitMultiItemListing({ title, quantity: 2 }, target)).toBe(true);
  });
  it('does not extend single-card notation into a Sports Card set target', () => {
    const target = metadata.replace('itemType=single_card', 'itemType=card_set');
    expect(isSportsCardSerialOrParallelNotation(title, target)).toBe(false);
    expect(isExplicitMultiItemListing({ title, quantity: 2 }, target)).toBe(true);
  });
  it('does not treat a factory-set product as a lot when the target is also a Sports Card set', () => {
    const target = metadata.replace('itemType=single_card', 'itemType=card_set');
    expect(isExplicitMultiItemListing({ title: '1985 Topps Traded Baseball Complete Factory Set: Worn Box' }, target)).toBe(false);
    expect(isExplicitMultiItemListing({ title: '1985 Topps Traded Factory Set BCE Type Intact' }, target)).toBe(false);
    expect(isExplicitMultiItemListing({ title: '1985 Topps Traded Set of 2' }, target)).toBe(true);
    expect(isExplicitMultiItemListing({ title: 'Lot of 2 1985 Topps Traded Sets' }, target)).toBe(true);
  });
  it('keeps a non-material label harmless beside an unrelated specimen number', () => {
    const differences = [presentation, specimen];
    expect(hasStrongVisualContradiction(differences)).toBe(false);
    expect(hasHardVisualIdentityConflict(review(differences), metadata)).toBe(false);
  });
  it.each(['identityMatches', 'artworkMatches', 'rawOrLooseVisible'])('preserves genuine deciding %s contradictions', key => {
    expect(hasHardVisualIdentityConflict(review([presentation, specimen], {
      visualEvidence: { ...evidence, [key]: key === 'rawOrLooseVisible' },
    }), metadata)).toBe(true);
  });
  it.each([
    { field: 'numeric grade', targetObservation: 'PSA GEM MT 10', candidateObservation: 'PSA NM 7', impact: 'Material grade mismatch' },
    { field: 'grader', targetObservation: 'PSA', candidateObservation: 'SGC', impact: 'Grading company mismatch' },
    { field: 'card identity', targetObservation: 'Mark McGwire #401', candidateObservation: 'Jose Canseco #620', impact: 'Material identity mismatch' },
    { field: 'label designation', targetObservation: 'PSA GEM MT 10', candidateObservation: 'PSA 10 OC', impact: 'Material designation mismatch' },
    { field: 'edition', targetObservation: 'Regular Topps', candidateObservation: 'Topps Tiffany', impact: 'Material edition mismatch' },
  ])('does not let a presentation observation conceal a genuine $field conflict', difference => {
    expect(hasHardVisualIdentityConflict(review([presentation, specimen, difference]), metadata)).toBe(true);
    expect(hasStrongVisualContradiction([presentation, specimen, difference])).toBe(true);
  });
});
