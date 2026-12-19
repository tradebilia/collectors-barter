import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Row = Record<string, any>;
const baseRow: Row = {
  fieldKey: 'manufacturer', targetField: 'Manufacturer', targetValue: 'O-Pee-Chee',
  candidateField: 'Manufacturer', candidateValue: 'Unknown', titleDerivedValue: 'Topps',
  status: 'different', titleDerivedStatus: 'different',
};

function resolution(overrides: Row = {}): Row {
  return {
    state: 'resolved', source: 'title', originalValue: 'Unknown', value: 'Topps',
    reason: 'Unambiguous manufacturer in the candidate title.',
    observations: [{ source: 'title', value: 'Topps', raw: '1979 TOPPS #18 WAYNE GRETZKY', path: 'title' }],
    ...overrides,
  };
}

function render(rows: Row[], extra: Row = {}) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, {
    listing: { category: 'sports_cards', metadataFieldComparisons: rows, ...extra },
  }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const renderedRows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(row => {
    const cells = [...row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)]
      .map(cell => ({ attributes: cell[1], content: cell[2] }));
    expect(cells).toHaveLength(8);
    return cells;
  });
  expect([...html.matchAll(/<th\b/g)]).toHaveLength(8);
  return { html, rows: renderedRows };
}

function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function tooltip(attributes: string): string {
  return attributes.match(/\btitle="([\s\S]*?)"/)?.[1] ?? '';
}

