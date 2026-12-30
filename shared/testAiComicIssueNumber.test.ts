import { describe, expect, it } from 'vitest';
import {
  extractComicIssueFromTitle,
  parseComicIssueNumber,
  withoutComicIssueNumberForLotParsing,
} from './testAiComicIssueNumber';

function expectIssue(title: string, token: string, occurrence = 0) {
  let start = -1;
  for (let index = 0; index <= occurrence; index++) start = title.indexOf(token, start + 1);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(extractComicIssueFromTitle(title)).toEqual({ value: token.toLowerCase(), start, end: start + token.length });
  expect(parseComicIssueNumber(title)).toBe(token.toLowerCase());
  const masked = withoutComicIssueNumberForLotParsing(title);
  expect(masked).toBe(title.slice(0, start) + ' '.repeat(token.length) + title.slice(start + token.length));
  expect(masked.length).toBe(title.length);
}

function expectNoTitleIssue(title: string) {
  expect(extractComicIssueFromTitle(title)).toBeNull();
  expect(withoutComicIssueNumberForLotParsing(title)).toBe(title);
}

describe('candidate-owned unmarked Comics title evidence', () => {
  it('extracts the reported series issue, not the earlier CGC grade', () => {
    expectIssue('Marvel CGC 9.8 The Uncanny X-Men 266 Comic Book First Appearance of Gambit', '266');
  });

  it.each([
    ['Batman 423 Comic Book', '423'],
    ['Detective Comics 27 Comic', '27'],
    ['Spawn 300', '300'],
    ['Saga 54A Comic Book', '54A'],
    ['The New Mutants 98 - Comic Book', '98'],
    ['Teenage Mutant Ninja Turtles 1 (1984)', '1'],
    ['Fantastic Four 48 First Appearance Silver Surfer', '48'],
    ['Action Comics 1 Newsstand', '1'],
    ['Daredevil 181 Direct Edition', '181'],
    ['Sandman 8 Variant Cover', '8'],
    ['Invincible 17 White Pages', '17'],
    ['Wonder Woman 72 Signed', '72'],
    ['  Hellboy 2 Comic Book  ', '2'],
    ['[The Incredible Hulk 181] Comic Book', '181'],
    ['Batman: The Dark Knight Returns 1.', '1'],
    ['Marvel 1990 The Uncanny X-Men 266 Comic Book', '266'],
    ['CGC 9.8 Batman 423 Comic Book', '423'],
    ['CBCS 9.6 Spawn 300 Comic', '300'],
    ['PGX 9.4 Detective Comics 27 Comic Book', '27'],
    ['Batman 423 CGC 9.8', '423'],
    ['Spawn 300 CBCS 9.6', '300'],
    ['Daredevil 181 PGX 9.4', '181'],
    ['Batman 423 (CGC 9.8)', '423'],
    ['CGC 9 Batman 423 Comic Book', '423'],
    ['CBCS 10 Saga 54 Comic Book', '54'],
    ['PGX 8.0 Invincible 17 Comic Book', '17'],
    ['Batman 423 ComicBook', '423'],
    ['Batman 423 Comic-Book', '423'],
    ['Batman 423 [CBCS 9.8]', '423'],
  ])('finds the independently stated issue in %s', (title, token) => expectIssue(title, token));

  it('keeps a series number separate from its following issue', () => {
    expectIssue('New 52 Batman 7 Comic Book', '7');
  });
});

