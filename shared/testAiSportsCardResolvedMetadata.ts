import { collectOriginalMetadataObservations, meaningfulMetadataText, metadataBooleanState, type OriginalMetadataObservation } from './testAiMetadataValues';
import { assessSportsCardMetadataField, type SportsCardMetadataField } from './testAiSportsCardMetadata';
import { assessSportsCardGrade } from './testAiGradeComparison';
import { assessSportsCardNumber, sportsCardSeasonSpans, assessSportsCardSerialFromTitle } from './testAiSportsCardTitleEvidence';
import { assessSportsCardRookie } from './testAiSportsCardRookieEvidence';
import { assessSportsCardAutograph, assessSportsCardSeal } from './testAiSportsCardSubjectEvidence';
import { assessSportsCardOfferedProduct } from './testAiSportsCardOfferedProduct';
import { determineExplicitGradingState, titleCertificationCompany } from './testAiExplicitGradingState';
import { sportsCardProductFormat } from './testAiSportsCardBoxPolicy';
import { assessSportsCardCertificationSeal } from './testAiSportsCardCertificationSeal';
import { withoutSportsCardCenteringNotation } from './testAiMarketplaceCandidate';
import { readSportsCardGradeObservationsFromTitle } from './testAiGradeComparison';
import { collectSportsCardNamedOriginals } from './testAiSportsCardNamedOriginals';
import { itemDescriptionForParsing, isItemDescriptionField } from './testAiItemDescription';

/** Comparison DTO only. Never write these values back into provider or signed facts. */
export type SportsCardResolutionSource = 'metadata' | 'description' | 'title' | 'policy';
export type SportsCardResolutionObservation = { source: SportsCardResolutionSource; value: string; raw: string; path: string };
export type SportsCardComparisonResolution = {
  state: 'resolved' | 'missing' | 'ambiguous' | 'conflicted';
  source: SportsCardResolutionSource | null;
  originalValue: string;
  value: string;
  observations: SportsCardResolutionObservation[];
  reason: string;
};
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES: Record<string, readonly string[]> = {
  manufacturer: ['manufacturer', 'brand', 'maker', 'Card Manufacturer', 'Brand Name'],
  sport: ['sport', 'typedSport', 'Sport Type', 'league'],
  gradingCompany: ['gradingCompany', 'certificationCompany', 'grader', 'Professional Grader'],
  player: ['player', 'athlete', 'subject', 'playerName', 'athleteName', 'Player/Athlete'],
  setName: ['setName', 'set', 'cardSet', 'series'],
  year: ['year', 'releaseYear', 'issueYear'],
  grade: ['grade', 'numericGrade', 'finalGrade', 'professionalGrade', 'lot_grade'],
  isGraded: ['isGraded', 'graded', 'gradingState', 'gradingStatus'],
  cardNumber: ['cardNumber', 'cardNo', 'number'],
  rookieCard: ['rookieCard', 'rookieStatus'],
  autograph: ['autograph', 'autographed', 'isAutographed', 'autographStatus', 'signed', 'isSigned'],
  factorySealed: ['factorySealed', 'sealed', 'isSealed', 'sealedStatus', 'sealStatus', 'seal'],
  serialNumbered: ['serialNumbered', 'isSerialNumbered', 'serialNumber', 'printRun'],
  itemType: ['itemType', 'form', 'saleForm'],
  productFormat: ['productFormat', 'format'],
  productType: ['productType', 'productConfiguration'],
  setType: ['setType', 'setForm'],
  productName: ['productName', 'productTitle'],
  authenticationCompany: ['authenticationCompany', 'authenticator'],
  fromASealedCase: ['fromASealedCase', 'fromSealedCase'],
};
const FIELD = new Map(Object.entries(ALIASES).flatMap(([field, aliases]) => aliases.map(alias => [key(alias), field] as const)));
const WRAPPERS = new Set('normalizedstructuredmetadata structuredmetadata soldcompsmetadata fullitemdetails itemdetails details itemspecifics localizedaspects specifics aspects metadata rawmetadata raw'.split(' '));
const DESCRIPTION_PREFIX = 'structuredMetadata[1].metadata.';
const NAMED_ORIGINAL_PREFIX = 'structuredMetadata[2].metadata.';
const scalar = (value: unknown) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
const display = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
const booleanDisplay = (value: string) => value === 'yes' ? 'Yes' : value === 'no' ? 'No' : '';
const DISPLAY_LIMIT = 4096;
const COMPANY_ALIASES = ['authenticationCompany', 'authenticator', 'certificationCompany', 'gradingCompany', 'grader'];

