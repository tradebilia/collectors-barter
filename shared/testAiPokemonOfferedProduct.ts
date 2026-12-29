import { meaningfulMetadataText, metadataBooleanState } from './testAiMetadataValues';
import { itemDescriptionForParsing, isItemDescriptionField } from './testAiItemDescription';

export type PokemonOfferedForm = 'single_card' | 'card_set' | 'booster_box' | 'pack' | 'case' | 'multi_item' | 'unknown';
export type PokemonOfferWitness = {
  channel: 'title' | 'description' | 'structured';
  path: string;
  raw: string | number | boolean;
  role: 'form' | 'transaction_quantity' | 'contents' | 'release' | 'reference' | 'restriction';
  quantity?: number;
  unit?: string;
  start?: number;
  end?: number;
};
export type PokemonOfferedProductInput = {
  title?: unknown;
  description?: unknown;
  details?: unknown;
  raw?: unknown;
  originalProviderMetadata?: unknown;
  /** Scope only; never borrow the target's title, product form or quantity. */
  category?: unknown;
  /** Candidate-original product type only. */
  itemType?: unknown;
};
export type PokemonOfferedProductAssessment = {
  form: PokemonOfferedForm;
  transactionQuantity: number | null;
  multiItem: boolean;
  conflicted: boolean;
  completeness: 'complete' | 'partial' | 'unknown';
  packagingOnly: boolean;
  opened: boolean;
  referenceOnly: boolean;
  selector: boolean;
  truncated: boolean;
  malformed: boolean;
  /** Product restrictions are independent of transaction quantity. */
  restrictedProduct: boolean;
  reason: string | null;
  witnesses: PokemonOfferWitness[];
  contents: PokemonOfferWitness[];
  /** Ephemeral, offset-preserving view. Never persist over original text. */
  quantityTitle: string;
};

const keyOf = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const WRAPPERS = new Set('normalizedstructuredmetadata structuredmetadata soldcompsmetadata fullitemdetails itemdetails details itemspecifics localizedaspects specifics aspects metadata rawmetadata raw originalprovidermetadata'.split(' '));
const COUNTS = /^(?:lotquantity|lotsize|quantity|qty|itemcount|numberofitems|numberofboxes|boxcount|numberofproducts|productcount)$/;
const CONTENTS = /^(?:numberofpacks|packsperbox|cardsperpack|cardsperbox|numberofcards|contentscount)$/;
const FORMS = /^(?:itemtype|producttype|form|saleform|configuration)$/;
const FLAGS = /^(?:islot|isset|bundle|isbundle|ismultiitem)$/;
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = '(?:\\d{1,3}(?:,\\d{3})+|\\d+|one|two|three|four|five|six|seven|eight|nine|ten)';
const UNIT = '(?:booster[ -]*)?(?:boxes|box|packs?|cards?|cases?|sets?|items?|products?)';

