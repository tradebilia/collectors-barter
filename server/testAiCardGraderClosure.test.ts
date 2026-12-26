import { describe, expect, it } from 'vitest';
import { GRADING_COMPANIES_BY_CATEGORY } from '../client/src/lib/formFieldDefinitions';
import { cardsightGradeIdForTarget } from './cardsightAi';
import { cardsightGradingCompanyIdentity, cardsightGradingCompaniesMatch } from './cardsightGradingCompany';
import { canonicalPokemonGradingCompany, comparePokemonMetadataField, pokemonSemanticMetadataConflicts } from '../shared/testAiPokemonSemanticIdentity';
import { canonicalizeIdentityApprovalTarget, canonicalizeIdentityApprovalCandidateFields, identityApprovalTargetsEquivalent, identityApprovalCandidateFieldsCompatible } from '../shared/testAiIdentityApprovalTarget';

const CATEGORIES = ['pokemon', 'sports_cards'] as const;
const LABELS = ['PSA', 'BGS', 'SGC', 'CGC Cards', 'TAG Grading', 'HGA', 'Arena Club', 'Degree',
  'ACE', 'ISA', 'GMA', 'Rare Edition', 'FCG', 'MNT', 'KSA', 'PGA', 'RCG', 'OnlyGraded',
  'Diamond Service Grading', 'CGA Card Grading', 'TRCG', 'Pokegrade', 'Tree Frog', 'AP', 'PRO', 'GEM', 'GAI', 'PCI', 'WCG'];
const ALIASES = [['CGC Cards', 'CGC'], ['TAG Grading', 'TAG'],
  ['Professional Sports Authenticator', 'PSA'], ['Professional Sports Authenticator (PSA)', 'PSA'],
  ['Professional Sports Authenticator( PSA )', 'PSA']] as const;
const LISTS = ['CGC, TAG', 'PSA, BGS', 'CGC Cards, TAG Grading', 'CGC & TAG', 'PSA and BGS', 'CGC + TAG', 'CGC/TAG', 'CGC;TAG'];
const INVALID = ['[CGC]', '{CGC}', '(CGC)', 'CGC?', 'CGC (broken', '"CGC"', '<CGC>', 'CGC\n',
  'not CGC', 'possibly CGC Cards', 'graded by CGC', ...LISTS];
const CUSTOM = ['Synthetic Custom Grading', 'Synthetic Grading, Ltd.', 'Smith & Sons Grading', 'Synthetic PSA Grading'];
function target(category: string, company: unknown, details: Record<string, unknown> = {}) {
  return { category, certificationCompany: company as string, grade: '10', itemDetails: {
    ...(category === 'pokemon' ? { cardName: 'Synthetic Subject' } : { player: 'Synthetic Player' }), ...details,
  } };
}
function uuid(company: unknown, providerCompany: unknown = company) {
  return cardsightGradeIdForTarget({ graded: [{ company_name: providerCompany, grades: [{ grade_value: '10', grade_id: 'synthetic-closure-uuid' }] }] },
    { certificationCompany: company as string, grade: '10' });
}

