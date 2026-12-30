import { describe, expect, it } from 'vitest';
import {
  COMIC_DISTRIBUTION_VISUAL_INSTRUCTION,
  COMIC_DISTRIBUTION_VISUAL_SCHEMA,
  comicDistributionVisualStatus,
  normalizeComicDistributionVisualAssessment,
  type ComicDistributionVisualAssessment,
  type ComicDistributionVisualSide,
} from './testAiComicDistributionVisual';

const side = (
  distribution: ComicDistributionVisualSide['distribution'],
  indicator: ComicDistributionVisualSide['indicator'],
  observation: string,
): ComicDistributionVisualSide => ({ distribution, indicator, observation });
const pair = (target: ComicDistributionVisualSide, candidate: ComicDistributionVisualSide): ComicDistributionVisualAssessment => ({ target, candidate });
const direct = side('direct', 'art_box', 'The actual lower-left cover box contains a Spider-Man head instead of UPC bars.');
const newsstand = side('newsstand', 'uncrossed_upc', 'The actual lower-left cover box has a clear, uncrossed UPC on this era-appropriate issue.');
const laterDirect = side('direct', 'direct_marked_upc', 'The cover UPC box visibly reads Direct Edition beside the bars.');
const struckDirect = side('direct', 'struck_upc', 'A diagonal strike visibly crosses the UPC in the cover distribution box.');
const blankDirect = side('direct', 'blank_box', 'The complete visible distribution box is intentionally blank on this issue with known blank direct boxes.');
const notApplicable = side('not_applicable', 'no_distinct_editions', 'This identified issue is genuinely known to have no distinct direct and newsstand editions.');
const unreadable = side('unknown', 'unreadable', 'The actual cover distribution box is cropped out and cannot be independently read.');

type StatusFixture = [string, ComicDistributionVisualAssessment, ReturnType<typeof comicDistributionVisualStatus>];
const statusFixtures: StatusFixture[] = [
  ['two independently confirmed art-box direct editions', pair(direct, { ...direct, observation: 'Candidate cover distribution box visibly contains a Spider-Man logo.' }), 'match'],
  ['two confirmed era-appropriate newsstand UPCs', pair(newsstand, { ...newsstand, observation: 'Candidate cover UPC is clearly visible and uncrossed for this issue.' }), 'match'],
  ['target direct and candidate newsstand hard opposition', pair(direct, newsstand), 'different'],
  ['target newsstand and candidate direct reverse opposition', pair(newsstand, direct), 'different'],
  ['publisher-neutral direct art box versus newsstand', pair(side('direct', 'art_box', 'The non-Marvel cover uses the publisher art logo in its known direct-edition distribution box.'), newsstand), 'different'],
  ['later Direct Edition UPC versus newsstand UPC', pair(laterDirect, newsstand), 'different'],
  ['later Direct Edition UPC and direct art box are compatible', pair(laterDirect, direct), 'match'],
  ['struck direct UPC versus normal newsstand UPC', pair(struckDirect, newsstand), 'different'],
  ['struck UPC and explicit Direct Edition UPC are compatible', pair(struckDirect, laterDirect), 'match'],
  ['two positively identified blank direct boxes', pair(blankDirect, { ...blankDirect }), 'match'],
  ['two explicit supported no-distinct-edition observations', pair(notApplicable, { ...notApplicable }), 'match'],
  ['not applicable and direct cannot invent an edition difference', pair(notApplicable, direct), 'unknown'],
  ['newsstand and not applicable cannot invent an edition difference', pair(newsstand, notApplicable), 'unknown'],
  ['unknown with a readable UPC cannot infer newsstand', pair(side('unknown', 'uncrossed_upc', 'A UPC is visible, but this publisher and era are not established.'), newsstand), 'unknown'],
  ['unknown with art indicator cannot borrow target direct classification', pair(direct, side('unknown', 'art_box', 'An art box is visible, but its distribution significance is ambiguous for this issue.')), 'unknown'],
  ['two unreadable covers are inconclusive, not agreement', pair(unreadable, { ...unreadable }), 'unknown'],
  ['newsstand with art_box is an incompatible basis', pair(side('newsstand', 'art_box', 'An art replacement is visible in the cover distribution box.'), direct), 'unknown'],
  ['direct with uncrossed_upc is not supported by UPC alone', pair(side('direct', 'uncrossed_upc', 'Normal bars are visible with no Direct Edition marking.'), newsstand), 'unknown'],
  ['explicit direct with unreadable evidence cannot create opposition', pair(side('direct', 'unreadable', 'The cover box is blurred beyond recognition.'), newsstand), 'unknown'],
  ['not applicable with blank_box is not proof of no distinct editions', pair(side('not_applicable', 'blank_box', 'No distribution indicator can be read.'), notApplicable), 'unknown'],
  ['newsstand with other cannot rely on a grading-holder tracking barcode', pair(side('newsstand', 'other', 'Only the grading-holder certification tracking barcode is readable.'), direct), 'unknown'],
  ['direct with no_distinct_editions is an incompatible basis', pair(side('direct', 'no_distinct_editions', 'There are no known distinct distribution editions for this issue.'), newsstand), 'unknown'],
];

