import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assessSportsCardAutograph as autograph, assessSportsCardSeal as seal, type SportsCardSubjectInput } from './testAiSportsCardSubjectEvidence';

type RecordFixture = {
  fixtureId: string; occurrenceKey: string; source: string; rootCauseIds: string[];
  targetId: string; target: SportsCardSubjectInput;
  candidate: SportsCardSubjectInput & { providerFacts: Array<{ fields: SportsCardSubjectInput }> };
};
const manifest = JSON.parse(readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/tests/confirmed-occurrences.json', 'utf8')) as { records: RecordFixture[] };
const exact = manifest.records.filter(row => row.rootCauseIds.some(id => id === 'E' || id === 'K'));
const e = exact.filter(row => row.rootCauseIds.includes('E'));
const k = exact.filter(row => row.rootCauseIds.includes('K'));
const yesAutograph = new Set(['SC-167', 'SC-168', 'SC-169']);
const yesSeal = new Set(['SC-150', 'SC-163']);
const candidateInput = (row: RecordFixture): SportsCardSubjectInput => ({
  ...row.candidate, raw: row.candidate.providerFacts.map(fact => fact.fields), category: 'sports_cards',
});
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

// No production route is imported. Execute the existing private pure functions
// extracted verbatim from their real file, rather than rewrite or mock the cause.
const legacySource = readFileSync(new URL('../server/testAiVisualSourceFilter.ts', import.meta.url), 'utf8');
function originalParser(name: 'signedState' | 'sealedState'): (value: string) => string {
  const start = legacySource.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`Missing real legacy function ${name}`);
  const end = legacySource.indexOf('\n}', start) + 2;
  const compiled = ts.transpileModule(legacySource.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return runInNewContext(`${compiled}; ${name}`) as (value: string) => string;
}
const legacySigned = originalParser('signedState');
const legacySealed = originalParser('sealedState');

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Denied external network'); }));
});
afterAll(() => vi.unstubAllGlobals());

describe('subject-evidence original E/K reproductions (pure original functions, no full-route claim)', () => {
  it('retains 37 independent occurrence keys with exact normalized targets, not title-deduplicated rows', () => {
    expect(manifest.records).toHaveLength(233);
    expect(exact).toHaveLength(37); expect(e).toHaveLength(8); expect(k).toHaveLength(29);
    expect(new Set(exact.map(row => row.occurrenceKey)).size).toBe(37);
    expect(new Set(k.map(row => row.targetId))).toEqual(new Set(['2010013']));
    expect(k.every(row => row.target.itemType === 'card_set')).toBe(true);
  });
  it.each(e.map(row => [row.fixtureId, row.occurrenceKey, row] as const))('original autograph cause %s %s', (_id, _occurrence, row) => {
    const originals = row.candidate.providerFacts.map(p => p.fields);
    const labels = originals.flatMap(raw => (raw.localizedAspects as Array<{ name: string; value: string }> | undefined) ?? [])
      .map(aspect => `${aspect.name} ${aspect.value}`).join(' ');
    const flattened = [row.candidate.title, row.candidate.description, labels].filter(Boolean).join(' ');
    if (yesAutograph.has(row.fixtureId)) {
      expect(legacySigned(String(row.target.title))).toBe('unknown');
      expect(legacySigned(String(row.candidate.title))).toBe('yes');
      expect(row.target.itemDetails).toMatchObject({ autograph: 'yes' });
    } else {
      expect(legacySigned(flattened)).toBe('yes');
      expect(row.target.itemDetails).toMatchObject({ autograph: 'no' });
    }
  });
  it.each(k.map(row => [row.fixtureId, row.occurrenceKey, row] as const))('original opposite-seal cause %s %s', (_id, _occurrence, row) => {
    const conditions = row.candidate.providerFacts.map(p => p.fields.condition).join(' ');
    expect(legacySealed([row.candidate.title, row.candidate.description, conditions].filter(Boolean).join(' '))).toBe('no');
    expect(row.target.itemDetails).toMatchObject({ factorySealed: 'Yes' });
  });
});