describe('explicit issue markers and precedence', () => {
  it.each([
    ['1983 Marvel Amazing Spider-Man #238 - CGC 9.6', '238'],
    ['Batman #423', '423'],
    ['#12 Comic Book', '12'],
    ['Spawn # 300 Comics', '300'],
    ['Batman #266Comics', '266'],
    ['Saga Issue 54A Comic Book', '54A'],
    ['Hellboy Issue: 2', '2'],
    ['Daredevil Issue No. 181', '181'],
    ['Daredevil IssueNo181', '181'],
    ['Invincible Issue No: #17', '17'],
    ['Sandman Issue Number 8', '8'],
    ['Sandman IssueNumber:8', '8'],
    ['Batman ISSUE-NUMBER: 423', '423'],
    ['Action Comics #1000 CGC 9.8', '1000'],
    ['Batman #001a 1990 CGC 9.8', '001a'],
    ['Batman #266 CGC 9 Comic Book', '266'],
    ['Batman #266 1990 Comic Book', '266'],
    ['Batman Certificate #12345678 Issue #266 Comic Book', '266'],
    ['Batman Lot #123 #266 Comic Book', '266'],
    ['Batman #266, CGC 9 Comic Book', '266'],
    ['Batman #266, 1990 Comic Book', '266'],
    ['Batman #266 & CBCS 10 Comic Book', '266'],
    ['Batman #266, PGX 8 Comic Book', '266'],
  ])('uses the explicit issue, not other digits, in %s', (title, token) => expectIssue(title, token));

  it('does not treat an explicitly labelled secondary homage as another offered issue', () => {
    expectIssue('Iron Man #126 1979 Newsstand Signed Bob Layton TOS #39 Homage Marvel', '126');
    expectIssue('Iron Man #126 Homage to Tales of Suspense #39', '126');
    expectIssue('Iron Man 126 Comic Book TOS #39 Homage Marvel', '126');
  });

  it('does not promote an unanchored reference to a genuine primary issue', () => {
    expectNoTitleIssue('Homage to Tales of Suspense #39');
  });
});

describe('numeric roles are not bare issues', () => {
  it.each([
    '266 Comic Book', 'Comic Book 266', '266', 'CGC 266 Comic Book',
    'Batman 266 comics', 'Batman 2 Comic Books', 'Batman 2 comics CGC 9.8',
    'Batman 2 ComicBooks',
    '2 comics Batman', 'Lot of 266 Batman Comic Books', 'Batman lot of 266 Comic Book',
    'Batman Quantity: 2 Comic Book', 'Batman Qty 2 Comic Book',
    'Batman CGC 9.8 Comic Book', 'Batman CBCS 9.6', 'Batman PGX 9.4 Comic Book',
    'Batman CGC 9 Comic Book', 'Batman CBCS 10', 'Batman PGX 8',
    'Batman graded 9.8 Comic Book', 'Batman Grade: 9 Comic Book', 'Batman NM 9',
    'Batman 9.8 Comic Book', 'Batman 9,8 Comic Book',
    'Batman 1990 Comic Book', 'Batman (1990)', '1990 Batman Comic Book',
    'Batman 12345678 Comic Book', 'Batman Certificate 266 Comic Book',
    'Batman Cert No. 266 Comic Book', 'Batman Certification Number: 266 Comic Book',
    'Batman Serial 266 Comic Book', 'Batman Inventory 266 Comic Book',
    'Batman Item 266 Comic Book', 'Batman SKU 266 Comic Book',
    'Batman $266 Comic Book', 'Batman USD 266 Comic Book', 'Batman 266 dollars',
    'Batman Price: 266 Comic Book', 'Batman 266.00 Comic Book',
    'Batman ends 266', 'Batman sold on 266', 'Batman (2) Comic Book',
    'Batman 32 pages', 'Batman 32 pp', 'Batman Page Count: 32 Comic Book',
    'Batman pages 32 Comic Book', 'Batman 32 copies',
    'Batman 12/25/1990 Comic Book', 'Batman 12.25.1990 Comic Book',
    'Batman January 12 Comic Book', 'Batman Dec. 25 Comic Book',
    'Batman Vol. 2 Comic Book', 'Batman Volume: 2',
    'Batman volume 2 1990 Comic Book', 'Batman 1st Appearance',
    'BatmanA266 Comic Book', 'Batman 266XYZ Comic Book', 'Batman #1234567 Comic Book',
    'Batman Certificate #266 Comic Book', 'Batman Certification No. #266 Comic Book',
    'Batman CGC #266 Comic Book', 'Batman lot #266 Comics', 'Lot identifier #266 Comic Book',
    'Batman Order #266 Comic Book', 'Batman SKU #266 Comic Book',
  ])('keeps non-issue digits intact: %s', title => {
    expectNoTitleIssue(title);
    if (!/^\d{1,3}[a-z]?$/i.test(title)) expect(parseComicIssueNumber(title)).toBeNull();
  });
});