const malformedFixtures: [string, unknown][] = [
  ['undefined', undefined],
  ['null', null],
  ['empty object', {}],
  ['JSON string is not parsed', JSON.stringify(pair(direct, newsstand))],
  ['top-level array', [direct, newsstand]],
  ['missing target', { candidate: newsstand }],
  ['missing candidate', { target: direct }],
  ['null candidate', { target: direct, candidate: null }],
  ['array candidate', { target: direct, candidate: [newsstand] }],
  ['string candidate', { target: direct, candidate: 'newsstand' }],
  ['missing distribution', { target: direct, candidate: { indicator: 'uncrossed_upc', observation: 'Visible normal cover UPC.' } }],
  ['missing indicator', { target: direct, candidate: { distribution: 'newsstand', observation: 'Visible normal cover UPC.' } }],
  ['missing observation', { target: direct, candidate: { distribution: 'newsstand', indicator: 'uncrossed_upc' } }],
  ['numeric observation is not coerced', { target: direct, candidate: { ...newsstand, observation: 123 } }],
  ['array observation is not coerced', { target: direct, candidate: { ...newsstand, observation: ['Normal UPC'] } }],
  ['object observation is not coerced', { target: direct, candidate: { ...newsstand, observation: { text: 'Normal UPC' } } }],
  ['empty observation', { target: direct, candidate: { ...newsstand, observation: '' } }],
  ['whitespace-only observation', { target: direct, candidate: { ...newsstand, observation: ' \n\t ' } }],
  ['oversized observation is not truncated', { target: direct, candidate: { ...newsstand, observation: 'x'.repeat(401) } }],
  ['unrecognized distribution', { target: direct, candidate: { ...newsstand, distribution: 'retail' } }],
  ['unrecognized indicator', { target: direct, candidate: { ...newsstand, indicator: 'barcode' } }],
  ['object distribution and numeric indicator are not coerced', { target: { ...direct, distribution: { value: 'direct' } }, candidate: { ...newsstand, indicator: 1 } }],
];

describe('comicDistributionVisualStatus', () => {
  it.each(statusFixtures)('%s', (_name, value, expected) => {
    expect(normalizeComicDistributionVisualAssessment(value)).toEqual(value);
    expect(comicDistributionVisualStatus(value)).toBe(expected);
  });
});

describe('normalizeComicDistributionVisualAssessment', () => {
  it.each(malformedFixtures)('rejects %s and remains inconclusive', (_name, value) => {
    expect(normalizeComicDistributionVisualAssessment(value)).toBeUndefined();
    expect(comicDistributionVisualStatus(value)).toBe('unknown');
  });

  it('trims observations without mutating inputs, preserves independent sides, and accepts the exact cap', () => {
    const target = Object.freeze({ ...direct, observation: ` \n${direct.observation}\t ` });
    const candidate = Object.freeze({ ...newsstand, observation: 'x'.repeat(400) });
    const input = Object.freeze({ target, candidate });
    const result = normalizeComicDistributionVisualAssessment(input);
    expect(result).toEqual({ target: direct, candidate });
    expect(result).not.toBe(input);
    expect(result?.target).not.toBe(target);
    expect(result?.candidate).not.toBe(candidate);
    expect(input.target.observation).toBe(` \n${direct.observation}\t `);
    expect(comicDistributionVisualStatus(input)).toBe('different');
  });

  it('requires exact own fields and exact enum strings without aliases, metadata inference, or side defaults', () => {
    const invalid: unknown[] = [
      { ...pair(direct, newsstand), title: 'Direct Edition' },
      pair({ ...direct, extra: 'metadata' } as ComicDistributionVisualSide, newsstand),
      { target: direct, candidate: Object.create(newsstand) },
      Object.create(pair(direct, newsstand)),
      { target: { ...direct, distribution: 'Direct' }, candidate: newsstand },
      { target: direct, candidate: { ...newsstand, distribution: ' newsstand ' } },
      { target: direct, candidate: { ...newsstand, indicator: 'Uncrossed_UPC' } },
      { target: direct, candidate: { ...newsstand, indicator: ' uncrossed_upc ' } },
      { target: direct, candidate: { observation: 'The title says newsstand; target says direct.' } },
      { target: direct, candidate: { ...newsstand, observation: new String('Normal UPC') } },
    ];
    for (const value of invalid) {
      expect(normalizeComicDistributionVisualAssessment(value)).toBeUndefined();
      expect(comicDistributionVisualStatus(value)).toBe('unknown');
    }
    expect(normalizeComicDistributionVisualAssessment(Object.assign(Object.create(null), pair(direct, newsstand))))
      .toEqual(pair(direct, newsstand));
  });

  it('never interprets observation prose as distribution or fills a missing compatible indicator', () => {
    const value = pair(
      side('unknown', 'art_box', 'Direct Edition Spider-Man art logo is visible; metadata calls this direct.'),
      side('unknown', 'uncrossed_upc', 'Newsstand edition UPC is visible; seller calls this newsstand.'),
    );
    expect(normalizeComicDistributionVisualAssessment(value)).toEqual(value);
    expect(comicDistributionVisualStatus(value)).toBe('unknown');
    expect(comicDistributionVisualStatus(pair(
      side('direct', 'other', 'A Direct Edition UPC is visible in the cover box.'), newsstand,
    ))).toBe('unknown');
    expect(comicDistributionVisualStatus(pair(direct, unreadable))).toBe('unknown');
  });
});