describe('complete physical-card company closure (offline, no live provider claims)', () => {
  it.each(LISTS)('does not choose a native UUID for identical multi-company field %s', company => {
    expect(uuid(company)).toBeNull();
    expect(cardsightGradingCompanyIdentity(company)).toBeNull();
    expect(cardsightGradingCompaniesMatch(company, company)).toBe(false);
  });
  it.each(CUSTOM)('keeps complete custom identity and native UUID for %s', company => {
    expect(cardsightGradingCompanyIdentity(company)).toBe(company.toUpperCase());
    expect(uuid(company.toLowerCase(), company)).toBe('synthetic-closure-uuid');
    expect(canonicalPokemonGradingCompany(company)).toBe(company.toLowerCase());
    expect(comparePokemonMetadataField('gradingCompany', company, company.toLowerCase())).toBe('match');
    for (const category of CATEGORIES) {
      const bound = canonicalizeIdentityApprovalTarget(target(category, company));
      expect(bound.conflicts).toEqual([]);
      expect(bound.fields.certificationCompany).toBe(company.toUpperCase());
      expect(identityApprovalTargetsEquivalent(target(category, company), target(category, company.toLowerCase()))).toBe(true);
    }
  });
  it.each([['Synthetic Grading, Ltd.', 'Synthetic Grading Ltd'], ['Smith & Sons Grading', 'Smith and Sons Grading'],
    ['Synthetic Grading-Ltd', 'Synthetic Grading Ltd']])('never compacts custom punctuation %s versus %s into company equality', (a, b) => {
    expect(cardsightGradingCompaniesMatch(a, b)).toBe(false);
    expect(uuid(a, b)).toBeNull();
    expect(canonicalPokemonGradingCompany(a)).not.toBe(canonicalPokemonGradingCompany(b));
    expect(comparePokemonMetadataField('gradingCompany', a, b)).toBe('conflict');
    expect(pokemonSemanticMetadataConflicts({ gradingCompany: a }, { gradingCompany: b })).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'gradingCompany' })]));
    for (const category of CATEGORIES) {
      expect(identityApprovalTargetsEquivalent(target(category, a), target(category, b))).toBe(false);
      expect(canonicalizeIdentityApprovalTarget(target(category, a, { gradingCompany: b })).conflicts).toContain('conflicting certificationCompany');
      expect(identityApprovalCandidateFieldsCompatible(canonicalizeIdentityApprovalTarget(target(category, a)).fields,
        canonicalizeIdentityApprovalCandidateFields(category, { gradingCompany: b }).fields)).toBe(false);
    }
  });
  it.each(INVALID)('rejects malformed or uncertain whole company %s without known-brand equality', company => {
    expect(cardsightGradingCompanyIdentity(company)).toBeNull();
    expect(uuid(company)).toBeNull();
    expect(canonicalPokemonGradingCompany(company)).not.toBe('cgc');
    expect(comparePokemonMetadataField('gradingCompany', company, 'CGC')).not.toBe('match');
    expect(comparePokemonMetadataField('gradingCompany', 'CGC', company)).not.toBe('match');
    for (const category of CATEGORIES) {
      const bad = canonicalizeIdentityApprovalTarget(target(category, company));
      expect(bad.conflicts).toContain('malformed certificationCompany');
      expect(bad.fields.certificationCompany).toBeUndefined();
      expect(identityApprovalTargetsEquivalent(target(category, company), target(category, 'CGC'))).toBe(false);
      expect(identityApprovalTargetsEquivalent(target(category, company), target(category, company))).toBe(false);
      expect(canonicalizeIdentityApprovalTarget(target(category, 'CGC', { grader: company })).conflicts).toContain('malformed certificationCompany');
      expect(canonicalizeIdentityApprovalCandidateFields(category, { gradingCompany: company }).conflicts).toContain('malformed certificationCompany');
    }
  });
  it.each([null, undefined, '', 'Other', 'Unknown', 'N/A', 'Not Applicable', 'None', 'Not Specified', 'Unavailable', '?'])('does not establish placeholder company %j', company => {
    expect(cardsightGradingCompanyIdentity(company)).toBeNull();
    expect(uuid(company)).toBeNull();
    expect(canonicalPokemonGradingCompany(company)).not.toBe('cgc');
    expect(comparePokemonMetadataField('gradingCompany', company, 'CGC')).not.toBe('match');
    for (const category of CATEGORIES) expect(canonicalizeIdentityApprovalTarget(target(category, company)).fields.certificationCompany).toBeUndefined();
  });
  it.each([['CGC'], { name: 'CGC' }, 10, true, 'A'.repeat(4097)])('rejects bounded or nonscalar company (case %#)', company => {
    expect(cardsightGradingCompanyIdentity(company)).toBeNull();
    expect(uuid(company)).toBeNull();
    for (const category of CATEGORIES) {
      expect(canonicalizeIdentityApprovalTarget(target(category, company)).conflicts).toContain('malformed certificationCompany');
      expect(canonicalizeIdentityApprovalTarget(target(category, 'CGC', { grader: company })).conflicts).toContain('malformed certificationCompany');
    }
  });
  it('has exactly the current 29 physical-card dropdown labels and no arbitrary alias expansion', () => {
    expect(LABELS).toHaveLength(29);
    for (const category of CATEGORIES) expect(GRADING_COMPANIES_BY_CATEGORY[category]).toEqual(LABELS);
    expect(new Set(LABELS.map(cardsightGradingCompanyIdentity)).size).toBe(29);
  });
  it.each(LABELS)('keeps source, Pokémon comparison, approval and canonical replay aligned for dropdown %s', company => {
    const native = cardsightGradingCompanyIdentity(company)!;
    expect(native).not.toBeNull();
    expect(canonicalPokemonGradingCompany(company)).toBe(native.toLowerCase());
    expect(uuid(company.toLowerCase(), company)).toBe('synthetic-closure-uuid');
    expect(comparePokemonMetadataField('gradingCompany', company, native)).toBe('match');
    for (const category of CATEGORIES) {
      const bound = canonicalizeIdentityApprovalTarget(target(category, company, { grader: native }));
      expect(bound.conflicts).toEqual([]);
      expect(bound.fields.certificationCompany).toBe(native);
      expect(canonicalizeIdentityApprovalTarget({ category, itemDetails: bound.fields }).serialized).toBe(bound.serialized);
      expect(identityApprovalCandidateFieldsCompatible(bound.fields,
        canonicalizeIdentityApprovalCandidateFields(category, { gradingCompany: native }).fields)).toBe(true);
    }
  });
  it.each(ALIASES)('recognizes only complete verified alias %s / %s in both directions', (a, b) => {
    expect(cardsightGradingCompaniesMatch(a, b)).toBe(true);
    expect(cardsightGradingCompaniesMatch(b, a)).toBe(true);
    expect(comparePokemonMetadataField('gradingCompany', a, b)).toBe('match');
    for (const category of CATEGORIES) expect(identityApprovalTargetsEquivalent(target(category, a), target(category, b))).toBe(true);
  });
  it.each([['BGS', 'BVG'], ['BGS', 'BCCG'], ['BVG', 'BCCG'], ['PSA', 'PSA/DNA'], ['PSA', 'PSA DNA'],
    ['CGC', 'CSG'], ['CGC', 'CGC Comics'], ['CGC', 'CGC Video Games'], ['TAG', 'TAG TEAM'],
    ['CGC', 'Synthetic CGC Cards Grading'], ['TAG', 'Synthetic TAG Grading Company'], ['PSA', 'Synthetic PSA Grading'],
    ['CGC', 'CGC Card'], ['PSA', 'WATA']])('keeps complete different brands/services %s / %s distinct', (a, b) => {
    expect(cardsightGradingCompaniesMatch(a, b)).toBe(false);
    expect(uuid(a, b)).toBeNull();
    expect(comparePokemonMetadataField('gradingCompany', a, b)).not.toBe('match');
    for (const category of CATEGORIES) expect(identityApprovalTargetsEquivalent(target(category, a), target(category, b))).toBe(false);
  });
  it.each(CATEGORIES)('%s preserves existing Other/custom resolution and flags invalid custom companions', category => {
    for (const company of ['CGC Cards', 'Synthetic Grading, Ltd.', 'Smith & Sons Grading']) {
      const expected = target(category, company);
      expect(identityApprovalTargetsEquivalent(expected, target(category, 'Other', { gradingCompany: 'Other', customGradingCompany: company }))).toBe(true);
    }
    expect(canonicalizeIdentityApprovalTarget(target(category, 'Other')).fields.certificationCompany).toBeUndefined();
    expect(canonicalizeIdentityApprovalTarget(target(category, 'Other', { customGradingCompany: '[CGC]' })).conflicts).toContain('malformed certificationCompany');
  });
  it.each(CATEGORIES)('%s binds both existing Other/custom company companion names', category => {
    for (const key of ['customGradingCompany', 'customCertificationCompany']) {
      for (const company of ['CGC Cards', 'TAG Grading', 'Synthetic Grading, Ltd.']) {
        const original = target(category, 'Other', { [key]: company });
        expect(canonicalizeIdentityApprovalTarget(original).fields.certificationCompany).toBe(cardsightGradingCompanyIdentity(company));
        expect(identityApprovalTargetsEquivalent(original, target(category, company))).toBe(true);
      }
    }
  });
  it.each(CATEGORIES)('%s rejects replay after either custom company companion changes', category => {
    for (const key of ['customGradingCompany', 'customCertificationCompany']) {
      expect(identityApprovalTargetsEquivalent(target(category, 'Other', { [key]: 'CGC Cards' }),
        target(category, 'Other', { [key]: 'PSA' }))).toBe(false);
    }
  });
  it.each(CATEGORIES)('%s retains malformed custom companion declarations as binding conflicts', category => {
    for (const key of ['customGradingCompany', 'customCertificationCompany']) {
      for (const company of ['[CGC]', 'CGC, TAG', ['CGC']]) {
        const original = target(category, 'Other', { [key]: company });
        expect(canonicalizeIdentityApprovalTarget(original).conflicts).toContain('malformed certificationCompany');
        expect(identityApprovalTargetsEquivalent(original, original)).toBe(false);
      }
    }
  });
  it.each(CATEGORIES)('%s retains opposing custom companions rather than choosing the first', category => {
    expect(canonicalizeIdentityApprovalTarget(target(category, 'Other', {
      customGradingCompany: 'CGC Cards', customCertificationCompany: 'PSA',
    })).conflicts).toContain('conflicting certificationCompany');
    expect(canonicalizeIdentityApprovalTarget(target(category, 'CGC Cards', {
      customCertificationCompany: 'PSA',
    })).conflicts).toContain('conflicting certificationCompany');
  });
  it('never turns explicit Regular plus owner-confirmed EX Series into an ex-compatible target', () => {
    const original = target('pokemon', 'CGC Cards', { cardType: 'Regular', editionEra: 'EX Series' });
    expect(canonicalizeIdentityApprovalTarget(original).conflicts).toContain('conflicting cardType');
    expect(identityApprovalTargetsEquivalent(original,
      target('pokemon', 'CGC', { cardType: 'ex', editionEra: 'EX Series' }))).toBe(false);
  });
  it.each(CATEGORIES)('%s leaves numeric grades and Gem Mint/Pristine designations independently restrictive', category => {
    const base = target(category, 'CGC Cards', { gradeDesignation: 'Gem Mint' });
    expect(identityApprovalTargetsEquivalent(base, { ...base, grade: '9.5' })).toBe(false);
    expect(identityApprovalTargetsEquivalent(base, target(category, 'CGC', { gradeDesignation: 'Pristine' }))).toBe(false);
  });
});