describe('multiple possible issues and issue ranges fail closed', () => {
  it.each([
    'Batman #266 #267 Comics', 'Batman #266 and #267 Comic Books',
    'Batman #266-267 Comic Book', 'Batman #266 - #267 CGC 9.8',
    'Batman Issue 266–267 Comics', 'Batman Issue 266 through 267 Comic Books',
    'Batman #266/267 Comics', 'Batman #266, 267 Comics', 'Batman #266 & 267 Comics',
    'Batman #266 to 267 Comics', 'Batman #266 or #267 Comics',
    'Batman 266, 267 Comic Book', 'Batman 266 267 Comic Book',
    'Batman 266-267 Comic Book', 'Batman 266 and 267 Comic Book',
    'Batman 266 + 267 Comic Book', 'Batman 266/267 Comic Book',
    'Batman 266 Comic Book Superman 75 Comic Book',
    'Batman #266 Comic Book Superman 75 Comic Book',
    'Batman #266 and Superman 75 Comic Book',
    'Batman Issue 266, Issue 267 CGC 9.8',
    'Batman #266 #267 1990 CGC 9.8 Comic Book',
    'Batman #266-267 Spawn 300 Comic Book',
    'Batman 266 Comic Book 267 Comic Book',
    'Batman 266 Comic Book and 267 Comic Book',
    'Batman #266-267 CGC 9 Comic Book',
  ])('does not select or mask one issue in %s', title => {
    expectNoTitleIssue(title);
    expect(parseComicIssueNumber(title)).toBeNull();
  });
});

describe('temporary lot view preserves all non-issue facts and exact offsets', () => {
  it('masks only the parsed numeric span, preserving marker and explicit lot count', () => {
    const title = 'Batman #266 Comics lot of 2 CGC 9.8';
    expectIssue(title, '266');
    expect(withoutComicIssueNumberForLotParsing(title)).toBe('Batman #    Comics lot of 2 CGC 9.8');
  });

  it('does not erase a real count next to a bare series issue', () => {
    expectIssue('Batman 266 Comic Book, lot of 2 comics', '266');
  });

  it('keeps publication year, grade and certificate unchanged', () => {
    expectIssue('  1990 Batman #266 CGC 9.8 Cert #12345678  ', '266');
  });

  it('masks only the selected occurrence, not all matching title digits', () => {
    expectIssue('Batman #266 Comic Book Certificate 266', '266');
  });

  it('preserves offsets after non-ASCII text without normalizing the original', () => {
    expectIssue('🦇 Édition — Batman 423A Comic Book', '423A');
  });
});

describe('structured scalar compatibility is deliberately separate from title evidence', () => {
  it.each([
    ['0', '0'], ['1', '1'], ['001', '001'], ['999', '999'], ['54A', '54a'], [' 266 ', '266'],
    [266, '266'], [0, '0'], [9, '9'],
  ])('preserves supported scalar %s', (value, expected) => {
    expect(parseComicIssueNumber(value)).toBe(expected);
    expect(extractComicIssueFromTitle(value)).toBeNull();
    expect(withoutComicIssueNumberForLotParsing(value)).toBe(String(value));
  });

  it.each([null, undefined, {}, [], ['266'], true, false, NaN, Infinity, -2, 9.8, '1990', '1000', '1234567', '12AB', '12.AU', 'Unknown', ''])('does not manufacture scalar evidence from %s', value => {
    expect(parseComicIssueNumber(value)).toBeNull();
    expect(extractComicIssueFromTitle(value)).toBeNull();
  });

  it('does not execute arbitrary coercion hooks', () => {
    const value = { toString() { throw new Error('must not coerce objects'); } };
    expect(parseComicIssueNumber(value)).toBeNull();
    expect(withoutComicIssueNumberForLotParsing(value)).toBe('');
  });

  it('fails closed rather than truncating a title and hiding another issue', () => {
    const title = 'Batman #266 Comic Book' + ' '.repeat(4096) + ' Superman #75';
    expectNoTitleIssue(title);
    expect(parseComicIssueNumber(title)).toBeNull();
  });

  it('fails closed on excessive numeric evidence', () => {
    expectNoTitleIssue('Batman #266 Comic Book ' + Array(65).fill('1990').join(' '));
  });
});
