import { collectOriginalMetadataObservations, extractCandidateStructuredMetadata, meaningfulMetadataText, metadataBooleanState, readMetadataValue } from './testAiMetadataValues';
import { titleCertificationCompany } from './testAiExplicitGradingState';
import { readSourceGradeClaimsFromTitle } from './testAiGradeComparison';
import { sportsCardBoxGradingFormat } from './testAiSportsCardBoxPolicy';

export type CertificationSealWitness = { company: string; field: string; value: string; source: 'structured' | 'title'; path?: string };
type SealState = 'yes' | 'no' | null;
const COMPANY_FIELDS = ['authenticationCompany', 'certificationCompany', 'gradingCompany', 'grader'];
const SEAL_FIELDS = ['factorySealed', 'sealedStatus', 'sealed', 'sealStatus', 'packageStatus'];
const NEGATIVE_FIELDS = [...SEAL_FIELDS, 'condition', 'packaging', 'packagingType', 'packageType', 'productForm', 'saleForm', 'form', 'completeness', 'contentsState', 'contentsStatus'];
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
// Exact known manufacturers are not authenticators. An arbitrary company is
// never discarded merely because it also appears in Brand/Manufacturer.
const MANUFACTURER_COMPANIES = /^(?:topps|thetoppscompany|fleer|fleercorporation|panini|paniniamerica|upperdeck|upperdeckcompany|donruss|bowman|bowmangumcompany|opeechee|opc|proset|skybox|presspass|actionpacked|inthegame|itg)$/;
const NEGATIVE_PRODUCT = /\b(?:opened|open[\s-]+box|un[\s-]?sealed|re[\s-]?sealed|broken[\s-]+(?:factory[\s-]+)?seal|(?:factory[\s-]+)?seal[\s-]+broken|box[\s-]+break|pack[\s-]+break|loose[\s-]+pack|empty[\s-]+box|searched[\s-]+pack)\b/gi;
const NEGATED = /\b(?:not|no|never|without)(?:[\s-]+(?:a|an|is|yet|been|by|for))*[\s-]*$/i;

