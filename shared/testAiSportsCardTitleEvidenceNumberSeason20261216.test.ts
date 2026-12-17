import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assessSportsCardNumber, assessSportsCardSerialFromTitle, parseSportsCardNumberFromTitle, sportsCardSeasonSpans } from './testAiSportsCardTitleEvidence';

const manifest = JSON.parse(readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/tests/confirmed-occurrences.json', 'utf8'));
const exact: any[] = manifest.records.filter((row: any) => row.primaryRootCauseId === 'H' || row.reasonFamily === 'season_as_serial_numbering' || row.fixtureId === 'SC-164');
beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('Unexpected external network call'); }));
afterAll(() => vi.unstubAllGlobals());

function freeze(value: any): any {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

describe('title-evidence exact number and season occurrences (not route admission)', () => {
  it('retains seven distinct original occurrence records, including equal-title separate Goldin lots', () => {
    expect(exact).toHaveLength(7);
    expect(new Set(exact.map(row => row.occurrenceKey)).size).toBe(7);
    const goldin = exact.filter(row => row.source === 'goldin');
    expect(goldin[0].candidate.title).toBe(goldin[1].candidate.title);
    expect(goldin[0].candidate.url).not.toBe(goldin[1].candidate.url);
  });
  it.each(exact)('$fixtureId retains original source facts and uses actual normalized target', row => {
    freeze(row);
    const original = JSON.stringify(row);
    const number = assessSportsCardNumber({ title: row.candidate.title });
    if (row.fixtureId === 'SC-190') {
      expect(row.target.itemDetails.cardNumber).toBe('257');
      expect(number.state).toBe('unknown');
      expect(number.number).toBeNull();
    } else {
      expect(number.state).toBe('resolved');
      expect(number.number).toBe(row.target.itemDetails.cardNumber);
      if (row.primaryRootCauseId === 'H') {
        expect(number.ambiguousSpans[0].role).toBe('ambiguous_prefix');
        expect(number.witness?.raw).toBe('#482');
      }
    }
    if (row.source === 'goldin') {
      const seasons = sportsCardSeasonSpans(row.candidate.title);
      expect(seasons).toEqual([{ start: 0, end: 7, years: [1986, 1987] }]);
      expect(row.target.year).toBe('1986');
      expect(assessSportsCardSerialFromTitle(row.candidate.title).state).toBe('unknown');
      expect(row.candidate.providerFacts[0].fields.season).toBeNull();
      expect(row.candidate.providerFacts[0].fields.serial_number).toMatch(/^(?:XR9JYP|NH0CUA)$/);
    }
    if (row.fixtureId === 'SC-164') {
      const provider = row.candidate.providerFacts[0].fields;
      const set = provider.localizedAspects.find((aspect: any) => aspect.name === 'Set').value;
      expect(set).toBe('1979-80 O-Pee-Chee');
      expect(sportsCardSeasonSpans(set)).toEqual([{ start: 0, end: 7, years: [1979, 1980] }]);
      expect(row.target.itemDetails.setName).toBe('O-Pee-Chee');
    }
    expect(JSON.stringify(row)).toBe(original);
  });
});

const numberControls: Array<[string, string | null]> = [
  ['#4 Pete Rose Highlights', '4'], ['Card No 1989', '1989'], ['Card Number 1989', '1989'], ['#1989', '1989'], ['Card #1989', '1989'],
  ['Rookie Card 1989', null], ['Rookie Card 482', '482'], ['#482A', '482A'], ['#482B', '482B'], ['No. 482', '482'],
  ['#482 #4', null], ['#482 + #483 + #484', null], ['#4 Pete Rose / #482 Rickey Henderson', null],
  ['#27 1999 Acme #62 Jane Doe Rookie PSA 7', '62'], ['#3 2000 New Brand Card No. 88B Athlete', '88B'],
  ['#3 and #482', null], ['Card number unknown', null], ['Inventory #123', null], ['Certificate #12345', null],
  ['#4820', '4820'], ['#482.5', null], ['1986/87 Fleer #57 Card', '57'],
];
describe('title-evidence bounded card-number controls', () => {
  it.each(numberControls)('%s resolves only its own card-number observation', (title, number) => {
    expect(parseSportsCardNumberFromTitle(title)).toBe(number);
  });
  it.each([
    { title: '1980 Acme #482 Athlete', cardNumber: '4' },
    { title: '#482', cardNumber: ['482', '4'] },
    { cardNumber: '482', details: { cardNo: '4' } },
    { details: { localizedAspects: [{ name: 'Card Number', value: ['482', '4'] }] } },
    { cardNumber: '482', details: JSON.stringify({ cardNo: '4' }) },
    { cardNumber: '482', 'Card Number': '4' },
  ])('preserves opposing original aliases instead of selecting matching title: %j', candidate => {
    freeze(candidate);
    const before = JSON.stringify(candidate);
    const result = assessSportsCardNumber(candidate);
    expect(result.state).toBe('conflicted');
    expect(result.number).toBeNull();
    expect(result.observations.some(observation => observation.value === '4')).toBe(true);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('retains duplicate equal witnesses without inventing identity or scoring', () => {
    const result = assessSportsCardNumber({ title: '#482', cardNumber: ['482', '0482'], details: { cardNo: '482' } });
    expect(result.state).toBe('resolved');
    expect(result.number).toBe('482');
    expect(result.observations).toHaveLength(4);
    expect(result.observations[3].physicalPath).toBe('details.cardNo');
  });
  it('keeps placeholder/malformed/truncated/unsupported values Unknown', () => {
    for (const candidate of [{ cardNumber: 'Unknown' }, { cardNumber: { value: '482' } }, { details: '{broken' }, { opaque: { cardNumber: '482' } }, { cardNumber: Array(257).fill('482') }, { title: 'a'.repeat(20001) + '#482' }]) {
      expect(assessSportsCardNumber(candidate).state).toBe('unknown');
    }
  });
  it('does not invent target-dependent selection or metadata from years/IDs', () => {
    expect(assessSportsCardNumber({ title: 'Rookie card 1989', year: 1989, releaseYear: 1989, id: '257', certNumber: '257' }).number).toBeNull();
    expect(assessSportsCardNumber({ title: '#482 #4', cardNumber: '482' }).state).toBe('conflicted');
  });
  it('retains ambiguous release-year provenance without suppressing a separate marked card identity', () => {
    const result = assessSportsCardNumber({ title: 'Rookie Card 1989 #257' });
    expect(result.number).toBe('257');
    expect(result.ambiguousSpans[0].role).toBe('ambiguous_year');
    expect(result.witness?.raw).toBe('#257');
  });
});

const seasons: Array<[string, number[]]> = [
  ['1986/87 Fleer', [1986, 1987]], ['1979-80 O-Pee-Chee', [1979, 1980]], ['1986–87', [1986, 1987]],
  ['1986—1987', [1986, 1987]], ['1986 to 1987', [1986, 1987]], ['1999/00', [1999, 2000]],
];
describe('title-evidence season spans and independent serial claims', () => {
  it.each(seasons)('preserves full original season span %s', (title, years) => {
    const spans = sportsCardSeasonSpans(title);
    expect(spans[0].years).toEqual(years);
    expect(title.slice(spans[0].start, spans[0].end)).toMatch(/\d/);
    expect(assessSportsCardSerialFromTitle(title).state).toBe('unknown');
  });
  it.each(['23/99', 'Serial Numbered 23/99', 'numbered /99', '1986/87 Fleer #57 23/99', 'Serial Numbered 1986/87', 'print run 1986/87'])('keeps genuine independent serial evidence: %s', title => {
    expect(assessSportsCardSerialFromTitle(title).state).toBe('yes');
  });
  it.each(['Not serial numbered', 'Unnumbered', 'Non-numbered', 'no print run'])('keeps explicit negative serial state: %s', title => {
    expect(assessSportsCardSerialFromTitle(title).state).toBe('no');
  });
  it.each(['1979-81', '1986/86', '1986/99', 'centering 50/50', '+50/50+', 'Inventory XR9JYP', 'Cert #1986'])('does not invent adjacent season or affirmative serial evidence: %s', title => {
    expect(sportsCardSeasonSpans(title)).toEqual([]);
    expect(assessSportsCardSerialFromTitle(title).state).toBe('unknown');
  });
  it('retains explicit print-run context and serial opposition alongside release seasons', () => {
    expect(sportsCardSeasonSpans('Serial Numbered 1986/87')).toEqual([]);
    expect(sportsCardSeasonSpans('1986/87 Fleer Serial Numbered 23/99')).toEqual([{ start: 0, end: 7, years: [1986, 1987] }]);
    expect(assessSportsCardSerialFromTitle('1986/87 Fleer not numbered / numbered 23/99').state).toBe('conflicted');
  });
  it('does not swallow a separate print-run clause immediately following the season', () => {
    const title = '1986/87 Serial Numbered 23/99';
    expect(sportsCardSeasonSpans(title)).toEqual([{ start: 0, end: 7, years: [1986, 1987] }]);
    expect(assessSportsCardSerialFromTitle(title).witnesses).toEqual([{ state: 'yes', raw: 'Serial Numbered 23/99', start: 8, end: title.length }]);
    expect(sportsCardSeasonSpans('1986/87 serial numbered')).toEqual([]);
    expect(assessSportsCardSerialFromTitle('Serial Numbered 1986/87').witnesses[0].raw).toBe('Serial Numbered 1986/87');
  });
  it('returns syntax, not a global sport/category equality exception', () => {
    expect(sportsCardSeasonSpans('1986/87 Baseball')).toEqual([{ start: 0, end: 7, years: [1986, 1987] }]);
    expect(sportsCardSeasonSpans('Comic 1986/87')).toEqual([{ start: 6, end: 13, years: [1986, 1987] }]);
    // Consumers must independently qualify Basketball/Hockey and original year/sport aliases.
    expect(assessSportsCardSerialFromTitle('1986/87 Baseball').state).toBe('unknown');
  });
});
