import { afterAll, describe, expect, it, vi } from 'vitest';
const offline = vi.hoisted(() => ({ db: vi.fn(() => { throw new Error('DB denied'); }), model: vi.fn(() => { throw new Error('Model denied'); }), http: vi.fn(() => { throw new Error('HTTP denied'); }) }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'offline-core-review', appId: 'offline' } }));
import { applyVisualSourceReviews, buildVisualTargetMetadata, buildDeclaredIdentityReviews, buildMetadataFieldComparisons, prepareUniversalVisualCandidates, sportsCardSingleVisualScore, sportsCardSetVisualScore, sportsCardSingleVisualCap } from './testAiVisualSourceFilter';
import { assessSportsCardOriginalNamedField, findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { assessSportsCardGrade } from '../shared/testAiGradeComparison';
import { filterSportsCardListingsBySport } from './testAIRouter';
vi.stubGlobal('fetch', offline.http);
afterAll(() => { expect(offline.db).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled(); expect(offline.http).not.toHaveBeenCalled(); });
const target = (details: Record<string, unknown> = {}, type = 'single_card', title = '1980 Topps Rickey Henderson #482 PSA 7') => buildVisualTargetMetadata({ category: 'sports_cards', itemType: type, title, grade: '7', certificationCompany: 'PSA', fullItemDetails: { manufacturer: 'Topps', setName: 'Topps', player: 'Rickey Henderson', cardNumber: '482', year: '1980', ...details } });
const card = { title: '1980 Topps Rickey Henderson #482 PSA 7', grade: '7', certificationCompany: 'PSA' };
const awarded = (candidate: Record<string, unknown>, metadata = target(), field = 'grade') => sportsCardSingleVisualScore(candidate, metadata).awards.some(a => a.field === field);

describe('CORE-1 actual single-card scorer and metadata', () => {
  for (const alias of ['playerName', 'athleteName', 'Player/Athlete']) {
    it.each([{ [alias]: 'Nolan Ryan' }, { itemDetails: { [alias]: 'Nolan Ryan' } }, { localizedAspects: [{ name: alias, value: 'Nolan Ryan' }] }])(`does not award twenty player points over opposing ${alias}: %j`, original => {
      const candidate = { ...card, ...original }, before = JSON.stringify(candidate);
      expect(assessSportsCardOriginalNamedField(target(), candidate, 'player').status).toBe('different');
      expect(findMaterialMetadataConflicts(target(), candidate).some(c => c.field === 'player')).toBe(true);
      expect(awarded(candidate, target(), 'player')).toBe(false);
      expect(buildMetadataFieldComparisons(target(), candidate).find(r => r.fieldKey === 'player')?.status).toBe('different');
      expect(JSON.stringify(candidate)).toBe(before);
    });
    it(`retains existing twenty player points for explicit matching ${alias}`, () => {
      expect(sportsCardSingleVisualScore({ ...card, itemDetails: { [alias]: 'Rickey Henderson' } }, target()).awards.find(a => a.field === 'player')?.awardedPoints).toBe(20);
    });
  }
  it('keeps legacy title-only player credit and genuine opposing target aliases', () => {
    expect(awarded(card, target(), 'player')).toBe(true);
    expect(awarded(card, target({ athleteName: 'Nolan Ryan' }), 'player')).toBe(false);
  });
});

describe('CORE-2 common gate, set scorer and actual outer sport filter', () => {
  const metadata = target({ sport: 'Hockey', player: undefined, cardNumber: undefined }, 'card_set', '1980 Topps Hockey Complete Set');
  it.each(['1980 Topps Field Hockey Complete Set', '1980 Topps Hockey Basketball Complete Set', '1980 Topps NHL NBA Complete Set'])('retains original title sport conflict without five points: %s', title => {
    const candidate = { title }, before = JSON.stringify(candidate);
    expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === 'sport')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).not.toEqual([]);
    expect(sportsCardSetVisualScore(candidate, metadata).awards.some(a => a.field === 'sport')).toBe(false);
    expect(buildMetadataFieldComparisons(metadata, candidate).find(r => r.fieldKey === 'sport')?.status).toBe('different');
    expect(filterSportsCardListingsBySport([candidate], 'Hockey')).toEqual([]);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it.each(['1980 Topps Hockey Complete Set', '1980 Topps Ice Hockey NHL Complete Set', '1980 Topps National Hockey League Complete Set'])('retains only the existing five sport points for matching title %s', title => {
    const candidate = { title };
    expect(sportsCardSetVisualScore(candidate, metadata).awards.find(a => a.field === 'sport')?.awardedPoints).toBe(5);
    expect(filterSportsCardListingsBySport([candidate], 'Hockey')).toEqual([candidate]);
    expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === 'sport')).toBe(false);
  });
  it('unknown titles remain reviewable without sport points; original mixed structured sports remain blocked', () => {
    const unknown = { title: '1980 Topps Mystery Sport Complete Set' };
    expect(filterSportsCardListingsBySport([unknown], 'Hockey')).toEqual([unknown]);
    expect(sportsCardSetVisualScore(unknown, metadata).awards.some(a => a.field === 'sport')).toBe(false);
    for (const original of [{ sport: ['Hockey', 'Basketball'] }, { league: 'NBA' }, { localizedAspects: [{ name: 'Sport Type', value: 'Field Hockey' }] }]) {
      const candidate = { title: '1980 Topps Hockey Complete Set', ...original };
      expect(filterSportsCardListingsBySport([candidate], 'Hockey')).toEqual([]);
      expect(sportsCardSetVisualScore(candidate, metadata).awards.some(a => a.field === 'sport')).toBe(false);
    }
  });
});