describe('exact original candidate and actual normalized target module counterparts', () => {
  it.each(e.map(row => [row.fixtureId, row.occurrenceKey, row] as const))('autograph %s %s', (_id, _occurrence, row) => {
    const input = freeze(candidateInput(row)); const target = freeze(row.target);
    const before = JSON.stringify({ input, target });
    const result = autograph(input);
    expect(result.state).toBe(yesAutograph.has(row.fixtureId) ? 'yes' : 'unknown');
    expect(result.conflicted).toBe(false); expect(result.truncated).toBe(false);
    expect(autograph(target).state).toBe(yesAutograph.has(row.fixtureId) ? 'yes' : 'no');
    if (!yesAutograph.has(row.fixtureId)) {
      expect(result.witnesses.some(w => w.disposition === 'authentication_only')).toBe(true);
      expect(result.witnesses.some(w => w.state === 'yes')).toBe(false);
    } else expect(result.witnesses.some(w => w.state === 'yes' && w.subject === 'offered_item')).toBe(true);
    expect(JSON.stringify({ input, target })).toBe(before);
  });
  it.each(k.map(row => [row.fixtureId, row.occurrenceKey, row] as const))('seal %s %s', (_id, _occurrence, row) => {
    const input = freeze(candidateInput(row)); const target = freeze(row.target);
    const before = JSON.stringify({ input, target });
    const result = seal(input);
    expect(result.state).toBe(yesSeal.has(row.fixtureId) ? 'yes' : 'unknown');
    expect(result.conflicted).toBe(false); expect(result.truncated).toBe(false);
    expect(result.witnesses.some(w => w.state === 'no')).toBe(false);
    expect(seal(target).state).toBe('yes');
    if (yesSeal.has(row.fixtureId)) expect(result.witnesses.some(w => w.disposition === 'negated_opening')).toBe(true);
    expect(JSON.stringify({ input, target })).toBe(before);
  });
});

