import { describe, expect, it } from 'vitest';
import { extractMercariComicSeriesFromTitle, compareMercariComicSeries } from './testAiMercariComicTitle';

const extract = extractMercariComicSeriesFromTitle;
const compare = compareMercariComicSeries;

describe('Mercari candidate-owned complete series extraction', () => {
  it.each([
    ['Amazing spiderman 361 cbcs 9.0', 'Amazing spiderman', '361'],
    ['Marvel CGC 9.8 The Uncanny X-Men 266 Comic Book First Appearance of Gambit', 'The Uncanny X-Men', '266'],
    ['NewMutants 98 CBCS9.0', 'NewMutants', '98'],
    ['UncannyXmen #266 CBCS 9.0', 'UncannyXmen', '266'],
    ['The Amazing Spider-Man #361', 'The Amazing Spider-Man', '361'],
    ['1983 Marvel: Amazing Spider-Man #238 - CGC 9.6', 'Amazing Spider-Man', '238'],
    ['Marvel 1983 CGC 9.6 Amazing Spider-Man #238', 'Amazing Spider-Man', '238'],
    ['(1983) The Amazing Spider-Man #238', 'The Amazing Spider-Man', '238'],
    ['CGC 9.8 Marvel: The Amazing Spider-Man #361', 'The Amazing Spider-Man', '361'],
    ['DC Comics CGC9.8 Batman #423', 'Batman', '423'],
    ['Dark Horse Comics: Hellboy Issue: 2', 'Hellboy', '2'],
    ['Image Comics: Invincible Issue No. 17', 'Invincible', '17'],
    ['IDW Publishing: TMNT #100', 'TMNT', '100'],
    ['BOOM! Studios: Something Is Killing the Children #1', 'Something Is Killing the Children', '1'],
    ['Daredevil IssueNo181', 'Daredevil', '181'],
    ['Daredevil Issue Number: 181', 'Daredevil', '181'],
    ['Action Comics #1000 CGC 9.8', 'Action Comics', '1000'],
    ['Detective Comics #27', 'Detective Comics', '27'],
    ['The New 52 Batman #1', 'The New 52 Batman', '1'],
    ['TheNew52Batman#1', 'TheNew52Batman', '1'],
    ['Spider-Man2099#1', 'Spider-Man2099', '1'],
    ['Spider-Man 2099 #1', 'Spider-Man 2099', '1'],
    ['Ultimate Spider-Man #1', 'Ultimate Spider-Man', '1'],
    ['Spectacular Spider-Man #361', 'Spectacular Spider-Man', '361'],
    ['New Mutants 98 Comic Book', 'New Mutants', '98'],
    ['X-Men #266 CBCS 9.0', 'X-Men', '266'],
    ['Batman Beyond #1', 'Batman Beyond', '1'],
    ['Batman/Superman #1', 'Batman/Superman', '1'],
    ['Batman & Robin #1', 'Batman & Robin', '1'],
    ['Marvel/DC #1', 'Marvel/DC', '1'],
    ['Marvel & DC #1', 'Marvel & DC', '1'],
    ["Doctor Strange’s Sorcerers Supreme #1", 'Doctor Strange’s Sorcerers Supreme', '1'],
    ['Ｔｈｅ Ａｍａｚｉｎｇ Ｓｐｉｄｅｒ－Ｍａｎ ＃３６１ ＣＢＣＳ ９.０', 'The Amazing Spider-Man', '361'],
    ['  Amazing\tspiderman\n361 cbcs 9.0  ', 'Amazing spiderman', '361'],
  ])('extracts %s without borrowing target words', (title, value, issue) => {
    expect(extract(title)).toEqual({ value, issue });
  });

  it.each([
    ['Batman', 'Batman'],
    ['The Uncanny X-Men', 'The Uncanny X-Men'],
    ['The New 52 Batman', 'The New 52 Batman'],
    ['Action Comics', 'Action Comics'],
    ['The Amazing Spider-Man', 'The Amazing Spider-Man'],
    ['TheNew52Batman', 'TheNew52Batman'],
    ['Spider-Man2099', 'Spider-Man2099'],
    ['Marvel: Batman', 'Batman'],
    ['CGC 9.8 Batman', 'Batman'],
    ['New Mutants', 'New Mutants'],
  ])('resolves clear whole simple series without an issue: %s', (title, value) => {
    expect(extract(title)).toEqual({ value, issue: null });
  });

  it.each([
    '', ' ', 'Unknown', 'N/A', 'Comic Book', 'Comics', 'The',
    '#361 CBCS 9.0', '266 Comic Book', 'CGC 9.8', 'Marvel',
    'Rare Amazing Spider-Man #361 CBCS 9.0',
    'HOT New Mutants #98', 'Vintage Batman #1',
    'Signed Batman #1', 'First Appearance of Gambit Uncanny X-Men #266',
    'Homage to Tales of Suspense #39', 'Tribute to Batman #1',
    'Inspired by Amazing Spider-Man #361', 'Reference to Batman #1',
    'Reprint of Batman #1', 'Facsimile of Batman #1',
    'Batman #1 #2', 'Batman #1-2', 'Batman #1 & 2',
    'Batman 1 2 Comic Book', 'Batman #1 and Superman #2',
    'Batman 1990', 'Batman 9.8', 'Batman CGC 9.8',
    'Batman #1 Awesome must have', 'Batman #1 CGC 9.8 Awesome must have',
    'Batman Limited Edition', 'Batman Comic Book First Appearance',
    'Batman Certificate #12345678 Issue #266 Comic Book',
    'Batman Lot #123 #266 Comic Book',
    'New Mutants 98 CBCS9.0 #99',
    'Lot of 2 Batman #1', 'Batman #1, Superman #1',
    'Amazing\u200b Spider-Man #361', 'Batman\u0000 #1',
  ])('keeps missing/ambiguous/reference/unsupported listings neutral: %s', title => {
    expect(extract(title)).toBeNull();
  });

  it('does not remove meaningful qualifiers, publishers inside identities, or arbitrary digits', () => {
    expect(extract('Marvels #1')).toEqual({ value: 'Marvels', issue: '1' });
    expect(extract('Captain Marvel #1')).toEqual({ value: 'Captain Marvel', issue: '1' });
    expect(extract('Marvel Zombies #1')).toEqual({ value: 'Marvel Zombies', issue: '1' });
    expect(extract('DC Comics Presents #1')).toEqual({ value: 'DC Comics Presents', issue: '1' });
    expect(extract('CGC 9.8 Marvel Zombies #1')).toEqual({ value: 'Marvel Zombies', issue: '1' });
    expect(extract('1983 Marvel Zombies #1')).toEqual({ value: 'Marvel Zombies', issue: '1' });
    expect(extract('Batman 66 #1')).toEqual({ value: 'Batman 66', issue: '1' });
    expect(extract('X-Men 92 #1')).toEqual({ value: 'X-Men 92', issue: '1' });
    expect(extract('Batman 42 Reborn #1')).toEqual({ value: 'Batman 42 Reborn', issue: '1' });
    expect(extract('New 52 Batman #1')).toEqual({ value: 'New 52 Batman', issue: '1' });
  });
});

