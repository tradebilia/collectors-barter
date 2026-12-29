import { meaningfulMetadataText, metadataBooleanState } from './testAiMetadataValues';
import { itemDescriptionForParsing, isItemDescriptionField } from './testAiItemDescription';

export type SportsCardSubjectState = 'yes' | 'no' | 'unknown' | 'conflicted';
export type SportsCardSubjectInput = {
  title?: unknown;
  description?: unknown;
  details?: unknown;
  raw?: unknown;
  category?: unknown;
  itemType?: unknown;
  [field: string]: unknown;
};
export type SportsCardSubjectWitness = {
  sourceChannel: 'structured' | 'title' | 'description' | 'condition';
  physicalPath: string;
  originalField: string;
  rawScalar: string | number | boolean | null | undefined;
  state: 'yes' | 'no' | 'unknown';
  disposition: 'claim' | 'uncertain' | 'non_offered' | 'negated_opening' | 'authentication_only' | 'non_hand_signed' | 'unsupported';
  subject: 'offered_item' | 'other' | 'unknown';
  /** Offsets delimit a clause or typed predicate in the original provider text. */
  span?: { start: number; end: number };
};
export type SportsCardSubjectAssessment = {
  state: SportsCardSubjectState;
  witnesses: SportsCardSubjectWitness[];
  reason: string | null;
  conflicted: boolean;
  uncertain: boolean;
  truncated: boolean;
  nonHandSigned: boolean;
};