/** Explicit named description facts only, not a title parser applied to prose.
 * Keep every occurrence: a fallback-only extraction would hide a second claim. */
function descriptionFacts(description: string): { field: string; value: string; raw: string; path: string }[] {
  const result: { field: string; value: string; raw: string; path: string }[] = [];
  const labels = Object.values(ALIASES).flat().map(alias => alias.replace(/([a-z])([A-Z])/g, '$1 $2'));
  const pattern = new RegExp(`(?:^|[.;\\n]\\s*)(${[...new Set(labels)].sort((a,b) => b.length-a.length).join('|')})\\s*[:=]\\s*([^;\\n]{1,240}?)(?=\\.(?:\\s|$)|[;\\n]|$)`, 'gi');
  for (const match of description.matchAll(pattern)) {
    const field = FIELD.get(key(match[1]));
    if (field) result.push({ field, value: match[2].trim(), raw: match[0].replace(/^[.;\s]+/, ''), path: `description[${match.index}:${match.index! + match[0].length}]` });
  }
  // Retain the existing explicit maker grammar, but never scan the listing title
  // or select only its first occurrence and then call that description evidence.
  for (const match of description.matchAll(/\b(?:manufactured|made|produced)\s+by\s+([A-Za-z][A-Za-z0-9&' -]{0,70}?)(?=\s+(?:in|from|on|with|and)\b|[.;\n]|$)/gi)) {
    result.push({ field: 'manufacturer', value: match[1].trim(), raw: match[0], path: `description[${match.index}:${match.index! + match[0].length}]` });
  }
  return result;
}

/** Native normalized sources retain original prose under rawMetadata. Read all
 * explicit description channels, not just the first nonempty top-level field. */
function descriptionChannels(input: unknown) {
  const channels: {text:string;path:string}[] = [];
  const ancestors = new WeakSet<object>();
  let remaining = 2048, textRemaining = 40000, truncated = false;
  function visit(value: unknown, path: string, depth: number) {
    if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (value.length > 200000) { truncated = true; return; }
      try { visit(JSON.parse(value),path,depth+1); } catch { /* malformed barrier is separate */ }
      return;
    }
    if (!value || typeof value !== 'object' || ancestors.has(value)) return;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) { if (value.length > 256) truncated = true; value.slice(0,256).forEach((child,index) => visit(child,`${path}[${index}]`,depth+1)); return; }
      const entries = Object.entries(value);
      if (entries.length > 512) truncated = true;
      for (const [name,child] of entries.slice(0,512)) {
        const childPath = path ? `${path}.${name}` : name;
        if (isItemDescriptionField(name) && typeof child === 'string' && child.trim()) {
          const text = itemDescriptionForParsing(child);
          if (text.length > 20000 || text.length > textRemaining) { truncated = true; continue; }
          textRemaining -= text.length;
          channels.push({text,path:childPath});
        } else if (WRAPPERS.has(key(name))) visit(child,childPath,depth+1);
      }
    } finally { ancestors.delete(value); }
  }
  visit(input,'',0);
  return {channels,truncated};
}

/** Unsupported deciding objects/JSON are not equivalent to an absent scalar.
 * This local read uses the same explicit wrapper boundaries and bounded budgets
 * as the original ledger; it never traverses comparison, approval or score DTOs. */