describe('Mercari full-series-only comparison', () => {
  it.each([
    ['The Amazing Spider-Man', 'amazing spider man'],
    ['The Uncanny X-Men', 'uncanny x men'],
    ['Spider-Man', 'Spider–Man'],
    ['Spider—Man', 'Spider Man'],
    ['Spider‐Man', 'Spider−Man'],
    ["Doctor Strange’s Sorcerers Supreme", "Doctor Strange's Sorcerers Supreme"],
    ['Ａｍａｚｉｎｇ Ｓｐｉｄｅｒ－Ｍａｎ', 'Amazing Spider Man'],
    ['ASM', 'The Amazing Spider-Man'],
    ['JLA', 'Justice League of America'],
    ['TMNT', 'Teenage Mutant Ninja Turtles'],
    ['The ASM', 'Amazing Spider-Man'],
    ['Batman/Superman', 'Batman / Superman'],
    ['Batman&Robin', 'Batman & Robin'],
    ['Spider-Man 2099', 'Spider Man 2099'],
    ['The New 52 Batman', 'New 52 Batman'],
    ['Detective Comics', 'Detective Comics'],
    ['Uncanny X-Men', 'Uncanny X-Men'],
    ['X-Men', 'X Men'],
    ['Batman 66', 'Batman 66'],
    ['X-Men 92', 'X Men 92'],
    ['Marvel Zombies', 'Marvel Zombies'],
    ['DC Comics Presents', 'DC Comics Presents'],
  ])('matches whole ordered formatting/known alias identities: %s / %s', (left, right) => {
    expect(compare(left, right)).toBe('match');
    expect(compare(right, left)).toBe('match');
  });

  it.each([
    ['The Amazing Spider-Man', 'Amazing spiderman'],
    ['New Mutants', 'NewMutants'],
    ['Uncanny X-Men', 'UncannyXmen'],
    ['X-Men', 'Xmen'],
    ['Spider-Man2099', 'Spider-Man 2099'],
    ['The New 52 Batman', 'TheNew52Batman'],
    ['Teenage Mutant Ninja Turtles', 'TeenageMutantNinjaTurtles'],
    ['Batman & Robin', 'Bat man & Robin'],
  ])('requires independently gated compact equality: %s / %s', (left, right) => {
    expect(compare(left, right)).toBe('unknown');
    expect(compare(left, right, true)).toBe('match');
    expect(compare(right, left, true)).toBe('match');
  });

  it.each([
    ['Amazing Spider-Man', 'Spectacular Spider-Man'],
    ['Batman', 'Batman Beyond'],
    ['X-Men', 'Uncanny X-Men'],
    ['Spider-Man', 'Ultimate Spider-Man'],
    ['New Mutants', 'Mutants'],
    ['The New 52 Batman', 'Batman'],
    ['Spider-Man2099', 'Spider-Man'],
    ['Spider-Man2099', 'Spider-Man 1999'],
    ['Action Comics', 'Action'],
    ['Batman/Superman', 'Batman Superman'],
    ['Batman & Robin', 'Batman Robin'],
    ['Batman/Superman', 'Batman & Superman'],
    ['Batman Superman', 'Superman Batman'],
    ['Amazing ASM', 'Amazing Spider-Man'],
    ['JLA', 'Justice League'],
    ['Uncanny X-Men', 'Astonishing X-Men'],
    ['Batman 66', 'Batman'],
    ['X-Men 92', 'X-Men'],
    ['Marvel Zombies', 'Zombies'],
    ['DC Comics Presents', 'Presents'],
  ])('does not give containment, reorder, crossover or qualifier matches: %s / %s', (left, right) => {
    expect(compare(left, right, true)).not.toBe('match');
    expect(compare(right, left, true)).not.toBe('match');
  });

  it.each([
    ['A B', 'AB'], ['A B C D', 'ABCD'], ['AB CD', 'ABCD'],
    ['AB Man', 'ABMan'], ['A Man', 'AMan'], ['X Men', 'Xmen'],
    ['D C Batman', 'DCBatman'], ['J L A', 'JLA'], ['X-Y', 'XY'],
  ])('does not collapse dubious short initials/tokens: %s / %s', (left, right) => {
    expect(compare(left, right, true)).toBe('unknown');
    expect(compare(right, left, true)).toBe('unknown');
  });

  it.each([
    ['Amazing Spider-Man', 'Amazing Spidre-Man'],
    ['Amazing Spider-Man', 'Amazing Spder-Man'],
    ['Amazing Spider-Man', 'Amazing Spider-Mann'],
    ['Batman', 'Batmam'],
  ])('never auto-matches misspellings: %s / %s', (left, right) => {
    expect(compare(left, right, true)).not.toBe('match');
  });

  it('keeps an obvious one-character near miss neutral, not a fuzzy Match', () => {
    expect(compare('Amazing Spider-Man', 'Amazing Spder-Man', true)).toBe('unknown');
    expect(compare('Batman', 'Batmam', true)).toBe('unknown');
  });

  it('keeps comparator series-only instead of extracting a matching substring', () => {
    expect(compare('Batman', 'Batman #1 CGC 9.8', true)).toBe('unknown');
    expect(compare('Amazing Spider-Man', 'Amazing spiderman 361 cbcs 9.0', true)).toBe('unknown');
    expect(compare('Batman', 'Batman and Superman', true)).toBe('different');
  });
});

