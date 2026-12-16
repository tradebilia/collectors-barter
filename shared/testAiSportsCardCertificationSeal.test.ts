import { describe, expect, it } from 'vitest';
import { assessSportsCardCertificationSeal } from './testAiSportsCardCertificationSeal';

const target = (details: Record<string, unknown> = {}, company = 'BBCE', category = 'sports_cards', type = 'unopened_product') =>
  `title=1987 Hockey Box; category=${category}; itemType=${type}; certificationCompany=${company}; fullItemDetails=${JSON.stringify(details)}`;

describe('paired Sports Card unopened certification sealing', () => {
  it.each([['No', 'No'], ['No', undefined], [undefined, 'No'], [undefined, undefined], ['Yes', 'No']])('overrides original %s / %s only for a certified pair', (left, right) => {
    const candidate = { title: '1987 Hockey Box', itemDetails: { certificationCompany: 'BBCE', factorySealed: right } };
    const before = JSON.stringify(candidate);
    const result = assessSportsCardCertificationSeal(target({ factorySealed: left }), candidate);
    expect(result).toMatchObject({ scoped: true, pairedCertified: true, derived: true, targetState: 'yes', candidateState: 'yes', negativeConflict: null, companyConflict: false });
    expect(result.originalTargetState).toBe(left === undefined ? null : left.toLowerCase());
    expect(result.originalCandidateState).toBe(right === undefined ? null : right.toLowerCase());
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('uses original nested company aliases and title witnesses', () => {
    const result = assessSportsCardCertificationSeal(target({ authenticationCompany: 'Baseball Card Exchange' }, ''), { title: '1987 Box BBCE AUTHENTIC' });
    expect(result.derived).toBe(true);
    expect(result.targetCompany).toMatchObject({ company: 'bbce', source: 'structured', value: 'Baseball Card Exchange' });
    expect(result.candidateCompany).toMatchObject({ company: 'bbce', source: 'title', value: '1987 Box BBCE AUTHENTIC' });
  });
  it.each(['Unknown', 'Other', 'None', '', 'Raw', 'No'])('does not infer from missing/placeholder company %s', (company) => {
    expect(assessSportsCardCertificationSeal(target({ factorySealed: 'No' }), { title: '1987 Box', certificationCompany: company }).derived).toBe(false);
    expect(assessSportsCardCertificationSeal(target({}, company), { title: '1987 Box BBCE AUTHENTIC' }).derived).toBe(false);
  });
  it.each(['not BBCE certified', 'no BBCE authentication', 'BBCE authentic style', 'BBCE certified?'])('does not promote uncertain or negated company title %s', (title) => {
    expect(assessSportsCardCertificationSeal(target(), { title }).derived).toBe(false);
  });
  it.each(['BBCE', 'BBCE Sealed', 'BBCE tape'])('uses the standalone company token in %s for an actual unopened pair', title => {
    expect(assessSportsCardCertificationSeal(target(), { title })).toMatchObject({ derived: true, candidateCompany: { company: 'bbce', source: 'title' } });
  });
  it.each(['Opened Box', 'Resealed Box', 'Unsealed Box', 'Broken Seal', 'Empty Box', 'Loose Pack'])('retains independent actual contents/seal evidence %s', (title) => {
    const result = assessSportsCardCertificationSeal(target({ factorySealed: 'No' }), { title, itemDetails: { factorySealed: 'Yes', certificationCompany: 'BBCE' } });
    expect(result.pairedCertified).toBe(true);
    expect(result.derived).toBe(false);
    expect(result.negativeConflict).toBeTruthy();
  });
  it('does not let first-value positive metadata hide nested opened evidence', () => {
    const result = assessSportsCardCertificationSeal(target(), { title: '1987 Box', factorySealed: 'Yes', certificationCompany: 'BBCE', itemDetails: { sealedStatus: 'Opened' } });
    expect(result.negativeConflict).toBeTruthy();
    expect(result.derived).toBe(false);
    expect(assessSportsCardCertificationSeal(target({ condition: 'Opened' }), { certificationCompany: 'BBCE' }).negativeConflict).toBeTruthy();
  });
  it('keeps companies and opposing company aliases independent of the seal inference', () => {
    expect(assessSportsCardCertificationSeal(target(), { certificationCompany: 'PSA' }).companyConflict).toBe(true);
    expect(assessSportsCardCertificationSeal(target(), { certificationCompany: 'BBCE', itemDetails: { authenticationCompany: 'PSA' } }).companyConflict).toBe(true);
  });
  it.each([['comics', 'unopened_product'], ['sports_cards', 'single_card'], ['sports_cards', 'set']])('does not apply to %s / %s', (category, type) => {
    expect(assessSportsCardCertificationSeal(target({}, 'BBCE', category, type), { certificationCompany: 'BBCE' }).derived).toBe(false);
  });
  it.each(['unopened_product', 'sealed_box', 'box_set'])('covers unopened scope %s without optional Box format', (type) => {
    expect(assessSportsCardCertificationSeal(target({}, 'BBCE', 'sports_cards', type), { certificationCompany: 'BBCE' }).derived).toBe(true);
  });
  it('does not equate naming convention with certification or an actual seal', () => {
    expect(assessSportsCardCertificationSeal(target({}, ''), { title: '1987 Wax Box' }).derived).toBe(false);
  });
});

// Canonical originals are candidate-independent; only the comparison boundary uses the pair policy.
import { canonicalizeIdentityApprovalTarget, identityApprovalCandidateFieldsCompatible, identityApprovalTargetsEquivalent } from './testAiIdentityApprovalTarget';
describe('certification seal canonical boundary', () => {
  const original = { category: 'sports_cards', itemType: 'unopened_product', title: '1987 Hockey Box',
    itemDetails: { year: '1987', productFormat: 'Box', authenticationCompany: 'BBCE', isGraded: 'No', factorySealed: 'No' } };
  it('binds authentication company and original No without globally changing it to Yes', () => {
    const canonical = canonicalizeIdentityApprovalTarget(original);
    expect(canonical.conflicts).toEqual([]);
    expect(canonical.fields).toMatchObject({ sealed: 'no', certificationCompany: 'BBCE' });
    expect(canonicalizeIdentityApprovalTarget(original)).toEqual(canonical);
    expect(identityApprovalTargetsEquivalent(original, { ...original, itemDetails: { ...original.itemDetails, factorySealed: 'Yes' } })).toBe(false);
    expect(identityApprovalTargetsEquivalent(original, { ...original, itemDetails: { ...original.itemDetails, authenticationCompany: 'PSA' } })).toBe(false);
  });
  it('uses the pair only for sealed-state compatibility, not company or contents conflicts', () => {
    const left = { category: 'sports_cards', itemType: 'unopened product', certificationCompany: 'BBCE', sealed: 'no' };
    expect(identityApprovalCandidateFieldsCompatible(left, { certificationCompany: 'BBCE', sealed: 'yes' })).toBe(true);
    expect(identityApprovalCandidateFieldsCompatible(left, { certificationCompany: 'PSA', sealed: 'yes' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible(left, { sealed: 'yes' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible(left, { certificationCompany: 'BBCE', sealed: 'yes', hardCondition: 'opened' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible({ ...left, sealed: 'yes' }, { certificationCompany: 'BBCE', sealed: 'no', completeInBox: 'no' })).toBe(false);
  });
});

import { canonicalizeIdentityApprovalCandidateFields } from './testAiIdentityApprovalTarget';
describe('independently audited seal evidence boundaries', () => {
  it.each([true, 'Yes', '1', 1234])('rejects non-company state %s as certification', value => {
    expect(assessSportsCardCertificationSeal(target(), { authenticationCompany: value }).derived).toBe(false);
  });
  it.each(['re-sealed', 'broken factory seal', 'broken-factory-seal'])('retains actual negative title %s', title => {
    expect(assessSportsCardCertificationSeal(target(), { title, authenticationCompany: 'BBCE' }).negativeConflict).toBeTruthy();
  });
  it.each([{ productForm: 'opened' }, { packageType: 'empty box' }, { contentsState: 'loose pack' }])('retains hard-form facts %s', fields => {
    expect(assessSportsCardCertificationSeal(target(), { authenticationCompany: 'BBCE', ...fields }).negativeConflict).toBeTruthy();
  });
  it('does not treat an explicitly negated opened statement as actual opening', () => {
    expect(assessSportsCardCertificationSeal(target(), { title: 'BBCE AUTHENTIC not re-sealed', authenticationCompany: 'BBCE' }).derived).toBe(true);
  });
  it('allows the scoped candidate authentication alias and retains original No', () => {
    const canonical = canonicalizeIdentityApprovalCandidateFields('sports_cards', { itemType: 'unopened_product', authenticationCompany: 'BBCE', productFormat: 'Box', factorySealed: 'No', isGraded: 'No' });
    expect(canonical.conflicts).toEqual([]);
    expect(canonical.fields).toMatchObject({ certificationCompany: 'BBCE', sealed: 'no' });
  });
  it('never waives incomplete contents or actual opened form in No/No compatibility', () => {
    const left = { category: 'sports_cards', itemType: 'unopened product', certificationCompany: 'BBCE', sealed: 'no' };
    expect(identityApprovalCandidateFieldsCompatible({ ...left, completeInBox: 'no' }, { certificationCompany: 'BBCE', sealed: 'no' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible(left, { certificationCompany: 'BBCE', sealed: 'no', completeInBox: 'no' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible(left, { certificationCompany: 'BBCE', sealed: 'no', productForm: 'opened' })).toBe(false);
  });
});