function unsupportedEvidence(input: unknown) {
  const invalid = new Set<string>();
  const supplemental: OriginalMetadataObservation[] = [];
  let remaining = 2048, truncated = false, malformed = false;
  const ancestors = new WeakSet<object>();
  function value(field: string, raw: unknown) {
    if (Array.isArray(raw)) {
      if (raw.length > 256) truncated = true;
      // The original ledger accepts one scalar-array level only. Never recurse
      // into omitted nested arrays (including cyclic or adversarial shapes).
      for (const member of raw.slice(0,256)) {
        if (Array.isArray(member)) invalid.add(field);
        else value(field, member);
      }
    } else if (raw !== null && raw !== undefined && !['string','number','boolean'].includes(typeof raw)
      || typeof raw === 'number' && !Number.isFinite(raw)
      || typeof raw === 'string' && raw.length > 4096) invalid.add(field);
  }
  function add(name: string, raw: unknown, path: string) {
    const members = Array.isArray(raw) ? raw.slice(0,256) : [raw];
    members.forEach((rawScalar,index) => {
      if (rawScalar !== null && !['string','number','boolean'].includes(typeof rawScalar)) return;
      supplemental.push({ inputSide:'candidate', originalField:name, normalizedLookupLabel:key(name), rawScalar:rawScalar as OriginalMetadataObservation['rawScalar'],
        physicalPath:Array.isArray(raw) ? `${path}[${index}]` : path, sourceChannel:'structured', wrapperPriority:0 });
    });
  }
  function visit(raw: unknown, depth: number, path = '') {
    if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
    if (typeof raw === 'string') {
      if (!raw.trim()) return;
      if (raw.length > 200000) { truncated = true; return; }
      try { visit(JSON.parse(raw), depth+1,path); } catch { malformed = true; }
      return;
    }
    if (raw === null || raw === undefined) return;
    if (typeof raw !== 'object') { malformed = true; return; }
    if (ancestors.has(raw)) { truncated = true; return; }
    ancestors.add(raw);
    try {
      if (Array.isArray(raw)) { if (raw.length > 256) truncated = true; raw.slice(0,256).forEach((child,index) => visit(child,depth+1,`${path}[${index}]`)); return; }
      const entries = Object.entries(raw);
      if (entries.length > 512) truncated = true;
      const named = entries.find(([name]) => /^(?:name|key|label|propertyname)$/.test(key(name)))?.[1];
      if (typeof named === 'string') {
        const field = FIELD.get(key(named));
        if (field) entries.filter(([name]) => /^(?:value|values|propertyvalue)$/.test(key(name))).forEach(([name,child]) => {
          value(field,child);
          if (field === 'productName') add(named,child,`${path}.${name}`);
        });
      }
      for (const [name, child] of entries.slice(0,512)) {
        const field = FIELD.get(key(name).replace(/^custom/, ''));
        if (field) value(field, child);
        const childPath = path ? `${path}.${name}` : name;
        // Explicit product-name fields inside supported metadata wrappers are
        // not the arbitrary root provider listing-name transport channel.
        if (field && (depth === 0 && field !== 'productName' || depth > 0 && field === 'productName')) add(name,child,childPath);
        if (WRAPPERS.has(key(name))) visit(child,depth+1,childPath);
      }
    } finally { ancestors.delete(raw); }
  }
  visit(input,0);
  return { invalid, truncated, malformed, supplemental };
}

/** One bounded candidate read reused by every row. No target values, equality,
 * selected score witnesses, private approvals or financial facts are inputs. */
