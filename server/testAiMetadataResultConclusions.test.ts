import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import {
  annotatePreVisualComparableScores,
  buildVisualTargetMetadata,
  withMetadataFieldComparisons,
} from './testAiVisualSourceFilter';

const LONG_COMMENTARY = 'Long score explanation commentary must not leak into the Result cell: diagnostics tooltip nested node new details. '.repeat(40);

type ResultCase = {
  name: string;
  status: string;
  titleDerivedStatus: string;
  contribution?: Record<string, unknown>;
  expected: string;
};

function resultCell(row: Record<string, unknown>): string {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, {
    listing: { metadataFieldComparisons: [row] },
  }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1]);
  expect(cells).toHaveLength(8);
  return cells[7];
}

describe('metadata Result conclusions remain presentation-only', () => {
  it.each<ResultCase>([
    {
      name: 'match', status: 'match', titleDerivedStatus: 'match', expected: 'match',
      contribution: { matched: true, titleDerived: true },
    },
    {
      name: 'different', status: 'different', titleDerivedStatus: 'match', expected: 'different',
      contribution: { matched: true, titleDerived: true },
    },
    {
      name: 'soft_difference', status: 'soft_difference', titleDerivedStatus: 'soft_difference', expected: 'soft difference',
    },
    {
      name: 'unknown', status: 'unknown', titleDerivedStatus: 'unknown', expected: 'unknown',
    },
    {
      name: 'unknown-status fallback', status: 'future_status', titleDerivedStatus: 'unknown', expected: 'unknown',
    },
  ])('renders $name as the eighth td with only the existing conclusion', ({ status, titleDerivedStatus, contribution, expected }) => {
    const cell = resultCell({
      targetField: 'Year', targetValue: '2024', candidateField: 'Year', candidateValue: '2024-25',
      titleDerivedValue: '2024-25 (detected in title)', status, titleDerivedStatus,
      rankingContribution: contribution, scoreExplanation: LONG_COMMENTARY,
    });
    expect(cell).toBe(expected);
    expect(cell).not.toMatch(/<[^>]+>/);
    expect(cell).not.toMatch(/commentary|diagnostics|tooltip|new details|score explanation/i);
  });

  it('keeps title-match presentation semantics while preserving the hard-difference negative control', () => {
    const titleMatch = resultCell({
      targetField: 'Title', targetValue: 'Macklin Celebrini', candidateField: 'Title', candidateValue: 'Macklin Celebrini',
      titleDerivedValue: 'Macklin Celebrini (detected in title)', status: 'unknown', titleDerivedStatus: 'match',
      rankingContribution: { matched: true, titleDerived: true }, scoreExplanation: LONG_COMMENTARY,
    });
    const hardDifference = resultCell({
      targetField: 'Title', targetValue: 'Macklin Celebrini', candidateField: 'Title', candidateValue: 'Other Player',
      titleDerivedValue: 'Macklin Celebrini (detected in title)', status: 'different', titleDerivedStatus: 'match',
      rankingContribution: { matched: true, titleDerived: true }, scoreExplanation: LONG_COMMENTARY,
    });
    expect(titleMatch).toBe('match');
    expect(hardDifference).toBe('different');
  });
});

describe('synthetic Hockey Macklin Celebrini metadata DTO preserves source facts', () => {
  it('keeps scores, original observations, soft year difference, columns, and immutable input', () => {
    const target = buildVisualTargetMetadata({
      title: '2024 Upper Deck Macklin Celebrini Young Guns #451',
      category: 'sports_cards', itemType: 'single_card',
      fullItemDetails: { year: '2024', sport: 'Hockey', manufacturer: 'Upper Deck', setName: 'Young Guns', player: 'Macklin Celebrini', cardNumber: '451' },
    });
    const candidate = {
      title: '2024-25 Upper Deck Macklin Celebrini Young Guns #451',
      year: '2024-25', sport: 'Hockey', manufacturer: 'Upper Deck', setName: 'Young Guns', player: 'Macklin Celebrini', cardNumber: '451',
      itemDetails: { year: '2024-25', sport: 'Hockey', manufacturer: 'Upper Deck', setName: 'Young Guns', player: 'Macklin Celebrini', cardNumber: '451' },
      sourceEvidence: { sentinel: 'unchanged' },
    };
    const before = JSON.stringify(candidate);
    const annotated = annotatePreVisualComparableScores([candidate], target)[0];
    const output = withMetadataFieldComparisons(target, annotated) as any;
    const rows = output.metadataFieldComparisons;
    const year = rows.find((row: any) => row.fieldKey === 'year');
    expect(output.metadataMatchScore).toBeTypeOf('number');
    expect(output.metadataScoreAwards).toEqual(expect.any(Array));
    expect(year).toMatchObject({ targetValue: '2024', candidateValue: '2024-25', status: 'soft_difference' });
    expect(year?.titleDerivedValue).toContain('2024-25');
    expect(year?.scoreExplanation).toContain('Original observations:');
    expect(rows.every((row: any) => row.targetField && row.candidateField)).toBe(true);
    expect(rows.every((row: any) => !Object.prototype.hasOwnProperty.call(row, 'scoreExplanation') || typeof row.scoreExplanation === 'string')).toBe(true);
    expect(JSON.stringify(candidate)).toBe(before);
    expect(output.sourceEvidence).toEqual({ sentinel: 'unchanged' });
    const outputBeforeRender = JSON.stringify(output);
    const rendered = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: output }));
    const withoutCommentary = {
      ...output,
      metadataFieldComparisons: rows.map(({ scoreExplanation, ...row }: any) => row),
    };
    expect(rendered).toBe(renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: withoutCommentary })));
    expect(rendered).not.toContain('Original observations:');
    expect(rendered).not.toContain('data-ranking-score-explanation');
    expect(rendered).toContain('soft difference');
    expect(rendered).toContain('Macklin Celebrini');
    expect(rendered).toContain('2024-25');
    expect(rendered).toContain(`data-ranking-score-total="true">${output.metadataMatchScore}<`);
    expect(JSON.stringify(output)).toBe(outputBeforeRender);
  });
});
