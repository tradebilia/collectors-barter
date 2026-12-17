import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  assessSportsCardMetadataField, canonicalSportsCardGradingCompany, canonicalSportsCardManufacturer,
  canonicalSportsCardPlayer, canonicalSportsCardSetName, canonicalSportsCardSport, sportsCardSportsAgree,
  type SportsCardMetadataField,
} from './testAiSportsCardMetadata';

// No providers/models/database are imported. Any accidental HTTP call is denied.
vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network call'); }));
const fixturePath = '/home/ubuntu/sports-card-audit-fixes-2026-12-16/tests/confirmed-occurrences.json';
type Fixture = { fixtureId: string; occurrenceKey: string; targetId: string; rootCauseIds: string[];
  target: Record<string, any>; candidate: { title: string; providerFacts: Array<{ fields: Record<string, any> }> } };
const records = JSON.parse(readFileSync(fixturePath, 'utf8')).records as Fixture[];
const selected = records.filter(row => row.rootCauseIds.some(family => ['D', 'F', 'I'].includes(family)));
const candidateOf = (row: Fixture) => ({ title: row.candidate.title, details: row.candidate.providerFacts.map(fact => fact.fields) });
const exactField = (row: Fixture): SportsCardMetadataField => row.rootCauseIds.includes('F') ? 'gradingCompany'
  : row.rootCauseIds.includes('I') ? Number(row.fixtureId.slice(3)) >= 194 ? 'manufacturer' : 'sport'
    : row.fixtureId === 'SC-166' ? 'player' : 'setName';
function assess(field: SportsCardMetadataField, target: unknown, candidate: unknown, category: unknown = 'sports_cards') {
  return assessSportsCardMetadataField({ field, target, candidate, category });
}
function freeze(value: any): any {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); }
  return value;
}

describe('typed metadata exact source-owned occurrences (module, not full-route proof)', () => {
  it('joins exactly 54 D, five F and 11 I actual-target occurrences', () => {
    expect(selected).toHaveLength(70);
    expect(new Set(selected.map(row => row.occurrenceKey)).size).toBe(70);
    for (const [family, count] of [['D', 54], ['F', 5], ['I', 11]] as const) expect(selected.filter(row => row.rootCauseIds.includes(family))).toHaveLength(count);
    expect(records.find(row => row.fixtureId === 'SC-173')?.target.grade).toBe('7.00');
    expect(records.find(row => row.fixtureId === 'SC-191')?.target.grade).toBeUndefined();
  });
  it.each(selected.map(row => [row.fixtureId, row.occurrenceKey, row.targetId, row] as const))('%s | %s | actual target %s', (_id, occurrence, targetId, row) => {
    const before = JSON.stringify(row);
    const result = assess(exactField(row), row.target, candidateOf(row));
    expect(occurrence).toBe(row.occurrenceKey);
    expect(targetId).toBe(row.targetId);
    if (row.rootCauseIds.includes('D') && Number(row.fixtureId.slice(3)) <= 163) {
      expect(result.status).toBe('unknown');
      expect(result.targetValue).toBeNull();
      expect(result.targetObservations.some(o => o.raw === 'Complete Set' && o.role === 'generic' && o.physicalPath === 'itemDetails.setName')).toBe(true);
      expect(result.candidateObservations.some(o => o.originalField === 'Set' && o.physicalPath.includes('localizedAspects'))).toBe(true);
    } else if (row.fixtureId === 'SC-166') {
      expect(result.status).toBe('unknown');
      expect(result.candidateValue).toBeNull();
      expect(result.candidateObservations.filter(o => o.raw === 'Ken Griffey Jr. Star Rookie')).toHaveLength(2);
      expect(result.candidateObservations.every(o => o.role === 'mixed' && o.unresolved)).toBe(true);
    } else {
      expect(result.status).toBe('match');
      expect(result.witness).toBeDefined();
    }
    if (row.rootCauseIds.includes('F')) {
      const expanded = result.candidateObservations.filter(o => o.raw === 'Professional Sports Authenticator (PSA)');
      expect(expanded).toHaveLength(2);
      expect(expanded[0]).toMatchObject({ canonical: 'PSA', sourceChannel: 'structured', recognized: true });
      expect(expanded.some(o => o.physicalPath.includes('conditionDescriptors[0].values[0].content'))).toBe(true);
      // Actual condition descriptor is independently retained and checked, not relabeled or projected as a grade.
      const descriptors = row.candidate.providerFacts.flatMap(f => f.fields.conditionDescriptors ?? []);
      const original = descriptors.find(d => d.name === 'Professional Grader')?.values?.[0]?.content;
      expect(canonicalSportsCardGradingCompany(original)).toBe('PSA');
      expect(result.candidateObservations.some(o => o.originalField === 'grade')).toBe(false);
    }
    if (row.fixtureId === 'SC-191') {
      expect(result.candidateObservations.some(o => o.raw === 'See details' && o.role === 'missing')).toBe(true);
      expect(result.candidateObservations.some(o => o.originalField === 'Sport Type' && o.canonical === 'Basketball')).toBe(true);
    }
    if (row.fixtureId === 'SC-198') {
      expect(result.candidateObservations.find(o => o.raw === 'NFL')).toMatchObject({ role: 'taxonomy', canonical: null });
      expect(result.witness?.sourceChannel).toBe('title');
    }
    if (row.fixtureId === 'SC-164') expect(result.candidateObservations.find(o => o.originalField === 'Set')?.seasons).toEqual([[1979, 1980]]);
    if (row.fixtureId === 'SC-165') expect(result.candidateObservations.find(o => o.originalField === 'Series')).toMatchObject({ role: 'taxonomy', canonical: null });
    expect(JSON.stringify(row)).toBe(before);
    expect(result).not.toHaveProperty('score');
    expect(result).not.toHaveProperty('visualDecision');
    expect(result).not.toHaveProperty('transactionQuantity');
  });
});

