import { meaningfulMetadataText, readMetadataValue } from './testAiMetadataValues';
import { isUsCoinDenominationCountry } from './testAiCoinDenomination';

export type CoinIdentityStatus = 'match' | 'different' | 'unknown';
export type CoinIdentityWitness = { field: string; value: string; source: 'structured' | 'title' };
export type CoinCoreIdentity = { family: string; form: string; label: string; generic?: boolean };
export const COIN_IDENTITY_ALIASES = ['series', 'coinSeries', 'coinType', 'coin', 'type', 'name', 'subject'] as const;
const SUBTYPE_ALIASES = ['coinSubtype', 'subtype', 'typeNumber'];
const normalize = (value: unknown) => meaningfulMetadataText(value).normalize('NFKC').toLowerCase().replace(/[_‐‑‒–—―-]+/g, ' ').replace(/⁄/g, '/').replace(/\s+/g, ' ').trim();
const FAMILIES: readonly [RegExp, string][] = [
  [/\bindian\s*head\b/g, 'Indian Head'], [/\b(?:walking\s+liberty|liberty\s+walking)\b/g, 'Walking Liberty'],
  [/\bstanding\s+liberty\b/g, 'Standing Liberty'], [/\bflying\s+eagle\b/g, 'Flying Eagle'],
  [/\bmorgan\b/g, 'Morgan'], [/\bpeace\b/g, 'Peace'], [/\bbuffalo\b/g, 'Buffalo'],
  [/\bmercury\b/g, 'Mercury'], [/\bfranklin\b/g, 'Franklin'], [/\blincoln\b/g, 'Lincoln'],
  [/\bwashington\b/g, 'Washington'], [/\bjefferson\b/g, 'Jefferson'], [/\broosevelt\b/g, 'Roosevelt'],
  [/\bkennedy\b/g, 'Kennedy'], [/\bbarber\b/g, 'Barber'],
  // Silver/Gold are composition qualifiers, not separate Eagle series. The
  // explicit composition comparison remains responsible for Silver versus
  // Gold conflicts; this keeps Eagle Dollar and Silver Eagle Dollar eligible
  // for visual review when composition is not contradictory.
  [/\b(?:american\s+)?(?:(?:silver|gold)\s+)?eagle\b/g, 'Eagle'], [/\bliberty\b/g, 'Liberty'],
];
const LABELS: Record<string, string> = { cent: 'Cent', nickel: 'Nickel', dime: 'Dime', quarter: 'Quarter', 'half dollar': 'Half Dollar', dollar: 'Dollar' };
function negated(text: string, index: number): boolean {
  return /\b(?:not|no|except|excluding|without)(?:\s+(?:a|an|the))?\s*$/.test(text.slice(Math.max(0, index - 40), index));
}

/** Exact complete-series alias only; never sorts arbitrary names or erases qualifiers. */
export function isWalkingLibertySeries(value: unknown): boolean {
  return /^(?:walking liberty|liberty walking)$/.test(normalize(value));
}

/** Keep the actual unnegated title spelling as the selected Variety witness. */
export function walkingLibertySeriesFromTitle(value: unknown): string {
  const text = meaningfulMetadataText(value);
  if (!text || text.length > 4096) return '';
  for (const match of text.matchAll(/\b(?:walking\s+liberty|liberty\s+walking)\b/gi)) {
    if (!negated(text.toLowerCase(), match.index!)) return match[0];
  }
  return '';
}

