import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assessSportsCardOfferedProduct, type SportsCardOfferedProductInput } from './testAiSportsCardOfferedProduct';
import { extractMarketplaceLotQuantity, isExplicitMultiItemListing } from './testAiMarketplaceCandidate';
import { hasMultipleSportsCardBoxes } from './testAiSportsCardBoxPolicy';
import { buildVisualTargetMetadata, buildDeclaredIdentityReviews, prepareUniversalVisualCandidates, multiItemLotReason, universalMetadataScore } from '../server/testAiVisualSourceFilter';
import { assessSportsCardNumber } from './testAiSportsCardTitleEvidence';

const offline = vi.hoisted(() => ({ model: vi.fn(() => { throw new Error('Offered-product tests forbid model access'); }),
  db: vi.fn(() => { throw new Error('Offered-product tests forbid DB access'); }) }));
vi.mock('../server/_core/env', () => ({ ENV: { jwtSecret: 'offered-product-offline-test-key', appId: 'offered-product-offline' } }));
vi.mock('../server/_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('../server/db', () => ({ getDb: offline.db, requireDb: offline.db }));

// Execute the original function verbatim, with its real pure dependencies.
// Parent integration may wire the current classifier while this suite is running.
const baselineSource = readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/baseline/shared/testAiMarketplaceCandidate.ts', 'utf8');
const dependencyNames = [...baselineSource.matchAll(/from\s+'([^']+)'/g)].map(match => match[1]);
const dependencyModules = new Map(await Promise.all(dependencyNames.map(async name => [name, await vi.importActual(name)] as const)));
const baselineBoxSource = readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/baseline/shared/testAiSportsCardBoxPolicy.ts', 'utf8');
const baselineBoxExports: Record<string, unknown> = {};
const baselineCriteria = await vi.importActual('./testAiCriteria');
runInNewContext(ts.transpileModule(baselineBoxSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: baselineBoxExports, require: (name: string) => { if (name !== './testAiCriteria') throw new Error(`Unexpected box dependency ${name}`); return baselineCriteria; } });
dependencyModules.set('./testAiSportsCardBoxPolicy', baselineBoxExports);
const baselineExports: Record<string, unknown> = {};
runInNewContext(ts.transpileModule(baselineSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: baselineExports, require: (name: string) => { if (!dependencyModules.has(name)) throw new Error(`Unexpected baseline dependency ${name}`); return dependencyModules.get(name); } });
const originalMulti = baselineExports.isExplicitMultiItemListing as typeof isExplicitMultiItemListing;
const originalQuantity = baselineExports.extractMarketplaceLotQuantity as typeof extractMarketplaceLotQuantity;

type Occurrence = {
  fixtureId: string; occurrenceKey: string; rootCauseIds: string[]; reasonFamily?: string;
  candidate: { title: string; description?: string; providerFacts: Array<{ fields: Record<string, unknown> }> };
  target: { category: string; title: string; itemType: string; itemDetails: Record<string, unknown> };
};
const manifest = JSON.parse(readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/tests/confirmed-occurrences.json', 'utf8')) as { recordCount: number; records: Occurrence[] };
const fixtures = manifest.records.filter(record => record.rootCauseIds.some(family => ['A', 'B', 'C'].includes(family)) || record.reasonFamily === 'collection_provenance_as_bundle_final_only');
const fixture = (id: string) => fixtures.find(record => record.fixtureId === id)!;
const candidateInput = (record: Occurrence): SportsCardOfferedProductInput => ({
  title: record.candidate.title, description: record.candidate.description,
  raw: record.candidate.providerFacts.map(fact => fact.fields), category: record.target.category,
});
const assess = (input: SportsCardOfferedProductInput) => assessSportsCardOfferedProduct({ category: 'sports_cards', ...input });
const targetMetadata = (record: Occurrence) => `category=${record.target.category};itemType=${record.target.itemType};title=${record.target.title};itemDetails=${JSON.stringify(record.target.itemDetails)}`;
const denyFetch = vi.fn(() => { throw new Error('Unexpected external network boundary'); });
beforeAll(() => vi.stubGlobal('fetch', denyFetch));
afterAll(() => { expect(denyFetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

function freeze(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value); Object.values(value).forEach(freeze);
}

describe('offered-product original-function before evidence (consumers deliberately unwired)', () => {
  it('reproduces exact original membership-as-lot SC-003', () => {
    const record = fixture('SC-003');
    expect(originalMulti({ title: record.candidate.title }, targetMetadata(record))).toBe(true);
    expect(assess(candidateInput(record))).toMatchObject({ form: 'single_card', multiItem: false, transactionQuantity: null });
  });
  it.each([['SC-082', 800], ['SC-076', 132], ['SC-081', 36], ['SC-097', 482], ['SC-102', 257]] as const)('reproduces original false count %s=%s', (id, quantity) => {
    const record = fixture(id);
    expect(originalQuantity(record.candidate.title, targetMetadata(record))).toBe(quantity);
    expect(assess(candidateInput(record)).transactionQuantity).toBeNull();
  });
  it('reproduces original post-Box parenthesis error SC-078', () => {
    const record = fixture('SC-078');
    const originalMultipleBoxes = baselineBoxExports.hasMultipleSportsCardBoxes as typeof hasMultipleSportsCardBoxes;
    expect(originalMultipleBoxes(record.candidate.title, targetMetadata(record))).toBe(true);
    expect(assess(candidateInput(record))).toMatchObject({ form: 'unopened_product', multiItem: false, transactionQuantity: null });
  });
  it('reproduces original Steve Aoki collection-as-lot without claiming the final route is repaired', () => {
    const record = fixture('OS-015');
    expect(originalMulti({ title: record.candidate.title }, targetMetadata(record))).toBe(true);
    expect(assess(candidateInput(record))).toMatchObject({ form: 'single_card', multiItem: false, transactionQuantity: null });
  });
});

describe('offered-product exact sanitized source occurrences and actual normalized targets', () => {
  it('retains the exact occurrence union and overlapping family coverage', () => {
    expect(manifest.recordCount).toBe(233);
    expect(fixtures).toHaveLength(158);
    expect(new Set(fixtures.map(record => record.occurrenceKey)).size).toBe(158);
    expect(fixtures.filter(record => record.rootCauseIds.includes('A'))).toHaveLength(92);
    expect(fixtures.filter(record => record.rootCauseIds.includes('B'))).toHaveLength(42);
    expect(fixtures.filter(record => record.rootCauseIds.includes('C'))).toHaveLength(40);
  });
  it.each(fixtures.map(record => [record.fixtureId, record.occurrenceKey, record] as const))('%s %s retains candidate originals and removes only unsupported form/count inference', (_id, _occurrence, record) => {
    const original = structuredClone(record);
    freeze(record);
    const result = assessSportsCardOfferedProduct(candidateInput(record));
    const expectedForm = record.fixtureId === 'SC-112' ? 'unknown'
      : record.rootCauseIds.includes('A') ? record.fixtureId === 'OS-012' ? 'unknown' : 'single_card'
      : ['SC-097', 'SC-102'].includes(record.fixtureId) ? 'single_card'
      : ['SC-078', 'SC-079', 'SC-080', 'SC-081'].includes(record.fixtureId) ? 'unopened_product' : 'card_set';
    expect(result.form).toBe(expectedForm);
    expect(result.multiItem).toBe(false);
    expect(result.conflicted).toBe(false);
    expect(result.transactionQuantity).toBeNull();
    expect(record).toEqual(original);
    expect(result).not.toHaveProperty('visualDecision');
    expect(result).not.toHaveProperty('identityApproval');
    // Actual target fields are retained in the original fixture, never copied to input.
    expect(candidateInput(record)).not.toHaveProperty('itemType');
    if (record.fixtureId === 'SC-112') expect(result).toMatchObject({ packagingOnly: false, status: 'unknown', completeness: 'unknown', contents: [] });
  });
  it('keeps Goldin original description in its actual separate channel with contents/member witnesses', () => {
    const record = fixture('OS-001'), result = assess(candidateInput(record));
    expect(result.form).toBe('card_set');
    expect(result.contents.some(witness => witness.channel === 'description' && witness.quantity === 132)).toBe(true);
    expect(result.witnesses.some(witness => witness.channel === 'description' && witness.form === 'card_set')).toBe(true);
    expect(result.transactionQuantity).toBeNull();
  });
});

const multiControls: Array<[string, SportsCardOfferedProductInput]> = [
  ['lot of two', { title: 'Novel League Lot of 2 cards #17 #18' }],
  ['pair', { title: 'Novel League pair of cards' }],
  ['duo', { title: 'Novel League duo cards' }],
  ['trio', { title: 'Novel League trio cards' }],
  ['bundle', { title: 'Novel League #17 bundle' }],
  ['multipack', { title: 'Novel League multipack' }],
  ['two sets', { title: 'Novel League two complete sets 211 cards' }],
  ['two boxes', { title: 'Novel League 2 wax boxes 211 cards' }],
  ['plural boxes without count', { title: 'Novel League Wax Boxes 211 Cards' }],
  ['box and loose card', { title: 'Novel League Wax Box and one loose card #17' }],
  ['box qty', { title: 'Novel League Wax Box Qty. 2 211 Cards' }],
  ['standalone Box (2)', { title: 'Novel League Wax Box (2)' }],
  ['Box (2) Boxes', { title: 'Novel League Wax Box (2) Boxes' }],
  ['two x box', { title: 'Novel League 2x Wax Box' }],
  ['box x two', { title: 'Novel League Wax Box x2' }],
  ['box plus loose packs', { title: 'Novel League Wax Box 211 Cards plus 5 loose packs' }],
  ['set plus separate cards', { title: 'Novel League Complete Set 211 Cards + 2 loose cards #19' }],
  ['two identifiers', { title: 'Novel League #17 and #18 cards' }],
  ['unmarked count', { title: 'Novel League 257 cards' }],
  ['parenthesized count', { title: 'Novel League (2) cards' }],
  ['true plural items', { title: 'Novel League Box 36 items' }],
  ['singular Item without identifier', { title: 'Novel League Box 36 Item' }],
  ['actual offered collection', { title: 'Novel League collection of 2 cards' }],
  ['entire collection', { title: 'Entire Novel League card collection' }],
  ...['quantity', 'lotQuantity', 'itemCount', 'numberOfItems'].map(key => [key, { title: 'Novel League #17 Base Set', raw: { [key]: 2 } }] as [string, SportsCardOfferedProductInput]),
  ['nested quantity', { title: 'Novel League #17', raw: { quantity: 1, rawMetadata: { quantity: 2 } } }],
  ['opposing counts array', { title: 'Novel League #17', details: { quantity: ['1', '2'] } }],
  ['items array', { title: 'Novel League #17', raw: { items: [{ cardNumber: 17 }, { cardNumber: 18 }] } }],
  ['nested items array', { title: 'Novel League #17', raw: { itemDetails: { items: [{}, {}] } } }],
  ['named quantity', { title: 'Novel League #17', details: [{ name: 'Number of Items', values: ['2'] }] }],
  ['original lot flag', { title: 'Novel League #17', raw: { isLot: true } }],
  ['opposed flag array', { title: 'Novel League #17', details: { isLot: [false, true] } }],
  ['opposed form alias', { title: 'Novel League #17', raw: { saleForm: 'single', rawMetadata: { saleForm: 'bundle' } } }],
  ['provenance plus real lot', { title: 'Novel League #17 - Arbitrary Collection - Lot of 2 cards' }],
];
const unknownControls: Array<[string, SportsCardOfferedProductInput]> = [
  ['missing', {}], ['bare release', { title: 'Novel League Base Set' }],
  ['bare collection', { title: 'An Arbitrary Collection' }],
  ['selector', { title: 'Choose one card from Novel League Complete Set #17' }],
  ['pick selector', { title: 'Pick card from Novel League Complete Set' }],
  ['empty box', { title: 'Novel League Empty Box' }],
  ['box only', { title: 'Novel League Wax Box packaging only' }],
  ['ambiguous container', { title: 'Novel League Trading Card Set Box/Container' }],
  ['negated offer', { title: 'Not a Novel League Wax Box' }],
  ['reference offer', { title: 'Novel League Wax Box shown for reference' }],
  ['from box', { title: 'From Novel League Wax Box' }],
  ['malformed quantity', { title: 'Novel League #17', details: { quantity: '2 or 3' } }],
  ['malformed wrapper', { title: 'Novel League #17', details: '{bad json' }],
  ['unsupported objects', { title: { unexpected: 'Novel League #17' }, itemType: { label: 'single_card' } }],
  ['oversize title', { title: 'Novel League #17 ' + 'x'.repeat(20001) }],
  ['oversize quantity array', { title: 'Novel League #17', details: { quantity: Array(257).fill(1) } }],
  ['opposing forms', { title: 'Novel League Complete Set 211 Cards #17', itemType: 'single_card' }],
  ['opposing forms inverse', { title: 'Novel League #17', raw: { Product: 'Single', itemDetails: { Product: 'Set' } } }],
  ['forms array', { title: 'Novel League #17', details: { form: ['single_card', 'card_set'] } }],
  ['independent title alias', { title: 'Novel League #17', raw: { listingTitle: 'Novel League Complete Set 211 cards' } }],
  ['independent description', { title: 'Novel League #17', description: 'Offered is the complete Novel League set of cards.' }],
  ['opposing unopened and single', { title: 'Novel League Wax Box single card #17' }],
  ['unresolved competing identifiers', { title: 'Novel League #17 #18 Rookie Card' }],
  ['lot reference only', { title: 'Novel League Lot #4' }],
  ['negated card', { title: 'Novel League #17 card not offered' }],
  ['arbitrary nested object quantity', { title: 'Novel League', raw: { arbitrary: { quantity: 2 } } }],
];

describe('offered-product genuine multiple units and unknowns', () => {
  it.each(multiControls)('%s stays a genuine transaction blocker', (_name, input) => {
    const result = assess(input);
    expect(result.multiItem).toBe(true);
    expect(result.reason).not.toBeNull();
  });
  it.each(unknownControls)('%s stays unknown/conflicted without manufactured quantity one', (_name, input) => {
    const result = assess(input);
    expect(result.form).toBe('unknown');
    expect(result.reason).not.toBeNull();
    expect(result.transactionQuantity).toBeNull();
  });
  it('retains conflicting scalar aliases and their physical paths', () => {
    const result = assess({ title: 'Novel League #17', details: { quantity: 1, rawMetadata: { quantity: 2 } } });
    expect(result).toMatchObject({ conflicted: true, multiItem: true, transactionQuantity: null });
    expect(result.witnesses.map(witness => witness.path)).toContain('details.quantity');
    expect(result.witnesses.map(witness => witness.path)).toContain('details.rawMetadata.quantity');
  });
  it('cannot borrow an earlier title form to erase an independent opposing counted title alias', () => {
    const first = assess({ title: 'Novel League Complete Set 211 cards', raw: { listingTitle: 'Novel League 2 cards #17 and #18' } });
    const reversed = assess({ title: 'Novel League 2 cards #17 and #18', raw: { listingTitle: 'Novel League Complete Set 211 cards' } });
    expect(first.multiItem).toBe(true);
    expect(reversed.multiItem).toBe(true);
    expect(first.transactionQuantity).toBe(2);
    expect(reversed.transactionQuantity).toBe(2);
  });
  it('retains independent structured single/lot aliases as an explicit conflict', () => {
    const result = assess({ title: 'Novel League #17', raw: { saleForm: 'single', rawMetadata: { saleForm: 'lot' } } });
    expect(result).toMatchObject({ conflicted: true, multiItem: true, form: 'unknown' });
  });
  it('keeps genuine offered sets separate from lots and preserves partial completeness', () => {
    for (const label of ['Complete', 'Factory', 'Team', 'Master', 'Partial', 'Near-Complete']) {
      const result = assess({ title: `Novel League ${label} Set 211 cards including Rookie Card #17` });
      expect(result).toMatchObject({ form: 'card_set', multiItem: false, transactionQuantity: null });
      if (['Partial', 'Near-Complete'].includes(label)) expect(result.completeness).toBe('partial');
    }
  });
  it('keeps exact explicit quantity one but never invents it', () => {
    expect(assess({ title: 'Novel League #17' }).transactionQuantity).toBeNull();
    expect(assess({ title: 'Novel League #17', raw: { quantity: 1 } }).transactionQuantity).toBe(1);
    expect(assess({ title: 'One Novel League single card #17' }).transactionQuantity).toBeNull();
  });
  it('binds ordinary contents to candidate-owned structured forms without borrowing target type', () => {
    expect(assess({ title: 'Novel League 211 cards', itemType: 'card_set' })).toMatchObject({ form: 'card_set', transactionQuantity: null, multiItem: false });
    expect(assess({ title: 'Novel League 211 cards', itemType: 'unopened_product' })).toMatchObject({ form: 'unopened_product', transactionQuantity: null, multiItem: false });
    expect(assess({ title: 'Novel League 211 cards', itemType: 'single_card' }).multiItem).toBe(true);
  });
  it('does not promote shipping counts or another listing to candidate units', () => {
    const result = assess({ title: 'Novel League #17', description: 'If you buy 40 cards, shipping is combined. Other listings offer two complete sets. This card is from the Other Owner Collection.' });
    expect(result).toMatchObject({ form: 'single_card', multiItem: false, transactionQuantity: null });
  });
  it('has no financial, visual, grade, signature, or target authority', () => {
    const raw = { title: 'Novel League #17 Base Set', grade: ['7', '8'], signed: ['Yes', 'No'], price: null, saleForm: 'single' };
    const original = structuredClone(raw); freeze(raw);
    expect(assess({ title: raw.title, raw })).toMatchObject({ form: 'single_card', transactionQuantity: null });
    expect(raw).toEqual(original);
  });
});

describe('offered-product bounded general grammar and compatibility', () => {
  it.each([24, 36, 17, 73])('binds Box (%s) Packs to its following internal unit', count => {
    const title = `Novel League Box (${count}) Packs Inside`;
    const result = assess({ title });
    expect(result).toMatchObject({ form: 'unopened_product', multiItem: false, transactionQuantity: null });
    expect(result.contents.some(witness => witness.quantity === count && witness.unit === 'pack')).toBe(true);
    expect(result.quantityTitle).not.toContain(`(${count})`);
    expect(title).toBe(`Novel League Box (${count}) Packs Inside`);
  });
  it.each(['Complete 211 Card Set', 'Complete 211-Card Set', 'Factory Sealed Card Set', 'Series 211-Card Set', '800-Card Base Set'])('binds arbitrary counted set noun %s', phrase => {
    const result = assess({ title: `Novel League ${phrase} including #17 and #18 Rookie Cards` });
    expect(result).toMatchObject({ form: 'card_set', multiItem: false, transactionQuantity: null });
    expect(result.memberReferences.length).toBeGreaterThan(0);
  });
  it.each(['#482 Card', '# 482 Card', '#482A Card', '#257 Card', '#1989 Card'])('preserves marked reference %s without a transaction count', phrase => {
    expect(assess({ title: `Novel League ${phrase}` })).toMatchObject({ form: 'single_card', multiItem: false, transactionQuantity: null });
  });
  it.each(['#17 Set-Pull', '#17 SET BRAKE', '#17 belongs to the Novel League set', '#17 from a Novel League Complete Set'])('binds arbitrary membership/provenance %s', phrase => {
    expect(assess({ title: `Novel League ${phrase}` })).toMatchObject({ form: 'single_card', multiItem: false, transactionQuantity: null });
  });
  it('protects set member ranges but does not manufacture completeness', () => {
    const result = assess({ title: 'Novel League Series 211-Card Set #1-211 #17 Rookie Card' });
    expect(result).toMatchObject({ form: 'card_set', completeness: 'unknown', transactionQuantity: null });
    expect(result.memberReferences.some(witness => witness.unit === 'card_range')).toBe(true);
  });
  it('preserves original character offsets in the non-mutating title view', () => {
    const title = 'Novel League ⚾ Complete Set 211 Cards #17';
    const result = assess({ title });
    expect(result.quantityTitle.length).toBe(title.length);
    expect(result.quantityTitle).toContain('Novel League ⚾ Complete Set');
  });
  it.each(['comics', 'pokemon', 'stamps', 'video_games'])('does not extend Sports Cards policy to %s', category => {
    const title = 'Novel League Complete Set 211 Cards #17';
    expect(assess({ category, title })).toMatchObject({ form: 'unknown', multiItem: false, transactionQuantity: null, witnesses: [] });
    expect(isExplicitMultiItemListing({ title }, `category=${category};itemType=single_card`)).toBe(true);
  });
});

// These records use the same native DTO union as the core admission diagnostic,
// not the narrow root-cause regex used by the older occurrence suite.
const nativeFixture = (id: string) => {
  const record = manifest.records.find(row => row.fixtureId === id)!;
  const candidate: Record<string, any> = { ...structuredClone(record.candidate) };
  for (const fact of record.candidate.providerFacts) for (const [key, value] of Object.entries(fact.fields)) {
    if (candidate[key] === undefined) candidate[key] = structuredClone(value);
  }
  const metadata = buildVisualTargetMetadata({ ...record.target, fullItemDetails: record.target.itemDetails });
  return { record, candidate, metadata };
};
const actualReasons = (candidate: Record<string, any>, metadata: string) => [
  ...prepareUniversalVisualCandidates([candidate], metadata).contextReasons.values(),
  ...buildDeclaredIdentityReviews([candidate], metadata).map(review => review.rationale),
  multiItemLotReason(candidate, metadata),
].filter(Boolean);
const nativeOffer = (candidate: Record<string, any>) => assess({ title: candidate.title,
  description: candidate.description, raw: candidate });
const contextFixIds = ['OS-013', 'SC-112', 'SC-115', 'SC-116', 'SC-120', 'SC-131', 'SC-155',
  'SC-159', 'SC-177', 'SC-187', 'SC-188', 'SC-189', 'SC-191', 'SC-204'];

describe('actual original-subject offered-product admission regressions', () => {
  it.each(contextFixIds)('%s removes actual declared/universal false blocker without manufacturing a decision', id => {
    const { record, candidate, metadata } = nativeFixture(id);
    const before = structuredClone({ record, candidate }); freeze(record); freeze(candidate);
    const offered = nativeOffer(candidate);
    expect(actualReasons(candidate, metadata)).toEqual([]);
    expect(offered).toMatchObject({ multiItem: false, conflicted: false, packagingOnly: false });
    if (id === 'SC-112') expect(offered).toMatchObject({ form: 'unknown', status: 'unknown', completeness: 'unknown', contents: [] });
    else expect(offered.status).toBe('established');
    if (id === 'SC-120') expect(offered.transactionQuantity).toBe(1);
    else expect(offered.transactionQuantity).toBeNull();
    expect({ record, candidate }).toEqual(before);
    expect(candidate.identityApproval).toBeUndefined(); expect(candidate.visualReviewFinalDecision).toBeUndefined();
    expect(offered).not.toHaveProperty('score'); expect(offered).not.toHaveProperty('identityApproval');
  });
  it('checks every original record at common actual gates, retaining only three genuine original opposites', () => {
    const blocked: string[] = [];
    for (const record of manifest.records) {
      const { candidate, metadata } = nativeFixture(record.fixtureId), before = structuredClone(candidate);
      if (actualReasons(candidate, metadata).length) blocked.push(record.fixtureId);
      expect(candidate).toEqual(before);
    }
    expect(blocked.sort()).toEqual(['SC-122', 'SC-133', 'SC-135']);
  });
  it.each(['SC-122', 'SC-133', 'SC-135'])('%s preserves genuine original sport/signature conflict and its field witnesses', id => {
    const { candidate, metadata } = nativeFixture(id), before = structuredClone(candidate);
    const reviews = buildDeclaredIdentityReviews([candidate], metadata);
    expect(reviews).not.toEqual([]); expect(prepareUniversalVisualCandidates([candidate], metadata).contextReasons.size).toBe(1);
    expect(reviews.map(review => review.rationale).join(' ')).toMatch(id === 'SC-122' ? /sport differs/ : /autograph differs/);
    const originalText = JSON.stringify(candidate);
    expect(originalText).toContain(id === 'SC-122' ? 'National Football League (NFL)' : 'Signed By');
    expect(candidate).toEqual(before);
  });
  it.each(['SC-187', 'SC-188', 'SC-189'])('%s resolves candidate enumeration without any target selection', id => {
    const { candidate } = nativeFixture(id);
    const numbers = assessSportsCardNumber({ title: candidate.title });
    expect(numbers.number).toBe('482'); expect(numbers.ambiguousSpans.some(span => span.role === 'ambiguous_prefix')).toBe(true);
    expect(nativeOffer(candidate)).toMatchObject({ form: 'single_card', multiItem: false, conflicted: false });
  });
  it.each(['SC-115', 'SC-131'])('%s binds separate summary member without erasing structured single/quantity/flags/items', id => {
    const { candidate, metadata } = nativeFixture(id);
    const baseline = nativeOffer(candidate);
    expect(baseline.form).toBe('card_set');
    expect(baseline.memberReferences.some(witness => /shortDescription$/.test(witness.path))).toBe(true);
    for (const extra of [{ itemDetails: { product: 'Single' } }, { itemDetails: { quantity: 2 } },
      { isLot: true }, { isSet: false }, { items: [{ id: 'a' }, { id: 'b' }] },
      { listingTitle: '1989 Upper Deck Ken Griffey Jr. Rookie Card #1' }]) {
      const opposing = { ...candidate, ...extra }, before = structuredClone(opposing);
      expect(actualReasons(opposing, metadata).length, JSON.stringify(extra)).toBeGreaterThan(0);
      expect(opposing).toEqual(before);
    }
  });
  it('retains OS-013 auction provenance at its exact late original offset and keeps real multi-item overlays', () => {
    const { candidate, metadata } = nativeFixture('OS-013');
    const offered = nativeOffer(candidate);
    expect(offered.witnesses).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'provenance', raw: 'Lot', start: 2458 })]));
    for (const extra of [{ title: candidate.title + ' Lot of 2 cards' }, { isLot: true },
      { itemDetails: { quantity: 2 } }, { items: [{}, {}] }]) {
      expect(actualReasons({ ...candidate, ...extra }, metadata).length).toBeGreaterThan(0);
    }
  });
});