describe('bounds, malformed inputs and purity', () => {
  it.each([null, undefined, 361, NaN, Infinity, true, false, [], {}, { title: 'Batman #1' }])(
    'does not coerce nonstrings: %j', value => {
      expect(extract(value)).toBeNull();
      expect(compare(value, 'Batman', true)).toBe('unknown');
      expect(compare('Batman', value, true)).toBe('unknown');
    },
  );

  it('fails closed instead of truncating long titles or series', () => {
    expect(extract('Batman #1 ' + 'x'.repeat(4096))).toBeNull();
    expect(extract('A'.repeat(257) + ' #1')).toBeNull();
    expect(compare('Batman', 'A'.repeat(257), true)).toBe('unknown');
    expect(extract('Alpha '.repeat(41) + '#1')).toBeNull();
    expect(extract('Batman #1 ' + ' #2'.repeat(40))).toBeNull();
    expect(extract('Batman #1 ' + ' 1990'.repeat(70))).toBeNull();
  });

  it('leaves original strings/objects and their spelling unchanged', () => {
    const original = Object.freeze({ title: 'Amazing spiderman 361 cbcs 9.0', issue: '361' });
    const before = JSON.stringify(original);
    const result = extract(original.title);
    expect(result).toEqual({ value: 'Amazing spiderman', issue: '361' });
    expect(compare('The Amazing Spider-Man', result?.value, true)).toBe('match');
    expect(JSON.stringify(original)).toBe(before);
    expect(result?.value).not.toBe('The Amazing Spider-Man');
    expect(extract(original)).toBeNull();
  });

  it('does not treat a truthy nonboolean as authorization for compact matching', () => {
    expect(compare('New Mutants', 'NewMutants', 1 as unknown as boolean)).toBe('unknown');
  });
});