describe('CORE-4 original physical-grade native scoring', () => {
  it.each(['PSA', 'Professional Sports Authenticator', 'Professional Sports Authenticator (PSA)'])('awards exact existing ten points for structured NM 7 with actual %s context', certificationCompany => {
    const candidate = { ...card, title: '1980 Topps Rickey Henderson #482', grade: 'NM 7', certificationCompany }, before = JSON.stringify(candidate);
    expect(sportsCardSingleVisualScore(candidate, target()).awards.find(a => a.field === 'grade')?.awardedPoints).toBe(10);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('unknown original numericGrade is not rescued from primary grade or title', () => {
    const candidate = { ...card, itemDetails: { numericGrade: '7 XYZ' } };
    expect(assessSportsCardGrade(candidate).state).toBe('unknown');
    expect(awarded(candidate)).toBe(false);
    expect(sportsCardSingleVisualScore(candidate, target()).score).toBe(sportsCardSingleVisualScore(card, target()).score - 10);
  });
  it.each([{ numericGrade: '8' }, { numericGrade: '7.5' }, { numericGrade: '7+' }, { numericGrade: '7 OC' }, { numericGrade: '7 MC' }, { numericGrade: '(f5)' }, { numericGrade: '7 ?' }])('retains unresolved or opposing original grade %j', itemDetails => {
    expect(awarded({ ...card, itemDetails })).toBe(false);
  });
  it('preserves numeric, title-only, decimal, plus and qualifier agreement without parsing autograph grades as physical', () => {
    expect(awarded(card)).toBe(true);
    expect(awarded({ title: card.title })).toBe(true);
    expect(awarded({ ...card, title: card.title + '. Autograph grade 10.' })).toBe(true);
    expect(awarded({ title: '1980 Topps Rickey Henderson #482 PSA/DNA GEM MT 10' })).toBe(false);
    for (const grade of ['7.5', '7+', '7 OC', '7 MC']) {
      const metadata = buildVisualTargetMetadata({ category: 'sports_cards', itemType: 'single_card', title: '1980 Topps Rickey Henderson #482', grade, certificationCompany: 'PSA', fullItemDetails: { player: 'Rickey Henderson' } });
      expect(awarded({ ...card, title: '1980 Topps Rickey Henderson #482', grade }, metadata)).toBe(true);
    }
  });
  it('does not borrow PSA context for unknown company or opposing target original grades', () => {
    expect(awarded({ ...card, title: '1980 Topps Rickey Henderson #482', grade: 'NM 7', certificationCompany: 'Mystery Grader' })).toBe(false);
    expect(awarded({ ...card, title: '1980 Topps Rickey Henderson #482', grade: 'NM 7', itemDetails: { grader: 'SGC' } })).toBe(false);
    expect(awarded({ ...card, title: '1980 Topps Rickey Henderson #482', grade: 'NM 8' })).toBe(false);
    expect(awarded(card, target({ numericGrade: '7 XYZ' }))).toBe(false);
    expect(awarded(card, target({ numericGrade: '8' }))).toBe(false);
  });
  it('retains native score cap boundary values', () => {
    expect([49, 50, 59, 60, 69, 70, 79, 80, 89, 90].map(sportsCardSingleVisualCap)).toEqual([0, 2, 2, 4, 4, 6, 6, 8, 8, 10]);
  });
});

describe('Parent-reported genuine serial-status consumer regression', () => {
  const metadata=target({serialNumbered:'No'});
  it.each(['12/50', 'Serial Numbered', 'Serially Numbered'])('hard-holds genuine original title evidence %s over target No', suffix => {
    const candidate={...card,title:card.title+' +50/50+ '+suffix};
    expect(buildDeclaredIdentityReviews([candidate],metadata)).not.toEqual([]);
    expect(buildMetadataFieldComparisons(metadata,candidate).find(r=>r.fieldKey==='serialNumbered')?.status).toBe('different');
    expect(awarded(candidate,metadata,'serialNumberedStatus')).toBe(false);
  });
  it.each(['+50/50+', 'centering 50/50', 'not serial numbered', 'never serial numbered', 'Serial Numbered?', 'possibly Serial Numbered'])('does not infer an affirmative serial from %s', suffix => {
    const candidate={...card,title:card.title+' '+suffix};
    expect(buildDeclaredIdentityReviews([candidate],metadata)).toEqual([]);
  });
  it('does not restore season fractions as serial status', () => {
    const season=target({sport:'Basketball',serialNumbered:'No'},'single_card','1980-81 Topps Rickey Henderson #482 PSA 7');
    expect(buildDeclaredIdentityReviews([{...card,title:'1980/81 Topps Rickey Henderson #482 PSA 7'}],season)).toEqual([]);
  });
});

describe('CORE-5 legacy omitted-type explicit card identity', () => {
  const metadata = 'category=sports_cards;title=1986 Topps #401;fullItemDetails=' + JSON.stringify({ player: 'Cal Ripken Jr.', setName: 'Topps' });
  const candidate = { title: '1986 Topps #401', itemDetails: JSON.stringify({ player: 'Different Player', setName: 'Topps' }), imageUrl: 'https://example.test/card.jpg' };
  it('retains the exact deterministic original player difference beside actual AI artwork mismatch', () => {
    const before = JSON.stringify(candidate);
    expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === 'player')).toBe(true);
    expect(buildMetadataFieldComparisons(metadata, candidate).find(r => r.fieldKey === 'player')?.status).toBe('different');
    const result = applyVisualSourceReviews<Record<string, unknown>>([candidate], [{ candidateIndex: 0, verdict: 'mismatch', confidence: 'high', rationale: 'The card front differs.', visualDifferences: [{ field: 'artwork', targetObservation: 'target portrait', candidateObservation: 'other portrait', impact: 'material identity difference' }] }], 1, { targetMetadata: metadata });
    expect(result.listings[0]?.visualDifferences).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'artwork' }), expect.objectContaining({ field: 'player', targetObservation: 'Cal Ripken Jr.', candidateObservation: 'Different Player' })]));
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it.each(['1986 Topps Complete Set including card #401', '1986 Topps Wax Box #401'])('excludes affirmative set or box members from legacy player identity: %s', title => {
    expect(findMaterialMetadataConflicts(metadata, { ...candidate, title }).some(c => c.field === 'player')).toBe(false);
    expect(buildMetadataFieldComparisons(metadata, { ...candidate, title }).find(r => r.fieldKey === 'player')?.status).toBe('unknown');
  });
  it('requires original explicit card and player facts, and does not invent matching identity', () => {
    expect(findMaterialMetadataConflicts(metadata, { title: '1986 Topps', player: 'Different Player' }).some(c => c.field === 'player')).toBe(false);
    expect(findMaterialMetadataConflicts(metadata, { ...candidate, itemDetails: { player: 'Unknown' } }).some(c => c.field === 'player')).toBe(false);
    expect(findMaterialMetadataConflicts(metadata, { ...candidate, itemDetails: { player: 'Cal Ripken Jr.' } }).some(c => c.field === 'player')).toBe(false);
    const setTarget = metadata.replace('category=sports_cards;', 'category=sports_cards;itemType=card_set;');
    expect(findMaterialMetadataConflicts(setTarget, candidate).some(c => c.field === 'player')).toBe(false);
  });
});