type Kind = 'autograph' | 'seal';
type Scalar = SportsCardSubjectWitness['rawScalar'];
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const wrappers = new Set(['itemdetails', 'fullitemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata', 'structuredmetadata', 'soldcompsmetadata']);
const autographFields = new Set(['autograph', 'autographed', 'isautographed', 'autographstatus', 'signed', 'issigned', 'signaturepresent', 'hassignature', 'hasautograph']);
const signerFields = new Set(['signedby', 'signer', 'signers', 'signatures', 'signaturenames', 'autographsigner']);
const authenticationFields = new Set(['autographauthentication', 'autographauthenticationnumber', 'authenticationcompany', 'authenticationincluded', 'authenticated', 'authenticationnumber', 'certificationnumber', 'certificatenumber', 'autographgrade', 'autographgrader']);
const sealFields = new Set(['factorysealed', 'sealed', 'issealed', 'sealedstatus', 'sealstatus', 'packagestatus', 'packagingstate', 'seal']);
const inverseSealFields = new Set(['opened', 'open', 'isopened']);
const packagingFields = new Set(['packaging', 'packagingtype', 'packagetype', 'contentsstate', 'productform']);
const textFields = new Map<string, SportsCardSubjectWitness['sourceChannel']>([
  ['title', 'title'], ['description', 'description'], ['shortdescription', 'description'], ['condition', 'condition'],
]);
const nonHandSigned = /\b(?:facsimile|fascimile|printed|stamped|pre[- ]?print|auto[- ]?pen|machine[- ]signed|mechanically\s+signed)\b/i;
const uncertainty = /\?|\b(?:may|might|maybe|possibly|perhaps|presumably|unverified|uncertain|unknown|cannot\s+(?:confirm|verify)|can['’]?t\s+(?:confirm|verify)|not\s+(?:sure|known)|appears?\s+(?:to\s+be|signed|sealed)|looks?\s+(?:signed|sealed)|not\s+never)\b/i;

type NegativePredicate = {
  state: 'no' | 'unknown';
  disposition: 'claim' | 'uncertain' | 'negated_opening';
  span: { start: number; end: number };
};
const auxiliary = '(?:is|are|was|were|has|have|had|be|been|being|do|does|did)';
const auxiliaryPrefix = `(?:${auxiliary}\\s+){0,3}`;
const predicateBridge = `(?:(?:${auxiliary}|ever|yet)\\s+){0,3}`;
const negativeOperator = "(?:not|never|no\\s+longer|(?:is|are|was|were|has|have|had|do|does|did)n['’]t)";

/** Match bounded grammatical predicates in the original text. Mask every code
 * unit of each predicate, not just its negator or final token, so no remaining
 * modifier/predicate can become affirmative. Conjunctions and nouns cannot be
 * consumed by the auxiliary bridge; independent clauses remain independent.
 */
function negativePredicates(value: string, kind: Kind): { view: string; predicates: NegativePredicate[] } {
  const predicates: NegativePredicate[] = [];
  let view = value;
  const signature = '(?:(?:hand|hard)[\\s‐‑–—-]+)?(?:signed|autographed)';
  const sealed = '(?:factory[\\s‐‑–—-]+)?sealed';
  const terminal = kind === 'autograph' ? `(?:${signature}|unsigned|autograph|signature)`
    : `(?:${sealed}|unsealed|unopened|opened|re[\\s‐‑–—-]?sealed)`;
  const read = (pattern: string, state: NegativePredicate['state'], disposition: NegativePredicate['disposition']) => {
    const spans = [...view.matchAll(new RegExp(`\\b(?:${pattern})\\b`, 'gi'))];
    for (const match of spans) predicates.push({ state, disposition, span: { start: match.index!, end: match.index! + match[0].length } });
    view = view.replace(new RegExp(`\\b(?:${pattern})\\b`, 'gi'), match => ' '.repeat(match.length));
  };
  // Negating a negation or an inverse state is unresolved, never an inferred Yes.
  read(`${auxiliaryPrefix}${negativeOperator}\\s+${predicateBridge}(?:not|never|without|no)\\s+${predicateBridge}${terminal}`, 'unknown', 'uncertain');
  read(`${auxiliaryPrefix}${negativeOperator}\\s+${predicateBridge}${kind === 'autograph' ? 'unsigned' : '(?:unsealed|re[\\s‐‑–—-]?sealed)'}`, 'unknown', 'uncertain');
  if (kind === 'seal') {
    read(`${auxiliaryPrefix}${negativeOperator}\\s+${predicateBridge}opened`, 'unknown', 'negated_opening');
    read(`${auxiliaryPrefix}${negativeOperator}\\s+${predicateBridge}(?:${sealed}|unopened)`, 'no', 'claim');
  } else {
    read(`${auxiliaryPrefix}${negativeOperator}\\s+${predicateBridge}${signature}|unsigned|no\\s+(?:autograph|auto|signature)|non[\\s‐‑–—-](?:auto(?:graph)?|signed)`, 'no', 'claim');
  }
  return { view, predicates: predicates.sort((left, right) => left.span.start - right.span.start) };
}

/** This reader selects only subject-typed fields and genuine text channels. It is
 * deliberately not a general provider projection or a comparison/approval API.
 * `raw` is an explicit original-observation channel, optionally an array of rows.
 */
function assess(input: SportsCardSubjectInput, kind: Kind): SportsCardSubjectAssessment {
  const witnesses: SportsCardSubjectWitness[] = [];
  let remaining = 2048;
  let textRemaining = 100000;
  let truncated = false;
  const ancestors = new WeakSet<object>();
  const category = meaningfulMetadataText(input.category).toLowerCase().replace(/[\s-]+/g, '_');
  if (category && category !== 'sports_cards' && category !== 'sports_card') {
    return { state: 'unknown', witnesses, reason: 'Outside Sports Cards subject-evidence scope', conflicted: false, uncertain: false, truncated: false, nonHandSigned: false };
  }
  const hasTitle = typeof input.title === 'string' && Boolean(input.title.trim());
  const push = (witness: SportsCardSubjectWitness) => {
    if (witnesses.length >= 1024) truncated = true;
    else witnesses.push(witness);
  };
  function text(value: string, path: string, field: string, channel: SportsCardSubjectWitness['sourceChannel'], typed = false): void {
    if (channel === 'description') value = itemDescriptionForParsing(value);
    const length = Math.min(value.length, 20000, textRemaining);
    if (length < value.length) truncated = true;
    textRemaining -= length;
    const view = value.slice(0, length);
    // Clauses retain their original offsets; a negator never crosses a predicate boundary.
    let offeredAntecedent = false;
    const clauses = /[^.!?;\n]+[.!?;]?/g;
    for (const match of view.matchAll(clauses)) {
      const clause = match[0];
      const parts = clause.split(/\b(?:but|whereas|while)\b|\band\s+(?=(?:this|the\s+offered|another|shipping|opened|unsealed|resealed|not\s+sealed|unsigned)\b)/i);
      let localOffset = 0;
      for (const part of parts) {
        const partOffset = clause.indexOf(part, localOffset);
        localOffset = partOffset + part.length;
        const normalized = part.normalize('NFKC').toLowerCase().replace(/[‐‑–—]/g, '-').replace(/\s+/g, ' ').trim();
        if (!normalized) continue;
        // Bounded attributive words accommodate a named/modified offered noun,
        // without using target names or a release/title whitelist.
        const explicitSubject = /\b(?:this|the\s+offered|offered|listed)(?:\s+[a-z0-9'-]+){0,6}\s+(?:card|set|box|pack|case|item|product)\b|\bthe\s+(?:card|set|box|pack|case|item)\b|\bthis\s+is\b/.test(normalized);
        const relevant = kind === 'autograph'
          ? /\b(?:signed|unsigned|autograph(?:ed)?|auto|signature)\b/.test(normalized)
          : /\b(?:sealed|unsealed|unopened|opened|resealed|re-sealed|seal|tape\s+removed|loose|hand[- ]collated|binder)\b/.test(normalized);
        if (!relevant) { if (explicitSubject) offeredAntecedent = true; continue; }
        const witness: SportsCardSubjectWitness = {
          sourceChannel: channel, physicalPath: path, originalField: field, rawScalar: value,
          state: 'unknown', disposition: 'unsupported', subject: 'unknown',
          span: { start: match.index! + partOffset, end: match.index! + partOffset + part.length },
        };
        const other = /\b(?:another|other|unrelated|reference|example|previous|shipping\s+(?:box|carton)|storage\s+(?:box|tote)|delivery|shipment|signature\s+(?:required|confirmation)|(?:require[sd]?|requires)\s+(?:a\s+)?signature)\b/.test(normalized)
          || /\b(?:if|should|would|could)\b/.test(normalized)
          || /["“][^"”]*(?:signed|opened|sealed)[^"”]*["”]/.test(normalized);
        if (other) {
          offeredAntecedent = false;
          push({ ...witness, disposition: 'non_offered', subject: 'other' });
          continue;
        }
        const offered = typed || channel === 'title' || channel === 'condition' || explicitSubject
          || /\b(?:card|set|box|pack|case)\b/.test(normalized) && /\b\d{4}\b/.test(normalized)
          || (hasTitle || offeredAntecedent) && /^(?:it\s+(?:is|was|has|remains)|been\b|never\s+(?:been\s+)?opened)\b/.test(normalized)
          || offeredAntecedent && /^(?:opened|unsealed|resealed|not\s+sealed|unsigned)\b/.test(normalized);
        if (offered) offeredAntecedent = true;
        witness.subject = offered ? 'offered_item' : 'unknown';
        if (uncertainty.test(normalized)) {
          push({ ...witness, disposition: 'uncertain' });
          continue;
        }
        const negative = negativePredicates(part, kind);
        for (const predicate of negative.predicates) {
          push({ ...witness, state: offered ? predicate.state : 'unknown',
            disposition: offered ? predicate.disposition : 'unsupported',
            span: { start: match.index! + partOffset + predicate.span.start, end: match.index! + partOffset + predicate.span.end } });
        }
        const positiveView = negative.view.normalize('NFKC').toLowerCase().replace(/[‐‑–—]/g, '-').replace(/\s+/g, ' ').trim();
        if (kind === 'autograph') {
          if (nonHandSigned.test(normalized)) {
            push({ ...witness, disposition: offered ? 'non_hand_signed' : 'unsupported' });
            continue;
          }
          // Labels, company/grade declarations and release nouns are not presence claims.
          const affirmative = /\b(?:signed|autographed|auto)\b/.test(positiveView)
            || /\b(?:has|with|bears)\s+(?:an?\s+)?(?:autograph|signature)\b/.test(positiveView);
          if (offered && affirmative) push({ ...witness, state: 'yes', disposition: 'claim' });
          if (!offered || !negative.predicates.length && !affirmative) push(witness);
        } else {
          const physicalNegativePattern = /\b(?:unsealed|resealed|re-sealed|(?:factory\s+)?seal\s+(?:is\s+|was\s+|has\s+been\s+)?broken|broken\s+(?:factory\s+)?seal|tape\s+(?:was\s+|has\s+been\s+)?removed|loose|hand[- ]collated|binder|opened)\b/g;
          const physicalNegative = physicalNegativePattern.test(positiveView);
          const affirmativeView = positiveView.replace(physicalNegativePattern, '');
          const affirmative = /\b(?:sealed|unopened|seal\s+(?:is\s+)?intact|factory\s+seal)\b/.test(affirmativeView);
          if (offered && physicalNegative) push({ ...witness, state: 'no', disposition: 'claim' });
          if (offered && affirmative) push({ ...witness, state: 'yes', disposition: 'claim' });
          if ((!offered || !physicalNegative && !affirmative) && !negative.predicates.length) push({ ...witness, disposition: 'uncertain' });
        }
      }
    }
  }
  function scalar(field: string, value: unknown, path: string, named: boolean, depth: number): void {
    if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
    if (Array.isArray(value)) {
      if (value.length > 256) truncated = true;
      value.slice(0, 256).forEach((child, index) => scalar(field, child, `${path}[${index}]`, named, depth + 1));
      return;
    }
    const label = key(field);
    const channel = isItemDescriptionField(field) ? 'description' : textFields.get(label);
    // `raw.signature` is still a transport signature. Only a named aspect or an
    // explicitly typed details field can declare collectible Signature presence.
    const typedSignature = named || /(?:^|\.)(?:itemDetails|fullItemDetails|details|itemSpecifics|specifics|aspects)\./i.test(path);
    const presence = kind === 'autograph' && (autographFields.has(label) || label === 'signature' && typedSignature);
    const signer = kind === 'autograph' && signerFields.has(label);
    const format = kind === 'autograph' && label === 'autographformat';
    const authentication = kind === 'autograph' && authenticationFields.has(label);
    const seal = kind === 'seal' && sealFields.has(label);
    const inverse = kind === 'seal' && inverseSealFields.has(label);
    const packaging = kind === 'seal' && packagingFields.has(label);
    const feature = kind === 'autograph' && label === 'features';
    if (!channel && !presence && !signer && !format && !authentication && !seal && !inverse && !packaging && !feature) return;
    if (channel) { if (typeof value === 'string') text(value, path, field, channel); return; }
    const base: SportsCardSubjectWitness = { sourceChannel: 'structured', physicalPath: path, originalField: field,
      rawScalar: value === null || value === undefined || ['string', 'number', 'boolean'].includes(typeof value) ? value as Scalar : undefined,
      state: 'unknown', disposition: 'unsupported', subject: 'offered_item' };
    if (authentication) { push({ ...base, disposition: 'authentication_only' }); return; }
    if (typeof value === 'string' && value.length > 20000) { truncated = true; push(base); return; }
    const meaningful = meaningfulMetadataText(value);
    if (!meaningful) { push(base); return; }
    const boolean = metadataBooleanState(value);
    if (presence || seal) {
      if (boolean) { push({ ...base, state: boolean, disposition: 'claim' }); return; }
      if (kind === 'autograph' && /^(?:hard signed|hand[- ]signed|signed|autographed|unsigned|not signed|no autograph)$/i.test(meaningful)) {
        push({ ...base, state: /^(?:unsigned|not signed|no autograph)$/i.test(meaningful) ? 'no' : 'yes', disposition: 'claim' }); return;
      }
    }
    if (inverse && boolean) {
      push({ ...base, state: boolean === 'yes' ? 'no' : 'unknown', disposition: boolean === 'yes' ? 'claim' : 'negated_opening' }); return;
    }
    if (signer) {
      // A Boolean, certificate ID or company is not a human signer value.
      const human = !boolean && !uncertainty.test(meaningful) && /\p{L}/u.test(meaningful) && !/^(?:no|unsigned|not signed|psa(?:\/dna)?|bgs|sgc|bbce|authenticated|hard signed|professional sports authenticator(?:\s*\(psa\))?|beckett authentication(?: services)?|james spence authentication|jsa|bas)$/i.test(meaningful)
        && !/\b(?:cert(?:ificate|ification)?|\d{4,}|unknown|unverified)\b/i.test(meaningful);
      push({ ...base, state: human ? 'yes' : 'unknown', disposition: human ? 'claim' : 'unsupported' }); return;
    }
    if (format) {
      if (nonHandSigned.test(meaningful)) { push({ ...base, disposition: 'non_hand_signed' }); return; }
      if (/^(?:hard signed|hand[- ]signed|on[- ]card(?: autograph)?|sticker(?: autograph)?)$/i.test(meaningful)) {
        push({ ...base, state: 'yes', disposition: 'claim' }); return;
      }
    }
    if (feature && !/^(?:signed|autographed|hard signed|unsigned)$/i.test(meaningful)) return;
    if (typeof value === 'string') text(value, path, field, 'structured', true);
    else push(base);
  }
  function visit(value: unknown, path: string, depth: number): void {
    if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (!/^\s*[\[{]/.test(value)) return;
      if (value.length > 200000) { truncated = true; return; }
      try { visit(JSON.parse(value), path, depth + 1); } catch { /* Malformed wrappers establish no state. */ }
      return;
    }
    if (!value || typeof value !== 'object') return;
    if (ancestors.has(value)) { truncated = true; return; }
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 256) truncated = true;
        value.slice(0, 256).forEach((child, index) => visit(child, `${path}[${index}]`, depth + 1));
        return;
      }
      const entries = Object.entries(value);
      if (entries.length > 512) truncated = true;
      const bounded = entries.slice(0, 512);
      const label = bounded.find(([name, child]) => /^(?:name|key|label|propertyname)$/.test(key(name)) && typeof child === 'string');
      const namedValue = bounded.find(([name]) => /^(?:value|values|propertyvalue)$/.test(key(name)));
      if (label && namedValue) {
        scalar(label[1] as string, namedValue[1], `${path}.${namedValue[0]}`, true, depth);
        return;
      }
      for (const [field, child] of bounded) {
        const childPath = path ? `${path}.${field}` : field;
        if (wrappers.has(key(field)) || depth === 0 && key(field) === 'raw') visit(child, childPath, depth + 1);
        else scalar(field, child, childPath, false, depth);
      }
    } finally { ancestors.delete(value); }
  }
  visit(input, '', 0);
  const yes = witnesses.some(w => w.state === 'yes' && w.disposition === 'claim');
  const no = witnesses.some(w => w.state === 'no' && w.disposition === 'claim');
  const conflicted = yes && no;
  const uncertain = witnesses.some(w => w.disposition === 'uncertain');
  const replica = witnesses.some(w => w.disposition === 'non_hand_signed');
  const state: SportsCardSubjectState = conflicted ? 'conflicted' : truncated || uncertain || replica ? 'unknown' : yes ? 'yes' : no ? 'no' : 'unknown';
  const reason = conflicted ? `Opposing original ${kind} claims` : truncated ? 'Original evidence exceeded bounded read limits'
    : replica ? 'Non-hand-signed autograph evidence requires independent restriction/review'
    : uncertain ? `Unresolved subject or polarity in ${kind} evidence` : state === 'unknown' ? `No explicit offered-item ${kind} state` : null;
  return { state, witnesses, reason, conflicted, uncertain, truncated, nonHandSigned: replica };
}

/** Original candidate evidence only; no target borrowing, score, Match or authority. */
export function assessSportsCardAutograph(input: SportsCardSubjectInput): SportsCardSubjectAssessment {
  return assess(input, 'autograph');
}

/** Physical seal evidence only. This never derives sealing from BBCE certification. */
export function assessSportsCardSeal(input: SportsCardSubjectInput): SportsCardSubjectAssessment {
  return assess(input, 'seal');
}
