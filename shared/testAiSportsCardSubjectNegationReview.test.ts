import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assessSportsCardAutograph as autograph, assessSportsCardSeal as seal, type SportsCardSubjectInput, type SportsCardSubjectState } from './testAiSportsCardSubjectEvidence';

// These are the only mocked application seams. Metadata projection, material
// conflicts, subject assessment and native scoring below are actual consumers.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(() => { throw new Error('CORE3 forbids external HTTP'); }),
  model: vi.fn(() => { throw new Error('CORE3 forbids external model calls'); }),
  db: vi.fn(() => { throw new Error('CORE3 forbids database access'); }),
}));
vi.mock('../server/_core/env', () => ({ ENV: { jwtSecret: 'core3-subject-negation-offline', appId: 'core3-offline' } }));
vi.mock('../server/_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('../server/db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { buildVisualTargetMetadata, buildMetadataFieldComparisons, sportsCardSingleVisualScore, sportsCardSetVisualScore, sportsCardUnopenedVisualScore } from '../server/testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from './testAiMetadataConflict';
import { assessSportsCardCertificationSeal } from './testAiSportsCardCertificationSeal';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DATABASE_URL', '');
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => {
  try {
    expect(offline.fetch).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
    expect(offline.db).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
const exactSeal = [
  'This set has not been factory sealed.',
  'This set was never sealed.',
  'This set has never been sealed.',
];
const exactAutograph = 'This card is not hand signed.';
const sealNegatives = [...exactSeal,
  'This set is not factory sealed.', 'This set had never been factory sealed.',
  'This set has not ever been factory sealed.', 'This set has never been factory-sealed.',
  "This set wasn't factory sealed.", 'This set is no longer sealed.',
  'This set is not unopened.', 'This set was never unopened.',
];
const autographNegatives = [exactAutograph,
  'This card has not been hand signed.', 'This card was never hard signed.',
  'This card has never been hand-signed.', 'This card had not been autographed.',
  "This card isn't hand signed.", 'This card is no longer signed.',
  'This card is unsigned.', 'This card has no autograph.',
];

describe('CORE3 bounded original negative predicates', () => {
  it.each(sealNegatives)('seal is No, not an affirmative remainder: %s', description => {
    const input = freeze({ category: 'sports_cards', description });
    const before = JSON.stringify(input), result = seal(input);
    expect(result).toMatchObject({ state: 'no', conflicted: false, uncertain: false, truncated: false });
    expect(result.witnesses.some(w => w.state === 'yes')).toBe(false);
    expect(result.witnesses).toEqual(expect.arrayContaining([expect.objectContaining({
      sourceChannel: 'description', physicalPath: 'description', originalField: 'description',
      rawScalar: description, state: 'no', disposition: 'claim', subject: 'offered_item',
    })]));
    expect(JSON.stringify(input)).toBe(before);
  });
  it.each(autographNegatives)('autograph is No, not a modified signed remainder: %s', description => {
    const input = freeze({ category: 'sports_cards', description });
    const before = JSON.stringify(input), result = autograph(input);
    expect(result).toMatchObject({ state: 'no', conflicted: false, uncertain: false, truncated: false });
    expect(result.witnesses.some(w => w.state === 'yes')).toBe(false);
    expect(result.witnesses.some(w => w.state === 'no' && w.disposition === 'claim' && w.subject === 'offered_item')).toBe(true);
    expect(JSON.stringify(input)).toBe(before);
  });
  it.each([
    ['seal', 'The offered set has  not\tbeen factory‐sealed.', 'has  not\tbeen factory‐sealed'],
    ['autograph', 'The offered card is  not\thand‑signed.', 'is  not\thand‑signed'],
  ] as const)('%s predicate offsets delimit the whole original span, including whitespace/modifiers', (kind, description, predicate) => {
    const assess = kind === 'seal' ? seal : autograph;
    const result = assess({ raw: [{ itemDetails: { shortDescription: description } }], category: 'sports_cards' });
    const witness = result.witnesses.find(w => w.state === 'no')!;
    expect(result.state).toBe('no');
    expect(witness).toMatchObject({ sourceChannel: 'description', physicalPath: 'raw[0].itemDetails.shortDescription', originalField: 'shortDescription', rawScalar: description });
    expect(witness.span).toEqual({ start: description.indexOf(predicate), end: description.indexOf(predicate) + predicate.length });
    expect(description.slice(witness.span!.start, witness.span!.end)).toBe(predicate);
  });
  it.each(['title', 'description', 'condition', 'structured'] as const)('preserves %s channel and actual original path', channel => {
    const phrase = 'This set has not been factory sealed.';
    const input: SportsCardSubjectInput = channel === 'structured' ? { raw: { itemDetails: { sealStatus: phrase } } }
      : channel === 'condition' ? { raw: { condition: phrase } } : { [channel]: phrase };
    const result = seal(input);
    expect(result.state).toBe('no');
    expect(result.witnesses).toEqual(expect.arrayContaining([expect.objectContaining({
      sourceChannel: channel, physicalPath: channel === 'structured' ? 'raw.itemDetails.sealStatus' : channel === 'condition' ? 'raw.condition' : channel,
      originalField: channel === 'structured' ? 'sealStatus' : channel, rawScalar: phrase, state: 'no',
    })]));
  });
  it.each([
    ['seal', 'This set has never been sealed. This set is factory sealed.'],
    ['seal', 'This set has never been sealed but this set is sealed.'],
    ['seal', 'This set has never been sealed and is sealed.'],
    ['autograph', 'This card is not hand signed. This card is signed.'],
    ['autograph', 'This card has never been hand signed but this card is autographed.'],
    ['autograph', 'This card is not hand signed and is autographed.'],
  ] as const)('%s opposing bounded claims remain Conflicted: %s', (kind, description) => {
    const result = (kind === 'seal' ? seal : autograph)({ description });
    expect(result).toMatchObject({ state: 'conflicted', conflicted: true });
    expect(new Set(result.witnesses.filter(w => w.disposition === 'claim').map(w => w.state))).toEqual(new Set(['yes', 'no']));
  });
  it('negative masks do not consume independent positive clauses or their original offsets', () => {
    const description = 'This set has never been sealed; This set is sealed.';
    const result = seal({ description });
    const negative = result.witnesses.find(w => w.state === 'no')!, positive = result.witnesses.find(w => w.state === 'yes')!;
    expect(result.state).toBe('conflicted');
    expect(description.slice(negative.span!.start, negative.span!.end)).toBe('has never been sealed');
    expect(description.slice(positive.span!.start, positive.span!.end)).toBe(' This set is sealed.');
    expect(positive.rawScalar).toBe(description);
  });
});

const conservative: Array<[string, 'seal' | 'autograph', string, SportsCardSubjectState]> = [
  ['not sure seal', 'seal', 'This set is not sure to have been factory sealed.', 'unknown'],
  ['maybe negative seal', 'seal', 'This set may not have been factory sealed.', 'unknown'],
  ['question negative seal', 'seal', 'This set was never sealed?', 'unknown'],
  ['not never sealed', 'seal', 'This set has not never been sealed.', 'unknown'],
  ['never not sealed', 'seal', 'This set has never not been sealed.', 'unknown'],
  ['not not sealed', 'seal', 'This set is not not factory sealed.', 'unknown'],
  ['inverse unsealed', 'seal', 'This set has not been unsealed.', 'unknown'],
  ['inverse resealed', 'seal', 'This set has never been re-sealed.', 'unknown'],
  ['never opened', 'seal', 'This set has never been opened.', 'unknown'],
  ['not yet opened', 'seal', 'This set has not yet been opened.', 'unknown'],
  ['never opened plus positive', 'seal', 'This set is sealed and has never been opened.', 'yes'],
  ['never opened then actual opening', 'seal', 'This set has never been opened. This set was opened.', 'no'],
  ['not sure autograph', 'autograph', 'This card is not sure to have been hand signed.', 'unknown'],
  ['might negative autograph', 'autograph', 'This card might not have been hand signed.', 'unknown'],
  ['not not hand signed', 'autograph', 'This card is not not hand signed.', 'unknown'],
  ['never not signed', 'autograph', 'This card has never not been signed.', 'unknown'],
  ['negated unsigned', 'autograph', 'This card has not been unsigned.', 'unknown'],
  ['not never signed', 'autograph', 'This card is not never hand signed.', 'unknown'],
  ['facsimile remains review', 'autograph', 'This card has a printed autograph.', 'unknown'],
];
describe('uncertainty, double negation and retained subject ownership', () => {
  it.each(conservative)('%s', (_label, kind, description, expected) => {
    const result = (kind === 'seal' ? seal : autograph)({ category: 'sports_cards', description });
    expect(result.state).toBe(expected);
    if (expected === 'unknown') expect(result.witnesses.some(w => w.state === 'yes')).toBe(false);
  });
  it.each([
    ['shipping open', 'seal', 'Shipping carton was opened.'],
    ['shipping negative', 'seal', 'Shipping box has not been factory sealed.'],
    ['other positive', 'seal', 'Another set is sealed.'],
    ['other negative', 'seal', 'An unrelated set has never been factory sealed.'],
    ['quoted reference', 'seal', 'The reference says "this set has not been sealed".'],
    ['shipping signature', 'autograph', 'Delivery requires a signature.'],
    ['shipment signed', 'autograph', 'The shipment was signed for.'],
    ['other signed', 'autograph', 'Another card is hand signed.'],
    ['other negative signature', 'autograph', 'Another card is not hand signed.'],
    ['authentication label', 'autograph', 'Autograph authentication: PSA/DNA. Authentication number: 123456.'],
  ] as const)('%s establishes neither positive nor negative offered-item claims', (_label, kind, description) => {
    const result = (kind === 'seal' ? seal : autograph)({ title: '1989 Topps Baseball Card', description });
    expect(result.state).toBe('unknown');
    expect(result.witnesses.filter(w => w.disposition === 'claim')).toEqual([]);
  });
  it('retains an offered negative independently of unrelated shipping/other claims', () => {
    expect(seal({ description: 'Shipping carton was opened. This set has never been sealed.' }).state).toBe('no');
    expect(autograph({ description: 'Another card is signed. This card is not hand signed.' }).state).toBe('no');
    expect(autograph({ description: 'This card is not hand signed. Delivery requires a signature.' }).state).toBe('no');
  });
  it.each(['Used', 'Pre-Owned', 'PreOwned'])('condition %s is still Unknown, never unsealed', condition => {
    expect(seal({ raw: { condition } }).state).toBe('unknown');
  });
  it('retains original structured aliases separately rather than replacing them with description No', () => {
    const input = freeze({ description: exactAutograph, autograph: 'Yes', raw: { itemDetails: { Autographed: 'No' } } });
    const result = autograph(input);
    expect(result.state).toBe('conflicted');
    expect(result.witnesses).toEqual(expect.arrayContaining([
      expect.objectContaining({ physicalPath: 'autograph', rawScalar: 'Yes', state: 'yes' }),
      expect.objectContaining({ physicalPath: 'raw.itemDetails.Autographed', rawScalar: 'No', state: 'no' }),
      expect.objectContaining({ physicalPath: 'description', rawScalar: exactAutograph, state: 'no' }),
    ]));
  });
  it.each(['comics', 'autographs', 'vintage_toys', 'pokemon'])('other category %s receives no new subject interpretation', category => {
    expect(seal({ category, description: exactSeal[0] }).state).toBe('unknown');
    expect(autograph({ category, description: exactAutograph }).state).toBe('unknown');
  });
});

function target(kind: 'seal' | 'autograph', state: 'Yes' | 'No') {
  return buildVisualTargetMetadata(kind === 'seal' ? {
    category: 'sports_cards', itemType: 'card_set', title: '1989 Topps Baseball Complete Set',
    itemDetails: { factorySealed: state },
  } : {
    category: 'sports_cards', itemType: 'single_card', title: '1989 Topps Baseball Card',
    itemDetails: { autograph: state },
  });
}
function compare(kind: 'seal' | 'autograph', metadata: string, candidate: Record<string, unknown>) {
  const scoring = (kind === 'seal' ? sportsCardSetVisualScore : sportsCardSingleVisualScore)(candidate as any, metadata);
  const rows = buildMetadataFieldComparisons(metadata, { ...candidate, metadataScoreAwards: scoring.awards } as any);
  const field = kind === 'seal' ? 'factorySealed' : 'autograph';
  const row = rows.find(row => row.fieldKey === field)!;
  expect(row, `Missing actual ${field} metadata row`).toBeDefined();
  return { scoring, row, conflicts: findMaterialMetadataConflicts(metadata, candidate as any), field,
    award: scoring.awards.find(award => award.field === (kind === 'seal' ? 'factorySealed' : 'autographStatus')) };
}

describe('actual metadata, material-conflict and native-scoring negative integration', () => {
  it.each([...exactSeal.map(description => ['seal', description] as const), ['autograph', exactAutograph] as const])('%s exact negative agrees only with No target: %s', (kind, description) => {
    const candidate = freeze({ title: kind === 'seal' ? '1989 Topps Baseball Complete Set' : '1989 Topps Baseball Card', description });
    const before = JSON.stringify(candidate);
    const no = compare(kind, target(kind, 'No'), candidate), yes = compare(kind, target(kind, 'Yes'), candidate);
    // Candidate-owned description resolves display only; missing provider data
    // and the exact original description remain independently recorded.
    expect(no.row).toMatchObject({ candidateValue: 'No', status: 'match',
      candidateResolution: { state: 'resolved', source: 'description', originalValue: 'Unknown', value: 'No' } });
    expect(no.row.scoreExplanation).toContain(description);
    expect(no.conflicts.filter(conflict => conflict.field === no.field)).toEqual([]);
    expect(no.award).toMatchObject({ awardedPoints: kind === 'seal' ? 10 : 3 });
    expect(yes.row).toMatchObject({ candidateValue: 'No', status: 'different',
      candidateResolution: { state: 'resolved', source: 'description', originalValue: 'Unknown', value: 'No' } });
    expect(yes.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ field: yes.field, targetValue: 'yes', candidateValue: 'no' })]));
    expect(yes.award).toBeUndefined();
    expect(yes.row.rankingContribution?.awardedPoints ?? 0).toBe(0);
    expect(JSON.stringify(candidate)).toBe(before);
    for (const result of [no.scoring, yes.scoring]) {
      expect(result).not.toHaveProperty('match'); expect(result).not.toHaveProperty('identityApproval');
      expect(result).not.toHaveProperty('visualReviewFinalDecision'); expect(result).not.toHaveProperty('transactionQuantity');
    }
  });
  it.each([
    ['seal', 'This set may not have been factory sealed.'],
    ['seal', 'This set has not never been sealed.'],
    ['seal', 'This set has never been opened.'],
    ['autograph', 'This card might not have been hand signed.'],
    ['autograph', 'This card is not not hand signed.'],
  ] as const)('%s uncertain evidence earns no subject points for either target: %s', (kind, description) => {
    for (const state of ['Yes', 'No'] as const) {
      const result = compare(kind, target(kind, state), { title: kind === 'seal' ? '1989 Topps Baseball Complete Set' : '1989 Topps Baseball Card', description });
      expect(result.row).toMatchObject({ candidateValue: 'Unknown', status: 'unknown' });
      expect(result.award).toBeUndefined();
      expect(result.row.rankingContribution?.awardedPoints ?? 0).toBe(0);
      expect(result.conflicts.filter(conflict => conflict.field === result.field)).toEqual([]);
    }
  });
  it.each([
    ['seal', `${exactSeal[0]} This set is factory sealed.`],
    ['autograph', `${exactAutograph} This card is autographed.`],
  ] as const)('%s opposing positive retains actual typed conflict and no award: %s', (kind, description) => {
    for (const state of ['Yes', 'No'] as const) {
      const result = compare(kind, target(kind, state), { title: '1989 Topps Baseball Card', description });
      expect(result.row).toMatchObject({ candidateValue: 'Unknown', status: 'different' });
      expect(result.conflicts.some(conflict => conflict.field === result.field && conflict.candidateValue === 'conflicted')).toBe(true);
      expect(result.award).toBeUndefined();
    }
  });
  it('nested original positive alias is not overwritten by negative description in any actual consumer', () => {
    const candidate = freeze({ title: '1989 Topps Baseball Card', description: exactAutograph, itemDetails: { Autographed: 'Yes' } });
    const result = compare('autograph', target('autograph', 'No'), candidate);
    expect(result.row.status).toBe('different');
    expect(result.conflicts.some(conflict => conflict.field === 'autograph' && conflict.candidateValue === 'conflicted')).toBe(true);
    expect(result.award).toBeUndefined();
  });
  it('paired BBCE unopened policy remains separate and awards only its existing five seal points', () => {
    const targetItem = freeze({ category: 'sports_cards', itemType: 'unopened_product', title: '1987 Topps Baseball Wax Box BBCE',
      itemDetails: { productFormat: 'Box', authenticationCompany: 'BBCE', factorySealed: 'No' } });
    const candidate = freeze({ title: '1987 Topps Baseball Wax Box BBCE', itemType: 'unopened_product',
      itemDetails: { productFormat: 'Box', authenticationCompany: 'BBCE', factorySealed: 'No' } });
    const before = JSON.stringify({ targetItem, candidate }), metadata = buildVisualTargetMetadata(targetItem);
    expect(seal(targetItem).state).toBe('no'); expect(seal(candidate).state).toBe('no');
    const pair = assessSportsCardCertificationSeal(metadata, candidate);
    expect(pair).toMatchObject({ pairedCertified: true, targetState: 'yes', candidateState: 'yes' });
    const scoring = sportsCardUnopenedVisualScore(candidate, metadata);
    expect(scoring.awards.filter(award => award.field === 'factorySealed')).toEqual([expect.objectContaining({ awardedPoints: 5 })]);
    expect(findMaterialMetadataConflicts(metadata, candidate).filter(conflict => conflict.field === 'factorySealed')).toEqual([]);
    const opened = { ...candidate, title: `${candidate.title} Opened` };
    expect(findMaterialMetadataConflicts(metadata, opened).some(conflict => conflict.field === 'factorySealed')).toBe(true);
    expect(JSON.stringify({ targetItem, candidate })).toBe(before);
  });
});