function company(value: unknown): string {
  const text = meaningfulMetadataText(value);
  if (!text || /^(?:yes|true|no|false|\d+(?:\.\d+)?|raw|ungraded|uncertified|unauthenticated)$/i.test(text)
    || /\b(?:not|no|without|unknown|maybe|possible|style|like)\b|\?/i.test(text)) return '';
  const normalized = key(text);
  if (/^(?:bbce|baseballcardexchange)$/.test(normalized)) return 'bbce';
  if (/^(?:psa|professionalsportsauthenticator)$/.test(normalized)) return 'psa';
  if (/^(?:bgs|beckett|beckettgradingservices)$/.test(normalized)) return 'bgs';
  return normalized;
}
function state(value: unknown): SealState {
  return metadataBooleanState(value) ?? (/^(?:sealed|factory[ _-]sealed|unopened)$/i.test(meaningfulMetadataText(value)) ? 'yes'
    : /^(?:opened|unsealed|resealed)$/i.test(meaningfulMetadataText(value)) ? 'no' : null);
}
function negative(value: string): string | null {
  for (const match of value.matchAll(NEGATIVE_PRODUCT)) {
    if (!NEGATED.test(value.slice(0, match.index))) return match[0];
  }
  return null;
}
function targetRecord(metadata: string): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const name of ['title', 'category', 'itemType', 'certificationCompany', 'authenticationCompany', 'gradingCompany', 'grader', 'condition', ...SEAL_FIELDS]) {
    const value = metadata.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`, 'i'))?.[1]?.trim();
    if (value) record[name] = value;
  }
  const details = metadata.match(/(?:^|;)\s*fullItemDetails=([\s\S]*)$/i)?.[1];
  if (details && details.length <= 200000) {
    try { record.fullItemDetails = JSON.parse(details); } catch { /* malformed details cannot certify a pair */ }
  }
  return record;
}
function evidence(input: unknown, title: string, side: 'target' | 'candidate', ignoreManufacturers = false, unopenedContext = false) {
  const ledger = collectOriginalMetadataObservations(input, side);
  const record = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const localized = ignoreManufacturers && Array.isArray(record.localizedAspects)
    ? collectOriginalMetadataObservations({ aspects: record.localizedAspects }, side) : null;
  const observations = [...ledger.observations, ...(localized?.observations ?? []).map(o => ({
    ...o, physicalPath: o.physicalPath.replace(/^aspects/, 'localizedAspects'),
  }))];
  const structured = extractCandidateStructuredMetadata(input);
  const originalWitnesses: CertificationSealWitness[] = observations
    .filter(o => COMPANY_FIELDS.some(field => key(field) === o.normalizedLookupLabel || key(`custom${field}`) === o.normalizedLookupLabel))
    .flatMap(o => {
      const normalized = company(o.rawScalar);
      return normalized ? [{ company: normalized, field: o.originalField, value: meaningfulMetadataText(o.rawScalar), source: 'structured' as const, path: o.physicalPath }] : [];
    });
  // Other/custom recovery uses the same bounded projection as metadata producers.
  const projected = readMetadataValue(structured, COMPANY_FIELDS);
  if (company(projected) && !originalWitnesses.some(w => w.company === company(projected))) {
    originalWitnesses.push({ company: company(projected), field: 'certificationCompany', value: projected, source: 'structured' });
  }
  const ignoredManufacturers = ignoreManufacturers ? originalWitnesses.filter(w => MANUFACTURER_COMPANIES.test(w.company)) : [];
  const witnesses = originalWitnesses.filter(w => !ignoreManufacturers || !MANUFACTURER_COMPANIES.test(w.company));
  const titleCompany = titleCertificationCompany(title, unopenedContext ? {
    category: 'sports_cards',
    itemType: readMetadataValue(structured, ['itemType']) || readMetadataValue(record, ['itemType']) || 'unopened_product',
    productFormat: sportsCardBoxGradingFormat(readMetadataValue(structured, ['productFormat', 'format'])
      || readMetadataValue(record, ['productFormat', 'format']), title),
  } : {}) || readSourceGradeClaimsFromTitle(title, { category: 'sports_cards' })[0]?.grader;
  if (titleCompany) witnesses.push({ company: company(titleCompany), field: 'title', value: title, source: 'title' });
  if (ignoreManufacturers) {
    // The contextual physical-card parser also recognizes compact graders (PSA10).
    // Feed every actual grader through the existing negation/uncertainty controls.
    const physicalGraders = readSourceGradeClaimsFromTitle(title, { category: 'sports_cards' })
      .flatMap(claim => claim.grader && /^[A-Z]+$/i.test(claim.grader) ? [claim.grader.toUpperCase()] : []);
    // Preserve the existing candidateGrader title-company boundary, including
    // PSA authenticated without a numeric grade. BBCE uses the same scoped
    // token parser; title BBCE must not conceal another actual grader.
    const titleGraders = ['PSA', 'AFA', 'CGC', 'CBCS', 'BGS', 'SGC', 'PCGS', 'NGC', 'WATA', 'VGA', 'HGA', 'CSG', 'ISA', 'GMA', 'PSE', 'ASG', 'AMG', ...physicalGraders];
    for (const match of title.matchAll(new RegExp(`\\b(${[...new Set(titleGraders)].join('|')})(?=\\b|\\d)`, 'gi'))) {
      if (/^\d/.test(title.slice((match.index ?? 0) + match[0].length)) && !physicalGraders.includes(match[1].toUpperCase())) continue;
      const preceding = title.slice(Math.max(0, (match.index ?? 0) - 48), match.index ?? 0);
      if (/\b(?:not|no|without|non)\b[^.!?;]{0,48}$/i.test(preceding)
        || /\b(?:maybe|possibly|possible|potentially|suspected)(?:[\s-]+(?:a|an|is|by|from))*[\s-]*$/i.test(preceding)
        || /^\s*(?:style|like|possible|maybe|\?)/i.test(title.slice((match.index ?? 0) + match[0].length))) continue;
      const normalized = company(match[1]);
      if (!witnesses.some(w => w.source === 'title' && w.company === normalized)) {
        witnesses.push({ company: normalized, field: 'title', value: title, source: 'title' });
      }
    }
  }
  const titleNegative = negative(title);
  const structuredNegative = observations.find(o => NEGATIVE_FIELDS.some(field => key(field) === o.normalizedLookupLabel)
    && negative(meaningfulMetadataText(o.rawScalar)));
  // Explicit hard-form roots are supported even when the general projection has
  // no catalog entry; never traverse arbitrary nested objects or browser flags.
  const directNegative = NEGATIVE_FIELDS.map(field => ({ field, value: readMetadataValue(input, [field]) })).find(o => negative(o.value));
  const negativeEvidence = titleNegative ? `${side} title: ${titleNegative}` : structuredNegative
    ? `${side} ${structuredNegative.physicalPath}: ${meaningfulMetadataText(structuredNegative.rawScalar)}` : directNegative ? `${side} ${directNegative.field}: ${directNegative.value}` : null;
  const originalState = state(readMetadataValue(structured, SEAL_FIELDS))
    ?? (titleNegative ? 'no' : /\b(?:factory\s+sealed|original\s+shrink|wax\s+sealed)\b/i.test(title) ? 'yes' : null);
  return { witnesses, ignoredManufacturers, originalState, negativeEvidence, truncated: ledger.truncated || localized?.truncated };
}

/** Comparison interpretation only: original target/provider records and signing inputs never change. */
export function assessSportsCardCertificationSeal(targetMetadata: string, candidate: unknown) {
  const target = targetRecord(targetMetadata);
  const category = String(target.category ?? '').toLowerCase().replace(/[ -]+/g, '_');
  const type = String(target.itemType ?? '').toLowerCase().replace(/[ -]+/g, '_');
  const scoped = category === 'sports_cards' && /unopened|box_set|sealed_box|bundle|product/.test(type);
  const candidateRecord = candidate && typeof candidate === 'object' ? candidate as Record<string, unknown> : {};
  const targetEvidence = evidence(target, String(target.title ?? ''), 'target', false, scoped);
  const candidateEvidence = evidence(candidate, String(candidateRecord.title ?? candidateRecord.itemTitle ?? candidateRecord.listingTitle ?? ''), 'candidate', scoped, scoped);
  const targetCompany = targetEvidence.witnesses[0];
  const candidateCompany = candidateEvidence.witnesses[0];
  const pairedCertified = scoped && Boolean(targetCompany && candidateCompany) && !targetEvidence.truncated && !candidateEvidence.truncated;
  const companies = [...targetEvidence.witnesses, ...candidateEvidence.witnesses].map(w => w.company);
  const companyConflict = scoped && Boolean(targetCompany && candidateCompany) && new Set(companies).size > 1;
  const negativeConflict = scoped ? targetEvidence.negativeEvidence || candidateEvidence.negativeEvidence : null;
  const derived = pairedCertified && !negativeConflict;
  return { scoped, pairedCertified, derived, companyConflict, negativeConflict, targetCompany, candidateCompany,
    ignoredCandidateManufacturers: candidateEvidence.ignoredManufacturers,
    originalTargetState: targetEvidence.originalState, originalCandidateState: candidateEvidence.originalState,
    targetState: derived ? 'yes' as const : targetEvidence.originalState,
    candidateState: derived ? 'yes' as const : candidateEvidence.originalState };
}

export function sportsCardCertificationSealInstruction(targetMetadata: string, candidate: unknown): string {
  const assessment = assessSportsCardCertificationSeal(targetMetadata, candidate);
  if (!assessment.scoped) return '';
  const witnesses = JSON.stringify({ target: assessment.targetCompany ?? null, candidate: assessment.candidateCompany ?? null });
  const ignored = assessment.ignoredCandidateManufacturers.length
    ? ` Original candidate company fields containing known manufacturers were rejected as authentication evidence: ${JSON.stringify(assessment.ignoredCandidateManufacturers)}. Do not treat those manufacturer values as grading/authentication companies.` : '';
  return `PAIRED CERTIFICATION FACTORY-SEAL POLICY: explicit company witnesses for this actual pair: ${witnesses}. ${assessment.derived
    ? 'Both target and candidate are certified: treat BOTH Factory Sealed values as Yes for comparison, overriding original No or missing values.'
    : 'There is no qualifying certified-pair seal inference; do not infer sealing from one side alone or packaging names.'} Original seal values: target=${assessment.originalTargetState ?? 'Unknown'}, candidate=${assessment.originalCandidateState ?? 'Unknown'}. This is a comparison policy, not a provider fact or visible-pixel evidence. Certification does not prove same identity, contents, quantity, FASC or numeric grade and never waives company mismatches. Actual opened/resealed/unsealed/broken-seal or empty/loose-product evidence remains an independent conflict. ${assessment.negativeConflict ?? ''} ${assessment.companyConflict ? 'Independent certification-company conflict remains blocking.' : ''}${ignored} Absence of numerical grading requirements does not waive explicit authentication/certification-company conflicts. Return the actual final structured decision; this policy never supplies a Match.`;
}