describe('paired visual contract', () => {
  it('exports a complete closed JSON schema with exact required fields, enums, and observation limits, and no defaults', () => {
    const schema = COMIC_DISTRIBUTION_VISUAL_SCHEMA;
    expect(schema.type).toBe('object');
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(['target', 'candidate']);
    expect(Object.keys(schema.properties)).toEqual(['target', 'candidate']);
    for (const name of ['target', 'candidate'] as const) {
      const definition = schema.properties[name];
      expect(definition.type).toBe('object');
      expect(definition.additionalProperties).toBe(false);
      expect(definition.required).toEqual(['distribution', 'indicator', 'observation']);
      expect(Object.keys(definition.properties)).toEqual(['distribution', 'indicator', 'observation']);
      expect(definition.properties.distribution).toEqual({
        type: 'string', enum: ['direct', 'newsstand', 'unknown', 'not_applicable'],
      });
      expect(definition.properties.indicator).toEqual({ type: 'string', enum: [
        'uncrossed_upc', 'direct_marked_upc', 'struck_upc', 'art_box', 'blank_box',
        'no_distinct_editions', 'unreadable', 'other',
      ] });
      expect(definition.properties.observation).toEqual({
        type: 'string', minLength: 1, maxLength: 400, pattern: '\\S',
      });
    }
    expect(JSON.stringify(schema)).not.toContain('"default"');
  });

  it('instructs independent actual-cover inspection with era caveats, uncertainty, holder exclusion, and material NoMatch', () => {
    const instruction = COMIC_DISTRIBUTION_VISUAL_INSTRUCTION;
    for (const phrase of [
      'Independently inspect', 'actual target cover', 'actual candidate cover', 'high detail',
      'lower left', 'never borrow', 'compatible indicator', 'concrete visual observation',
      'titles, metadata', 'grading-holder', 'certification', 'tracking barcodes',
      'era-appropriate Marvel', 'Spider-Man/art logo', 'publisher, era, and issue exceptions',
      'Later Direct editions', '"Direct Edition"', 'struck UPC', 'non-Marvel publishers',
      'blank direct-edition box', 'UPC presence alone never universally proves newsstand',
      'stock images', 'cropping', 'report unknown', 'missing box is not',
      'not_applicable/no_distinct_editions', 'genuinely known', 'finalDecision="no_match"',
      'never a presentation-only difference', 'all other matching gates still apply',
      'finalDecision="inconclusive"', 'complete pair', 'visualEvidence.comicDistributionAssessment',
      'field="comic_distribution_edition"',
      'Exact distribution values: direct, newsstand, unknown, not_applicable',
      'uncrossed_upc, direct_marked_upc, struck_upc, art_box, blank_box, no_distinct_editions, unreadable, other',
    ]) expect(instruction).toContain(phrase);
    expect(instruction).not.toContain('Return only the complete paired assessment');
    const words = instruction.split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(200);
    expect(words).toBeLessThanOrEqual(360);
  });
});