describe('resolved Sports Cards Candidate value provenance in the actual table', () => {
  it.each(['metadata', 'description', 'title', 'policy'] as const)(
    'shows Source: %s independently of target agreement, awards, and score highlights', source => {
      const original = JSON.stringify(baseRow);
      const row = {
        ...baseRow,
        rankingContribution: { matched: false, potentialPoints: 10, awardedPoints: 0 },
        candidateResolution: resolution({ source }),
      };
      const before = JSON.stringify(row);
      const { html, rows: [cells] } = render([row], { metadataMatchScore: 0 });
      expect(visibleText(cells[3].content)).toBe(`ToppsSource: ${source}`);
      expect(cells[3].content).toContain(`data-candidate-value-source="${source}"`);
      expect(cells[3].content).toContain('data-candidate-resolution-state="resolved"');
      expect(cells[3].content).not.toMatch(/bg-(?:amber|cyan|sky|violet)/);
      expect(cells[0].content).not.toMatch(/bg-(?:amber|cyan|sky|violet)/);
      expect(cells[2].content).not.toMatch(/bg-(?:amber|cyan|sky|violet)/);
      expect(cells[6].content).toBe('0');
      expect(cells[7].content).toBe('different');
      expect(html).toContain('data-ranking-score-total="true">0<');
      expect(JSON.stringify(row)).toBe(before);
      expect(JSON.stringify(baseRow)).toBe(original);
    },
  );

  it('shows title provenance with no rankingContribution and keeps separate title evidence', () => {
    const { rows: [cells] } = render([{ ...baseRow, candidateResolution: resolution() }]);
    expect(cells[3].content).toContain('Source: title');
    expect(visibleText(cells[4].content)).toBe('Topps');
    expect(cells[4].content).not.toContain('Source: title');
    expect(cells[6].content).toBe('0');
    expect(cells[7].content).toBe('different');
  });

  it.each([
    ['missing', 'Missing evidence'],
    ['ambiguous', 'Ambiguous evidence'],
    ['conflicted', 'Conflicting evidence'],
  ] as const)('shows %s evidence without borrowing a scored title match', (state, label) => {
    const row = {
      ...baseRow, status: 'unknown', titleDerivedStatus: 'match',
      rankingContribution: { matched: true, titleDerived: true, potentialPoints: 10, awardedPoints: 10 },
      candidateResolution: resolution({ state, source: null, value: 'Unknown', reason: `${state} observations require review.` }),
    };
    const { rows: [cells] } = render([row]);
    expect(visibleText(cells[3].content)).toBe(`Unknown${label}`);
    expect(cells[3].content).toContain(`data-candidate-resolution-state="${state}"`);
    expect(cells[3].content).not.toContain('data-candidate-value-source');
    expect(cells[3].content).not.toContain('Source:');
    expect(tooltip(cells[3].attributes)).toContain(`${state} observations require review.`);
    expect(cells[6].content).toBe('10');
    expect(cells[0].content).toContain('bg-sky');
    expect(cells[4].content).toContain('bg-violet');
    expect(cells[7].content).toBe('unknown');
    expect(cells[7].attributes).toContain('text-slate-300');
  });

  it.each(['missing', 'ambiguous', 'conflicted'])('does not render a stale Match beside %s evidence', state => {
    const row = { ...baseRow, status: 'match', titleDerivedStatus: 'match',
      rankingContribution: { matched: true, titleDerived: true, awardedPoints: 10 },
      candidateResolution: resolution({ state, source: null, value: 'Unknown' }) };
    const { rows: [cells] } = render([row]);
    expect(cells[7].content).toBe('unknown');
    expect(cells[6].content).toBe('10');
    expect(row.status).toBe('match');
  });

  it('preserves opposing original values and individual observations in a hover-only tooltip', () => {
    const row = {
      ...baseRow, candidateValue: 'Upper Deck',
      candidateResolution: resolution({
        state: 'conflicted', source: null, originalValue: 'Upper Deck', value: 'Upper Deck',
        reason: 'Meaningful provider manufacturer opposes title evidence.',
        observations: [
          { source: 'metadata', value: 'Upper Deck', raw: 'UPPER DECK', path: 'details.manufacturer' },
          { source: 'title', value: 'Topps', raw: '1979 TOPPS #18', path: 'title' },
        ],
      }),
    };
    const { rows: [cells] } = render([row]);
    const title = tooltip(cells[3].attributes);
    expect(title).toContain('Original supplied/display value: Upper Deck');
    expect(title).toContain('Meaningful provider manufacturer opposes title evidence.');
    expect(title).toContain('metadata · details.manufacturer: Upper Deck; original: UPPER DECK');
    expect(title).toContain('title · title: Topps; original: 1979 TOPPS #18');
    expect(visibleText(cells[3].content)).toBe('Upper DeckConflicting evidence');
    expect(cells[7].content).toBe('different');
    expect(cells[7].content).not.toMatch(/<|Original|provider|TOPPS|Source/);
  });

  it('bounds tooltip text and observation count rather than rendering a large evidence dump', () => {
    const observations = Array.from({ length: 50 }, (_, index) => ({
      source: 'metadata', path: `details.alias${index}`, value: 'V'.repeat(1000), raw: 'R'.repeat(1000),
    }));
    const { rows: [cells] } = render([{
      ...baseRow,
      candidateResolution: resolution({ reason: 'Reason '.repeat(1000), observations }),
    }]);
    const title = tooltip(cells[3].attributes);
    expect(title.length).toBeLessThan(3500);
    expect(title).toContain('Original supplied/display value: Unknown');
    expect(title).toContain('details.alias0');
    expect(title).toContain('details.alias5');
    expect(title).not.toContain('details.alias6');
    expect(title).toContain('44 additional observations not shown.');
    expect(title).toContain('…');
    expect(visibleText(cells[3].content)).toBe('ToppsSource: title');
    expect(cells[7].content).toBe('different');
  });

  it.each([
    ['match', 'unknown', 'match'],
    ['different', 'match', 'different'],
    ['soft_difference', 'soft_difference', 'soft difference'],
    ['unknown', 'unknown', 'unknown'],
  ])('keeps the %s Result conclusion-only for resolved evidence', (status, titleDerivedStatus, expected) => {
    const { rows: [cells] } = render([{
      ...baseRow, status, titleDerivedStatus, scoreExplanation: 'Private score commentary and original observations.',
      candidateResolution: resolution(),
    }]);
    expect(cells[7].content).toBe(expected);
    expect(cells[7].content).not.toMatch(/<|Source:|Reason|Original|commentary/);
  });

  it('retains the existing title-match shortcut only for resolved or contract-free rows', () => {
    const row = { ...baseRow, status: 'unknown', titleDerivedStatus: 'match', rankingContribution: { matched: true, titleDerived: true } };
    const { rows } = render([row, { ...row, candidateResolution: resolution() }]);
    expect(rows.map(cells => cells[7].content)).toEqual(['match', 'match']);
  });

  it('does not duplicate a shared grade award or alter score-driven highlights', () => {
    const award = { field: 'grade', source: 'title', awardedPoints: 10 };
    const contribution = { matched: true, structured: false, titleDerived: true, potentialPoints: 10, awards: [award] };
    const scoredRows = ['Grade', 'Is Graded'].map((field, index) => ({
      ...baseRow, targetField: field, candidateField: field, candidateValue: index ? 'Yes' : '7',
      status: 'match', titleDerivedStatus: 'match', titleDerivedValue: index ? 'Yes' : '7', rankingContribution: contribution,
    }));
    const resolvedRows = scoredRows.map(row => ({
      ...row, candidateResolution: resolution({ value: row.candidateValue }),
    }));
    const baseline = render(scoredRows, { metadataMatchScore: 10 });
    const resolved = render(resolvedRows, { metadataMatchScore: 10 });
    expect(resolved.rows.map(cells => cells[6].content)).toEqual(['10', '0']);
    expect(resolved.html).toContain('data-ranking-score-total="true">10<');
    for (let index = 0; index < scoredRows.length; index++) {
      for (const cell of [0, 1, 2, 4, 5, 6, 7]) expect(resolved.rows[index][cell]).toEqual(baseline.rows[index][cell]);
      expect(resolved.rows[index][3].content).toContain('Source: title');
      expect(resolved.rows[index][3].content.match(/<span[^>]*>/)?.[0])
        .toBe(baseline.rows[index][3].content.match(/<span[^>]*>/)?.[0]);
    }
  });

  it.each(['coins', 'movies', 'sports_cards'])('leaves contract-free %s rows unchanged', category => {
    const { rows: [cells] } = render([{ ...baseRow, candidateValue: 'Provider original' }], { category });
    expect(visibleText(cells[3].content)).toBe('Provider original');
    expect(cells[3].attributes).not.toContain('title=');
    expect(cells[3].content).not.toMatch(/data-candidate-|Source:|evidence/);
    expect(cells[6].content).toBe('0');
    expect(cells[7].content).toBe('different');
  });
});