describe('candidate-subject grammar and new restrictive controls through actual builders', () => {
  const metadata = buildVisualTargetMetadata({ category: 'sports_cards', itemType: 'single_card',
    title: '1980 Topps Rickey Henderson #482', fullItemDetails: { player: 'Rickey Henderson', year: '1980', manufacturer: 'Topps', cardNumber: '482' } });
  it.each(['#1', '#2', '#3', '#4'])('leading %s enumeration cannot hide a genuine opposing number alias or pair', prefix => {
    const candidate = { title: `${prefix} 1980 Topps #482 Rickey Henderson Rookie Card` };
    expect(actualReasons(candidate, metadata)).toEqual([]);
    for (const opposite of [{ ...candidate, itemDetails: { cardNumber: '483' } },
      { ...candidate, title: candidate.title + ' and #483' },
      { ...candidate, listingTitle: '1980 Topps #483 Rickey Henderson Rookie Card' }]) {
      expect(actualReasons(opposite, metadata).length).toBeGreaterThan(0);
    }
  });
  it.each(['addition to any sports card collection', 'addition to a vintage collection, a team collection, or graded rookie card collection',
    'Please contact us about your comic or card collection.'])('treats grammatical destination/request as provenance: %s', description => {
    const candidate = { title: '1980 Topps Rickey Henderson #482 Rookie Card', description };
    expect(actualReasons(candidate, metadata)).toEqual([]);
    expect(nativeOffer(candidate).multiItem).toBe(false);
  });
  it.each(['Offered is a card collection of 2 cards.', 'Included is a pair of cards.', 'Offered is a bundle.',
    'Offered is a card collection.', '1986 Fleer Michael Jordan Cards 1-10'])('retains genuine collection/pair/bundle/range: %s', title => {
    const candidate = { title };
    expect(nativeOffer(candidate).multiItem).toBe(true);
    expect(actualReasons(candidate, metadata).length).toBeGreaterThan(0);
  });
  it('does not borrow a complete-set subject to excuse an independent collection of two', () => {
    const candidate = { title: '1980 Topps Complete Set', description: 'Offered is a collection of 2 cards in addition to the complete set.' };
    const setMetadata = buildVisualTargetMetadata({ category: 'sports_cards', itemType: 'card_set', title: candidate.title });
    expect(nativeOffer(candidate).multiItem).toBe(true); expect(actualReasons(candidate, setMetadata).length).toBeGreaterThan(0);
  });
  it('binds stock inventory grammar but preserves actual plural offered sets', () => {
    const candidate = { title: '1980 Topps Factory Sealed Set', description: 'I have a few of these factory sealed sets from a case.' };
    expect(nativeOffer(candidate)).toMatchObject({ form: 'card_set', multiItem: false });
    expect(nativeOffer({ ...candidate, description: 'Offered together are a few factory sealed sets from a case.' }).multiItem).toBe(true);
  });
  it.each(['Empty Box', 'Box Only', 'Set Not Included'])('keeps %s packaging negatives distinct from ambiguous container', label => {
    const candidate = { title: `1980 Topps Trading Card Set ${label}` };
    expect(nativeOffer(candidate).packagingOnly).toBe(true); expect(actualReasons(candidate, metadata).length).toBeGreaterThan(0);
  });
  it.each(['lot', 'collection'])('keeps canonical bare saleForm=%s as archive Unknown, but explicit typed opposing aliases remain restrictive', saleForm => {
    const candidate = { title: '1980 Topps Rickey Henderson #482 Rookie Card', saleForm, lotQuantity: null };
    expect(assess({ details: { saleForm } })).toMatchObject({ form: 'unknown', multiItem: false, transactionQuantity: null });
    expect(actualReasons(candidate, metadata)).toEqual([]);
    expect(nativeOffer({ ...candidate, itemDetails: { product: 'Single' } }).conflicted).toBe(true);
    expect(nativeOffer({ ...candidate, isLot: true }).multiItem).toBe(true);
    expect(nativeOffer({ ...candidate, lotQuantity: 2 }).multiItem).toBe(true);
  });
  it('keeps candidate-owned auction record number before factory product separate from item count', () => {
    const candidate = { title: 'Lot 22: 1987 Topps Baseball Complete Factory Set', saleForm: 'lot', lotQuantity: null };
    const setMetadata = buildVisualTargetMetadata({ category: 'sports_cards', itemType: 'card_set', title: '1987 Topps Baseball Complete Factory Set' });
    expect(nativeOffer(candidate)).toMatchObject({ form: 'card_set', multiItem: false, transactionQuantity: null });
    expect(actualReasons(candidate, setMetadata)).toEqual([]);
    expect(actualReasons({ ...candidate, lotQuantity: 2 }, setMetadata).length).toBeGreaterThan(0);
  });
  it('marketing/provenance adds no native score points and no review decision', () => {
    const candidate = { title: '1980 Topps Rickey Henderson #482 Rookie Card' };
    const plain = universalMetadataScore(candidate, metadata);
    const marketed = universalMetadataScore({ ...candidate, description: 'A great addition to any sports card collection.' }, metadata);
    expect(marketed.score).toBe(plain.score); expect(marketed.awards).toEqual(plain.awards);
    expect(candidate).not.toHaveProperty('visualReviewFinalDecision');
  });
});
