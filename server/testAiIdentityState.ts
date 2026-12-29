import { assessSportsCardOfferedProduct } from '../shared/testAiSportsCardOfferedProduct';
import { assessSportsCardAutograph } from '../shared/testAiSportsCardSubjectEvidence';
import { canonicalSportsCardGradingCompany } from '../shared/testAiSportsCardMetadata';
import { canonicalPokemonGradingCompany, readPokemonSemanticObservations } from '../shared/testAiPokemonSemanticIdentity';
import { assessPokemonOfferedProduct } from '../shared/testAiPokemonOfferedProduct';
import { assessSportsCardGrade, compareComparableGrades } from '../shared/testAiGradeComparison';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { readMetadataValue } from '../shared/testAiMetadataValues';
import { normalizeNumericGrade } from '../shared/publicGradeValues';
import { videoGameGradersEquivalent } from '../shared/videoGameGraderEquivalence';
import { withoutMarketplaceLotIdentifiers } from '../shared/testAiLotIdentifier';
import { itemDescriptionEvidenceView } from '../shared/testAiItemDescription';
import { isCertificationOnlyUnopenedProduct, isUnopenedProductNumericGradingField } from '../shared/testAiUnopenedProductCertification';
import { collectIdentityApprovalUnopenedCompanies } from '../shared/testAiIdentityApprovalTarget';
import { readTestAiCardGradingCompany } from '../shared/testAiCardGradingCompany';

export type IdentityState = 'raw' | 'graded' | 'unknown';

export type IdentityStateSnapshot = {
  state: IdentityState;
  grade: string | null;
  grader: string | null;
  parallel: string | null;
  autograph: 'auto' | 'non_auto' | 'unknown';
  signatureNames: string[];
  lot: boolean;
  negativeSignals: string[];
  offeredForm?: string;
  transactionQuantity?: number | null;
  /** Original company observations, independent of numerical grading state. */
  certificationCompanies?: string[];
  certificationEvidenceUnresolved?: boolean;
  /** Retained observations whose only source is a numerical grading field. */
  numericGradingOnlyNegativeSignals?: string[];
};

const GRADERS = ['psa', 'cgc', 'cbcs', 'bgs', 'sgc', 'pgs', 'csg', 'hga', 'pcgs', 'ngc', 'wata', 'vga', 'afa', 'amg'];
const NEGATIVE_PATTERNS: Array<[RegExp, string]> = [
  [/\bcustom\s*(?:card|reprint|replica)\b|\breprint\b|\bproxy\b/i, 'custom/reprint/proxy'],
  [/\bcase\s*break\s*spot\b|\bbreak\s*spot\b/i, 'case-break spot'],
  [/\b(?:lot|bundle|collection)\s+of\s+\d+\b|\b\d+\s*(?:cards|comics|pins|games|records)\b/i, 'lot/bundle'],
  [/\b(?:damaged|creased|trimmed|altered|restored)\b/i, 'condition alteration'],
];

function normalized(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9.+#/-]+/g, ' ').trim();
}

/** Comparison view only; original grade/state observations remain intact. */
function withoutNumericGradingFields(value: unknown, depth = 0): unknown {
  if (!value || typeof value !== 'object' || depth > 6) return value;
  if (Array.isArray(value)) return value.map(entry => withoutNumericGradingFields(entry, depth + 1));
  const record = value as Record<string, unknown>;
  const label = record.name ?? record.label ?? record.key;
  if (isUnopenedProductNumericGradingField(label)) return {};
  return Object.fromEntries(Object.entries(record).filter(([key]) => !isUnopenedProductNumericGradingField(key))
    .map(([key, entry]) => [key, withoutNumericGradingFields(entry, depth + 1)]));
}

function findGrader(text: string): string | null {
  return GRADERS.find((grader) => new RegExp(`\\b${grader}\\b`, 'i').test(text)) ?? null;
}