describe('typed metadata canonical entities and negative controls', () => {
  it.each(['PSA', 'professional sports authenticator', ' Professional  Sports Authenticator (PSA) ', 'ＰＳＡ'])('canonicalizes exact recognized company %s', value => {
    expect(canonicalSportsCardGradingCompany(value)).toBe('PSA');
  });
  it.each(['not PSA', 'without PSA', 'fake PSA', 'PSA style', 'PSA?', 'Professional Sports Authenticator (BGS)', 'Foo (PSA)', { name: 'PSA' }, null])('rejects ambiguous company %j', value => {
    expect(canonicalSportsCardGradingCompany(value)).toBeNull();
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: value }).status).toBe('unknown');
  });
  it('retains unknown meaningful graders distinctly but does not award known agreement', () => {
    expect(canonicalSportsCardGradingCompany('Acme Cards')).toBe('ACME CARDS');
    expect(canonicalSportsCardGradingCompany('PSA Collectors')).toBe('PSA COLLECTORS');
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'Acme Cards', title: 'PSA 10' }).status).toBe('unknown');
  });
  it.each(['BGS', 'SGC', 'HGA', 'CGC', 'WATA'])('preserves known physical grader opposite %s', grader => {
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader }).status).toBe('different');
  });
  it('keeps autograph authenticator separate from physical grader and leaves grade ownership untouched', () => {
    expect(canonicalSportsCardGradingCompany('PSA/DNA')).toBe('PSA/DNA');
    const result = assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA/DNA', title: 'PSA/DNA GEM MT 10' });
    expect(result.status).toBe('unknown');
    expect(result.candidateObservations.every(o => o.role === 'autograph_authenticator')).toBe(true);
    expect(result).not.toHaveProperty('grade');
  });
  it.each([
    ['Baseball', 'Baseball-MLB'], ['Hockey', 'Ice Hockey, Hockey'], ['Hockey', ['NHL', 'Hockey']],
    ['Basketball', 'NBA'], ['Football', 'NFL'], ['Baseball', 'Major League Baseball (MLB)'],
  ])('compares all taxonomy members %j / %j', (a, b) => expect(sportsCardSportsAgree(a, b)).toBe(true));
  it.each(['Hockey, Basketball', 'Basketball, Hockey', ['Hockey', 'Basketball'], ['Basketball', 'Hockey'], 'Field Hockey', 'Hockey; mystery; Basketball'])('retains known sport disagreement %j', sport => {
    expect(sportsCardSportsAgree('Hockey', sport)).toBe(false);
    expect(assess('sport', { sport: 'Hockey' }, { sport }).status).toBe('different');
  });
  it.each(['See details', 'Unknown', 'mystery', 'Hockey, mystery', { sport: 'Hockey' }, ['Hockey', {}], null])('preserves unresolved sport %j', sport => {
    expect(sportsCardSportsAgree('Hockey', sport)).toBeNull();
    expect(assess('sport', { sport: 'Hockey' }, { sport }).status).toBe('unknown');
  });
  it('rejects missing sport but recovers independent original Sport Type', () => {
    expect(canonicalSportsCardSport('See details')).toBeNull();
    expect(assess('sport', { sport: 'Basketball' }, { details: { Sport: 'See details', 'Sport Type': 'Basketball' } }).status).toBe('match');
    expect(assess('sport', { sport: 'Basketball' }, { details: { Sport: 'See details' } }).status).toBe('unknown');
  });
  it.each([['OPC', 'O-Pee-Chee'], ['UD', 'Upper Deck'], ['The Topps Company', 'Topps'], ['Score Football', 'Score']])('canonicalizes producer %s as %s', (raw, expected) => {
    expect(canonicalSportsCardManufacturer(raw)).toBe(expected);
  });
  it.each(['NFL', 'NBA', 'NHL', 'Baseball'])('does not turn taxonomy %s into producer', raw => {
    expect(canonicalSportsCardManufacturer(raw)).toBeNull();
    expect(assess('manufacturer', { manufacturer: 'Score' }, { brand: raw }).status).toBe('unknown');
  });
  it.each(['Scoreboard', 'Score-style', 'not Score', 'mystery maker'])('does not turn unknown producer %s into Score', raw => {
    expect(canonicalSportsCardManufacturer(raw)).not.toBe('Score');
    expect(assess('manufacturer', { manufacturer: 'Score' }, { brand: raw, title: '1989 Score' }).status).toBe('unknown');
  });
  it.each(['Topps', 'Pro Set', 'Panini'])('matching Score title cannot erase original %s producer', manufacturer => {
    const result = assess('manufacturer', { manufacturer: 'Score' }, { manufacturer, title: '1989 Score Barry Sanders' });
    expect(result.status).toBe('different');
    expect(result.candidateConflicted).toBe(true);
  });
  it.each([
    ['Topps', 'Upper Deck'], ['Topps', 'Topps Stadium Club'], ['Fleer Update', 'Topps Traded'],
    ['Upper Deck Series 1', 'Upper Deck Series 2'], ['Topps', 'Topps Chrome Refractor'],
    ['Upper Deck', 'Upper Deck High Number'], ['Upper Deck', 'Upper Deck 1-700'],
    ['Upper Deck', 'Upper Deck Team Set'], ['Upper Deck', 'Upper Deck Partial Set'],
  ])('keeps named release identities %s / %s', (left, right) => expect(assess('setName', { setName: left }, { set: right }).status).toBe('different'));
  it.each(['Complete Set', 'Factory Set', 'Base Set', 'Full Set', 'Card Set'])('generic %s is no named release', value => {
    expect(canonicalSportsCardSetName(value)).toBeNull();
    expect(assess('setName', { setName: value }, { set: '1989 Upper Deck' }).status).toBe('unknown');
  });
  it.each(['1979-80', '1979/80', '1979–1980', '1979—80', '1979 to 1980'])('parses complete qualified season %s before compaction', season => {
    const result = assess('setName', { setName: 'OPC', sport: 'Hockey' }, { set: season + ' O-Pee-Chee', sport: 'NHL' });
    expect(result.status).toBe('match');
    expect(result.candidateObservations[0].raw).toBe(season + ' O-Pee-Chee');
    expect(canonicalSportsCardSetName(season + ' O-Pee-Chee')).toBeNull();
  });
  it.each(['Baseball', 'Football', 'Field Hockey', 'Unknown'])('does not erase season for unqualified sport %s', sport => {
    expect(assess('setName', { setName: 'OPC', sport }, { set: '1979-80 O-Pee-Chee', sport }).status).toBe('unknown');
  });
  it('keeps nonadjacent and opposing release seasons unresolved or different', () => {
    expect(assess('setName', { setName: 'OPC', sport: 'Hockey' }, { set: '1979-81 O-Pee-Chee', sport: 'Hockey' }).status).toBe('unknown');
    expect(assess('setName', { setName: '1979-80 OPC', sport: 'Hockey' }, { set: '1980-81 OPC', sport: 'Hockey' }).status).toBe('different');
    expect(assess('setName', { setName: 'OPC', sport: 'Hockey' }, { set: ['1979-80 OPC', '1980-81 OPC'], sport: 'Hockey' }).candidateConflicted).toBe(true);
  });
  it('requires actual own producer/sport for descriptive Series taxonomy and keeps numbered subissues', () => {
    expect(assess('setName', { setName: 'Upper Deck' }, { set: '1989 Upper Deck', series: 'Upper Deck Baseball', manufacturer: 'Upper Deck', sport: 'Baseball' }).status).toBe('match');
    expect(assess('setName', { setName: 'Upper Deck' }, { set: 'Upper Deck', series: 'Upper Deck Basketball', manufacturer: 'Upper Deck', sport: 'Baseball' }).status).toBe('different');
    expect(assess('setName', { setName: 'Upper Deck' }, { set: 'Upper Deck', series: 'Upper Deck Series 2', manufacturer: 'Upper Deck', sport: 'Baseball' }).status).toBe('different');
  });
  it('keeps mixed descriptive athlete unknown without borrowing a target name or erasing it', () => {
    expect(canonicalSportsCardPlayer('Ken Griffey JR.')).toBe('ken griffey jr');
    expect(canonicalSportsCardPlayer('Ken Griffey Jr. Star Rookie')).toBeNull();
    expect(assess('player', { player: 'Ken Griffey Jr' }, { player: 'Ken Griffey Jr. Star Rookie' }).status).toBe('unknown');
    expect(assess('player', { player: 'Ken Griffey Jr' }, { player: 'Ken Griffey Sr. Star Rookie' }).status).toBe('different');
  });
  it.each(['Ken Griffey Sr', 'Fred Griffey Jr', 'Ken Griffey Jr and Barry Sanders', ['Ken Griffey Jr', 'Barry Sanders']])('preserves actual different/multiple athlete %j', player => {
    expect(assess('player', { player: 'Ken Griffey Jr' }, { player }).status).toBe('different');
  });
  it.each([
    ['gradingCompany', { grader: ['PSA', 'SGC'] }],
    ['gradingCompany', { grader: 'PSA', details: { gradingCompany: 'BGS' }, title: 'PSA 10' }],
    ['gradingCompany', { grader: 'PSA; SGC' }],
    ['sport', { sport: 'Hockey', aspects: [{ name: 'Sport Type', value: 'Basketball' }] }],
    ['manufacturer', { manufacturer: 'Score', raw: { maker: 'Topps' }, title: 'Score' }],
    ['manufacturer', { manufacturer: 'Score; Topps' }],
    ['setName', { set: 'Upper Deck', fullItemDetails: { series: 'Topps' } }],
    ['setName', { set: 'Upper Deck; Topps' }],
    ['player', { player: 'Ken Griffey Jr', details: { athlete: 'Barry Sanders' } }],
  ] as Array<[SportsCardMetadataField, Record<string, unknown>]>)('retains every opposing original %s / %j', (field, candidate) => {
    const targets = { gradingCompany: { grader: 'PSA' }, sport: { sport: 'Hockey' }, manufacturer: { manufacturer: 'Score' }, setName: { set: 'Upper Deck' }, player: { player: 'Ken Griffey Jr' } };
    const result = assess(field, targets[field], candidate);
    expect(result.status).toBe('different');
    expect(result.candidateConflicted).toBe(true);
  });
  it('retains opposing target aliases and physical repeated aspect paths', () => {
    const result = assess('gradingCompany', { grader: 'PSA', fullItemDetails: { certificationCompany: 'BGS' } }, { aspects: [{ name: 'Grader', value: 'PSA' }, { name: 'Grader', value: 'PSA' }] });
    expect(result.status).toBe('different');
    expect(result.targetConflicted).toBe(true);
    expect(result.candidateObservations.map(o => o.physicalPath)).toEqual(['aspects[0].value', 'aspects[1].value']);
  });
  it('unsupported objects cannot erase valid neighboring or opposing deciding facts', () => {
    expect(assess('manufacturer', { manufacturer: 'Score' }, { manufacturer: 'Score', details: { maker: { name: 'Score' } } }).status).toBe('unknown');
    expect(assess('manufacturer', { manufacturer: 'Score' }, { manufacturer: 'Score', details: { maker: { name: 'Score' }, brand: 'Topps' } }).status).toBe('different');
  });
  it('truncation prevents agreement but retains already encountered real opposites', () => {
    const aliases = Array.from({ length: 300 }, () => 'Hockey');
    const a = assess('sport', { sport: 'Hockey' }, { sport: aliases });
    expect(a.status).toBe('unknown'); expect(a.truncated).toBe(true);
    aliases[1] = 'Basketball';
    expect(assess('sport', { sport: 'Hockey' }, { sport: aliases }).status).toBe('different');
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA', details: '{' + ' '.repeat(200001) }).status).toBe('unknown');
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA', details: '{"grader":' }).status).toBe('unknown');
  });
  it('preserves scalar-size limits and arbitrary wrappers cannot supply identity', () => {
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA' + ' '.repeat(5000) }).status).toBe('unknown');
    expect(assess('manufacturer', { manufacturer: 'Score' }, { approval: { manufacturer: 'Score' }, arbitrary: { manufacturer: 'Score' } }).status).toBe('unknown');
    expect(assess('manufacturer', { manufacturer: 'Score' }, { title: 'Score-style card' }).status).toBe('unknown');
    expect(assess('manufacturer', { manufacturer: 'Score' }, { title: 'not Score card' }).status).toBe('unknown');
  });
  it.each(['pokemon', 'coins', 'video_games', 'autographs'])('leaves unrelated category %s outside scope', category => {
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA' }, category).status).toBe('unknown');
  });
  it('does not mutate frozen original records and is idempotent without cross-record caches', () => {
    const target = freeze({ category: 'sports_cards', itemDetails: { grader: 'PSA' } });
    const candidate = freeze({ title: 'PSA 10', aspects: [{ name: 'Grader', value: 'Professional Sports Authenticator (PSA)' }] });
    const before = JSON.stringify({ target, candidate });
    const a = assess('gradingCompany', target, candidate);
    expect(assess('gradingCompany', target, candidate)).toEqual(a);
    expect(JSON.stringify({ target, candidate })).toBe(before);
    expect(assess('gradingCompany', target, { grader: 'BGS' }).status).toBe('different');
    expect(assess('gradingCompany', target, {}).candidateValue).toBeNull();
  });
  it('normalizes only matching complete PSA name/acronym spacing', () => {
    expect(canonicalSportsCardGradingCompany('Professional Sports Authenticator( PSA )')).toBe('PSA');
    expect(canonicalSportsCardGradingCompany('Professional Sports Authenticator( SGC )')).toBeNull();
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'Professional Sports Authenticator( PSA )' }).status).toBe('match');
  });
  it('does not treat missing scalar sport-list placeholders as another sport', () => {
    expect(sportsCardSportsAgree('Hockey', 'Hockey, Unknown')).toBe(true);
    expect(sportsCardSportsAgree('Hockey', ['Hockey', 'See details'])).toBe(true);
    expect(sportsCardSportsAgree('Hockey', 'Hockey, unknown league')).toBeNull();
  });
  it('terminates cyclic and deeply nested sport scalar arrays without positive agreement', () => {
    const cycle: unknown[] = ['Hockey']; cycle.push(cycle);
    expect(canonicalSportsCardSport(cycle)).toBeNull();
    expect(sportsCardSportsAgree('Hockey', cycle)).toBeNull();
  });
  it('retains description-suffix uncertainty after an athlete generation suffix', () => {
    expect(canonicalSportsCardPlayer('Ken Griffey Jr special')).toBeNull();
    expect(assess('player', { player: 'Ken Griffey Jr' }, { player: 'Ken Griffey Jr special' }).status).toBe('unknown');
    expect(assess('player', { player: 'Ken Griffey Jr' }, { player: 'Ken Griffey Sr special' }).status).toBe('different');
    expect(assess('player', { player: 'Wayne Gretzky' }, { player: 'Wayne Gretzky legendary card' }).status).toBe('unknown');
    expect(assess('player', { player: 'Wayne Gretzky' }, { player: 'Mario Lemieux' }).status).toBe('different');
  });
  it('does not promote negated or uncertain recognized title company spans', () => {
    for (const title of ['not graded by PSA 10', 'without a PSA holder', 'PSA? 10', 'maybe PSA 10']) {
      expect(assess('gradingCompany', { grader: 'PSA' }, { title }).status).toBe('unknown');
    }
  });
  it('retains opposing original company descriptor independently of matching aspect and title', () => {
    const candidate = { grader: 'PSA', title: 'PSA 10', conditionDescriptors: [{ name: 'Professional Grader', values: [{ content: 'BGS' }] }] };
    const result = assess('gradingCompany', { grader: 'PSA' }, candidate);
    expect(result.status).toBe('different'); expect(result.candidateConflicted).toBe(true);
    expect(result.candidateObservations.find(o => o.raw === 'BGS')?.physicalPath).toBe('conditionDescriptors[0].values[0].content');
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA', conditionDescriptors: [{ name: 'Professional Grader', values: [{ content: {} }] }] }).status).toBe('unknown');
  });
  it('generic form names are Unknown releases without global label stripping', () => {
    for (const label of ['Complete', 'Sealed', 'Factory Sealed', 'Single Card', 'Lot']) expect(canonicalSportsCardSetName(label)).toBeNull();
    expect(canonicalSportsCardSetName('Topps Factory Sealed')).toBe('topps factory sealed');
  });
  it('retains supported root Sport Type, Player/Athlete and Professional Grader physical labels', () => {
    expect(assess('sport', { sport: 'Basketball' }, { Sport: 'See details', 'Sport Type': 'Basketball' }).status).toBe('match');
    expect(assess('player', { player: 'Ken Griffey Jr' }, { 'Player/Athlete': 'Ken Griffey JR.' }).status).toBe('match');
    const grader = assess('gradingCompany', { grader: 'PSA' }, { 'Professional Grader': 'Professional Sports Authenticator (PSA)' });
    expect(grader.status).toBe('match');
    expect(grader.candidateObservations[0].physicalPath).toBe('Professional Grader');
    expect(assess('sport', { sport: 'Hockey' }, { sport: 'Hockey', 'Sport Type': 'Basketball' }).status).toBe('different');
    expect(assess('player', { player: 'Ken Griffey Jr' }, { player: 'Ken Griffey Jr', 'Player/Athlete': 'Barry Sanders' }).status).toBe('different');
    expect(assess('gradingCompany', { grader: 'PSA' }, { grader: 'PSA', 'Professional Grader': 'SGC' }).status).toBe('different');
  });
});