export function createSportsCardComparisonResolver(candidate: Record<string, unknown>, title: string) {
  const descriptions = descriptionChannels(candidate);
  const description = descriptions.channels.map(channel => channel.text).join('\n');
  const descriptionTruncated = descriptions.truncated;
  const facts = descriptions.channels.flatMap(channel => descriptionFacts(channel.text).map(fact => ({...fact,path:fact.path.replace(/^description/,channel.path)})));
  const descriptionValues: Record<string, string[]> = {};
  for (const fact of facts) (descriptionValues[fact.field] ??= []).push(fact.value);
  const namedOriginals = collectSportsCardNamedOriginals(candidate);
  const namedValues: Record<string, OriginalMetadataObservation['rawScalar'][]> = {};
  const namedPaths = new Map<string, OriginalMetadataObservation>();
  for (const original of namedOriginals.observations) {
    const field = FIELD.get(original.normalizedLookupLabel.replace(/^custom/, ''));
    if (!field) continue;
    const values = namedValues[field] ??= [];
    namedPaths.set(`${NAMED_ORIGINAL_PREFIX}${field}[${values.length}]`, original);
    values.push(original.rawScalar);
  }
  // Ephemeral assessor input only: never replace the original named records or
  // let their first value-bearing property conceal another independent claim.
  const input = { ...candidate, title, structuredMetadata: [candidate.structuredMetadata ?? {}, { metadata: descriptionValues }, { metadata: namedValues }] };
  const rawLedger = collectOriginalMetadataObservations(candidate);
  const rawChannel = collectOriginalMetadataObservations(candidate.raw);
  const bounds = unsupportedEvidence(candidate);
  const originals: OriginalMetadataObservation[] = [...rawLedger.observations, ...rawChannel.observations.map(o => ({...o,physicalPath:`raw.${o.physicalPath}`}))];
  for (const extra of [...bounds.supplemental, ...namedOriginals.observations]) if (!originals.some(o => o.physicalPath === extra.physicalPath && o.normalizedLookupLabel === extra.normalizedLookupLabel && o.rawScalar === extra.rawScalar)) originals.push(extra);
  const bounded = rawLedger.truncated || rawChannel.truncated || bounds.truncated || namedOriginals.truncated || title.length > 20000 || descriptionTruncated;
  const descriptionMarkers = new Set(Array.isArray(candidate.descriptionMetadataFields) ? candidate.descriptionMetadataFields.map(field => FIELD.get(key(String(field))) ?? key(String(field))) : []);
  const source = (channel: string, path: string, raw: unknown, field: string): SportsCardResolutionSource => {
    if (path.startsWith(DESCRIPTION_PREFIX)) return 'description';
    if (channel === 'title') return 'title';
    if (channel === 'description' || channel === 'condition') return 'description';
    // Mark an adapter projection as description only if the actual description
    // independently supplies that same fact; markers alone are not authority.
    if (descriptionMarkers.has(field) && facts.some(f => f.field === field && f.value.toLowerCase() === scalar(raw).trim().toLowerCase())) return 'description';
    return 'metadata';
  };
  const observation = (field: string, value: string, raw: unknown, path: string, channel: string): SportsCardResolutionObservation => {
    // An original array's [0] is real, unlike the additional assessor wrapper.
    // Match the untouched ledger first, including provider paths that happen to
    // resemble either reserved ephemeral channel.
    if (originals.some(o => o.physicalPath === path && scalar(o.rawScalar) === scalar(raw))) {
      return {source:source(channel,'',raw,field),value,raw:scalar(raw),path};
    }
    // Subject assessors prefix their raw input, and some state assessors omit
    // scalar-array indices. Both are adapter paths, never provider provenance.
    const assessorPath = path.replace(/^raw\.(?=structuredMetadata)/, '');
    const originalPath = assessorPath.replace(/^structuredMetadata\[0\](?=\.|\[|$)/, 'structuredMetadata');
    const projectedField = assessorPath.startsWith(NAMED_ORIGINAL_PREFIX)
      ? assessorPath.slice(NAMED_ORIGINAL_PREFIX.length).replace(/\[\d+\]$/, '') : field;
    const namedOriginal = namedPaths.get(assessorPath)
      ?? (assessorPath.startsWith(NAMED_ORIGINAL_PREFIX) ? namedOriginals.observations.find(o =>
        FIELD.get(o.normalizedLookupLabel.replace(/^custom/, '')) === projectedField && scalar(o.rawScalar) === scalar(raw)) : undefined)
      ?? namedOriginals.observations.find(o => {
        const parent = o.physicalPath.replace(/\.(?:value|values|propertyvalue)(?:\[\d+\])?$/i, '');
        return parent !== o.physicalPath && (originalPath.startsWith(`${parent}.`) || originalPath.startsWith(`raw.${parent}.`))
          && FIELD.get(o.normalizedLookupLabel.replace(/^custom/, '')) === field && scalar(o.rawScalar) === scalar(raw);
      });
    const actual = assessorPath.startsWith(DESCRIPTION_PREFIX) ? facts.filter(f => f.field === field).find(f => f.value === scalar(raw)) : undefined;
    return {source:source(channel,assessorPath,raw,field),value,
      raw:namedOriginal ? scalar(namedOriginal.rawScalar) : actual?.raw ?? scalar(raw),
      path:namedOriginal?.physicalPath ?? actual?.path ?? originalPath};
  };
  const offered = assessSportsCardOfferedProduct({ title, description, raw: candidate, category:'sports_cards' });
  const named = (field: SportsCardMetadataField) => assessSportsCardMetadataField({field,target:{},candidate:input,category:'sports_cards'});
  const sport = named('sport');
  const ownItemType = originals.find(o => key(o.originalField) === 'itemtype' && meaningfulMetadataText(o.rawScalar))?.rawScalar
    ?? (offered.form !== 'unknown' ? offered.form : undefined);
  const ownFormat = originals.find(o => /^(?:productformat|format)$/.test(key(o.originalField)))?.rawScalar;
  const memberGrade = offered.form === 'card_set' && /\b(?:with|including|includes?|featuring|w\s*\/)\b[\s\S]*\b(?:PSA|BGS|SGC|CGC)\b/i.test(title);
  const explicitTypes = originals.filter(o => key(o.originalField) === 'itemtype').map(o => meaningfulMetadataText(o.rawScalar)).filter(Boolean);
  const unopenedCompanyScope = (candidate.category === undefined || key(String(candidate.category)) === 'sportscards')
    && !explicitTypes.some(type => !/unopened|box_set|sealed_box|bundle|product/i.test(type))
    && (/unopened|box_set|sealed_box|bundle|product/i.test(String(ownItemType ?? '')) || offered.form === 'unopened_product');

  return function resolve(fieldKey: string, fallbackValue = 'Unknown'): SportsCardComparisonResolution {
    const field = FIELD.get(key(fieldKey)) ?? fieldKey;
    const aliases = field === 'authenticationCompany' && unopenedCompanyScope ? COMPANY_ALIASES : ALIASES[field] ?? [fieldKey];
    const labels = new Set(aliases.flatMap(alias => [key(alias),`custom${key(alias)}`]));
    let own = originals.filter(o => labels.has(o.normalizedLookupLabel));
    // A same-record Other/custom selector remains a selector, not a literal fact.
    own = own.filter(o => meaningfulMetadataText(o.rawScalar));
    const originalValue = own.length ? scalar(own[0].rawScalar) : 'Unknown';
    let observations = own.map(o => observation(field, meaningfulMetadataText(o.rawScalar),o.rawScalar,o.physicalPath,'structured'));
    let value: string | null = null;
    let rejectedOriginalCompany = false;
    const result: { state: SportsCardComparisonResolution['state'] } = {state:'missing'};
    let reason = 'No supported candidate-owned evidence';
    const complete = (resolved: string | null, conflict: boolean, uncertain: boolean, evidence: SportsCardResolutionObservation[]) => {
      observations = evidence;
      value = resolved;
      result.state = conflict ? 'conflicted' : uncertain ? 'ambiguous' : resolved ? 'resolved' : observations.length ? 'ambiguous' : 'missing';
      reason = conflict ? 'Independent candidate claims conflict' : uncertain ? 'Invalid, ambiguous or unresolved candidate evidence'
        : resolved ? 'Resolved from candidate-owned field evidence' : observations.length ? 'No safely resolved field value' : reason;
    };
    if (['manufacturer','sport','gradingCompany','player','setName'].includes(field)) {
      const a = memberGrade && field === 'gradingCompany'
        ? assessSportsCardMetadataField({field:'gradingCompany',target:{},candidate:{...input,title:''},category:'sports_cards'}) : named(field as SportsCardMetadataField);
      const titleGradeClaims = field === 'gradingCompany' ? readSportsCardGradeObservationsFromTitle(title).filter(o => o.subject === 'card' && o.comparable && !o.comparable.qualifierUncertain) : [];
      const supported = a.candidateObservations.filter(o => meaningfulMetadataText(o.raw) && (field !== 'gradingCompany' || o.sourceChannel !== 'title' || titleGradeClaims.some(claim => claim.grader === o.canonical)));
      const hasValue = supported.some(o => o.canonical === a.candidateValue && !o.unresolved);
      complete(hasValue ? a.candidateValue : null,a.candidateConflicted,a.truncated || supported.some(o => o.unresolved),supported.map(o => observation(field,o.canonical ?? '',o.raw,o.physicalPath,o.sourceChannel)));
    } else if (field === 'grade') {
      const a = assessSportsCardGrade(input);
      const setMember = memberGrade;
      const c = a.comparable;
      const grade = c ? `${c.designation ? c.designation + ' ' : ''}${c.numeric}${c.plus ? '+' : ''}${c.qualifiers.length ? ' ' + c.qualifiers.join(' ') : ''}` : null;
      complete(grade,a.state === 'conflicted',a.truncated || setMember || a.state !== 'known' && a.observations.some(o => o.subject === 'card' || o.subject === 'unknown'),a.observations.filter(o => o.subject !== 'autograph').map(o => observation(field,o.grade,o.raw,o.physicalPath,o.sourceChannel)));
    } else if (field === 'cardNumber') {
      const a = assessSportsCardNumber(input);
      complete(a.number,a.state === 'conflicted',a.truncated || a.state === 'unknown' && a.observations.length > 0,a.observations.map(o => observation(field,o.value ?? '',o.raw,o.physicalPath,o.sourceChannel)));
    } else if (field === 'rookieCard') {
      const a = assessSportsCardRookie(input);
      complete(booleanDisplay(a.state),a.state === 'conflicted',a.truncated || a.state === 'unknown' && a.observations.length > 0,a.observations.map(o => observation(field,booleanDisplay(o.state ?? ''),o.raw,o.physicalPath,o.source)));
    } else if (field === 'isGraded') {
      const identities = originals.filter(o => /^(?:setname|series|productname)$/.test(o.normalizedLookupLabel)).map(o => o.rawScalar);
      const a = determineExplicitGradingState(input,{category:'sports_cards',title:memberGrade ? '' : title,itemType:ownItemType,productFormat:ownFormat,identityValues:identities});
      complete(a.state === 'graded' ? 'Yes' : a.state === 'raw' ? 'No' : null,a.state === 'conflicted',Boolean(a.truncated) || a.state === 'unknown' && a.observations.some(o => o.kind === 'explicit' && meaningfulMetadataText(o.value) !== ''),a.observations.filter(o => meaningfulMetadataText(o.value) && !(o.state === 'unknown' && o.kind === 'grader' && /^BBCE$/i.test(o.value))).map(o => observation(field,o.state === 'graded' ? 'Yes' : o.state === 'raw' ? 'No' : '',o.value,o.field,o.source)));
    } else if (field === 'autograph' || field === 'factorySealed') {
      const a = (field === 'autograph' ? assessSportsCardAutograph : assessSportsCardSeal)({title,description,raw:input,category:'sports_cards'});
      complete(booleanDisplay(a.state),a.conflicted,a.truncated || a.uncertain,a.witnesses.filter(o => o.subject === 'offered_item' || o.disposition === 'uncertain' || o.disposition === 'unsupported').map(o => observation(field,booleanDisplay(o.state),o.rawScalar,o.physicalPath,o.sourceChannel)));
    } else if (field === 'year') {
      const evidence = [...own.map(o => ({text:meaningfulMetadataText(o.rawScalar),path:o.physicalPath,channel:'structured'})),...facts.filter(f => f.field === field).map(f => ({text:f.value,path:f.path,channel:'description'})),{text:title,path:'title',channel:'title'}];
      const claims: {years:number[];observation:SportsCardResolutionObservation}[] = [];
      let uncertain = false;
      for (const e of evidence) {
        const spans = sportsCardSeasonSpans(e.text);
        let view = e.text;
        for (const span of [...spans].reverse()) {
          view = view.slice(0,span.start) + ' '.repeat(span.end-span.start) + view.slice(span.end);
          const range = `${span.years[0]}-${String(span.years[1]).slice(-2)}`;
          claims.push({years:span.years,observation:observation(field,range,e.text.slice(span.start,span.end),e.path,e.channel)});
          if (!['Hockey','Basketball'].includes(sport.candidateValue ?? '') || sport.candidateConflicted || sport.truncated) uncertain = true;
        }
        const years = [...view.matchAll(/\b(?:17|18|19|20)\d{2}\b/g)];
        if (e.channel !== 'structured' && /\b(?:auction|sold|sale|date|listed|certification|certificate|serial|print\s*run|possibly|maybe|not)\b|[$£€]\s*\d/i.test(e.text)) {
          if (years.length || spans.length) uncertain = true;
        }
        for (const match of years) claims.push({years:[Number(match[0])],observation:observation(field,match[0],e.channel === 'description' ? e.text : match[0],e.path,e.channel)});
        if (e.channel !== 'title' && !/^\s*(?:\d{4}|(?:18|19|20)\d{2}\s*(?:[-/–—]|to)\s*\d{2,4})\s*$/i.test(e.text)) uncertain = true;
        if (/\b(?:18|19|20)\d{2}\s*(?:[-/–—]|to)\s*\d{2,4}\b/i.test(view)) uncertain = true;
      }
      const ranges = claims.filter(c => c.years.length === 2);
      const selected = ranges[0] ?? claims[0];
      const conflict = Boolean(selected && claims.some(c => c.years.some(year => !selected.years.includes(year))));
      complete(selected?.observation.value ?? null,conflict,uncertain,claims.map(c => c.observation));
    } else if (field === 'itemType') {
      complete(offered.form === 'unknown' ? null : display(offered.form),offered.conflicted,offered.truncated || offered.status !== 'established',offered.witnesses.filter(w => w.form).map(w => observation(field,display(w.form!),w.raw,w.path,w.channel)));
    } else if (field === 'productFormat' || field === 'productType' || field === 'setType') {
      const captures: SportsCardResolutionObservation[] = [];
      const normalize = (text: string) => field === 'productFormat' ? sportsCardProductFormat(text) : field === 'setType' ? /^(?:factory[ _-]*set)$/i.test(text) ? 'factory_set' : text.toLowerCase().replace(/[ _-]+/g,'_') : text.toLowerCase().replace(/[ _-]+/g,'_');
      own.forEach(o => captures.push(observation(field,normalize(scalar(o.rawScalar)) ?? '',o.rawScalar,o.physicalPath,'structured')));
      facts.filter(f => f.field === field).forEach(f => captures.push(observation(field,normalize(f.value) ?? '',f.raw,f.path,'description')));
      const pattern = field === 'productFormat' ? /\b(?:rack\s*pack|box|pack|case)\b/gi : field === 'productType' ? /\b(?:wax(?=[\s-]+(?:box|pack|case)\b)|hobby|jumbo|retail|blaster|mega|hanger|cello|rack)\b/gi : /\bfactory\s+set\b/gi;
      const matches = title.length <= 20000 ? [...title.matchAll(pattern)] : [];
      let unsafe = offered.conflicted || offered.truncated;
      if (matches.length && (field === 'setType' ? offered.form !== 'card_set' : offered.form !== 'unopened_product')) unsafe = true;
      for (const m of matches) {
        if (/\b(?:not|no|without|possibly|maybe|from|reference|with)\b[^.;!?]{0,48}$/i.test(title.slice(Math.max(0,m.index!-60),m.index!)) || /^\s*\?/.test(title.slice(m.index!+m[0].length))) unsafe = true;
        captures.push(observation(field,normalize(m[0]) ?? '',m[0],'title','title'));
      }
      const values = [...new Set(captures.map(o => o.value).filter(Boolean))];
      complete(values.length === 1 ? display(values[0]) : null,values.length > 1,unsafe || captures.some(o => !o.value),captures);
    } else if (field === 'authenticationCompany') {
      const companyFields = new Set(aliases.map(key));
      const captures = [...observations,...facts.filter(f => companyFields.has(key(f.field))).map(f => observation(field,f.value,f.raw,f.path,'description'))];
      const accepted: string[] = [];
      let unsafe = false;
      // Scope is candidate-owned only; the empty target supplies no company or
      // paired seal. Reuse established normalization/manufacturer rejection.
      const context = unopenedCompanyScope ? 'category=sports_cards;itemType=unopened_product' : '';
      for (const capture of captures) {
        const a = assessSportsCardCertificationSeal(context,{authenticationCompany:capture.value,title:''});
        if (a.ignoredCandidateManufacturers.length) {
          capture.value = '';
          if (capture.raw === originalValue) rejectedOriginalCompany = true;
        } else if (a.candidateCompany) {
          capture.value = a.candidateCompany.company.toUpperCase();
          accepted.push(capture.value);
        } else unsafe = true;
      }
      const titleInput = title.length <= 20000 ? title : '';
      const company = titleCertificationCompany(titleInput,{category:'sports_cards',itemType:ownItemType,productFormat:ownFormat});
      if (company) { accepted.push(company); captures.push(observation(field,company,company,'title','title')); }
      if (unopenedCompanyScope) {
        for (const claim of readSportsCardGradeObservationsFromTitle(titleInput).filter(o => o.subject === 'card' && o.comparable && !o.comparable.qualifierUncertain && o.grader)) {
          accepted.push(claim.grader!.toUpperCase());
          captures.push(observation(field,claim.grader!.toUpperCase(),claim.raw,'title','title'));
        }
      }
      if (!company && unopenedCompanyScope && /\bBBCE\b/i.test(title)) unsafe = true;
      const values = [...new Set(accepted)];
      complete(values.length === 1 ? values[0] : null,values.length > 1,unsafe,captures);
      if (captures.some(o => !o.value && o.raw)) reason += '; known manufacturer values rejected as authentication evidence';
    } else if (field === 'serialNumbered' || field === 'fromASealedCase') {
      const captures = [...observations,...facts.filter(f => f.field === field).map(f => observation(field,f.value,f.raw,f.path,'description'))];
      const values: string[] = [];
      let unsafe = false;
      for (const o of captures) {
        const original = originals.find(original => original.physicalPath === o.path && scalar(original.rawScalar) === o.raw);
        const originalField = original?.normalizedLookupLabel ?? key(o.raw.split(/[:=]/)[0]);
        const numericSerialField = field === 'serialNumbered' && /^(?:serialnumber|printrun)$/.test(originalField);
        const printRun = numericSerialField && originalField === 'printrun';
        const state = numericSerialField ? null : metadataBooleanState(o.value);
        if (state) values.push(booleanDisplay(state));
        else if (field === 'serialNumbered' && (/^(?:\d{1,6}\s*\/\s*\d{1,7}|\/\s*\d{1,7})$/.test(o.value)
          || printRun && /^\d{1,7}$/.test(o.value) && Number(o.value) > 0)) { values.push('Yes'); o.value = 'Yes'; }
        else unsafe = true;
      }
      if (field === 'serialNumbered') {
        const a = assessSportsCardSerialFromTitle(withoutSportsCardCenteringNotation(title));
        a.witnesses.forEach(w => { values.push(booleanDisplay(w.state)); captures.push(observation(field,booleanDisplay(w.state),w.raw,'title','title')); });
        if (a.state === 'conflicted') unsafe = true;
        // Same explicit-status grammar used by the native serial assessor.
        if (title.length <= 20000) for (const match of title.matchAll(/\bserial(?:ly)?[-\s]+numbered\b/gi)) {
          const before = title.slice(Math.max(0,match.index!-48),match.index!).split(/[.;!?]/).at(-1) ?? '';
          const after = title.slice(match.index!+match[0].length,match.index!+match[0].length+24);
          if (/\b(?:not|never|non|no|without|possibly|maybe|if|like|reference|style)\b[^.!?;]{0,40}$/i.test(before)
            || /^\s*(?:\?|(?:unknown|uncertain|style)\b)/i.test(after)) continue;
          values.push('Yes'); captures.push(observation(field,'Yes',match[0],'title','title'));
        }
      } else if (title.length <= 20000) {
        // Established FASC title grammar only; no generic description scan.
        for (const match of title.matchAll(/\b(?:not\s+)?(?:FASC|from\s+(?:a\s+)?sealed\s+case)\b/gi)) {
          const before = title.slice(Math.max(0,match.index!-48),match.index!);
          const after = title.slice(match.index!+match[0].length);
          if (/\b(?:no|never|without|possibly|maybe|if|like|reference|style|sure)\b[^.!?;]{0,40}$/i.test(before)
            || /^\s*(?:\?|(?:unknown|uncertain|style)\b)/i.test(after)) { unsafe = true; continue; }
          const state = /^not\b/i.test(match[0]) ? 'No' : 'Yes';
          values.push(state); captures.push(observation(field,state,match[0],'title','title'));
        }
      }
      const unique = [...new Set(values)];
      complete(unique.length === 1 ? unique[0] : null,unique.length > 1,unsafe,captures);
    } else {
      // Unsupported title identity extraction is intentionally absent. A target
      // token match or a score award is not a candidate-owned product/player.
      const supplied = observations.map(o => o.value);
      complete(supplied[0] ?? null,new Set(supplied.map(value => value.toLowerCase())).size > 1,false,observations);
      if (!own.length && meaningfulMetadataText(fallbackValue) && field !== 'productName') {
        // Existing non-inferred metadata display fields retain their value; the
        // caller supplies this only for fields outside the supported alias map.
        if (!ALIASES[field]) complete(fallbackValue,false,false,[observation(field,fallbackValue,fallbackValue,field,'structured')]);
      }
    }
    // Truncation/unsupported evidence must not be converted into missing and
    // filled by an otherwise readable neighboring title or description fact.
    const invalidField = bounds.invalid.has(field) || field === 'authenticationCompany' && unopenedCompanyScope && [...bounds.invalid].some(name => COMPANY_ALIASES.includes(name));
    if (bounded || bounds.malformed || namedOriginals.malformed || invalidField || facts.some(f => f.field === field && !meaningfulMetadataText(f.value))) {
      if (result.state !== 'conflicted') result.state = 'ambiguous';
      reason = bounded ? 'Bounded evidence read; unvisited claims cannot be assumed to agree' : bounds.malformed || namedOriginals.malformed ? 'Malformed metadata wrapper' : 'Unsupported or unreadable deciding field';
    }
    const ranked = [...observations].sort((a,b) => ['metadata','description','title','policy'].indexOf(a.source)-['metadata','description','title','policy'].indexOf(b.source));
    const selected = ranked.find(o => o.value && (result.state === 'resolved'));
    const finalValue = originalValue !== 'Unknown' && !(rejectedOriginalCompany && result.state === 'resolved') ? originalValue : result.state === 'resolved' && value ? value : originalValue;
    if (originalValue.length > DISPLAY_LIMIT || finalValue.length > DISPLAY_LIMIT) {
      if (result.state !== 'conflicted') result.state = 'ambiguous';
      reason = 'Bounded comparison display; complete original remains in provider records';
    }
    return {state:result.state,source:result.state === 'resolved' ? selected?.source ?? null : null,originalValue:originalValue.slice(0,DISPLAY_LIMIT),value:finalValue.slice(0,DISPLAY_LIMIT),
      observations:ranked.slice(0,24).map(o => ({...o,raw:o.raw.slice(0,512),value:o.value.slice(0,512),path:o.path.slice(0,240)})),reason};
  };
}