function findGrade(text: string, grader: string | null): string | null {
  if (grader) {
    const match = text.match(new RegExp(`\\b${grader}\\s*(?:graded?\\s*)?([a-z]{0,8}\\s*\\d{1,3}(?:\\.\\d+)?)`, 'i'));
    if (match?.[1]) return match[1].replace(/\s+/g, '').toUpperCase();
  }
  const generic = text.match(/\b(?:grade|graded)\s*[:#-]?\s*([a-z]{0,8}\s*\d{1,3}(?:\.\d+)?)\b/i);
  return generic?.[1]?.replace(/\s+/g, '').toUpperCase() ?? null;
}

function findParallel(text: string): string | null {
  const match = text.match(/\b(?:silver|gold|blue|red|green|refractor|prizm|parallel|variant|alternate|color match|wave|shimmer|holo(?:graphic)?)\b(?:\s+(?:parallel|variant|refractor))?/i);
  return match?.[0]?.trim().toLowerCase() ?? null;
}

function affirmativeIdentityValue(value: unknown): boolean {
  return value === true || value === 1 || /^(?:yes|true|1)$/i.test(String(value ?? '').trim());
}

function normalizeSignatureName(value: unknown): string {
  return normalized(value).replace(/\b(?:signed|signature|autograph|autographed|by)\b/g, ' ').replace(/\bmc\s+(?=[a-z])/g, 'mc').replace(/\s+/g, ' ').trim();
}

function collectSignatureNames(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap((entry) => {
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      return collectSignatureNames(record.name ?? record.signer ?? record.signedBy ?? record.artist ?? record.value);
    }
    return String(entry ?? '').split(/\s*(?:,|;|&|\band\b)\s*/i).map(normalizeSignatureName).filter((name) => name.length >= 2);
  });
}

function collectStructuredSignatureNames(value: unknown, depth = 0): string[] {
  if (depth > 3 || !value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap((entry) => collectStructuredSignatureNames(entry, depth + 1));
  const record = value as Record<string, unknown>;
  return Object.entries(record).flatMap(([key, entry]) => {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (['signatures', 'signedby', 'signers', 'signaturenames', 'signer', 'signedbyname', 'autographby', 'autographnames', 'artistsignature'].includes(normalizedKey)) {
      return collectSignatureNames(entry);
    }
    if (['itemspecifics', 'itemdetails', 'fullitemdetails', 'details', 'specifics', 'aspects', 'localizedaspects', 'structuredmetadata'].includes(normalizedKey)) {
      return collectStructuredSignatureNames(entry, depth + 1);
    }
    return [];
  });
}

function trimSignatureDescription(value: string): string {
  const trimmed = value
    .split(/\s+(?=(?:first|origin|appearance|white pages|off[- ]white|newsstand|direct edition|tos|homage|marvel|dc comics)\b)/i)[0]
    .replace(/[–—-]\s*$/, '')
    .trim();
  // Marketplace titles frequently append issue/cover/publisher descriptors
  // without punctuation, e.g. "Signed Bob Layton TOS #39 Homage Marvel".
  // Stop at known descriptor boundaries while leaving signer tokenization to
  // collectSignatureNames so names such as "Todd Mc Farlane" remain intact.
  return trimmed;
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= right.length; column += 1) {
      const above = previous[column];
      previous[column] = left[row - 1] === right[column - 1]
        ? diagonal
        : Math.min(diagonal + 1, previous[column] + 1, previous[column - 1] + 1);
      diagonal = above;
    }
  }
  return previous[right.length];
}

function signatureNamesEquivalent(left: string, right: string): boolean {
  if (left === right) return true;
  const leftTokens = left.split(' ').filter(Boolean);
  const rightTokens = right.split(' ').filter(Boolean);
  if (leftTokens.length !== rightTokens.length) return false;
  return leftTokens.every((token, index) => {
    const candidate = rightTokens[index] ?? '';
    return token.length >= 5 && candidate.length >= 5 && editDistance(token, candidate) <= 1;
  });
}

function signatureNameSetsEquivalent(targetNames: string[], saleNames: string[]): boolean {
  if (targetNames.length !== saleNames.length) return false;
  const remaining = [...saleNames];
  return targetNames.every((targetName) => {
    const matchIndex = remaining.findIndex((saleName) => signatureNamesEquivalent(targetName, saleName));
    if (matchIndex < 0) return false;
    remaining.splice(matchIndex, 1);
    return true;
  });
}