const autographControls: Array<[string, SportsCardSubjectInput, string]> = [
  ['explicit positive', { autograph: true }, 'yes'],
  ['explicit negative', { autograph: false }, 'no'],
  ['typed aspect signature', { raw: { aspects: [{ name: 'Signature', value: 'Yes' }] } }, 'yes'],
  ['root cryptographic signature', { signature: 'signed autograph', identityApproval: { autograph: true }, provenanceToken: 'signed', ranking: { autograph: true } }, 'unknown'],
  ['raw cryptographic signature', { raw: { signature: 'Yes', identityApproval: { autograph: true } } }, 'unknown'],
  ['typed nested signature', { raw: { itemDetails: { Signature: 'Yes' } } }, 'yes'],
  ['company and authentication only', { autographAuthentication: 'PSA', autographAuthenticationNumber: '115013135', authenticationIncluded: true, authenticated: true, authenticationCompany: 'PSA/DNA', autographGrade: 10 }, 'unknown'],
  ['title company alone', { title: 'Rickey Henderson Card PSA/DNA GEM MT 10' }, 'unknown'],
  ['shipping signature', { title: '1989 Card', description: 'Delivery requires a signature. Signature confirmation is required.' }, 'unknown'],
  ['another card', { title: '1989 Card', description: 'Another card is signed by the player.' }, 'unknown'],
  ['store boilerplate', { description: 'All cards in our store may be signed. We require a signature for delivery.' }, 'unknown'],
  ['offered positive', { description: 'The offered card is signed.' }, 'yes'],
  ['offered negative', { description: 'The offered card is not signed.' }, 'no'],
  ['offered unsure', { description: 'The offered card may be signed.' }, 'unknown'],
  ['never signed negative', { description: 'This card has never been signed.' }, 'no'],
  ['not autographed negative', { title: '1989 Card Not Autographed' }, 'no'],
  ['independent opposing text', { title: 'Signed, unsigned Baseball Card' }, 'conflicted'],
  ['series noun', { title: '1990 Signature Series Baseball Card' }, 'unknown'],
  ['bare description noun', { description: 'Signature.' }, 'unknown'],
  ['hard signed', { details: { 'Autograph Format': 'Hard Signed' } }, 'yes'],
  ['signer human', { details: { 'Signed By': 'Rickey Henderson' } }, 'yes'],
  ['signer certificate', { details: { 'Signed By': '115013135' } }, 'unknown'],
  ['signer placeholder', { signer: 'Unknown' }, 'unknown'],
  ['signer boolean not human', { signer: true }, 'unknown'],
  ['signer uncertainty', { signer: 'Maybe Rickey Henderson' }, 'unknown'],
  ['signer authentication brand', { signer: 'Professional Sports Authenticator (PSA)' }, 'unknown'],
  ['signer authentication service', { signer: 'Beckett Authentication Services' }, 'unknown'],
  ['printed format', { title: 'Printed Autograph Baseball Card', details: { 'Autograph Format': 'Printed' } }, 'unknown'],
  ['autopen format', { title: 'Autopen Signed Baseball Card' }, 'unknown'],
  ['opposing original root nested', { title: 'Autographed Card', autograph: true, details: { isAutographed: false } }, 'conflicted'],
  ['opposing aliases array', { raw: { localizedAspects: [{ name: 'Autographed', values: ['Yes', 'No'] }] } }, 'conflicted'],
  ['opposing normalized aliases', { autograph: 'Yes', 'AUTO-GRAPH': 'No' }, 'conflicted'],
  ['same aliases', { autograph: 'Yes', raw: { itemDetails: { Autographed: true } } }, 'yes'],
  ['unsupported object', { autograph: { value: 'Yes' }, raw: { arbitrary: { autograph: true } } }, 'unknown'],
  ['malformed wrapper', { raw: { itemDetails: '{"autograph":' } }, 'unknown'],
  ['missing', {}, 'unknown'],
  ['non sports comic', { category: 'comics', title: 'CGC Signature Series SS Signed' }, 'unknown'],
  ['non sports autograph', { category: 'autographs', signed: true }, 'unknown'],
];
const sealControls: Array<[string, SportsCardSubjectInput, string]> = [
  ['condition Used', { raw: { condition: 'Used' } }, 'unknown'],
  ['condition Pre-Owned', { raw: { condition: 'Pre-Owned' } }, 'unknown'],
  ['condition New', { raw: { condition: 'New' } }, 'unknown'],
  ['Factory Set alone', { title: '1989 Baseball Factory Set' }, 'unknown'],
  ['factory sealed title', { title: '1989 Factory Sealed Baseball Set' }, 'yes'],
  ['never opened alone', { description: 'This set has never been opened.' }, 'unknown'],
  ['sealed never opened', { description: 'This set is factory sealed and has never been opened.' }, 'yes'],
  ['not yet opened', { description: 'This set is not yet opened.' }, 'unknown'],
  ['not never opened', { description: 'This set is not never opened.' }, 'unknown'],
  ['not resealed', { description: 'This set is not resealed.' }, 'unknown'],
  ['not unsealed double negation', { description: 'This set is not unsealed.' }, 'unknown'],
  ['maybe sealed', { description: 'This set may be sealed.' }, 'unknown'],
  ['cannot confirm', { description: 'Seal status cannot be confirmed.' }, 'unknown'],
  ['another set opened', { description: 'Another 1990 set was opened; this 1989 set is sealed.' }, 'yes'],
  ['shipping carton opened', { description: 'Shipping carton was opened; this set remains sealed.' }, 'yes'],
  ['shipping alone', { description: 'Shipping box was opened.' }, 'unknown'],
  ['hypothetical', { description: 'If this set is opened, inspect the cards.' }, 'unknown'],
  ['unbound opened', { description: 'Opened.' }, 'unknown'],
  ['quoted claim', { description: 'The reference says "this set was opened".' }, 'unknown'],
  ['opened', { description: 'This set was opened.' }, 'no'],
  ['not sealed', { description: 'This set is not sealed.' }, 'no'],
  ['unsealed', { title: '1989 Unsealed Baseball Set' }, 'no'],
  ['resealed', { title: '1989 Re-sealed Baseball Set' }, 'no'],
  ['broken factory seal', { description: 'This set has a broken factory seal.' }, 'no'],
  ['tape removed', { description: 'This set has tape removed.' }, 'no'],
  ['loose', { title: '1989 Loose Baseball Set' }, 'no'],
  ['hand collated', { title: '1989 Hand-collated Baseball Set' }, 'no'],
  ['binder', { title: '1989 Baseball Set in Binder' }, 'no'],
  ['opened true', { raw: { opened: true } }, 'no'],
  ['opened false not sealed', { raw: { opened: false } }, 'unknown'],
  ['factory sealed false', { factorySealed: false }, 'no'],
  ['opposing original root nested', { factorySealed: true, raw: { itemDetails: { sealed: false } } }, 'conflicted'],
  ['title cannot erase original No', { title: '1989 Sealed Baseball Set', details: { factorySealed: 'No' } }, 'conflicted'],
  ['opposing aspect array', { raw: { aspects: [{ name: 'Seal Status', value: ['Yes', 'No'] }] } }, 'conflicted'],
  ['same aliases', { factorySealed: true, details: { 'Factory Sealed': 'Yes' } }, 'yes'],
  ['separate affirmative opened clause', { description: 'This set was never opened. This set was opened yesterday.' }, 'no'],
  ['contradictory text', { description: 'This set is sealed. This set was opened.' }, 'conflicted'],
  ['opposing predicates one clause', { title: 'Sealed, opened Baseball Set' }, 'conflicted'],
  ['opposing conjunction', { description: 'This set is sealed and opened.' }, 'conflicted'],
  ['condition explicit material', { raw: { condition: 'This set was opened; seal broken' } }, 'no'],
  ['BBCE does not derive set seal', { itemType: 'card_set', authenticationCompany: 'BBCE', title: '1989 Set BBCE' }, 'unknown'],
  ['BBCE no standalone unopened derivation', { itemType: 'unopened_product', authenticationCompany: 'BBCE', factorySealed: false }, 'no'],
  ['unsupported object', { sealed: { value: 'Yes' }, raw: { arbitrary: { sealed: true } } }, 'unknown'],
  ['malformed wrapper', { details: '{"sealed":' }, 'unknown'],
  ['non sports toys', { category: 'vintage_toys', title: 'Factory Sealed Toy' }, 'unknown'],
];

