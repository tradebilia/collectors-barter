import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
const offline = vi.hoisted(() => ({
  model: vi.fn(() => { throw new Error('Real model forbidden in coin core identity tests'); }),
  db: vi.fn(() => { throw new Error('Real database forbidden in coin core identity tests'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-coin-core-signing-key' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import {
  createServerFinalIdentityApproval, getVerifiedIdentityApproval, sealCanonicalObservation,
  verifyCanonicalObservation, type ServerFinalIdentityApprovalOptions,
} from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualSourceReview } from './testAiVisualSourceFilter';
import {
  canonicalizeIdentityApprovalTarget, identityApprovalTargetsEquivalent, type IdentityApprovalTargetInput,
} from '../shared/testAiIdentityApprovalTarget';
import type { MarketSale } from './testAiComparableEngine';

const KEY = 'synthetic-coin-core-signing-key';
const IMAGE = 'https://example.test/coin-core/target.jpg';
const NOW = new Date('2026-11-26T18:00:00.000Z');
const TARGET = {
  title: '1864 Indian Head Cent Type 2 PCGS MS65', category: 'coins', itemType: 'single_coin',
  grade: 'MS65', certificationCompany: 'PCGS',
  itemDetails: { year: '1864', country: 'United States', series: 'Indian Head Cent', denomination: 'One Cent', isGraded: 'yes' },
};
const EVIDENCE = {
  identityMatches: true, dateMatches: true, varietyMatches: true, denominationMatches: true, artworkMatches: true,
  slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false,
};
const REVIEW: VisualSourceReview = {
  candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic deciding Coin image match.',
  visualEvidence: EVIDENCE,
  visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialEvidence: EVIDENCE,
    retryStatus: 'not_needed', finalPass: 'initial' },
};
function sale(extra: Record<string, unknown> = {}): MarketSale {
  return {
    title: '1864 Indian Head Penny PCGS MS65', price: 1299.99, currency: 'USD', date: '2026-11-20',
    sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay', saleId: '123456789012',
    url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold',
    visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [],
    ...extra,
  };
}
function options(candidate: MarketSale, target: IdentityApprovalTargetInput = TARGET): ServerFinalIdentityApprovalOptions {
  return {
    sale: candidate, target, reviewedTarget: target, targetMetadata: buildVisualTargetMetadata(target),
    targetImageReference: IMAGE, expectedImageReference: IMAGE, acquiredAt: NOW, review: REVIEW,
    visualAcceptanceIsFinal: true,
  };
}
function issue(candidate = sale(), target: IdentityApprovalTargetInput = TARGET) {
  const approval = createServerFinalIdentityApproval(options(candidate, target));
  expect(approval).toBeTruthy();
  const sealed = sealCanonicalObservation('sold_comps', candidate, { identityApproval: approval, signingKey: KEY, acquiredAt: NOW });
  expect(sealed.identityApproval).toBeTruthy();
  expect(sealed.provenanceToken).toBeTruthy();
  return { candidate, sealed, payload: JSON.parse(Buffer.from(sealed.provenanceToken!.split('.')[0], 'base64url').toString()) };
}
function authenticate(payload: any): string {
  payload.identityApproval.sourceFactsHash = createHash('sha256').update(JSON.stringify(payload.facts)).digest('hex');
  payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({
    adapterId: payload.provenance.adapterId, facts: payload.facts, acquiredAt: payload.provenance.acquiredAt,
    identityApproval: payload.identityApproval,
  })).digest('hex');
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}`;
}
function verify(token: string, extra: Record<string, unknown> = {}) {
  return verifyCanonicalObservation({ provenanceToken: token, ...extra }, { signingKey: KEY, now: NOW });
}
afterEach(() => {
  expect(offline.model).not.toHaveBeenCalled();
  expect(offline.db).not.toHaveBeenCalled();
});

describe('SingleCoin-only explicit core/subtype approval security', () => {
  it.each([
    '1864 Indian Head Penny PCGS MS65',
    '1864 Indian Head One Cent PCGS MS65',
    '1864 Indian Head Cent Type II PCGS MS65',
  ])('signs and verifies equivalent underlying coin identity, including unknown subtype: %s', title => {
    const { candidate, sealed, payload } = issue(sale({ title }));
    const [encoded, signature] = sealed.provenanceToken!.split('.');
    expect(signature).toBe(createHmac('sha256', KEY).update(encoded).digest('base64url'));
    expect(payload.identityApproval.policyVersion).toBe('visual-acceptance-final-v2');
    expect(payload.identityApproval.candidateIdentityFields).toBeUndefined();
    expect(payload.identityApproval.candidateMintMark).toBe('');
    expect(payload.facts.title).toBe(title);
    expect(payload.facts.price).toBe(1299.99);
    expect(payload.identityApproval.targetFields.title).toBe('1864 indian head cent type 2 pcgs ms65');
    const result = verify(sealed.provenanceToken!);
    expect(result.verified).toBe(true);
    expect(result.sale.price).toBe(candidate.price);
    expect(getVerifiedIdentityApproval(result.sale, TARGET, IMAGE)).toBeTruthy();
  });

  it.each([
    { title: '1864 Indian Head Cent Type 1 PCGS MS65' },
    { title: '1864 Indian Head Penny Type I PCGS MS65' },
    { title: '1864 Lincoln Cent PCGS MS65' },
    { title: '1864 Indian Head Nickel PCGS MS65' },
    { normalizedStructuredMetadata: { series: 'Lincoln Cent' } },
    { series: 'Lincoln Cent', normalizedStructuredMetadata: { series: 'Indian Head Cent' } },
    { normalizedStructuredMetadata: { series: 'Indian Head Cent' }, itemDetails: { coinType: 'Lincoln Cent' } },
    { coinSubtype: 'Type 1' },
    { subtype: '1' },
    { normalizedStructuredMetadata: { coinSubtype: 'Type 1' } },
    { itemDetails: JSON.stringify({ typeNumber: '1' }) },
    { itemSpecifics: [{ name: 'Coin Subtype', value: 'Type 1' }] },
    { normalizedStructuredMetadata: { series: 'Indian Head Cent Type 2' }, rawMetadata: { series: 'Indian Head Cent Type 1' } },
    { title: '1864 Indian Head Cent Type 1 PCGS MS65', normalizedStructuredMetadata: { series: 'Indian Head Cent Type 2' } },
  ])('refuses a top-level image match with an original explicit contradictory fact: %j', extra => {
    const candidate = sale(extra);
    const original = JSON.stringify(candidate);
    const reasons: string[] = [];
    expect(createServerFinalIdentityApproval({ ...options(candidate), onRejected: reason => reasons.push(reason) })).toBeNull();
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/^APPROVAL_COIN_CORE_IDENTITY_CONFLICT:/);
    expect(reasons[0]).toMatch(/core identity|subtype|denomination/);
    expect(JSON.stringify(candidate)).toBe(original);
  });

  it('vetoes immutable original structured subtype despite a matching preferred projection', () => {
    const candidate = Object.freeze(sale({
      normalizedStructuredMetadata: Object.freeze({ series: 'Indian Head Cent Type 2' }),
      itemDetails: Object.freeze({ coinSubtype: 'Type 1' }),
    }));
    const target = Object.freeze({ ...TARGET, itemDetails: Object.freeze({ ...TARGET.itemDetails }) });
    const reasons: string[] = [];
    expect(createServerFinalIdentityApproval({ ...options(candidate, target), onRejected: reason => reasons.push(reason) })).toBeNull();
    expect(reasons[0]).toMatch(/APPROVAL_COIN_CORE_IDENTITY_CONFLICT:.*subtype/i);
    expect(candidate.normalizedStructuredMetadata?.series).toBe('Indian Head Cent Type 2');
  });

  it('uses independently supplied server-parsed identity facts as a veto without signing their authority', () => {
    expect(createServerFinalIdentityApproval({ ...options(sale()), candidateIdentityFields: { series: 'Indian Head Cent Type 1' } })).toBeNull();
    const candidate = sale();
    const approval = createServerFinalIdentityApproval({ ...options(candidate), candidateIdentityFields: { series: 'Indian Head Cent Type 2' } });
    expect(approval).toBeTruthy();
    const sealed = sealCanonicalObservation('sold_comps', candidate, { identityApproval: approval, signingKey: KEY, acquiredAt: NOW });
    expect(sealed.identityApproval?.candidateIdentityFields).toBeUndefined();
    expect(verify(sealed.provenanceToken!).verified).toBe(true);
  });

  it('retains genuine omission and placeholder subtype as unknown without inventing a requirement', () => {
    const { sealed } = issue(sale({ coinSubtype: 'Unknown', subtype: 'N/A', itemDetails: { typeNumber: '' } }));
    expect(verify(sealed.provenanceToken!).verified).toBe(true);
  });

  it('does not expand final visual approval to unrelated metadata or false non-mint checkboxes', () => {
    const candidate = sale({ composition: 'Copper', normalizedStructuredMetadata: { composition: 'Copper', grade: 'MS64' } });
    const evidence = { ...EVIDENCE, dateMatches: false, varietyMatches: false };
    const approval = createServerFinalIdentityApproval({ ...options(candidate), review: {
      ...REVIEW, visualEvidence: evidence,
      visualAudit: { ...REVIEW.visualAudit!, initialEvidence: evidence },
      visualDifferences: [{ field: 'composition', targetObservation: 'Bronze', candidateObservation: 'Copper', impact: 'hard metadata conflict' }],
    } });
    expect(approval).toBeTruthy();
    const sealed = sealCanonicalObservation('sold_comps', candidate, { identityApproval: approval, signingKey: KEY, acquiredAt: NOW });
    expect(verify(sealed.provenanceToken!).verified).toBe(true);
  });

  it.each([
    '1864 Indian Head Cent Type 1 PCGS MS65',
    '1864 Indian Head Cent Type I PCGS MS65',
    '1864 Lincoln Cent PCGS MS65',
    '1864 Indian Head Nickel PCGS MS65',
  ])('rejects an authentic pre-repair signed contradictory title despite all match checkboxes: %s', title => {
    const { payload } = issue();
    payload.facts.title = title;
    const token = authenticate(payload);
    const [encoded, signature] = token.split('.');
    expect(signature).toBe(createHmac('sha256', KEY).update(encoded).digest('base64url'));
    expect(verify(token, { title: TARGET.title, normalizedStructuredMetadata: { series: 'Indian Head Cent Type 2' } }))
      .toMatchObject({ verified: false, reasons: ['server identity approval contract or binding is invalid'] });
  });

  it('uses signed omission rather than conflicting unsigned browser identity overlays', () => {
    const { sealed } = issue();
    const result = verify(sealed.provenanceToken!, { title: '1864 Lincoln Cent Type 1', coinSubtype: 'Type 1', normalizedStructuredMetadata: { series: 'Lincoln Cent' } });
    expect(result.verified).toBe(true);
    expect(result.sale.title).toBe('1864 Indian Head Penny PCGS MS65');
    expect(getVerifiedIdentityApproval(result.sale, TARGET, IMAGE)).toBeTruthy();
  });
});

describe('SingleCoin target-title binding and scope preservation', () => {
  it('canonicalizes and reconstructs the newly bound existing title idempotently', () => {
    const first = canonicalizeIdentityApprovalTarget(TARGET);
    const fields = first.fields;
    const second = canonicalizeIdentityApprovalTarget({ title: fields.title, category: fields.category, itemType: fields.itemType,
      grade: fields.grade, certificationCompany: fields.certificationCompany, condition: fields.hardCondition, itemDetails: fields });
    expect(first.conflicts).toEqual([]);
    expect(second.conflicts).toEqual([]);
    expect(second.serialized).toBe(first.serialized);
    expect(identityApprovalTargetsEquivalent(TARGET, { ...TARGET, title: '  1864 INDIAN HEAD CENT TYPE 2 PCGS MS65  ' })).toBe(true);
  });

  it('rejects Type 2 -> Type 1 target replay with a genuine HMAC while retaining original-target authority', () => {
    const { sealed } = issue();
    const token = sealed.provenanceToken!;
    const result = verify(token);
    expect(result.verified).toBe(true);
    const type1 = { ...TARGET, title: TARGET.title.replace('Type 2', 'Type 1') };
    expect(identityApprovalTargetsEquivalent(TARGET, type1)).toBe(false);
    expect(getVerifiedIdentityApproval(result.sale, type1, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.sale, TARGET, IMAGE)).toBeTruthy();
    expect(getVerifiedIdentityApproval(result.sale, type1, IMAGE)).toBeNull();
    expect(sealed.provenanceToken).toBe(token);
  });

  it('rejects issue-time reviewed-target or review-metadata subtype replay', () => {
    const type1 = { ...TARGET, title: TARGET.title.replace('Type 2', 'Type 1') };
    expect(createServerFinalIdentityApproval({ ...options(sale()), reviewedTarget: type1 })).toBeNull();
    expect(createServerFinalIdentityApproval({ ...options(sale()), targetMetadata: buildVisualTargetMetadata(type1) })).toBeNull();
  });

  it('rejects underlying identity target replay even when structured denomination already supplies base identity', () => {
    const { sealed } = issue();
    const result = verify(sealed.provenanceToken!);
    expect(getVerifiedIdentityApproval(result.sale, { ...TARGET, title: '1864 Lincoln Cent Type 2 PCGS MS65' }, IMAGE)).toBeNull();
  });

  it.each(['coin_set', 'paper_money'])('leaves %s target binding and final-v2 approval unchanged', itemType => {
    const target = { ...TARGET, itemType };
    const changed = { ...target, title: TARGET.title.replace('Type 2', 'Type 1') };
    const canonical = canonicalizeIdentityApprovalTarget(target);
    expect(canonical.fields.title).toBeUndefined();
    expect(identityApprovalTargetsEquivalent(target, changed)).toBe(true);
    const expectedFields: Record<string, string> = {
      category: 'coins', certificationCompany: 'PCGS', country: 'united states', denomination: 'one cent',
      grade: 'MS65', gradedState: 'graded', itemType: itemType.replace('_', ' '), series: 'indian head cent', year: '1864',
    };
    expect(canonical.serialized).toBe(JSON.stringify({ version: 'identity-target-v1', fields: expectedFields }));
    const { sealed, payload } = issue(sale({ title: '1864 Lincoln Nickel Type 1 PCGS MS65', coinSubtype: 'Type 1' }), target);
    expect(payload.identityApproval.candidateMintMark).toBeUndefined();
    expect(payload.identityApproval.candidateIdentityFields).toBeUndefined();
    expect(verify(sealed.provenanceToken!).verified).toBe(true);
  });

  it('keeps unrelated-category target serialization byte-equivalent and final-v2 metadata neutral', () => {
    const target = { title: 'Zelda', category: 'video_games', itemType: 'video_game', grade: '7.5', certificationCompany: 'PSA',
      itemDetails: { gameTitle: 'Zelda', platform: 'NES', sealed: 'Yes' } };
    expect(canonicalizeIdentityApprovalTarget(target).serialized).toBe(JSON.stringify({ version: 'identity-target-v1', fields: {
      category: 'video_games', certificationCompany: 'PSA/WATA', completeInBox: 'yes', gameTitle: 'zelda', grade: '7.5',
      gradedState: 'graded', itemType: 'video game', platform: 'nes', sealed: 'yes',
    } }));
    const { sealed, payload } = issue(sale({ title: 'Mario Type 1', coinSubtype: 'Type 1', normalizedStructuredMetadata: { series: 'Lincoln Nickel' } }), target);
    expect(payload.identityApproval.candidateMintMark).toBeUndefined();
    expect(verify(sealed.provenanceToken!).verified).toBe(true);
  });
});

const STRUCTURED_ONLY_COIN_TITLE = '1864 Indian Head Cent PCGS MS65';
const SINGLE_COIN_RAW_CORE_KEYS = ['coinType', 'coin', 'type', 'name', 'subject'] as const;
const SINGLE_COIN_RAW_SUBTYPE_KEYS = ['coinSubtype', 'subtype', 'typeNumber'] as const;
const SINGLE_COIN_RAW_IDENTITY_KEYS = [...SINGLE_COIN_RAW_CORE_KEYS, ...SINGLE_COIN_RAW_SUBTYPE_KEYS];
function structuredOnlyTarget(key: string, value: string | number): IdentityApprovalTargetInput {
  return { ...TARGET, title: STRUCTURED_ONLY_COIN_TITLE, itemDetails: { ...TARGET.itemDetails, [key]: value } };
}
function assertGenuineHmac(token: string): void {
  const [encoded, signature] = token.split('.');
  expect(signature).toBe(createHmac('sha256', KEY).update(encoded).digest('base64url'));
}

describe('SingleCoin independently bound raw target core/subtype aliases', () => {
  it.each([
    ['coinSubtype', 'Type 2', 'Type 1'],
    ['subtype', '2', '1'],
    ['typeNumber', 2, 1],
  ] as const)('rejects structured-only %s Type 2 -> Type 1 replay with an unchanged title and genuine HMAC', (key, type2, type1) => {
    const target = structuredOnlyTarget(key, type2);
    const changed = structuredOnlyTarget(key, type1);
    expect(target.title).toBe(changed.title);
    const { sealed, payload } = issue(sale(), target);
    const token = sealed.provenanceToken!;
    assertGenuineHmac(token);
    expect(payload.identityApproval.targetFields[key]).toBe(String(type2).toLowerCase());
    expect(payload.identityApproval.targetFields.title).toBe(STRUCTURED_ONLY_COIN_TITLE.toLowerCase());
    expect(payload.identityApproval.policyVersion).toBe('visual-acceptance-final-v2');
    expect(payload.identityApproval.targetVersion).toBe('identity-target-v1');
    expect(payload.identityApproval.candidateIdentityFields).toBeUndefined();
    const result = verify(token);
    expect(result.verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.sale, target, IMAGE)).toBeTruthy();
    expect(identityApprovalTargetsEquivalent(target, changed)).toBe(false);
    expect(getVerifiedIdentityApproval(result.sale, changed, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.sale, target, IMAGE)).toBeTruthy();
    expect(createServerFinalIdentityApproval({ ...options(sale(), target), reviewedTarget: changed })).toBeNull();
    expect(createServerFinalIdentityApproval({ ...options(sale(), target), targetMetadata: buildVisualTargetMetadata(changed) })).toBeNull();
    expect(sealed.provenanceToken).toBe(token);
  });

  it.each(SINGLE_COIN_RAW_CORE_KEYS)('binds %s independently against subtype, core-identity, removal and alias-relocation replay', key => {
    const target = structuredOnlyTarget(key, 'Indian Head Cent Type 2');
    const { sealed, payload } = issue(sale(), target);
    const token = sealed.provenanceToken!;
    assertGenuineHmac(token);
    expect(payload.identityApproval.targetFields[key]).toBe('indian head cent type 2');
    expect(payload.identityApproval.targetFields.series).toBe('indian head cent');
    expect(payload.identityApproval.candidateIdentityFields).toBeUndefined();
    const result = verify(token);
    expect(result.verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.sale, target, IMAGE)).toBeTruthy();
    const alternate = SINGLE_COIN_RAW_CORE_KEYS.find(alias => alias !== key)!;
    const changedTargets = [
      structuredOnlyTarget(key, 'Indian Head Cent Type 1'),
      structuredOnlyTarget(key, 'Lincoln Cent Type 2'),
      { ...TARGET, title: STRUCTURED_ONLY_COIN_TITLE },
      structuredOnlyTarget(alternate, 'Indian Head Cent Type 2'),
    ];
    for (const changed of changedTargets) {
      expect(changed.title).toBe(target.title);
      expect(identityApprovalTargetsEquivalent(target, changed)).toBe(false);
      expect(getVerifiedIdentityApproval(result.sale, changed, IMAGE)).toBeNull();
    }
    expect(getVerifiedIdentityApproval(result.sale, target, IMAGE)).toBeTruthy();
    expect(sealed.provenanceToken).toBe(token);
  });

  it('preserves every raw identity key separately and reconstructs signed canonical fields idempotently', () => {
    const raw: Record<string, string | number> = {
      coinType: 'Indian Head Penny Type 2', coin: 'Indian Head One Cent Type II', type: 'Indian Head Cent Type 2',
      name: 'Indian Head Cent Type II', subject: 'Indian Head Penny Type II',
      coinSubtype: 'Type 2', subtype: 'Type II', typeNumber: 2,
    };
    const target = { ...TARGET, title: STRUCTURED_ONLY_COIN_TITLE, itemType: ' Single-Coin ', itemDetails: { ...TARGET.itemDetails, ...raw } };
    const first = canonicalizeIdentityApprovalTarget(target);
    expect(first.conflicts).toEqual([]);
    expect(first.fields.itemType).toBe('single coin');
    expect(first.fields.series).toBe('indian head cent');
    for (const key of SINGLE_COIN_RAW_IDENTITY_KEYS) expect(first.fields[key]).toBe(String(raw[key]).toLowerCase());
    const fields = first.fields;
    const reconstructed = { title: fields.title, category: fields.category, itemType: fields.itemType,
      grade: fields.grade, certificationCompany: fields.certificationCompany, condition: fields.hardCondition, itemDetails: fields };
    const second = canonicalizeIdentityApprovalTarget(reconstructed);
    expect(second.conflicts).toEqual([]);
    expect(second.serialized).toBe(first.serialized);
    expect(identityApprovalTargetsEquivalent(target, reconstructed)).toBe(true);
    const { sealed, payload } = issue(sale(), target);
    assertGenuineHmac(sealed.provenanceToken!);
    expect(payload.identityApproval.targetFields).toEqual(first.fields);
    const result = verify(sealed.provenanceToken!);
    expect(result.verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.sale, reconstructed, IMAGE)).toBeTruthy();
  });

  it.each(['single_coin', 'single-coin', ' SINGLE COIN '])('binds raw subtype after semantic itemType normalization: %s', itemType => {
    const target = { ...structuredOnlyTarget('coinSubtype', 'Type 2'), itemType };
    const changed = { ...structuredOnlyTarget('coinSubtype', 'Type 1'), itemType };
    expect(canonicalizeIdentityApprovalTarget(target).fields.coinSubtype).toBe('type 2');
    const { sealed } = issue(sale(), target);
    assertGenuineHmac(sealed.provenanceToken!);
    const result = verify(sealed.provenanceToken!);
    expect(result.verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.sale, changed, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.sale, target, IMAGE)).toBeTruthy();
  });

  it('keeps the existing absent-itemType SingleCoin target canonicalization scope', () => {
    const target = { ...structuredOnlyTarget('coinSubtype', 'Type 2'), itemType: undefined };
    const changed = { ...structuredOnlyTarget('coinSubtype', 'Type 1'), itemType: undefined };
    expect(canonicalizeIdentityApprovalTarget(target).fields.coinSubtype).toBe('type 2');
    expect(identityApprovalTargetsEquivalent(target, changed)).toBe(false);
  });

  it.each(SINGLE_COIN_RAW_IDENTITY_KEYS)('fails closed on malformed raw target %s using the established collector', key => {
    for (const value of [{ value: 'Type 2' }, ['Type 2']]) {
      const target = { ...TARGET, title: STRUCTURED_ONLY_COIN_TITLE, itemDetails: { ...TARGET.itemDetails, [key]: value } };
      expect(canonicalizeIdentityApprovalTarget(target).conflicts).toContain(`malformed ${key}`);
      expect(createServerFinalIdentityApproval(options(sale(), target))).toBeNull();
    }
  });

  it('keeps absent/placeholder aliases neutral and resolves existing Other companions without stripping Type', () => {
    const target = { ...TARGET, title: STRUCTURED_ONLY_COIN_TITLE };
    for (const key of SINGLE_COIN_RAW_IDENTITY_KEYS) {
      expect(identityApprovalTargetsEquivalent(target, structuredOnlyTarget(key, 'Unknown'))).toBe(true);
      expect(identityApprovalTargetsEquivalent(target, structuredOnlyTarget(key, 'N/A'))).toBe(true);
      const customKey = `custom${key.charAt(0).toUpperCase()}${key.slice(1)}`;
      const value = SINGLE_COIN_RAW_CORE_KEYS.includes(key as typeof SINGLE_COIN_RAW_CORE_KEYS[number]) ? 'Indian Head Cent Type 2' : 'Type 2';
      const custom = { ...target, itemDetails: { ...TARGET.itemDetails, [key]: 'Other', [customKey]: value } };
      expect(canonicalizeIdentityApprovalTarget(custom).fields[key]).toBe(value.toLowerCase());
      expect(identityApprovalTargetsEquivalent(custom, structuredOnlyTarget(key, value))).toBe(true);
    }
  });

  it('does not expand target binding to unrelated Coin scoring aliases', () => {
    const target = { ...TARGET, title: STRUCTURED_ONLY_COIN_TITLE };
    const changed = { ...target, itemDetails: { ...TARGET.itemDetails, coinDenomination: 'Nickel', yearDate: '1865',
      composition: 'Copper', metal: 'Silver', catalogNumber: 'Different' } };
    expect(canonicalizeIdentityApprovalTarget(changed).serialized).toBe(canonicalizeIdentityApprovalTarget(target).serialized);
  });

  it.each(['coin_set', 'paper_money'])('preserves %s exact serialization and existing aliases when raw subtype/core extras change', itemType => {
    const target = { ...TARGET, itemType, itemDetails: { ...TARGET.itemDetails,
      coinType: 'Indian Head Cent Type 2', type: 'Proof Set', coin: 'Indian Head Cent Type 2', name: 'Indian Head Cent Type 2',
      subject: 'Indian Head Cent Type 2', coinSubtype: 'Type 2', subtype: '2', typeNumber: 2 } };
    const fields: Record<string, string> = {
      category: 'coins', certificationCompany: 'PCGS', country: 'united states', denomination: 'one cent',
      grade: 'MS65', gradedState: 'graded', itemType: itemType.replace('_', ' '),
      series: 'indian head cent',
      ...(itemType === 'coin_set' ? { setName: 'indian head cent type 2', setType: 'proof set' } : {}),
      year: '1864',
    };
    const canonical = canonicalizeIdentityApprovalTarget(target);
    expect(canonical.conflicts).toEqual([]);
    expect(canonical.serialized).toBe(JSON.stringify({ version: 'identity-target-v1', fields }));
    const changed = { ...target, itemDetails: { ...target.itemDetails, coin: 'Lincoln Cent Type 1', name: 'Lincoln Cent Type 1',
      subject: 'Lincoln Cent Type 1', coinSubtype: 'Type 1', subtype: '1', typeNumber: 1 } };
    expect(canonicalizeIdentityApprovalTarget(changed).serialized).toBe(canonical.serialized);
    const { sealed } = issue(sale({ title: '1864 Lincoln Cent Type 1 PCGS MS65' }), target);
    assertGenuineHmac(sealed.provenanceToken!);
    const result = verify(sealed.provenanceToken!);
    expect(result.verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.sale, changed, IMAGE)).toBeTruthy();
  });

  it('keeps unrelated-category serialization byte-identical with all newly bound SingleCoin keys present', () => {
    const target = { title: 'Zelda', category: 'video_games', itemType: 'video_game', grade: '7.5', certificationCompany: 'PSA',
      itemDetails: { gameTitle: 'Zelda', platform: 'NES', sealed: 'Yes',
        ...Object.fromEntries(SINGLE_COIN_RAW_IDENTITY_KEYS.map(key => [key, 'Indian Head Cent Type 2'])) } };
    expect(canonicalizeIdentityApprovalTarget(target).serialized).toBe(JSON.stringify({ version: 'identity-target-v1', fields: {
      category: 'video_games', certificationCompany: 'PSA/WATA', completeInBox: 'yes', gameTitle: 'zelda', grade: '7.5',
      gradedState: 'graded', itemType: 'video game', platform: 'nes', sealed: 'yes',
    } }));
    const { sealed } = issue(sale({ title: 'Mario Type 1' }), target);
    assertGenuineHmac(sealed.provenanceToken!);
    expect(verify(sealed.provenanceToken!).verified).toBe(true);
  });

  it('leaves candidate canonicalization and unsupported-field policy unchanged', async () => {
    const { canonicalizeIdentityApprovalCandidateFields } = await import('../shared/testAiIdentityApprovalTarget');
    for (const key of SINGLE_COIN_RAW_IDENTITY_KEYS) {
      expect(canonicalizeIdentityApprovalCandidateFields('coins', { [key]: 'Indian Head Cent Type 2' })).toEqual({
        fields: {}, conflicts: key === 'name' || key === 'subject' ? [] : [`unsupported candidate identity field ${key}`],
      });
    }
    expect(canonicalizeIdentityApprovalCandidateFields('coins', { coinSeries: 'Indian Head Cent Type 2' })).toEqual({
      fields: { series: 'indian head cent type 2' }, conflicts: [],
    });
  });
});

describe('conservative unsupported structured core guard', () => {
  it('rejects an original contradictory unsupported series even behind a matching Type-bearing title', () => {
    const target: IdentityApprovalTargetInput = { ...TARGET, title: 'Festival Dragon Type 2',
      itemDetails: { country: 'United States', denomination: 'Dollar', series: 'Festival Dragon Type 2' } };
    const candidate = sale({ title: 'Festival Dragon Type 2', itemDetails: { series: 'Festival Phoenix Type 2', denomination: 'Dollar' } });
    const reasons: string[] = [];
    expect(createServerFinalIdentityApproval({ ...options(candidate, target), onRejected: reason => reasons.push(reason) })).toBeNull();
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/^APPROVAL_COIN_CORE_IDENTITY_CONFLICT:/);
    expect(reasons[0]).toContain('festival dragon');
    expect(reasons[0]).toContain('festival phoenix');
  });
});