export function extractSignatureNames(input: { title?: string | null; itemDetails?: string | null }): string[] {
  let details: Record<string, unknown> = {};
  try {
    const parsed = input.itemDetails ? JSON.parse(input.itemDetails) : {};
    if (parsed && typeof parsed === 'object') details = parsed;
  } catch { /* malformed details remain unknown */ }
  // Comics created by Add Inventory persist the individual signer inputs as
  // `signatures`; retain the broader aliases for older/imported records.
  const explicitKeys = ['signatures', 'signer', 'signers', 'signatureName', 'signatureNames', 'signedBy', 'signedByName', 'autographBy', 'autographNames', 'artistSignature'];
  const names = explicitKeys.flatMap((key) => collectSignatureNames(details[key]));
  names.push(...collectStructuredSignatureNames(details));
  const titleNames = String(input.title ?? '').match(/\b(?:signed|autograph(?:ed)?)(?:\s+by)?\s+(.+?)(?=\s+[-–—(]|$)/i)?.[1];
  if (titleNames) names.push(...collectSignatureNames(trimSignatureDescription(titleNames)));
  return [...new Set(names.map((name) => normalizeSignatureName(name)).filter(Boolean))];
}

export function extractIdentityState(input: { actualCategory?: string | null; itemType?: string | null; description?: string | null; category?: string | null; title?: string | null; grade?: string | null; certificationCompany?: string | null; condition?: string | null; itemDetails?: string | null }): IdentityStateSnapshot {
  let details: Record<string, unknown> = {};
  try {
    const parsed = input.itemDetails ? JSON.parse(input.itemDetails) : {};
    if (parsed && typeof parsed === 'object') details = parsed;
  } catch { /* malformed details remain unknown */ }
  const sports = normalized(input.actualCategory ?? input.category).replace(/ /g, '_') === 'sports_cards';
  const pokemon = normalized(input.actualCategory ?? input.category) === 'pokemon';
  const original = { ...input, itemDetails: details };
  const sportsGrade = sports ? assessSportsCardGrade(original) : null;
  const pokemonOffer = pokemon ? assessPokemonOfferedProduct({ title: input.title, description: input.description, raw: original, category: 'pokemon', itemType: input.itemType }) : null;
  const offer = sports ? assessSportsCardOfferedProduct({ title: input.title, description: input.description, raw: original, category: 'sports_cards', itemType: input.itemType }) : pokemonOffer;
  const sportsGrading = sports ? determineExplicitGradingState(original, { category: 'sports_cards', title: input.title, itemType: (input.itemType ?? readMetadataValue(details, ['itemType'])) || (offer?.form === 'unopened_product' ? 'unopened_product' : undefined), productFormat: readMetadataValue(details, ['productFormat', 'format']) }) : null;
  const sportsAutograph = sports ? assessSportsCardAutograph({ title: input.title, description: input.description, raw: original, category: 'sports_cards', itemType: input.itemType }) : null;
  const evidenceDetails = itemDescriptionEvidenceView(details);
  const text = normalized([input.title, input.grade, input.certificationCompany, input.condition, ...Object.values(evidenceDetails)].join(' '));
  const pokemonObservations = pokemon ? readPokemonSemanticObservations(original).observations : [];
  // Rarity labels such as Holo Rare and Hyper Rare (Gold) are descriptive,
  // not independent finish/parallel declarations. Keep their original values
  // out of this final identity projection without weakening other safeguards.
  const parallelText = pokemon ? normalized([input.title, ...pokemonObservations
    .filter(o => ['finish', 'printing', 'features', 'edition', 'cardType', 'mechanic'].includes(o.field))
    .map(o => o.value)].join(' ')) : text;
  const pokemonGraders = pokemon ? [...new Set(pokemonObservations.filter(o => o.field === 'gradingCompany').map(o => canonicalPokemonGradingCompany(o.value)).filter(Boolean))] : [];
  const pokemonGraderText = pokemon ? text.replace(/\bprofessional sports authenticator\b/g, 'psa') : text;
  const dnaTitle = pokemon ? String(input.title ?? '').match(/\bpsa[\s/]+dna\b/i) : null;
  if (dnaTitle && !/\b(?:not|no|without|non)\b[^.!?;]{0,48}$/i.test(String(input.title).slice(Math.max(0, dnaTitle.index! - 48), dnaTitle.index)) && !pokemonGraders.includes('psa dna')) pokemonGraders.push('psa dna');
  const grader = sports ? canonicalSportsCardGradingCompany(readMetadataValue(details, ['certificationCompany', 'gradingCompany', 'grader']) || input.certificationCompany || sportsGrade?.observations.find(observation => observation.subject === 'card')?.grader)?.toLowerCase() ?? null
    : pokemon ? pokemonGraders[0] || (/\bpsa[\s/]+dna\b/.test(pokemonGraderText) ? 'psa dna' : findGrader(pokemonGraderText)) : findGrader(text);
  const grade = sports ? sportsGrade?.comparable ? `${sportsGrade.comparable.numeric}${sportsGrade.comparable.plus ? '+' : ''}${sportsGrade.comparable.qualifiers.length ? ` ${sportsGrade.comparable.qualifiers.join(' ')}` : ''}` : null : input.grade?.trim() || findGrade(pokemonGraderText, grader);
  const gradedSignal = Boolean(grader || input.grade || /\b(?:graded|slab|certified|encapsulated)\b/i.test(text));
  const rawSignal = /\b(?:raw|ungraded|ungraded copy|no grade|未评级)\b/i.test(text);
  // The inventory category is already the user's declaration of an autograph.
  // Targets retain their category at both final and specialist identity checks;
  // candidate callers deliberately omit it and still require source evidence.
  // Authentication Included = No means unauthenticated, not unsigned.
  const declaredAutograph = normalized(input.category) === 'autographs';
  const structuredSignedValue = Object.entries(details).find(([key]) =>
    /^(?:signed|signature|signatures|signedby|signed_by|autograph|autographed)$/i.test(key.replace(/[^a-z]/gi, '')))?.[1];
  const explicitUnsigned = Object.entries(details).some(([key, value]) =>
    /^(?:signed|signature|signatures|signedby|signed_by|autograph|autographed)$/i.test(key.replace(/[^a-z]/gi, ''))
      && /^(?:no|false|0|none|unsigned|not\s+signed)$/i.test(String(value).trim()),
  ) || /\b(?:unsigned|not\s+signed|no\s+autograph)\b/i.test(text);
  const explicitSigned = structuredSignedValue !== undefined && affirmativeIdentityValue(structuredSignedValue);
  const autograph = sports ? sportsAutograph?.state === 'yes' ? 'auto' : sportsAutograph?.state === 'no' ? 'non_auto' : 'unknown' : explicitUnsigned ? 'non_auto'
    : declaredAutograph || explicitSigned || /\b(?:autograph|autographed|signed|signature|auto)\b|\bsignature\s+series\b|\b(?:cgc|cbcs)\s+(?:\d+(?:\.\d+)?\s+)?ss\b/i.test(text)
      ? 'auto'
      : 'unknown';
  const signatureNames = extractSignatureNames(input);
  const titleAliases = new Set(['title', 'itemtitle', 'listingtitle', 'productname', 'name', 'canonicaltitle', 'normalizedlistingtitle', 'normalizedlistingtitlecandidates', 'titlecandidates']);
  const lotDetails = Object.entries(evidenceDetails).map(([key, value]) => titleAliases.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''))
    ? withoutMarketplaceLotIdentifiers(value) : value);
  const lotText = normalized([withoutMarketplaceLotIdentifiers(input.title), input.grade, input.certificationCompany, input.condition, ...lotDetails].join(' '));
  const lot = offer ? offer.multiItem || offer.conflicted || Boolean(pokemonOffer?.restrictedProduct) : /\b(?:lot|bundle|collection)\b|\b(?:near\s+)?complete\s+(?:set|collection)\b|\b\d+\s*(?:cards|comics|pins|games|records)\b/i.test(lotText);
  const negativeSignals = NEGATIVE_PATTERNS.filter(([pattern, label]) => label === 'lot/bundle' && offer ? lot : pattern.test(label === 'lot/bundle' ? lotText : text)).map(([, label]) => label);
  const nonNumericText = normalized([input.title, input.certificationCompany, input.condition,
    ...Object.values(withoutNumericGradingFields(evidenceDetails) as Record<string, unknown>)].join(' '));
  const numericGradingOnlyNegativeSignals = NEGATIVE_PATTERNS.filter(([pattern, label]) => label !== 'lot/bundle'
    && negativeSignals.includes(label) && !pattern.test(nonNumericText)).map(([, label]) => label);
  const companyOriginals = collectIdentityApprovalUnopenedCompanies(original);
  const companyReads = companyOriginals.values.map(readTestAiCardGradingCompany);
  const certificationCompanies = [...new Set([...companyReads.map(read => read.identity).filter((value): value is string => Boolean(value)),
    ...(grader ? [readTestAiCardGradingCompany(grader).identity ?? grader.toUpperCase()] : [])])];
  return {
    state: sportsGrading ? sportsGrading.state === 'graded' || sportsGrading.state === 'raw' ? sportsGrading.state : 'unknown' : gradedSignal && !rawSignal ? 'graded' : rawSignal && !gradedSignal ? 'raw' : 'unknown',
    grade: grade ? grade.replace(/\s+/g, '').toUpperCase() : null,
    grader,
    parallel: findParallel(parallelText),
    autograph,
    signatureNames,
    lot,
    negativeSignals: [...negativeSignals, ...(pokemonGraders.length > 1 ? ['conflicting Pokémon grading companies'] : []), ...(sportsGrade?.state === 'conflicted' ? ['conflicting physical card grades'] : []), ...(sportsGrading?.state === 'conflicted' ? ['conflicting raw/graded declarations'] : []), ...(sportsAutograph?.state === 'conflicted' ? ['conflicting autograph declarations'] : [])],
    certificationCompanies,
    certificationEvidenceUnresolved: companyOriginals.truncated || companyReads.some(read => read.status === 'invalid'),
    numericGradingOnlyNegativeSignals: [...numericGradingOnlyNegativeSignals, 'conflicting physical card grades', 'conflicting raw/graded declarations'],
    ...(offer ? { offeredForm: offer.form, transactionQuantity: offer.transactionQuantity } : {}),
  };
}