/** Only explicit Type N/I/II/III claims. Bare year, quantity, VAM and Variety N are not Type claims. */
export function coinSubtypeValues(value: unknown): string[] {
  const text = normalize(value);
  if (!text || text.length > 4096) return [];
  const values: string[] = [];
  for (const match of text.matchAll(/\btype\s*(?:#\s*)?(\d{1,3}|iii|ii|iv|vi|v|i)\b/g)) {
    if (negated(text, match.index!)) continue;
    const number = ({ i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6' } as Record<string, string>)[match[1]] ?? String(Number(match[1]));
    if (number !== '0' && !values.includes(number)) values.push(number);
  }
  return values;
}

/** The name and each separate denomination are scanned independently; VAM 2 + Dollar is never 2 Dollar. */
function forms(text: string, denomination: string, country: unknown): string[] {
  const observed: string[] = [];
  const add = (form: string) => { if (!observed.includes(form)) observed.push(form); };
  if (isUsCoinDenominationCountry(country) && /^(?:1(?:\.0+)?|1d)$/.test(normalize(denomination))) add('dollar');
  const amountForm = (amount: string, unit: string) => {
    const value = amount.replace(/\s+/g, ' ').trim();
    if (/^(?:c|¢|cent|penny)$/.test(unit)) {
      if (/^(?:1(?:\.0+)?|one)$/.test(value)) return 'cent';
      return ({ '5': 'nickel', '10': 'dime', '25': 'quarter', '50': 'half dollar' } as Record<string, string>)[value] ?? `${value} cent`;
    }
    if (unit === 'dollar') {
      if (/^(?:1(?:\.0+)?|one)$/.test(value)) return 'dollar';
      if (/^(?:half|1\/2|0\.50?)$/.test(value)) return 'half dollar';
      if (/^(?:quarter|1\/4|0\.25)$/.test(value)) return 'quarter';
    }
    return `${value} ${unit}`;
  };
  for (const original of [text, normalize(denomination)]) {
    // Explicit sales-price phrases are not denomination evidence. Preserve all
    // other tokens (including a genuine Dollar elsewhere in the same title).
    const scan = original.replace(/\b(?:asking|price|priced(?:\s+at)?|costs?|offer(?:ed)?(?:\s+at)?|for sale(?:\s+at)?|only)\s*[:=]?\s*[$£€]?\s*\d+(?:[.,]\d+)?(?:\s*(?:usd|dollars?|cents?))?\b/g, match => ' '.repeat(match.length))
      .replace(/\b(?:copper nickel|nickel copper)\b/g, match => ' '.repeat(match.length));
    const occupied: [number, number][] = [];
    const record = (match: RegExpMatchArray, form: string) => {
      occupied.push([match.index!, match.index! + match[0].length]);
      if (!negated(scan, match.index!)) add(form);
    };
    const amounts = /(?<![a-z0-9.,/$£€])((?:\d{1,3}\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred|half|quarter))\s*(cents?|c|¢|penn(?:y|ies)|dollars?|pesos?|onzas?|euros?)(?![a-z0-9]|[.,]\d)/g;
    for (const match of scan.matchAll(amounts)) {
      const unit = /^(?:penny|pennies)$/.test(match[2]) ? 'penny' : match[2].replace(/s$/, '');
      record(match, amountForm(match[1], unit));
    }
    // An explicit malformed numeric unit must not fall back to a convenient
    // bare denomination word; it is not evidence for any supported face value.
    for (const match of scan.matchAll(/\b\d+[.,/]\.[\d.,/]*\s*(?:cents?|dollars?|pesos?|onzas?|euros?)\b/g)) record(match, 'unresolved explicit unit');
    for (const match of scan.matchAll(/\b(?:small cent|large cent|half dime|half dollar|quarter dollar|cent|penny|nickel|dime|quarter|dollar)\b/g)) {
      if (occupied.some(([start, end]) => match.index! >= start && match.index! < end)) continue;
      const form = match[0] === 'small cent' ? isUsCoinDenominationCountry(country) ? 'cent' : ''
        : match[0] === 'penny' ? isUsCoinDenominationCountry(country) ? 'cent' : ''
        : match[0] === 'quarter dollar' ? 'quarter' : match[0];
      if (form) record(match, form);
    }
    // Only the complete $1 face-value spelling, not $1.50/$1.99 or an asking
    // price, can supply a dollar form. Other currency prices stay informational.
    for (const match of scan.matchAll(/\$\s*1(?:\.0+)?(?![\d.,])\b/g)) record(match, 'dollar');
  }
  return observed;
}

/** Core names are finite supported series + explicit unit. No date-to-type or fuzzy substring inference. */
export function parseCoinCoreIdentities(value: unknown, denomination: unknown = '', country: unknown = ''): CoinCoreIdentity[] {
  const text = normalize(value), unit = meaningfulMetadataText(denomination);
  if (!text || text.length > 4096 || unit.length > 512) return [];
  const identities: CoinCoreIdentity[] = [];
  let remaining = text;
  for (const [pattern, family] of FAMILIES) {
    pattern.lastIndex = 0;
    const matches = [...remaining.matchAll(pattern)];
    if (!matches.length) continue;
    // Equal-length masking preserves original offsets for negation checks and
    // prevents Walking Liberty becoming bare Liberty; Eagle composition
    // qualifiers are intentionally normalized to the same Eagle family.
    remaining = remaining.replace(pattern, match => ' '.repeat(match.length));
    if (matches.every(match => negated(text, match.index!))) continue;
    const units = forms(text, unit, country);
    if (!units.length && /^(?:Silver|Gold) Eagle$/.test(family)) identities.push({ family, form: 'bullion', label: family });
    else for (const form of units.length ? units : ['']) identities.push({ family, form, label: `${family}${form ? ` ${LABELS[form] ?? form}` : ''}` });
  }
  if (identities.length) return identities;
  const generic = text.replace(/\b(?:antique|vintage|rare|scarce|collectible|collectable|beautiful|nice|coin|coins|graded|pcgs|ngc)\b/g, ' ')
    .replace(/\b\d{4}\b/g, ' ').replace(/\btype\s*(?:#\s*)?(?:\d{1,3}|iii|ii|iv|vi|v|i)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!generic || /^(?:silver|gold|bronze|copper|nickel|cent|dollar|item|raw|ungraded|unknown)$/.test(generic)) return [];
  return [{ family: generic, form: '', label: generic, generic: true }];
}

export function compareCoinCoreIdentities(left: CoinCoreIdentity | undefined, right: CoinCoreIdentity | undefined): CoinIdentityStatus {
  if (!left || !right) return 'unknown';
  if (left.generic || right.generic) return left.generic && right.generic && left.family === right.family ? 'match' : 'unknown';
  if (left.family !== right.family) return 'different';
  if (left.form && right.form) return left.form === right.form ? 'match' : 'different';
  return 'unknown';
}

/** Variety display/scoring equivalence for U.S. Eagle wording only. */
export function isUsCoinEagleVarietyEquivalent(left: unknown, right: unknown, country: unknown): boolean {
  if (!isUsCoinDenominationCountry(country)) return false;
  const eagleVariety = (value: unknown) => /^(?:american\s+)?(?:(?:silver|gold)\s+)?eagle$/.test(normalize(value));
  return eagleVariety(left) && eagleVariety(right);
}

/** Bounded explicit identity qualifiers; missing qualifiers are neutral, contrary claims are not. */
function qualifiers(value: unknown): { field: string; value: string }[] {
  const text = normalize(value); if (!text || text.length > 4096) return [];
  const result: { field: string; value: string }[] = [];
  for (const [field, pattern] of [
    ['VAM', /\bvam\s*#?\s*(\d+[a-z]*(?:\.\d+[a-z]*)?)\b/g],
    ['FS', /\bfs\s*#?\s*(\d+[a-z]*)\b/g],
    ['composition', /\b(copper nickel|nickel copper|bronze|silver|gold|copper|clad)\b/g],
    ['strike', /\b(reverse proof|proof|business strike)\b/g],
  ] as const) for (const match of text.matchAll(pattern)) {
    if (negated(text, match.index!)) continue;
    const observed = match[1] === 'nickel copper' ? 'copper nickel' : match[1];
    if (!result.some(item => item.field === field && item.value === observed)) result.push({ field, value: observed });
  }
  return result;
}

const WRAPPERS = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata', 'fullitemdetails', 'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
const fieldKey = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const ACCEPTED = new Map([...COIN_IDENTITY_ALIASES, 'variety', 'varietyName', 'denomination', 'coinDenomination', ...SUBTYPE_ALIASES].map(alias => [fieldKey(alias), alias]));

/** Independent bounded raw facts prevent preferred structured projections from hiding a contrary alias. */
export function coinIdentityObservations(record: unknown): CoinIdentityWitness[] {
  const observations: CoinIdentityWitness[] = [], seen = new WeakSet<object>(); let remaining = 2048;
  const add = (field: string, raw: unknown) => {
    for (const value of Array.isArray(raw) ? raw.slice(0, 256) : [raw]) {
      if (remaining-- <= 0 || observations.length >= 512) break;
      const text = meaningfulMetadataText(value);
      if (text && text.length <= 4096 && !observations.some(w => w.field === field && w.value === text)) observations.push({ field, value: text, source: 'structured' });
    }
  };
  function visit(value: unknown, depth: number): void {
    if (depth > 6 || remaining-- <= 0) return;
    if (typeof value === 'string') { if (value.length <= 200000 && /^\s*[\[{]/.test(value)) try { visit(JSON.parse(value), depth + 1); } catch { /* malformed wrapper is not a fact */ } return; }
    if (!value || typeof value !== 'object' || seen.has(value)) return; seen.add(value);
    if (Array.isArray(value)) { for (const child of value.slice(0, 256)) visit(child, depth + 1); return; }
    const object = value as Record<string, unknown>, label = readMetadataValue(object, ['name', 'key', 'label', 'propertyName']);
    const labelField = ACCEPTED.get(fieldKey(label));
    if (labelField) for (const name of ['value', 'values', 'propertyValue']) if (object[name] != null) add(labelField, object[name]);
    for (const [name, child] of Object.entries(object).slice(0, 512)) {
      const field = ACCEPTED.get(fieldKey(name));
      if (field && !(depth === 0 && field === 'name')) add(field, /^other$/i.test(String(child)) ? readMetadataValue(object, [name]) : child);
      if (WRAPPERS.has(fieldKey(name))) visit(child, depth + 1);
    }
  }
  visit(record, 0); return observations;
}

export type CoinIdentityAssessment = {
  status: CoinIdentityStatus; target?: CoinCoreIdentity; candidate?: CoinCoreIdentity;
  structuredValue: string; titleValue: string; structuredStatus: CoinIdentityStatus; titleStatus: CoinIdentityStatus;
  evidence: CoinIdentityWitness[]; subtypeTarget: string; subtypeCandidate: string; subtypeTitle: string; subtypeStatus: CoinIdentityStatus;
  conflict?: { field: string; targetValue: string; candidateValue: string; reason: string };
};

export function assessSingleCoinIdentity(targetDetails: Record<string, unknown>, targetTitle: unknown, listing: Record<string, unknown>, candidateTitle: unknown, country: unknown): CoinIdentityAssessment {
  const targetFacts = coinIdentityObservations({ itemDetails: targetDetails });
  const candidateFacts = coinIdentityObservations(listing);
  const names = (facts: CoinIdentityWitness[]) => facts.filter(w => (COIN_IDENTITY_ALIASES as readonly string[]).includes(w.field))
    .sort((a, b) => (COIN_IDENTITY_ALIASES as readonly string[]).indexOf(a.field) - (COIN_IDENTITY_ALIASES as readonly string[]).indexOf(b.field));
  const targetNames = names(targetFacts), candidateNames = names(candidateFacts);
  const varietyNames = (facts: CoinIdentityWitness[]) => facts.filter(w => /^(?:variety|varietyName)$/.test(w.field));
  const units = (facts: CoinIdentityWitness[]) => facts.filter(w => /^(?:denomination|coinDenomination)$/.test(w.field));
  const targetUnits = units(targetFacts), candidateUnits = units(candidateFacts);
  const targetUnit = targetUnits[0];
  const targetPrimary = targetNames[0]?.value ?? meaningfulMetadataText(targetTitle);
  const primaryCores = parseCoinCoreIdentities(targetPrimary, targetUnit?.value, country);
  const targetTitleCores = parseCoinCoreIdentities(targetTitle, targetUnit?.value, country);
  const primary = primaryCores[0];
  const targetCore = primary && (!primary.generic || targetNames.length) ? (primary.form ? primary : targetTitleCores.find(core => core.family === primary.family && core.form) ?? primary)
    : targetTitleCores[0];
  const withUnits = (value: string, allUnits: CoinIdentityWitness[]) => (allUnits.length ? allUnits : [undefined]).flatMap(unit => parseCoinCoreIdentities(value, unit?.value, country));
  const structured = candidateNames.flatMap(w => (candidateUnits.length ? candidateUnits : [undefined])
    .flatMap(unit => parseCoinCoreIdentities(w.value, unit?.value, country).map(core => ({ core, witness: w, unit }))));
  const varietyCores = varietyNames(candidateFacts).flatMap(w => withUnits(w.value, candidateUnits).map(core => ({ core, witness: w })));
  const titleCores = parseCoinCoreIdentities(candidateTitle, '', country);
  const targetCores = [...[...targetNames, ...varietyNames(targetFacts)].flatMap(w => withUnits(w.value, targetUnits)), ...withUnits(meaningfulMetadataText(targetTitle), targetUnits)];
  // Supplemental title+unit and variety facts are conflict-only, never invented
  // structured core award witnesses or evidence for a missing denomination.
  const supplemental = candidateUnits.flatMap(unit => parseCoinCoreIdentities(candidateTitle, unit.value, country));
  const contrary = [...targetCores.map(core => ({ core, target: true, field: 'coinTitleSeriesType' })), ...[...structured, ...varietyCores].map(value => ({ core: value.core, target: false, field: value.witness.field })), ...titleCores.map(core => ({ core, target: false, field: 'coinTitleSeriesType' })), ...supplemental.map(core => ({ core, target: false, field: 'denomination' }))]
    .find(value => compareCoinCoreIdentities(targetCore, value.core) === 'different'
      || (targetCore?.generic && targetNames.length && !value.target && value.core.generic
        && (COIN_IDENTITY_ALIASES as readonly string[]).includes(value.field) && targetCore.family !== value.core.family));
  const qualifierClaims = (facts: CoinIdentityWitness[], title: unknown) => [...facts.filter(w => [...COIN_IDENTITY_ALIASES, 'variety', 'varietyName'].includes(w.field as typeof COIN_IDENTITY_ALIASES[number])).flatMap(w => qualifiers(w.value)), ...qualifiers(title)];
  const targetQualifiers = qualifierClaims(targetFacts, targetTitle), candidateQualifiers = qualifierClaims(candidateFacts, candidateTitle);
  const firstQualifier = new Map<string, { field: string; value: string }>();
  let qualifierConflict: { left: { field: string; value: string }; right: { field: string; value: string } } | undefined;
  for (const right of [...targetQualifiers, ...candidateQualifiers]) {
    const left = firstQualifier.get(right.field);
    if (left && left.value !== right.value) { qualifierConflict = { left, right }; break; }
    firstQualifier.set(right.field, right);
  }
  const subtypeFrom = (facts: CoinIdentityWitness[], title: unknown) => [...new Set([...facts.flatMap(w => SUBTYPE_ALIASES.includes(w.field)
    ? coinSubtypeValues(/^\d{1,3}$/.test(w.value) ? `Type ${w.value}` : w.value) : coinSubtypeValues(w.value)), ...coinSubtypeValues(title)])];
  const targetTypes = subtypeFrom(targetFacts, targetTitle), candidateTypes = subtypeFrom(candidateFacts, candidateTitle);
  const subtypeStatus: CoinIdentityStatus = targetTypes.length > 1 || candidateTypes.length > 1 || (targetTypes.length && candidateTypes.length && targetTypes[0] !== candidateTypes[0]) ? 'different'
    : targetTypes.length && candidateTypes.length ? 'match' : 'unknown';
  const structuredMatch = structured.find(value => compareCoinCoreIdentities(targetCore, value.core) === 'match');
  const titleMatch = titleCores.find(core => compareCoinCoreIdentities(targetCore, core) === 'match');
  const structuredStatus = contrary && !contrary.target || qualifierConflict ? 'different' : structuredMatch ? 'match' : 'unknown';
  const titleStatus = titleCores.some(core => compareCoinCoreIdentities(targetCore, core) === 'different') ? 'different' : titleMatch ? 'match' : 'unknown';
  const chosen = structuredMatch ?? (structured[0] || undefined);
  const evidence = structuredMatch ? [structuredMatch.witness, ...(structuredMatch.unit && !parseCoinCoreIdentities(structuredMatch.witness.value, '', country).some(core => core.form) ? [structuredMatch.unit] : [])]
    : titleMatch ? [{ field: 'coinTitleSeriesType', value: titleMatch.label, source: 'title' as const }] : [];
  const denominationConflict = contrary && targetCore?.family === contrary.core.family && targetCore.form && contrary.core.form && targetCore.form !== contrary.core.form;
  const conflict = contrary ? { field: denominationConflict ? 'denomination' : /^(?:variety|varietyName)$/.test(contrary.field) ? contrary.field : 'coinTitleSeriesType', targetValue: targetCore?.label ?? targetPrimary, candidateValue: contrary.core.label,
    reason: denominationConflict ? 'denomination differs in explicit metadata or title' : 'coin core identity differs in explicit metadata or title' }
    : qualifierConflict ? { field: 'coinTitleSeriesType', targetValue: `${qualifierConflict.left.field} ${qualifierConflict.left.value}`, candidateValue: `${qualifierConflict.right.field} ${qualifierConflict.right.value}`, reason: 'coin core identity qualifier differs in explicit metadata or title' }
    : subtypeStatus === 'different' ? { field: 'coinSubtype', targetValue: targetTypes.map(type => `Type ${type}`).join(' / ') || 'Unknown', candidateValue: candidateTypes.map(type => `Type ${type}`).join(' / ') || 'Unknown', reason: 'coin subtype differs in explicit metadata or title' } : undefined;
  const structuredConflict = structured.some(value => compareCoinCoreIdentities(structured[0]?.core, value.core) === 'different');
  return { status: conflict ? 'different' : structuredMatch || titleMatch ? 'match' : 'unknown', target: targetCore, candidate: chosen?.core ?? titleMatch ?? titleCores[0],
    structuredValue: structuredConflict ? `Conflicted (${[...new Set(structured.map(value => `${value.witness.field}=${value.witness.value}${value.core.form ? ` [${value.core.label}]` : ''}`))].join('; ')})`
      : chosen?.witness.value ?? candidateNames[0]?.value ?? '', titleValue: (titleMatch ?? titleCores.find(core => !core.generic))?.label ?? '',
    structuredStatus, titleStatus, evidence: conflict ? [] : evidence,
    subtypeTarget: targetTypes.map(type => `Type ${type}`).join(' / '), subtypeCandidate: subtypeFrom(candidateFacts, '').map(type => `Type ${type}`).join(' / '), subtypeTitle: coinSubtypeValues(candidateTitle).map(type => `Type ${type}`).join(' / '), subtypeStatus, conflict };
}
