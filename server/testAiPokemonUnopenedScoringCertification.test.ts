import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn() }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
import {
  buildVisualTargetMetadata, pokemonVisualScore, buildMetadataFieldComparisons,
  buildDeclaredIdentityReviews, explicitGradingStateConflict, prepareUniversalVisualCandidates,
  conservativeGradedVisualReviews, reconcileStructuredVisualReview, hasHardVisualIdentityConflict,
  filterVisualSourceCandidates, type VisualSourceReview,
} from './testAiVisualSourceFilter';

const target = (details: Record<string, unknown> = {}, input: Record<string, unknown> = {}) => buildVisualTargetMetadata({
  title: 'Pokemon Scarlet & Violet Build & Battle Box', category: 'pokemon', itemType: 'unopened_product',
  fullItemDetails: { productType: 'Build & Battle Box', ...details }, ...input,
});
const points = (candidate: Record<string, unknown>, metadata: string, field = 'productType') =>
  pokemonVisualScore(candidate, metadata).awards.filter(a => a.field === field).reduce((sum, a) => sum + a.awardedPoints, 0);
const review = (patch: Partial<VisualSourceReview> = {}): VisualSourceReview => ({ candidateIndex: 0,
  finalDecision: 'match', verdict: 'match', confidence: 'high', rationale: 'Same actual sealed offered product confirmed.',
  visualDifferences: [], visualEvidence: { identityMatches: true, artworkMatches: true,
    slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
    gradeMatches: false, rawOrLooseVisible: true, dateMatches: true, varietyMatches: true }, ...patch });