describe('adversarial and genuine blocking controls', () => {
  it.each(autographControls)('autograph: %s', (_label, input, expected) => {
    const before = JSON.stringify(input); freeze(input);
    expect(autograph(input).state).toBe(expected);
    expect(JSON.stringify(input)).toBe(before);
  });
  it.each(sealControls)('seal: %s', (_label, input, expected) => {
    const before = JSON.stringify(input); freeze(input);
    expect(seal(input).state).toBe(expected);
    expect(JSON.stringify(input)).toBe(before);
  });
  it('retains exact path/value/channel/offset witnesses for independent originals', () => {
    const input = { title: 'Autographed Card', raw: [{ localizedAspects: [{ name: 'Autographed', values: ['Yes', 'No'] }] }] };
    expect(autograph(input)).toMatchObject({ state: 'conflicted', conflicted: true });
    expect(autograph(input).witnesses).toEqual(expect.arrayContaining([
      expect.objectContaining({ physicalPath: 'raw[0].localizedAspects[0].values[0]', originalField: 'Autographed', rawScalar: 'Yes', sourceChannel: 'structured', state: 'yes' }),
      expect.objectContaining({ physicalPath: 'raw[0].localizedAspects[0].values[1]', rawScalar: 'No', state: 'no' }),
      expect.objectContaining({ physicalPath: 'title', rawScalar: 'Autographed Card', sourceChannel: 'title', span: { start: 0, end: 16 } }),
    ]));
  });
  it('marks non-hand-signed evidence without claiming an authentic autograph', () => {
    expect(autograph({ details: { autographFormat: 'Facsimile' } })).toMatchObject({ state: 'unknown', nonHandSigned: true });
  });
  it('retains uncertain original claim even with a positive title', () => {
    expect(autograph({ title: 'Signed Card', description: 'This card may be signed.' })).toMatchObject({ state: 'unknown', uncertain: true });
    expect(seal({ title: 'Sealed Set', description: 'This set may be sealed.' })).toMatchObject({ state: 'unknown', uncertain: true });
  });
  it('bounds original arrays and preserves encountered opposite aliases', () => {
    expect(autograph({ autograph: Array.from({ length: 257 }, () => 'Yes') })).toMatchObject({ state: 'unknown', truncated: true });
    expect(seal({ sealed: ['Yes', 'No', ...Array(255).fill('Yes')] })).toMatchObject({ state: 'conflicted', truncated: true });
  });
  it('bounds depth, text and field budget without inferring agreement', () => {
    let raw: unknown = { autograph: true };
    for (let index = 0; index < 8; index++) raw = { itemDetails: raw };
    expect(autograph({ raw })).toMatchObject({ state: 'unknown', truncated: true });
    expect(seal({ title: `Sealed Set ${'x'.repeat(21000)}` })).toMatchObject({ state: 'unknown', truncated: true });
    expect(autograph({ raw: Object.fromEntries(Array.from({ length: 513 }, (_, i) => [`a${i}`, true])) })).toMatchObject({ state: 'unknown', truncated: true });
  });
  it('bounds nested scalar arrays and cyclic original wrappers', () => {
    const values: unknown[] = []; values.push(values);
    expect(autograph({ autograph: values })).toMatchObject({ state: 'unknown', truncated: true });
    const raw: Record<string, unknown> = { sealed: true }; raw.itemDetails = raw;
    expect(seal({ raw })).toMatchObject({ state: 'unknown', truncated: true });
    expect(autograph({ signer: 'A'.repeat(20001) })).toMatchObject({ state: 'unknown', truncated: true });
  });
  it('does not expose authority, quantity, grade or a deciding model result', () => {
    for (const result of [autograph({ title: 'Signed Card PSA/DNA 10' }), seal({ title: 'Sealed Set', quantity: 2 })]) {
      expect(result).not.toHaveProperty('match'); expect(result).not.toHaveProperty('identityMatched');
      expect(result).not.toHaveProperty('approval'); expect(result).not.toHaveProperty('score');
      expect(result).not.toHaveProperty('grade'); expect(result).not.toHaveProperty('transactionQuantity');
    }
  });
});
