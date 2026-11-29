import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw Error('Stage2 tests forbid model calls'); }) }));
import {
  annotatePreVisualComparableScores, buildMetadataFieldComparisons, buildVisualTargetMetadata,
  sportsCardSingleVisualScore, sportsCardSetVisualScore, sportsCardUnopenedVisualScore,
  withMetadataFieldComparisons, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Fixture = { id: string; field: 'player' | 'year' | 'cardNumber'; details: Record<string, unknown>;
  candidate: VisualSourceCandidate; points: number; status: 'match' | 'different' | 'unknown';
  subtype?: string; paths?: string[]; targetPaths?: string[]; retain?: Record<string, number> };
const neutral = 'Tangible collectible';
const fixtures: Fixture[] = [
  { id: 'year/title-only', field: 'year', details: { year: '1989' }, candidate: { title: '1989 single card' }, points: 15, status: 'match' },
  ...['single_card', 'set', 'card_set', 'unopened_product'].map(subtype => ({
    id: `year/original-title-conflict/${subtype}`, subtype, field: 'year' as const, details: { year: '1989' },
    candidate: { title: 'Tangible collectible 1989', fullItemDetails: { year: '1990' } }, points: 0, status: 'different' as const,
    paths: ['fullItemDetails.year=1990'],
  })),
  { id: 'year/opposed-alias', field: 'year', details: { year: '1989' }, candidate: { title: neutral, itemDetails: { year: '1989', issueYear: '1990' } }, points: 0, status: 'different', paths: ['itemDetails.year=1989', 'itemDetails.issueYear=1990'] },
  { id: 'year/opposed-wrappers', field: 'year', details: { year: '1989' }, candidate: { title: neutral, normalizedStructuredMetadata: { year: '1989' }, fullItemDetails: { year: '1990' } }, points: 0, status: 'different', paths: ['normalizedStructuredMetadata.year=1989', 'fullItemDetails.year=1990'] },
  { id: 'year/opposed-aspect-array', field: 'year', details: { year: '1989' }, candidate: { title: neutral, localizedAspects: [{ name: 'Year', values: ['1989', '1990'] }] }, points: 0, status: 'different', paths: ['localizedAspects[0].values[0]=1989', 'localizedAspects[0].values[1]=1990'] },
  { id: 'year/benign-equivalent-alias', field: 'year', details: { year: '1989' }, candidate: { title: neutral, itemDetails: { year: 1989, issueYear: '1989' } }, points: 15, status: 'match' },
  { id: 'year/benign-aspect-duplicates', field: 'year', details: { year: '1989' }, candidate: { title: neutral, localizedAspects: [{ name: 'Year', values: [1989, '1989'] }] }, points: 15, status: 'match', paths: ['localizedAspects[0].values[0]=1989', 'localizedAspects[0].values[1]=1989'] },
  { id: 'year/missing', field: 'year', details: { year: '1989' }, candidate: { title: neutral }, points: 0, status: 'unknown' },
  { id: 'cardNumber/opposed-alias', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: neutral, itemDetails: { cardNumber: '401', cardNo: '402' } }, points: 0, status: 'different', paths: ['itemDetails.cardNumber=401', 'itemDetails.cardNo=402'] },
  { id: 'cardNumber/opposed-wrappers', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: neutral, normalizedStructuredMetadata: { cardNumber: '401' }, fullItemDetails: { cardNumber: '402' } }, points: 0, status: 'different', paths: ['normalizedStructuredMetadata.cardNumber=401', 'fullItemDetails.cardNumber=402'] },
  { id: 'cardNumber/opposed-aspect-array', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: neutral, localizedAspects: [{ name: 'Card Number', values: ['401', '402'] }] }, points: 0, status: 'different', paths: ['localizedAspects[0].values[0]=401', 'localizedAspects[0].values[1]=402'] },
  { id: 'cardNumber/benign-equivalent-alias', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: neutral, itemDetails: { cardNumber: 401, cardNo: '401' } }, points: 15, status: 'match' },
  { id: 'cardNumber/benign-aspect-duplicates', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: neutral, localizedAspects: [{ name: 'Card Number', values: [401, '401'] }] }, points: 15, status: 'match', paths: ['localizedAspects[0].values[0]=401', 'localizedAspects[0].values[1]=401'] },
  { id: 'cardNumber/structured-title-opposition-preserved', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: '#402', itemDetails: { cardNumber: '401' } }, points: 0, status: 'different' },
  { id: 'cardNumber/title-only', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: 'single card #401' }, points: 15, status: 'match' },
  { id: 'cardNumber/missing', field: 'cardNumber', details: { cardNumber: '401' }, candidate: { title: neutral }, points: 0, status: 'unknown' },
  ...(['year', 'cardNumber'] as const).flatMap(field => {
    const value = field === 'year' ? '1989' : '401', opposite = field === 'year' ? '1990' : '402';
    const alias = field === 'year' ? 'issueYear' : 'cardNo';
    return [
      { id: `${field}/root-alias-conflict`, field, details: { [field]: value }, candidate: { title: neutral, [field]: value, [alias]: opposite }, points: 0, status: 'different' as const },
      { id: `${field}/normalized-label-conflict`, field, details: { [field]: value }, candidate: { title: neutral, details: { [field]: value, [field === 'year' ? 'Year' : 'Card Number']: opposite } }, points: 0, status: 'different' as const },
      { id: `${field}/repeated-singleton-conflict`, field, details: { [field]: value }, candidate: { title: neutral, aspects: [{ name: field, value }, { name: field, value: opposite }] }, points: 0, status: 'different' as const },
      { id: `${field}/bounded-json-conflict`, field, details: { [field]: value }, candidate: { title: neutral, structuredMetadata: JSON.stringify({ [field]: value, [alias]: opposite }) }, points: 0, status: 'different' as const },
      { id: `${field}/placeholder-recovery`, field, details: { [field]: value }, candidate: { title: neutral, [field]: 'Unknown', details: { [alias]: value } }, points: 15, status: 'match' as const },
      { id: `${field}/other-custom-recovery`, field, details: { [field]: value }, candidate: { title: neutral, details: { [field]: 'Other', [`custom${field[0].toUpperCase()}${field.slice(1)}`]: value } }, points: 15, status: 'match' as const },
      { id: `${field}/target-alias-conflict`, field, details: { [field]: value, [alias]: opposite }, candidate: { title: neutral, details: { [field]: value } }, points: 0, status: 'different' as const, targetPaths: [`fullItemDetails.${alias}=${opposite}`] },
      { id: `${field}/target-equivalent-array`, field, details: { [field]: [value, value] }, candidate: { title: neutral, details: { [field]: value } }, points: 15, status: 'match' as const },
      { id: `${field}/missing-target`, field, details: {}, candidate: { title: neutral, details: { [field]: value } }, points: 0, status: 'unknown' as const },
      { id: `${field}/unknown-target`, field, details: { [field]: 'Unknown' }, candidate: { title: neutral, details: { [field]: value } }, points: 0, status: 'unknown' as const },
      { id: `${field}/unsupported-and-stale-flags`, field, details: { [field]: value }, candidate: { title: neutral, providerMetadata: { [field]: value }, metadataMatchScore: 100, metadataScoreAwards: [{ field, source: 'structured' as const, awardedPoints: 15, evidence: [{ field, source: 'structured' as const, value }] }] }, points: 0, status: 'unknown' as const },
    ];
  }),
  { id: 'year/span-is-not-scalar-equivalence', field: 'year', details: { year: '1989' }, candidate: { title: neutral, details: { year: '1989/1990' } }, points: 0, status: 'unknown' },
  { id: 'year/conflict-keeps-number-and-manufacturer-OR', field: 'year', details: { year: '1989', cardNumber: '401', manufacturer: 'Topps', setName: 'Stadium Club' }, candidate: { title: neutral, details: { year: '1989', issueYear: '1990', cardNumber: '401', manufacturer: 'Topps', setName: 'Stadium Club' } }, points: 0, status: 'different', retain: { cardNumber: 15, manufacturerOrSet: 15 } },
  { id: 'cardNumber/conflict-keeps-year', field: 'cardNumber', details: { year: '1989', cardNumber: '401' }, candidate: { title: neutral, details: { year: '1989', cardNumber: '401', cardNo: '402' } }, points: 0, status: 'different', retain: { year: 15 } },
];
const playerFixtures: Omit<Fixture, 'field' | 'details'>[] = [
  { id: 'player/original-title-conflict', candidate: { title: 'Tangible collectible Ken Griffey Jr', fullItemDetails: { player: 'Fred Griffey Jr' } }, points: 0, status: 'different', paths: ['fullItemDetails.player=Fred Griffey Jr'] },
  { id: 'player/opposed-alias', candidate: { title: neutral, itemDetails: { player: 'Ken Griffey Jr', athlete: 'Fred Griffey Jr' } }, points: 0, status: 'different', paths: ['itemDetails.player=Ken Griffey Jr', 'itemDetails.athlete=Fred Griffey Jr'] },
  { id: 'player/opposed-wrappers', candidate: { title: neutral, normalizedStructuredMetadata: { player: 'Ken Griffey Jr' }, fullItemDetails: { player: 'Fred Griffey Jr' } }, points: 0, status: 'different', paths: ['normalizedStructuredMetadata.player=Ken Griffey Jr', 'fullItemDetails.player=Fred Griffey Jr'] },
  { id: 'player/opposed-normalized-label', candidate: { title: neutral, itemDetails: { Player: 'Ken Griffey Jr', player: 'Fred Griffey Jr' } }, points: 0, status: 'different', paths: ['itemDetails.Player=Ken Griffey Jr', 'itemDetails.player=Fred Griffey Jr'] },
  { id: 'player/opposed-aspect-array', candidate: { title: neutral, localizedAspects: [{ name: 'Player', values: ['Ken Griffey Jr', 'Fred Griffey Jr'] }] }, points: 0, status: 'different', paths: ['localizedAspects[0].values[0]=Ken Griffey Jr', 'localizedAspects[0].values[1]=Fred Griffey Jr'] },
  { id: 'player/benign-equivalent-alias', candidate: { title: neutral, itemDetails: { player: 'Ken Griffey Jr', athlete: 'Ken Griffey Jr.' } }, points: 20, status: 'match' },
  { id: 'player/benign-duplicate-wrappers', candidate: { title: neutral, normalizedStructuredMetadata: { player: 'Ken Griffey Jr' }, fullItemDetails: { player: 'Ken Griffey Jr' } }, points: 20, status: 'match' },
  { id: 'player/placeholder-json-recovery', candidate: { title: neutral, player: 'Unknown', itemDetails: JSON.stringify({ athlete: 'Ken Griffey Jr' }) }, points: 20, status: 'match' },
  { id: 'player/title-only', candidate: { title: 'Ken Griffey Jr single card' }, points: 20, status: 'match' },
  { id: 'player/missing', candidate: { title: neutral }, points: 0, status: 'unknown' },
  { id: 'player/benign-aspect-duplicates', candidate: { title: neutral, localizedAspects: [{ name: 'Player', values: ['Ken Griffey Jr', 'Ken Griffey Jr'] }] }, points: 20, status: 'match' },
  { id: 'player/explicit-difference', candidate: { title: neutral, itemDetails: { player: 'Fred Griffey Jr' } }, points: 0, status: 'different' },
  { id: 'player/root-conflict', candidate: { title: neutral, player: 'Ken Griffey Jr', athlete: 'Fred Griffey Jr' }, points: 0, status: 'different' },
  { id: 'player/repeated-singleton-conflict', candidate: { title: neutral, aspects: [{ name: 'Player', value: 'Ken Griffey Jr' }, { name: 'Player', value: 'Fred Griffey Jr' }] }, points: 0, status: 'different' },
  { id: 'player/unsupported-root-playerName', candidate: { title: neutral, playerName: 'Ken Griffey Jr' }, points: 0, status: 'unknown' },
  { id: 'player/accepted-nested-playerName', candidate: { title: neutral, details: { playerName: 'Ken Griffey Jr' } }, points: 20, status: 'match' },
  { id: 'player/surname-not-full-identity', candidate: { title: neutral, details: { player: 'Griffey' } }, points: 0, status: 'different' },
  { id: 'player/other-custom-recovery', candidate: { title: neutral, details: { player: 'Other', customPlayer: 'Ken Griffey Jr' } }, points: 20, status: 'match' },
  { id: 'player/stale-transport-not-evidence', candidate: { title: neutral, metadataMatchScore: 100, metadataScoreAwards: [{ field: 'player', source: 'title', awardedPoints: 20, evidence: [{ field: 'player', source: 'title', value: 'Ken Griffey Jr' }] }] }, points: 0, status: 'unknown' },
];
fixtures.push(...playerFixtures.map(f => ({ ...f, field: 'player' as const, details: { player: 'Ken Griffey Jr' } })),
  { id: 'player/unrelated-awards-survive', field: 'player', details: { player: 'Ken Griffey Jr', year: '1989', cardNumber: '401' }, candidate: { title: neutral, itemDetails: { player: 'Ken Griffey Jr', athlete: 'Fred Griffey Jr', year: '1989', cardNumber: '401' } }, points: 0, status: 'different', retain: { year: 15, cardNumber: 15 } },
  { id: 'player/target-alias-conflict', field: 'player', details: { player: 'Ken Griffey Jr', athlete: 'Fred Griffey Jr' }, candidate: { title: neutral, details: { player: 'Ken Griffey Jr' } }, points: 0, status: 'different', targetPaths: ['fullItemDetails.athlete=Fred Griffey Jr'] },
  { id: 'player/target-equivalent-array', field: 'player', details: { player: ['Ken Griffey Jr', 'Ken Griffey Jr.'] }, candidate: { title: neutral, details: { player: 'Ken Griffey Jr' } }, points: 20, status: 'match' },
  { id: 'player/missing-target', field: 'player', details: {}, candidate: { title: neutral, details: { player: 'Ken Griffey Jr' } }, points: 0, status: 'unknown' });