describe('immutable source-bound audit records and independent gates', () => {
  it('all 233 original target/candidate objects remain exact and retain SC-122/133/135 blockers', () => {
    const original = JSON.parse(readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/tests/confirmed-occurrences.json', 'utf8'));
    const fixture = JSON.parse(readFileSync(new URL('../server/fixtures/sports-card-audit-confirmed.json', import.meta.url), 'utf8'));
    expect(original.records).toHaveLength(233); expect(fixture.records).toHaveLength(233);
    for (const row of fixture.records) {
      const external = original.records.find((record: any) => record.fixtureId === row.fixtureId);
      expect(row.target).toEqual(external.target); expect(row.candidate).toEqual(external.candidate);
    }
    for (const id of ['SC-122', 'SC-133', 'SC-135']) {
      const row = freeze(fixture.records.find((record: any) => record.fixtureId === id));
      const before = JSON.stringify(row);
      const candidate: Record<string, any> = { ...row.candidate };
      for (const fact of row.candidate.providerFacts) for (const [field, value] of Object.entries(fact.fields)) {
        if (candidate[field] === undefined) candidate[field] = value;
      }
      const metadata = buildVisualTargetMetadata({ ...row.target, fullItemDetails: row.target.itemDetails });
      const conflicts = findMaterialMetadataConflicts(metadata, candidate);
      if (id === 'SC-122') expect(conflicts.some(conflict => conflict.field === 'sport')).toBe(true);
      else {
        expect(autograph({ title: candidate.title, description: candidate.description, raw: candidate }).state).toBe('conflicted');
        expect(conflicts.some(conflict => conflict.field === 'autograph')).toBe(true);
      }
      expect(JSON.stringify(row)).toBe(before);
    }
  });
});