export function identityStateConflicts(target: IdentityStateSnapshot, sale: IdentityStateSnapshot, compareSignatureNames = false, category?: string, actualTargetItemType?: string): string[] {
  const conflicts: string[] = [];
  const certificationOnly = isCertificationOnlyUnopenedProduct(actualTargetItemType);
  if (!certificationOnly && target.state !== 'unknown' && sale.state !== 'unknown' && target.state !== sale.state) conflicts.push(`raw/graded state differs (${sale.state} vs ${target.state})`);
  const sports = normalized(category).replace(/ /g, '_') === 'sports_cards';
  const companiesAgree = sports ? canonicalSportsCardGradingCompany(target.grader) === canonicalSportsCardGradingCompany(sale.grader)
    : normalized(category) === 'pokemon' ? canonicalPokemonGradingCompany(target.grader) === canonicalPokemonGradingCompany(sale.grader) : videoGameGradersEquivalent(category, target.grader, sale.grader);
  if (certificationOnly) {
    const expected = target.certificationCompanies ?? (target.grader ? [target.grader.toUpperCase()] : []);
    const observed = sale.certificationCompanies ?? (sale.grader ? [sale.grader.toUpperCase()] : []);
    if (target.certificationEvidenceUnresolved || sale.certificationEvidenceUnresolved || expected.length > 1 || observed.length > 1) conflicts.push('authentication company evidence conflicts or is unresolved');
    if (expected.length && !observed.length) conflicts.push('authentication company is not stated');
    else if (expected.length && observed.some(company => !expected.includes(company))) conflicts.push(`authentication company differs (${observed.join(', ')} vs ${expected.join(', ')})`);
  } else if (target.grader && sale.grader && !companiesAgree) conflicts.push(`grading company differs (${sale.grader.toUpperCase()} vs ${target.grader.toUpperCase()})`);
  const targetNumericGrade = normalizeNumericGrade(target.grade);
  const saleNumericGrade = normalizeNumericGrade(sale.grade);
  const numericGradesMatch = sports ? compareComparableGrades(target.grade, sale.grade, { category: 'sports_cards', allowBareNumeric: true }) === 'match' : targetNumericGrade !== null && targetNumericGrade === saleNumericGrade;
  if (!certificationOnly && target.grade && sale.grade && (sports ? compareComparableGrades(target.grade, sale.grade, { category: 'sports_cards', allowBareNumeric: true }) === 'different' : target.grade !== sale.grade && !numericGradesMatch)) conflicts.push(`grade differs (${sale.grade} vs ${target.grade})`);
  if (target.parallel && sale.parallel && target.parallel !== sale.parallel) conflicts.push(`parallel/variant differs (${sale.parallel} vs ${target.parallel})`);
  if (target.autograph === 'auto' && sale.autograph === 'unknown') conflicts.push('autograph status is not stated');
  if (target.autograph === 'unknown' && sale.autograph === 'auto') conflicts.push('sale declares an autograph/signature not declared by target');
  if (target.autograph === 'non_auto' && sale.autograph === 'auto') conflicts.push('signed form differs (signed candidate vs unsigned target)');
  if (target.autograph === 'auto' && sale.autograph === 'non_auto') conflicts.push('signed form differs (unsigned candidate vs signed target)');
  if (compareSignatureNames && target.autograph === 'auto' && sale.autograph === 'auto' && target.signatureNames.length) {
    if (!sale.signatureNames.length) conflicts.push('signature name is not stated');
    else if (!signatureNameSetsEquivalent(target.signatureNames, sale.signatureNames)) conflicts.push(`signature name set differs (${sale.signatureNames.join(', ')} vs ${target.signatureNames.join(', ')})`);
  }
  if (sports && target.offeredForm && sale.offeredForm && target.offeredForm !== 'unknown' && sale.offeredForm !== 'unknown' && target.offeredForm !== sale.offeredForm) conflicts.push('offered sports-card product form differs');
  if (target.lot !== sale.lot && (target.lot || sale.lot)) conflicts.push('single item versus lot/bundle differs');
  conflicts.push(...sale.negativeSignals.filter(signal => !certificationOnly || !sale.numericGradingOnlyNegativeSignals?.includes(signal))
    .map((signal) => `negative listing signal: ${signal}`));
  return conflicts;
}