const sum = (awards: readonly { awardedPoints?: number }[]) => awards.reduce((n, a) => n + (a.awardedPoints ?? 0), 0);
for (const f of fixtures) describe(`Stage2 Sports ${f.id}`, () => {
  const evaluate = () => {
    const before = JSON.stringify(f);
    const subtype = f.subtype ?? 'single_card';
    const target = buildVisualTargetMetadata({ title: neutral, category: 'sports_cards', itemType: subtype, fullItemDetails: f.details });
    const scorer = subtype === 'single_card' ? sportsCardSingleVisualScore : subtype === 'unopened_product' ? sportsCardUnopenedVisualScore : sportsCardSetVisualScore;
    const score = scorer(f.candidate, target);
    const annotated = annotatePreVisualComparableScores([f.candidate], target)[0];
    const direct = buildMetadataFieldComparisons(target, annotated);
    const projected = withMetadataFieldComparisons(target, annotated);
    const rows = projected.metadataFieldComparisons ?? [];
    const owner = rows.find(r => r.fieldKey === f.field);
    const html = renderToStaticMarkup(<MetadataComparisonTable listing={projected} />);
    return { before, target, score, annotated, direct, projected, rows, owner, html };
  };
  it('corrects actual component points and preserves unrelated native terms', () => {
    const p = evaluate();
    expect(sum((p.score.awards ?? []).filter(a => a.field === f.field))).toBe(f.points);
    for (const [field, points] of Object.entries(f.retain ?? {})) expect(sum((p.score.awards ?? []).filter(a => a.field === field))).toBe(points);
    expect(p.annotated.metadataMatchScore).toBe(p.score.score);
  });
  it('has honest canonical owner, title and SSR Result', () => {
    const p = evaluate();
    expect(p.owner?.status).toBe(f.status);
    expect(p.direct.find(r => r.fieldKey === f.field)?.status).toBe(f.status);
    const index = p.rows.findIndex(r => r.fieldKey === f.field);
    const tr = p.html.match(/<tbody>(.*?)<\/tbody>/)?.[1].match(/<tr.*?<\/tr>/g)?.[index];
    expect(tr?.match(/<td.*?<\/td>/g)?.at(-1)?.replace(/<[^>]+>/g, ' ')).toContain(f.status);
    if (f.id.includes('original-title-conflict')) expect(p.owner?.titleDerivedStatus).toBe('match');
  });
  it('retains scalar originals and physical target/candidate paths', () => {
    const p = evaluate();
    for (const path of f.paths ?? []) expect(p.owner?.scoreExplanation).toContain(`candidate:${path}`);
    for (const path of f.targetPaths ?? []) expect(p.owner?.scoreExplanation).toContain(`target:${path}`);
    expect(JSON.stringify(f)).toBe(p.before);
  });
  it('preserves potentials and exactly-once SSR/projector totals and idempotence', () => {
    const p = evaluate();
    expect(p.rows.reduce((n, r) => n + (r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    expect(p.owner?.rankingContribution?.potentialPoints).toBe(f.field === 'player' ? 20 : f.subtype === 'unopened_product' ? 10 : 15);
    expect(sum(p.score.awards ?? [])).toBe(p.score.score);
    expect(p.rows.reduce((n, r) => n + (r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(p.score.score);
    expect([...p.html.matchAll(/data-ranking-score="true"[^>]*>(\d+)</g)].reduce((n, m) => n + Number(m[1]), 0)).toBe(p.score.score);
    expect(withMetadataFieldComparisons(p.target, p.projected).metadataFieldComparisons).toEqual(p.rows);
  });
  it('keeps actual winning scalar/source or removes all contested paid evidence', () => {
    const p = evaluate();
    const contribution = p.owner?.rankingContribution;
    expect(contribution?.awardedPoints).toBe(f.points);
    if (!f.points) {
      expect(contribution?.awards).toEqual([]);
      expect(contribution?.sources).toEqual([]);
      expect(contribution?.scoringEvidence).toEqual([]);
      expect(contribution?.structured).toBe(false);
      expect(contribution?.titleDerived).toBe(false);
    } else {
      expect(contribution?.awards).toHaveLength(1);
      expect(contribution?.awards?.[0].evidence?.[0].value).not.toContain(',');
      expect(contribution?.sources).toEqual([f.id.includes('title-only') ? 'title' : 'structured']);
    }
  });
});