function integer(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\s*\d+\s*$/.test(value)) return null;
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 1000000 ? quantity : null;
}
function formOf(value: unknown): PokemonOfferedForm | null {
  const valueText = meaningfulMetadataText(value).toLowerCase().replace(/[_/-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:single|single cards?|individual cards?|loose card)$/.test(valueText)) return 'single_card';
  if (/^(?:(?:complete|master|partial|card|trading card) )?set$/.test(valueText)) return 'card_set';
  if (/^(?:(?:sealed|unopened|booster) )?box$/.test(valueText)) return 'booster_box';
  if (/^(?:booster )?packs?$/.test(valueText)) return 'pack';
  if (/^(?:booster )?case$/.test(valueText)) return 'case';
  if (/^(?:lot|collection|bundle|mixed lot|multi item|multi card|multipack|multi pack|assortment)$/.test(valueText)) return 'multi_item';
  return null;
}
function prefix(text: string, start: number): string {
  return text.slice(Math.max(0, start - 140), start).split(/[.;!?\n]/).at(-1) ?? '';
}
function withoutNegatedOpening(text: string): string {
  // These clauses deny opening; retain offsets without turning them into
  // affirmative seal/authentication evidence or erasing a later opened claim.
  return text.replace(/\b(?:not|never)\s+(?:been\s+)?(?:opened|unsealed|resealed|empty)\b|\bno\s+(?:opened|empty)\b/gi,
    match => ' '.repeat(match.length));
}
function reference(text: string, start: number, end: number): boolean {
  return /\b(?:from|in|inside|out\s+of|pulled\s+from|pictured|reference|example|no|not|without|empty|opened|open)\s+(?:[\p{L}\p{N}'-]+\s+){0,7}$/iu.test(prefix(text, start))
    || /^[\s,:()\u2010-\u2015-]*(?:(?:packaging|wrapper|container)\s+)?only\b|^\s*(?:(?:is|are)\s+)?(?:empty|opened|open|unsealed|resealed|not\s+(?:included|offered|for\s+sale)|for\s+(?:reference|display|illustration))/i.test(text.slice(end, end + 100));
}
function actualBox(text: string): boolean {
  return [...text.matchAll(/\b(?:booster[ -]*)?box(?:es)?\b/gi)].some(match => {
    const start = match.index ?? 0, end = start + match[0].length;
    return !reference(text, start, end)
      && !/^\s*(?:break|replacement|art|artwork|image|photo|protector|display\s+case|wrapper|packaging)\b/i.test(text.slice(end))
      && !/\b(?:empty|opened|open|unsealed|packaging|replacement|display|protective|acrylic)\s+(?:[\w'-]+\s+){0,3}$/i.test(prefix(text, start));
  });
}
function offeredSet(text: string): boolean {
  const releaseView = text.replace(/\bbase\s+set(?:\s+2)?\b/gi, match => ' '.repeat(match.length));
  return /\b(?:complete|master|partial|incomplete|full|near[- ]complete)\s+(?:(?:pokemon|pokémon|base|card|\d+[- ]card)\s+){0,5}(?:sets?|collection)\b|\b(?:card\s+set|sets?\s+of\s+(?:\d+|two|three))\b|\b\d+[ -]cards?\s+set\b/i.test(text)
    || [...releaseView.matchAll(/\bsets?\b/gi)].some(match => !reference(releaseView, match.index ?? 0, (match.index ?? 0) + match[0].length)
      && !/^\s*[:=]/.test(releaseView.slice((match.index ?? 0) + match[0].length)));
}
function singleCardTitle(text: string): boolean {
  return !actualBox(text) && !offeredSet(text)
    && /#\s*\d+|\b\d+\s*\/\s*\d+\b|\b(?:pokemon|pokémon|single|individual)\s+card\b|\bPSA\s*(?:MINT\s*)?\d/i.test(text);
}
function descriptionOffersProduct(text: string): boolean {
  return /\b(?:offered|offering|for\s+sale|listing\s+(?:includes?|contains?|is\s+for)|(?:this|the)\s+lot\s+(?:includes?|contains?|offers?)|you\s+(?:will\s+)?receive)\b/i.test(text);
}
function descriptionSet(text: string): boolean {
  return /\b(?:complete|master|partial|incomplete|full|near[- ]complete)\s+(?:(?:pokemon|pokémon|base|card|\d+[- ]card)\s+){0,5}sets?\b|\b\d+[ -]cards?\s+set\b/i.test(text)
    || descriptionOffersProduct(text) && /\b(?:sets?\s+of|card\s+set)\b/i.test(text);
}
function incidentalDescription(text: string, start: number): boolean {
  const local = prefix(text, start);
  return /\b(?:shipping|postage|if\s+you|when\s+you|you\s+buy|example|consignment|consignments|other\s+(?:listings|items)|all\s+(?:orders|cards)|auction[- ]wide|census|population)\b/i.test(local)
    && !/\b(?:this|the)\s+(?:lot|listing)\s+(?:includes?|contains?|offers?)\b/i.test(local);
}
function proseInteger(text: string, start: number, end: number, token: string): number | null {
  const before = text.slice(Math.max(0, start - 55), start), after = text.slice(end, end + 15);
  // Never recover a positive suffix from a year, card number, grader value,
  // decimal, fraction, range, negative or malformed comma-grouped number.
  if (/[\w#/,\u2212]$/.test(before) || /\.\s*$/.test(before)
    || /\d\s*[-\u2013\u2014/]\s*$/.test(before)
    || /-\s*$/.test(before) && !/[a-z]-\s*$/i.test(before)
    || /^(?:\w|[.,]\d|\s*[/\u2013\u2014-]\s*\d)/.test(after)
    || /\b(?:PSA|BGS|BVG|CGC|SGC|ACE|CSG)\s*(?:(?:GEM|MINT|MT|NM|EX|VG)[ -]+){0,4}$/i.test(before)) return null;
  const quantity = WORDS[token.toLowerCase()] ?? integer(token.replace(/,/g, ''));
  return quantity !== null && /^\d{4}$/.test(token) && quantity >= 1700 && quantity <= 2099 ? null : quantity;
}

/**
 * Pokémon-only, bounded and nonmutating offered-product evidence. Base Set is
 * a release, not an offered set. An affirmative actual box owns its enclosed
 * packs/cards, not independent loose/additive offers. Missing quantity stays
 * null, including a singular box noun. All original transaction aliases >1
 * remain restrictive; this helper supplies no score, Match or signed authority.
 * Prefer isExplicitMultiItemListing / extractMarketplaceLotQuantity for route
 * and final lot gates; use this assessment for original quantity/provenance and
 * packaging/opened/reference/selector diagnostics, not as visual approval.
 */
export function assessPokemonOfferedProduct(input: PokemonOfferedProductInput): PokemonOfferedProductAssessment {
  const witnesses: PokemonOfferWitness[] = [];
  const quantities = new Set<number>();
  const forms = new Set<PokemonOfferedForm>();
  const flagStates = new Map<string, Set<string>>();
  const channels: Array<{ text: string; channel: 'title' | 'description'; path: string }> = [];
  const contentsFields: Array<{ path: string; raw: string | number | boolean; key: string }> = [];
  const originalForms = new Set<PokemonOfferedForm>();
  let multiItem = false, conflicted = false, packagingOnly = false, opened = false, selector = false;
  let referencedBox = false, affirmativeBox = false, truncated = false, malformed = false;
  let completeness: PokemonOfferedProductAssessment['completeness'] = 'unknown';
  let quantityTitle = typeof input.title === 'string' ? input.title : '';
  const add = (witness: PokemonOfferWitness) => {
    if (witnesses.length >= 1024) { truncated = true; return; }
    witnesses.push(witness);
    if (witness.role === 'transaction_quantity' && witness.quantity != null) {
      quantities.add(witness.quantity);
      if (witness.quantity > 1) multiItem = true;
    }
  };
  function scalar(key: string, value: unknown, path: string): void {
    if (Array.isArray(value)) {
      if (value.length > 256) truncated = true;
      value.slice(0, 256).forEach((child, index) => scalar(key, child, `${path}[${index}]`));
      return;
    }
    if (value !== null && typeof value === 'object') { malformed = true; return; }
    if (!meaningfulMetadataText(value)) return;
    if (!['string', 'number', 'boolean'].includes(typeof value)) { malformed = true; return; }
    if (typeof value === 'string' && value.length > 20000) { truncated = true; return; }
    const raw = value as string | number | boolean;
    if (COUNTS.test(key)) {
      const quantity = integer(raw);
      if (quantity != null) add({ channel: 'structured', path, raw, role: 'transaction_quantity', quantity, unit: 'offered_product' });
      // Legacy provider lotSize=0 means unspecified, never a one-product offer.
      else if (!(key === 'lotsize' && Number(raw) === 0)) malformed = true;
    } else if (CONTENTS.test(key)) contentsFields.push({ path, raw, key });
    else if (FORMS.test(key)) {
      const form = formOf(raw);
      if (form) {
        forms.add(form);
        // Configuration=Pack is the audited box-contents label, not permission
        // to discard independent itemType/form/saleForm=Pack declarations.
        if (key !== 'configuration') originalForms.add(form);
        add({ channel: 'structured', path, raw, role: 'form' });
      }
    } else if (FLAGS.test(key)) {
      const state = metadataBooleanState(raw);
      if (!state) { malformed = true; return; }
      const states = flagStates.get(key) ?? new Set<string>(); states.add(state); flagStates.set(key, states);
      if (state === 'yes') {
        if (key === 'isset') forms.add('card_set');
        else multiItem = true;
        add({ channel: 'structured', path, raw, role: 'restriction' });
      }
    }
  }
  let budget = 2048;
  const ancestors = new WeakSet<object>();
  function visit(value: unknown, path: string, depth: number, channel?: 'title' | 'description'): void {
    if (depth > 7 || budget-- <= 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (channel) {
        const text = channel === 'description' ? itemDescriptionForParsing(value) : value;
        if (text.length > 20000 || channels.length >= 64) { truncated = true; return; }
        if (meaningfulMetadataText(text)) channels.push({ text, path, channel });
      } else if (/^\s*[\[{]/.test(value)) {
        if (value.length > 200000) { truncated = true; return; }
        try { visit(JSON.parse(value), path, depth + 1); } catch { malformed = true; }
      }
      return;
    }
    if (!value || typeof value !== 'object' || ancestors.has(value)) return;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 256) truncated = true;
        value.slice(0, 256).forEach((child, index) => visit(child, `${path}[${index}]`, depth + 1, channel));
        return;
      }
      const entries = Object.entries(value);
      if (entries.length > 512) truncated = true;
      const boundedEntries = entries.slice(0, 512);
      const namedLabel = boundedEntries.find(([key]) => /^(?:name|key|label|propertyname)$/.test(keyOf(key)))?.[1];
      const values = boundedEntries.filter(([key]) => /^(?:value|values|propertyvalue)$/.test(keyOf(key)));
      const namedCarrier = typeof namedLabel === 'string' && values.length > 0;
      if (namedCarrier) {
        for (const [key, child] of values) scalar(keyOf(namedLabel), child, `${path}.${key}`);
      }
      for (const [key, child] of boundedEntries) {
        const normalized = keyOf(key), next = `${path}.${key}`;
        // A named aspect's label is not an offered title. Its independent
        // count/form/flag and wrapper siblings remain original evidence.
        if (namedCarrier && /^(?:name|key|label|propertyname)$/.test(normalized)) continue;
        if (COUNTS.test(normalized) || CONTENTS.test(normalized) || FORMS.test(normalized) || FLAGS.test(normalized)) scalar(normalized, child, next);
        else if (/^(?:title|itemtitle|listingtitle|productname|canonicaltitle|name)$/.test(normalized)) visit(child, next, depth + 1, 'title');
        else if (isItemDescriptionField(key)) visit(child, next, depth + 1, 'description');
        else if (normalized === 'items' && Array.isArray(child) && child.length > 1) {
          multiItem = true; add({ channel: 'structured', path: next, raw: child.length, role: 'transaction_quantity', quantity: child.length, unit: 'items' });
        } else if (WRAPPERS.has(normalized)) visit(child, next, depth + 1);
      }
    } finally { ancestors.delete(value); }
  }
  const scope = meaningfulMetadataText(input.category).toLowerCase().replace(/[ -]+/g, '_');
  if (!scope || scope === 'pokemon') {
    visit(input.title, 'title', 0, 'title');
    visit(input.description, 'description', 0, 'description');
    visit(input.details, 'details', 0);
    visit(input.raw, 'raw', 0);
    visit(input.originalProviderMetadata, 'originalProviderMetadata', 0);
    scalar('itemtype', input.itemType, 'itemType');
  }
  const singleSubject = originalForms.has('single_card') || channels.some(source => source.channel === 'title' && singleCardTitle(source.text));
  const setSubject = originalForms.has('card_set') || channels.some(source => source.channel === 'title' && offeredSet(source.text));
  const boxSubject = channels.some(source => source.channel === 'title' && actualBox(withoutNegatedOpening(source.text)));
  for (const { text: original, channel, path } of channels) {
    // Mask record identifiers without losing original offsets in witnesses.
    const text = withoutNegatedOpening(original).replace(/<[^>]*>/g, match => ' '.repeat(match.length))
      .replace(/\blot\s*#\s*[a-z0-9]+(?:[-/.]\d+[a-z0-9]*)*_*/gi, match => ' '.repeat(match.length));
    const descriptionOffer = channel === 'title' || descriptionOffersProduct(text);
    const box = actualBox(text) && (channel === 'title' || descriptionOffer || boxSubject);
    affirmativeBox ||= box;
    const restrictions: Array<[boolean, string]> = [
      [/\b(?:empty\s+(?:(?:booster|base\s+set)\s+){0,2}box|box\s+(?:is\s+)?empty|(?:box|packaging|wrapper|container)\s+only|(?:box|packs?)\s+not\s+included)\b/i.test(text), 'packaging'],
      [/\b(?:opened|open|unsealed|resealed)\s+(?:(?:booster|base\s+set)\s+){0,2}box\b|\bbox\s+(?:is\s+)?(?:opened|open|unsealed|resealed)\b/i.test(text), 'opened'],
      [/\b(?:pick|choose|select|selection)\b[^.;!?\n]{0,65}\b(?:cards?|variant|packs?|box)\b|\byour\s+choice\b/i.test(text), 'selector'],
    ];
    for (const [applies, restriction] of restrictions) if (applies) {
      // An offered card's shipping/extraction context does not offer its box.
      // Independent title/structured box evidence still retains restrictions.
      if (restriction !== 'selector' && channel === 'description' && singleSubject && !actualBox(text)) continue;
      packagingOnly ||= restriction === 'packaging'; opened ||= restriction === 'opened'; selector ||= restriction === 'selector';
      add({ channel, path, raw: original, role: 'restriction' });
    }
    if (box) { forms.add('booster_box'); add({ channel, path, raw: original, role: 'form' }); }
    else if (/\bbox(?:es)?\b/i.test(text)) { referencedBox = true; add({ channel, path, raw: original, role: 'reference' }); }
    // Base Set is a named release, but complete/master/card sets, set of N,
    // collections and independent plural products retain their restrictive force.
    const releaseView = text.replace(/\bbase\s+set(?:\s+2)?\b/gi, match => ' '.repeat(match.length));
    for (const match of text.matchAll(/\bbase\s+set(?:\s+2)?\b/gi)) add({ channel, path, raw: match[0], role: 'release', start: match.index, end: (match.index ?? 0) + match[0].length });
    const actualSet = channel === 'title' ? offeredSet(text) : descriptionSet(text);
    const directMulti = /\b(?:lot|bundle|collection|assortment|group|pair|duo|trio|multipack|multi[- ]pack)\b/i;
    const multiWord = directMulti.exec(releaseView);
    if (actualSet) {
      forms.add('card_set');
      if (/\b(?:partial|incomplete|near[- ]complete)\b/i.test(text)) completeness = 'partial';
      else if (/\b(?:complete|full|master)\b/i.test(text)) completeness = 'complete';
    }
    const collectionOffer = /\b(?:this|the)\s+(?:lot|listing)\s+(?:includes?|contains?|offers?)\b|\boffered\s+is\s+(?:a|an)?\s*collection\b/i.test(releaseView);
    if (multiWord && (channel === 'title' || descriptionOffer && (multiWord[0].toLowerCase() !== 'collection' || collectionOffer))
      && !reference(releaseView, multiWord.index, multiWord.index + multiWord[0].length)
      && !(channel === 'description' && /\b(?:your|any|a|the|my|his|her|their|high[- ]end|premium)\s+(?:(?:pokemon|pokémon)\s+)?(?:card\s+)?collection\b|\blot\s+is\s+posted\b/i.test(releaseView))) multiItem = true;
    const additive = /(?:\bplus\b|\+|\band\b|&)\s*(?:(?:a|one|\d+)\s*)?(?:(?:bonus|extra|additional|loose|sealed|booster)\s*)*(?:cards?|packs?|boxes|sets?|cases?)\b|\bwith\s+(?:\d+\s*)?(?:bonus|extra|additional|loose)\s+(?:cards?|packs?|boxes)\b/i.test(text);
    if (additive && descriptionOffer) multiItem = true;
    if (channel === 'title' && !actualSet && /#\s*\d+(?:\s*\/\s*\d+)?\s*(?:\+|,|&|\band\b)\s*#\s*\d+/i.test(text)) multiItem = true;
    if (/\bbox(?:es)?\b/i.test(text) && box && /\bboxes\b/i.test(text)) multiItem = true;
    const describedBoxContents = channel === 'description' && boxSubject
      && /\b(?:original\s+(?:pack\s+)?configuration|box\s+(?:contains?|includes?)|enclosed\s+(?:contents|packs))\s*[:=-]?/i.test(text)
      && !/\b(?:loose|extra|additional|bonus)\b|\bplus\b|\+/i.test(text);
    if (!box && !describedBoxContents && !actualSet && descriptionOffer && /\b(?:booster[ -]*)?packs\b/i.test(text) && !/\bcards?\s+(?:per|in\s+(?:a|each))\s+/i.test(text)) multiItem = true;
    if (!box && !actualSet && (channel === 'title' && /\b(?:pokemon|pokémon|holo|loose|individual)\s+cards\b/i.test(text)
      || channel === 'description' && /\b(?:offered|offering|for\s+sale|listing\s+includes?|you\s+(?:will\s+)?receive)\s+(?:(?:are|is|a|some|these|the)\s+)*(?:loose|individual|pokemon|pokémon|holo)\s+cards\b/i.test(text))) multiItem = true;
    if (!box && /\b(?:booster\s+)?pack\b/i.test(text) && !referencedBox) forms.add('pack');
    if (!box && /\bcase\b/i.test(text) && !/\b(?:display|protective|acrylic)\s+case\b/i.test(text)) forms.add('case');
    if (!box && !actualSet && /#\s*\d+|\b\d+\s*\/\s*\d+\b|\b(?:pokemon|pokémon|single|individual)\s+card\b|\bPSA\s*(?:MINT\s*)?\d/i.test(text)) forms.add('single_card');
    const masks: Array<[number, number]> = [];
    const countPattern = new RegExp(`\\b(${NUMBER})\\)?[\\s-]*(?:x\\s*)?(?:(?:sealed|unopened|booster|sealedbooster|loose|holo|trading|pokemon|pokémon)\\s*)*(${UNIT})\\b`, 'gi');
    for (const match of text.matchAll(countPattern)) {
      const start = match.index ?? 0, end = start + match[0].length;
      const quantity = proseInteger(text, start, end, match[1]);
      if (quantity == null || reference(text, start, end) || channel === 'description' && incidentalDescription(text, start)) continue;
      const unit = match[2].toLowerCase().replace(/^booster[ -]*/, '');
      const before = prefix(text, start);
      const independent = /(?:\bplus\b|\+|\band\b|&|\b(?:bonus|extra|additional|loose)\b)\s*$/i.test(before) || /\bloose\b/i.test(match[0]);
      const localBoxContents = describedBoxContents && /\b(?:original\s+(?:pack\s+)?configuration|box\s+(?:contains?|includes?)|enclosed\s+(?:contents|packs))\s*[:=-]?\s*$/i.test(before);
      const boxEvidence = box || forms.has('booster_box');
      const internal = !independent && ((boxEvidence || localBoxContents) && /^(?:packs?|cards?)$/.test(unit) || actualSet && /^cards?$/.test(unit));
      const role = internal ? 'contents' : 'transaction_quantity';
      add({ channel, path, raw: original.slice(start, end), role, quantity, unit, start, end });
      if (internal) masks.push([start, end]);
    }
    for (const match of text.matchAll(new RegExp(`\\b(?:qty\\.?|quantity|lot\\s+of|bundle\\s+of|collection\\s+of|set\\s+of)\\s*[:=]?\\s*(${NUMBER})\\b`, 'gi'))) {
      const start = (match.index ?? 0) + match[0].lastIndexOf(match[1]), end = (match.index ?? 0) + match[0].length;
      const quantity = proseInteger(text, start, end, match[1]);
      if (quantity != null && !reference(text, match.index ?? 0, end)) add({ channel, path, raw: match[0], role: 'transaction_quantity', quantity, unit: 'offered_product', start: match.index, end });
    }
    for (const match of text.matchAll(new RegExp(`\\b(${UNIT})\\s*(?:x|×)\\s*(${NUMBER})\\b`, 'gi'))) {
      const start = (match.index ?? 0) + match[0].lastIndexOf(match[2]), end = (match.index ?? 0) + match[0].length;
      // The multiplication label owns its number; numeric-edge checks still
      // reject malformed negative/fractional suffixes.
      const quantity = proseInteger(text, start, end, match[2]);
      if (quantity != null && !reference(text, match.index ?? 0, end)) add({ channel, path, raw: match[0], role: 'transaction_quantity', quantity, unit: match[1], start: match.index, end });
    }
    if (path === 'title') quantityTitle = original.split('').map((character, index) => masks.some(([left, right]) => index >= left && index < right) ? ' ' : character).join('');
  }
  // A provider's Configuration=Box/Booster Box is affirmative box evidence,
  // even when the title says “tin” or the title parser cannot find the word
  // box. This lets Number of Cards/Packs fields remain enclosed contents.
  affirmativeBox ||= forms.has('booster_box');
  for (const { path, raw, key } of contentsFields) {
    const quantity = integer(raw);
    if (quantity == null) { malformed = true; continue; }
    const internal = affirmativeBox && !/perpack/.test(key) || /per(?:pack|box)/.test(key) || setSubject && key === 'numberofcards';
    add({ channel: 'structured', path, raw, role: internal ? 'contents' : 'transaction_quantity', quantity, unit: /pack/.test(key) && !/cards/.test(key) ? 'pack' : 'card' });
  }
  if (forms.has('multi_item')) multiItem = true;
  // Provider Configuration=Pack describes the contents of an actual booster
  // box in the audited records. It cannot erase any original transaction count.
  if (forms.has('booster_box') && forms.has('single_card')) conflicted = true;
  if (forms.has('booster_box') && forms.has('case')) conflicted = true;
  if (forms.has('booster_box') && forms.has('card_set')) conflicted = true;
  if (forms.has('booster_box') && originalForms.has('pack')) conflicted = true;
  if (quantities.size > 1) conflicted = true;
  for (const [key, states] of flagStates) if (states.size > 1 || states.has('no') && (key === 'isset' ? forms.has('card_set') : multiItem)) conflicted = true;
  const referenceOnly = referencedBox && !affirmativeBox;
  const restrictedProduct = packagingOnly || opened || referenceOnly && !forms.has('single_card') || selector || truncated || malformed;
  const transactionQuantity = quantities.size === 1 && !truncated && !malformed ? [...quantities][0] : null;
  const form: PokemonOfferedForm = conflicted || restrictedProduct ? 'unknown' : multiItem ? 'multi_item'
    : forms.has('booster_box') ? 'booster_box' : forms.has('card_set') ? 'card_set' : forms.has('single_card') ? 'single_card' : forms.has('pack') ? 'pack' : forms.has('case') ? 'case' : 'unknown';
  const reason = conflicted ? 'Opposing original offered-product forms, quantities or flags'
    : packagingOnly ? 'Packaging-only offer' : opened ? 'Opened, unsealed or resealed box offer'
    : selector ? 'Unresolved selected product or variant' : referenceOnly ? 'Box reference does not establish an offered box'
    : truncated ? 'Original offered-product evidence exceeds bounded read' : malformed ? 'Malformed original offered-product evidence'
    : multiItem ? 'Explicit set, collection or multiple offered transaction products' : null;
  return { form, transactionQuantity, multiItem, conflicted, completeness, packagingOnly, opened, referenceOnly, selector, truncated, malformed,
    restrictedProduct, reason, witnesses, contents: witnesses.filter(witness => witness.role === 'contents'), quantityTitle };
}