const reply = (value: unknown) => ({ choices: [{ message: { content: JSON.stringify({ reviews: [value] }) } }] });
beforeEach(() => { vi.clearAllMocks(); offline.model.mockReset(); offline.fetch.mockImplementation(() => { throw new Error('Offline regressions forbid network'); }); vi.stubGlobal('fetch', offline.fetch); });
afterEach(() => { expect(offline.fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe('candidate-owned Pokémon unopened product type twenty-point owner', () => {
  it.each(['Build & Battle Box', 'Build and Battle Box', 'Build-and-Battle Box', 'Build&Battle Box', 'Build & Battle-Box'])('recognizes title-only %s without target echo, provider mutation or duplicate credit', form => {
    const candidate = { title: `Pokemon Scarlet & Violet ${form} Factory Sealed`, productType: 'Unknown' };
    const before = JSON.stringify(candidate), metadata = target();
    const score = pokemonVisualScore(candidate, metadata);
    expect(points(candidate, metadata)).toBe(20);
    expect(score.awards.filter(a => a.field === 'productType')).toHaveLength(1);
    expect(score.awards.find(a => a.field === 'productType')?.source).toBe('title');
    const row = buildMetadataFieldComparisons(metadata, { ...candidate, metadataScoreAwards: score.awards }).find(r => r.fieldKey === 'productType');
    expect(row?.status).toBe('match'); expect(row?.titleDerivedStatus).toBe('match');
    expect(row?.titleDerivedValue).toMatch(/Build.*Battle/i);
    expect(row?.rankingContribution?.awardedPoints).toBe(20);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it.each(['Booster Box', 'Booster Pack', 'Elite Trainer Box', 'Collection Box', 'Blaster Box', 'Tin', 'Premium Collection'])('retains title-only twenty points for the existing %s form', form => {
    expect(points({ title: `Pokemon ${form} Sealed` }, target({ productType: form }))).toBe(20);
  });
  it('uses equivalent structured agreement once and retains its original witness', () => {
    const candidate = { title: 'Pokemon Build & Battle Box', productType: 'Build and Battle Box', fullItemDetails: { productConfiguration: 'Build & Battle Box' } };
    const metadata = target(), score = pokemonVisualScore(candidate, metadata);
    expect(points(candidate, metadata)).toBe(20); expect(score.awards.filter(a => a.field === 'productType')).toHaveLength(1);
    expect(score.awards.find(a => a.field === 'productType')?.source).toBe('structured');
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, candidate).find(r => r.fieldKey === 'productType')?.status).toBe('match');
  });
  it.each([
    { productType: 'Booster Box' },
    { productType: 'Build & Battle Box', fullItemDetails: { productConfiguration: 'Booster Pack' } },
    { productType: 'Build & Battle Box', localizedAspects: [{ name: 'Product Type', value: 'Elite Trainer Box' }] },
    { productType: 'Build & Battle Box', format: 'Tin' },
  ])('cannot erase genuine original product-type opposition: %j', original => {
    const candidate = { title: 'Pokemon Build & Battle Box', ...original }, metadata = target();
    expect(points(candidate, metadata)).toBe(0);
    expect(buildDeclaredIdentityReviews([candidate], metadata).length).toBeGreaterThan(0);
    expect(buildMetadataFieldComparisons(metadata, candidate).find(r => r.fieldKey === 'productType')?.status).toBe('different');
  });
  it.each([
    'Not a Build & Battle Box', 'Build and Battle Box?', 'Maybe Build & Battle Box',
    'Build & Battle Box empty packaging only', 'Build & Battle Box artwork reference',
    'Card pulled from Build & Battle Box', 'Build & Battle Box replacement wrapper',
    'Loose packs from Build & Battle Box', 'Build & Battle Box plus loose booster packs',
    'Build & Battle Box or Booster Box choose one', 'Build & Battle Box style protector',
    'Build & Battle Box unknown product type', 'Pokemon PRISTINE card',
  ])('does not award product twenty for unsafe or reference title: %s', title => {
    expect(points({ title }, target())).toBe(0);
  });
  it.each([{ productType: { arbitrary: 'Build & Battle Box' } }, { productType: 'Unverified form' }, { productType: 'Build & Battle Box / Booster Box' }])('does not fill unresolved structured product type from an affirmative title: %j', original => {
    expect(points({ title: 'Pokemon Build & Battle Box', ...original }, target())).toBe(0);
  });
  it('does not copy Product Type20 from transported comparison Match or the target title', () => {
    expect(points({ title: 'Pokemon product', metadataFieldComparisons: [{ fieldKey: 'productType', status: 'match', candidateValue: 'Build & Battle Box' }] }, target())).toBe(0);
    expect(points({ title: 'Pokemon Booster Box Sealed' }, target())).toBe(0);
  });
});

describe('explicit Unopened Product is certification-only in native grading boundaries', () => {
  it.each(['unopened_product', 'Unopened Product', 'unopened-product'])('does not require or award numeric grade/raw state for actual %s target', itemType => {
    const metadata = target({ isGraded: 'no', grade: '10', numericGrade: '9', gradeQualifier: 'OC' }, { itemType, grade: '10', certificationCompany: 'CGC' });
    const candidate = { title: 'Pokemon Build and Battle Box CGC Certified', isGraded: 'yes', grade: '7', gradingCompany: 'CGC' };
    const before = JSON.stringify({ metadata, candidate });
    expect(explicitGradingStateConflict(metadata, candidate)).toBeNull();
    expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(0);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    const score = pokemonVisualScore(candidate, metadata);
    expect(score.awards.some(a => /^(?:grade|numericGrade|isGraded|gradingDetails)$/.test(a.field))).toBe(false);
    expect(points(candidate, metadata)).toBe(20);
    expect(buildMetadataFieldComparisons(metadata, { ...candidate, metadataScoreAwards: score.awards }).some(r => /^(?:grade|numericGrade|isGraded|gradeQualifier)$/.test(r.fieldKey ?? ''))).toBe(false);
    expect(JSON.stringify({ metadata, candidate })).toBe(before);
  });
  it('preserves title-only genuine certification-company opposition without demanding numeric labels', () => {
    const metadata = target({}, {certificationCompany:'CGC'});
    expect(prepareUniversalVisualCandidates([{title:'Pokemon Build & Battle Box PSA Certified'}],metadata).contextReasons.size
      + buildDeclaredIdentityReviews([{title:'Pokemon Build & Battle Box PSA Certified'}],metadata).length).toBeGreaterThan(0);
  });
  it('does not scope a missing actual item type from a productType or sealed hint', () => {
    const metadata = buildVisualTargetMetadata({title:'Pokemon Sealed Product',category:'pokemon',certificationCompany:'PSA',grade:'10',fullItemDetails:{productType:'unopened_product',factorySealed:'yes'}});
    expect(explicitGradingStateConflict(metadata,{title:'Pokemon raw',isGraded:'no'})).toMatch(/Grading state differs/);
  });
  it('does not award numeric company or grade components for certified opened-product legacy facts', () => {
    const metadata = target({}, {certificationCompany:'CGC',grade:'10'});
    const candidate = {title:'Pokemon Build & Battle Box CGC Certified',certificationCompany:'CGC',grade:'10'};
    const score = pokemonVisualScore(candidate,metadata);
    expect(score.awards.some(a=>/^(?:grade|gradingCompany|certificationCompany|isGraded)$/.test(a.field))).toBe(false);
    expect(points(candidate,metadata,'authentication')).toBe(5);
  });
  it('does not pool grade/company into a compensating raw bonus', () => {
    const metadata = target({ isGraded: 'no' }, { isGraded: 'no' }), candidate = { title: 'Pokemon Build & Battle Box raw', isGraded: 'no' };
    expect(points(candidate, metadata, 'isGraded')).toBe(0); expect(points(candidate, metadata, 'grade')).toBe(0);
    expect(pokemonVisualScore(candidate, metadata).score).toBe(20);
  });
  it('preserves certification company opposition and every legacy alias independently', () => {
    const metadata = target({ authenticationCompany: 'CGC', authenticated: 'yes' }, { certificationCompany: 'CGC' });
    for (const patch of [{ gradingCompany: 'PSA' }, { authenticationCompany: 'PSA' },
      { certificationCompany: 'CGC', fullItemDetails: { gradingCompany: 'PSA' } },
      { authenticationCompany: 'CGC', localizedAspects: [{ name: 'Certification Company', value: 'PSA' }] }]) {
      const candidate = { title: 'Pokemon Build & Battle Box', ...patch };
      expect(buildDeclaredIdentityReviews([candidate], metadata).length + prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBeGreaterThan(0);
    }
  });
  it.each([{ title: 'Pokemon Booster Pack Sealed' }, { title: 'Pokemon Build & Battle Box Unsealed' },
    { title: 'Pokemon Build & Battle Box not authenticated', authenticated: 'no' },
    { title: 'Pokemon Build & Battle Box plus 2 loose packs', quantity: 2 }])('preserves independent offered-product, authentication, seal and quantity negative: %j', candidate => {
    const metadata = target({ factorySealed: 'yes', authenticated: 'yes', quantity: 1 });
    expect(buildDeclaredIdentityReviews([candidate], metadata).length + prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBeGreaterThan(0);
  });
  it('keeps actual completed No Match and Inconclusive unchanged, never derives Match from grade-policy scope', () => {
    const metadata = target({}, { certificationCompany: 'CGC' });
    expect(conservativeGradedVisualReviews([review()], [{ title: 'Pokemon Build & Battle Box CGC Certified' }], metadata)[0].verdict).toBe('match');
    for (const decision of ['no_match', 'inconclusive'] as const) expect(reconcileStructuredVisualReview(review({ finalDecision: decision }), metadata).finalDecision).toBe(decision);
    expect(hasHardVisualIdentityConflict(review({ finalDecision: undefined }), metadata)).toBe(false);
    expect(reconcileStructuredVisualReview(review({ visualEvidence: { identityMatches: false } }), metadata).finalDecision).toBe('inconclusive');
  });
  it.each([{ category: 'pokemon', itemType: 'single_card' }, { category: 'sports_cards', itemType: 'single_card' }, { category: 'video_games', itemType: 'game' }, { category: 'pokemon', itemType: '' }])('does not scope individual or missing target type from candidate seal/title: %j', input => {
    const metadata = target({ isGraded: 'yes', factorySealed: 'yes' }, { ...input, grade: '10', certificationCompany: 'PSA' });
    expect(explicitGradingStateConflict(metadata, { title: 'Pokemon sealed Build & Battle Box raw', isGraded: 'no' })).toMatch(/Grading state differs/);
    expect(conservativeGradedVisualReviews([review()], [{ title: 'Pokemon sealed Build & Battle Box' }], metadata)[0].verdict).toBe('unreadable');
  });
  it('sends certification-only instructions and no numeric/raw gate in initial and rebuilt retry prompts', async () => {
    const metadata = target({ productName: 'Pokemon', setName: 'Scarlet & Violet', language: 'English', year: '2023', factorySealed: 'yes' }, { certificationCompany: 'CGC', grade: '10' });
    const candidate = { title: '2023 Pokemon Scarlet & Violet English Build and Battle Box CGC Certified Sealed',
      productName: 'Pokemon', setName: 'Scarlet & Violet', language: 'English', year: '2023', factorySealed: 'yes', certificationCompany: 'CGC',
      imageUrl: 'https://example.test/certification/candidate.jpg', imageUrls: ['https://example.test/certification/candidate.jpg', 'https://example.test/certification/back.jpg'] };
    offline.model.mockResolvedValueOnce(reply(review({ finalDecision: 'inconclusive', verdict: 'unreadable', confidence: 'low', rationale: 'Product identity cannot yet be confirmed.' }))).mockResolvedValue(reply(review()));
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Offline Pokémon', visualProvider: 'openai', targetImageUrl: 'https://example.test/certification/target.jpg', targetMetadata: metadata, listings: [candidate] });
    expect(offline.model.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const [request] of offline.model.mock.calls) {
      const texts = request.messages.flatMap((m: any) => m.content).filter((p: any) => p.type === 'text').map((p: any) => p.text).join('\n');
      expect(texts).toMatch(/UNOPENED PRODUCT CERTIFICATION/i);
      expect(texts).not.toMatch(/First classify the TARGET and CANDIDATE as graded|A graded match requires the first five|numeric or descriptive grade is also mandatory|This second pass is mandatory when the title or metadata indicates a grade/);
      const required = request.response_format.json_schema?.schema.properties.reviews.items.properties.visualEvidence.required ?? [];
      expect(required).not.toContain('numericGradeVisible'); expect(required).not.toContain('slabVisible');
    }
    expect(result.reviews[0]?.finalDecision).toBe('match');
  });
});
