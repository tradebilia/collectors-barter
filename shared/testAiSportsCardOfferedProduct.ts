import { collectOriginalMetadataObservations, meaningfulMetadataText, metadataBooleanState } from './testAiMetadataValues';
import { sportsCardTitleOffersUnopenedProduct } from './testAiSportsCardBoxPolicy';
import { assessSportsCardNumber } from './testAiSportsCardTitleEvidence';
import { withoutMarketplaceLotIdentifiers } from './testAiLotIdentifier';
import { itemDescriptionForParsing, isItemDescriptionField } from './testAiItemDescription';

export type SportsCardOfferedForm = 'single_card' | 'card_set' | 'unopened_product' | 'multi_item' | 'unknown';
export type SportsCardOfferedProductInput = {
  title?: unknown;
  description?: unknown;
  details?: unknown;
  raw?: unknown;
  /** Unmodified provider facts: saleForm is a transaction form, not a canonical archive label. */
  originalProviderMetadata?: unknown;
  /** Policy scope only, never a candidate identity observation. */
  category?: unknown;
  /** Must be the candidate's original item type, not the comparison target's. */
  itemType?: unknown;
};
export type SportsCardOfferWitness = {
  channel: 'title' | 'description' | 'structured';
  path: string;
  raw: string | number | boolean;
  role: 'form' | 'transaction_quantity' | 'contents' | 'member' | 'provenance' | 'reference' | 'restriction';
  form?: Exclude<SportsCardOfferedForm, 'unknown'>;
  quantity?: number;
  unit?: string;
  start?: number;
  end?: number;
};
export type SportsCardOfferedProductAssessment = {
  form: SportsCardOfferedForm;
  status: 'established' | 'conflicted' | 'unknown';
  transactionQuantity: number | null;
  multiItem: boolean;
  conflicted: boolean;
  reason: string | null;
  /** Non-mutating title view; never persist this instead of original provider text. */
  quantityTitle: string;
  witnesses: SportsCardOfferWitness[];
  contents: SportsCardOfferWitness[];
  memberReferences: SportsCardOfferWitness[];
  completeness: 'complete' | 'partial' | 'unknown' | 'conflicted';
  packagingOnly: boolean;
  selector: boolean;
  truncated: boolean;
  conflicts: string[];
};

const WRAPPERS = new Set('normalizedstructuredmetadata structuredmetadata soldcompsmetadata fullitemdetails itemdetails details itemspecifics localizedaspects specifics aspects metadata rawmetadata raw'.split(' '));
const keyOf = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '');
const FORM_FIELDS = /^(?:itemtype|producttype|product|form|saleform)$/;
const COUNT_FIELDS = /^(?:lotquantity|quantity|itemcount|numberofitems)$/;
const CONTENT_FIELDS = /^(?:numberofcards(?:inset)?|cardsper(?:set|pack|box)|packsperbox|numberofpacks|contentscount)$/;
const FLAG_FIELDS = /^(?:islot|bundle|isbundle|ismultiitem|isset)$/;
const CARD_RANGE = /#?\s*\d{1,4}(?:\s*-?\s*[a-z])?\s*[-–—]\s*\d{1,4}(?:\s*-?\s*[a-z])?\b/gi;
const CARD_MARKER = /#\s*\d{1,5}[a-z]?(?:[-.]\d+[a-z]?)?\b/gi;
const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const UNIT = '(?:cards?|packs?|boxes|box|cases?|sets?|items?)';
// Prefer complete comma groups, and never recover a suffix from a malformed
// number. Structured quantities deliberately retain the stricter integer parser.
const PROSE_NUMBER = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)';

function physicalForm(value: unknown): Exclude<SportsCardOfferedForm, 'unknown'> | null {
  const text = meaningfulMetadataText(value).toLowerCase().replace(/[_/-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:single|single card|individual card|loose card)$/.test(text)) return 'single_card';
  if (/^(?:(?:complete|partial|factory|team|master|card|trading card) )?set$/.test(text)) return 'card_set';
  if (/^(?:unopened product|sealed product|sealed box|wax box|box|pack|case)$/.test(text)) return 'unopened_product';
  if (/^(?:lot|bundle|collection|multi item|multi card|multipack|multi pack|mixed lot)$/.test(text)) return 'multi_item';
  return null; // Wax, Trading Card and named releases are not transaction forms.
}

function integer(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\s*\d+\s*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= 1000000 ? number : null;
}

function proseQuantity(text: string, start: number, token: string, labelled = false, matchedEnd = start + token.length): number | null {
  const before = text.slice(Math.max(0, start - 24), start);
  // The caller already matched the permitted modifiers and unit. Validate the
  // edge of that full span, not a partial suffix such as "signed cards".
  const after = text.slice(matchedEnd, matchedEnd + 24);
  const hyphen = /-\s*$/.exec(before);
  const hyphenPrefix = hyphen ? before.slice(0, hyphen.index) : '';
  const proseSeparator = hyphen && (/[a-z]$/i.test(hyphenPrefix)
    || /\s$/.test(before) && (/[a-z]\s+$/i.test(hyphenPrefix)
      || /\b(?:PSA|BGS|BVG|SGC|CGC|CSG)\s+(?:(?:NM|MT|MINT|GEM|EX|VG)[ -]+){0,3}\d+(?:\.\d+)?\s+$/i.test(hyphenPrefix)))
    && !/\b(?:qty\.?|quantity|of)\s*[:=]?\s*$/i.test(hyphenPrefix);
  // A decimal, fraction, range, negative or broken comma group is not a
  // positive integer witness. Check both edges, including explicit Qty forms.
  if ((!labelled && /\w$/.test(before)) || /\/$/.test(before)
    || (/\.$/.test(before) && !/[a-z]\.$/i.test(before))
    || (/,$/.test(before) && !/[a-z],$/i.test(before))
    || /\u2212\s*$/.test(before) || hyphen && !proseSeparator
    || /\d\s*[/\u2013\u2014]\s*$/.test(before)
    || /^(?:\w|[.,]\d|\s*[/\u2013\u2014-]\s*\d)/.test(after)) return null;
  return WORD_NUMBERS[token.toLowerCase()] ?? integer(token.replace(/,/g, ''));
}

function clausePrefix(text: string, start: number): string {
  return text.slice(Math.max(0, start - 120), start).split(/[.;!?\n]|\bbut\b/i).at(-1) ?? '';
}
function referenced(text: string, start: number, end: number, countedUnit = false): boolean {
  let prefix = clausePrefix(text, start);
  let suffix = text.slice(end, end + 100);
  if (countedUnit) {
    // Remove only the affirmative lot's intervening auction location. Keep
    // earlier negative/reference words and every suffix restriction intact.
    prefix = prefix.replace(/(\b(?:this|the|our)\s+(?:lot|bundle|listing)\s+)(?:in|at|from)\s+(?:our|the|this)\s+(?:[\w'-]+\s+){0,10}auction\s+(?:includes?|contains?|offers?|comprises?|consists\s+of)\s*$/i, '$1');
    suffix = suffix.replace(/^\s+(?:in|for)\s+(?:this|the|our)\s+(?:lot|bundle|listing)\b/i, '');
  }
  return /\b(?:from|inside|in|out of|extracted from|pictured|reference|example|no|not|without|empty)\s+(?:[\w#/-]+\s+){0,7}$/i.test(prefix)
    || /^[\s,;:()\u2010-\u2015-]*(?:(?:packaging|wrapper|container)\s+)?only\b|^[\s,;:()\u2010-\u2015-]*(?:(?:is|are)\s+)?(?:not\s+(?:included|offered|for sale)|for\s+(?:reference|display|illustration))/i.test(suffix);
}
function incidentalDescription(text: string, start: number): boolean {
  const paragraph = text.slice(0, start).split(/\n\s*\n/).at(-1) ?? '';
  return /\b(?:if|when|shipping|postage|other listings|other auctions|other items|all orders|all cards won|looking to buy|we buy|buy collections)\b/i.test(`${paragraph} ${clausePrefix(text, start)}`);
}

function sentencePrefix(text: string, start: number): string {
  return (text.slice(0, start).split(/[;!?\n]|\.(?:\s|$)/).at(-1) ?? '').slice(-800);
}
function collectionProvenance(text: string, start: number): boolean {
  const prefix = sentencePrefix(text, start);
  // A destination/owner of a collection is not the subject offered for sale.
  return /\b(?:addition|add|adds|adding)\b[^;!?\n]{0,600}\bto\b[^;!?\n]*$/i.test(prefix)
    || /\b(?:contact|ask|tell)\b[^;!?\n]{0,120}\babout\s+(?:your|our|their)\b[^;!?\n]*$/i.test(prefix);
}
function inventoryProvenance(text: string, start: number): boolean {
  const prefix = sentencePrefix(text, start);
  return /\b(?:i|we)\s+(?:have|stock|carry)\s+(?:a\s+)?(?:few|several|many|more)\s+of\s+these\b[^;!?\n]*$/i.test(prefix)
    && !/\b(?:offered|offering|includes?|listing|lot|bundle|together)\b/i.test(prefix);
}
function lotOwnsCount(text: string, start: number, end: number): boolean {
  const prefix = sentencePrefix(text, start).slice(-240);
  const suffix = text.slice(end, end + 80);
  // An auction location between the offered lot and its verb does not change
  // that verb's subject. Deliberately require the local affirmative ownership.
  return /\b(?:this|the|our)\s+(?:lot|bundle|listing)\s+(?:(?:in|at|from)\s+(?:our|the|this)\s+(?:[\w'-]+\s+){0,10}auction\s+)?(?:includes?|contains?|offers?|comprises?|consists\s+of)\s*$/i.test(prefix)
    || /^\s+(?:in|for)\s+(?:this|the|our)\s+(?:lot|bundle|listing)\b/i.test(suffix);
}
function auctionInventoryProvenance(text: string, start: number, end: number): boolean {
  const prefix = sentencePrefix(text, start).slice(-240);
  const suffix = text.slice(end, end + 200);
  if (lotOwnsCount(text, start, end)) return false;
  // Bind just this count to the auction's inventory subject. A different count
  // offered by "this lot" in the very same sentence remains independent. Bare
  // "auction includes/offers" can mean a single marketplace listing, so require
  // an explicit event, anniversary event or source-membership anchor instead.
  if (/\bauction[- ]wide\s+(?:inventory|items|offerings)\s*[:=-]?\s*(?:(?:more|less)\s+than\s+|over\s+|about\s+)?$/i.test(prefix)) return true;
  const eventSubject = /\b(?:our|the|this)\s+((?:[\w'-]+\s+){0,10}auction(?:\s+event)?)\s+(?:features?|contains?|includes?|offers?|presents?|has|comprises?|consists\s+of|of|with)\s+(?:(?:more|less)\s+than\s+|over\s+|about\s+)?$/i.exec(prefix);
  if (eventSubject && /\bauction\s+event\b|\banniversary\s+auction\b/i.test(eventSubject[1])) return true;
  if (/\b(?:from|in|at)\s+(?:our|the|this)\s+(?:[\w'-]+\s+){0,10}auction\s+(?:of|with)\s+(?:(?:more|less)\s+than\s+|over\s+|about\s+)?$/i.test(prefix)) return true;
  if (!/\bone\s+of\s+(?:the\s+)?(?:(?:more|less)\s+than\s+|over\s+|about\s+)?$/i.test(prefix)) return false;
  const destination = /^\s+(?:(?:featured|offered|included)\s+)?(?:in|at|from)\s+([^;.!?\n]{0,160}?)\bauction\b/i.exec(suffix);
  // "One of N items in this lot at our auction" still describes N offered
  // units, not the auction's stock. Do not borrow its later auction reference.
  return !!destination && !/\b(?:lot|bundle|listing|set|box|case|pack)\b/i.test(destination[1]);
}
function setContentsRelation(text: string, start: number, end: number): boolean {
  const prefix = sentencePrefix(text, start), suffix = text.slice(end, end + 120);
  if (/\b(?:bonus|extra|additional|loose|separate)\b|\bplus\b|\+/i.test(prefix)) return false;
  return /\bset\b[^;!?\n]{0,160}\b(?:is|includes?|contains?|comprises?|consists\s+of)\b[^;!?\n]{0,120}$/i.test(prefix)
    || /^\s+of\s+(?:\d+[ -])?(?:D\s+)?(?:team\s+logo\s+)?holograms?\b/i.test(suffix);
}
function auctionProvenance(text: string, start: number, end: number): boolean {
  const prefix = sentencePrefix(text, start);
  return /\blot$/i.test(text.slice(start, end))
    && !/^\s+of\s+(?:\d+|one|two|three)\b/i.test(text.slice(end))
    && /\b(?:previous|prior|past|recently\s+concluded|commanding|final\s+sale\s+prices|auction\s+records)\b/i.test(prefix)
    && /\b(?:auctions?|sale|sold|prices)\b/i.test(prefix);
}
function affirmativeCompleteSetTitle(text: string): boolean {
  if (/\b(?:empty|only|not\s+included|box\s*\/\s*container|pick|choose|select)\b/i.test(text)) return false;
  return [...text.matchAll(/\bsets?\b/gi)].some(match => {
    const start = match.index ?? 0, end = start + match[0].length;
    return /\bcomplete\b/i.test(clausePrefix(text, start)) && !referenced(text, start, end);
  });
}

/** Pure, bounded original-observation policy. It returns no score, visual verdict or approval. */
export function assessSportsCardOfferedProduct(input: SportsCardOfferedProductInput): SportsCardOfferedProductAssessment {
  const witnesses: SportsCardOfferWitness[] = [];
  const conflicts: string[] = [];
  const forms = new Set<Exclude<SportsCardOfferedForm, 'unknown'>>();
  const quantities = new Set<number>();
  const originalTitleNumbers = new Set<string>();
  const flags = new Map<string, Set<string>>();
  let truncated = false, malformed = false, packagingOnly = false, selector = false;
  let unresolvedContainer = false;
  const archiveForms: SportsCardOfferWitness[] = [];
  let complete = false, partial = false, explicitMulti = false;
  let quantityTitle = typeof input.title === 'string' ? input.title : '';
  const add = (witness: SportsCardOfferWitness) => {
    if (witness.role === 'transaction_quantity' && integer(witness.quantity) == null) return;
    if (witnesses.length >= 1024) { truncated = true; return; }
    witnesses.push(witness);
    if (witness.form) forms.add(witness.form);
    if (witness.role === 'transaction_quantity' && witness.quantity != null) quantities.add(witness.quantity);
  };
  const scope = meaningfulMetadataText(input.category).toLowerCase().replace(/[ -]+/g, '_');
  if (scope && scope !== 'sports_cards') return {
    form: 'unknown', status: 'unknown', transactionQuantity: null, multiItem: false, conflicted: false,
    reason: 'Outside Sports Cards policy scope', quantityTitle, witnesses, contents: [], memberReferences: [],
    completeness: 'unknown', packagingOnly: false, selector: false, truncated: false, conflicts,
  };

  // Wrap roots so transaction fields omitted by the generic root identity whitelist
  // are still collected. Reuse its original-path/array semantics, not projection priority.
  for (const [path, value] of [['itemType', input.itemType], ['details', input.details], ['raw', input.raw], ['originalProviderMetadata', input.originalProviderMetadata]] as const) {
    const ledger = collectOriginalMetadataObservations({ itemDetails: path === 'itemType' ? { itemType: value } : value });
    truncated ||= ledger.truncated;
    for (const observation of ledger.observations) {
      const key = observation.normalizedLookupLabel;
      const raw = observation.rawScalar;
      if (raw == null || !meaningfulMetadataText(raw)) continue;
      if (typeof raw === 'string' && raw.length > 20000) { truncated = true; continue; }
      const physicalPath = path === 'itemType' ? 'itemType' : observation.physicalPath.replace(/^itemDetails/, path);
      const base = { channel: 'structured' as const, path: physicalPath, raw };
      if (FORM_FIELDS.test(key)) {
        if (path !== 'originalProviderMetadata' && key === 'saleform' && /^(?:lot|collection)$/i.test(meaningfulMetadataText(raw))) {
          const witness = { ...base, role: 'provenance' as const };
          archiveForms.push(witness); add(witness);
        } else {
          const form = physicalForm(raw);
          if (form) add({ ...base, role: 'form', form });
        }
      }
      if (COUNT_FIELDS.test(key)) {
        const quantity = integer(raw);
        if (quantity != null) add({ ...base, role: 'transaction_quantity', quantity, unit: 'offered_unit' });
        else malformed = true;
      }
      if (CONTENT_FIELDS.test(key)) {
        const quantity = integer(raw);
        if (quantity != null) add({ ...base, role: 'contents', quantity, unit: /pack/.test(key) ? 'pack' : 'card' });
      }
      if (FLAG_FIELDS.test(key)) {
        const state = metadataBooleanState(raw);
        if (!state) { malformed = true; continue; }
        const prior = flags.get(key) ?? new Set<string>();
        prior.add(state); flags.set(key, prior);
        if (state === 'yes') add({ ...base, role: 'form', form: key === 'isset' ? 'card_set' : 'multi_item' });
        else add({ ...base, role: 'restriction' });
      }
    }
  }

  // The structured ledger deliberately excludes prose and object-valued items.
  // Traverse only its supported wrappers to preserve original text aliases and
  // independent item arrays; never concatenate arbitrary catalog/identity objects.
  const channels: Array<{ text: string; channel: 'title' | 'description'; path: string }> = [];
  let budget = 2048;
  const ancestors = new WeakSet<object>();
  function visit(value: unknown, path: string, depth: number, channel?: 'title' | 'description'): void {
    if (depth > 6 || budget-- <= 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (channel) {
        const text = channel === 'description' ? itemDescriptionForParsing(value) : value;
        if (!meaningfulMetadataText(text)) return;
        if (text.length > 20000 || channels.length >= 64) { truncated = true; return; }
        channels.push({ text, channel, path });
      } else if (/^\s*[\[{]/.test(value)) {
        if (value.length > 200000) { truncated = true; return; }
        try { visit(JSON.parse(value), path, depth + 1); } catch { malformed = true; }
      } else if (value.trim()) malformed = true;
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
      for (const [key, child] of entries.slice(0, 512)) {
        const normalized = keyOf(key), childPath = `${path}.${key}`;
        if (/^(?:title|itemtitle|listingtitle|productname|canonicaltitle)$/.test(normalized)) visit(child, childPath, depth + 1, 'title');
        else if (isItemDescriptionField(key)) visit(child, childPath, depth + 1, 'description');
        else if (normalized === 'items' && Array.isArray(child) && child.length > 1) {
          explicitMulti = true;
          add({ channel: 'structured', path: childPath, raw: child.length, role: 'transaction_quantity', quantity: child.length, unit: 'items' });
          if (child.length > 256) truncated = true;
        } else if ((COUNT_FIELDS.test(normalized) || FORM_FIELDS.test(normalized) || FLAG_FIELDS.test(normalized)) && child && typeof child === 'object' && !Array.isArray(child)) {
          malformed = true;
        } else if (WRAPPERS.has(normalized)) visit(child, childPath, depth + 1);
      }
    } finally { ancestors.delete(value); }
  }
  visit(input.title, 'title', 0, 'title');
  visit(input.description, 'description', 0, 'description');
  visit(input.details, 'details', 0);
  visit(input.raw, 'raw', 0);
  visit(input.originalProviderMetadata, 'originalProviderMetadata', 0);

  // Only original typed fields may provide cross-channel contents ownership.
  // A conveniently parsed title must not reclassify a different title's count.
  const originalSet = forms.has('card_set') && !forms.has('single_card') && !forms.has('unopened_product');
  const originalUnopened = forms.has('unopened_product') && !forms.has('single_card') && !forms.has('card_set');
  const titleChannels = channels.filter(source => source.channel === 'title');
  // Only a summary member can borrow this subject. Independent titles, explicit
  // single offers, quantities, flags and item arrays still retain their own force.
  const completeSetSummarySubject = titleChannels.length > 0 && titleChannels.every(source => affirmativeCompleteSetTitle(source.text));
  for (const { text, channel, path } of channels) {
    const base = { channel, path };
    const masks: Array<[number, number]> = [];
    const mark = (match: RegExpMatchArray, role: SportsCardOfferWitness['role'], extra: Partial<SportsCardOfferWitness> = {}) => {
      const start = match.index ?? 0, end = start + match[0].length;
      add({ ...base, raw: match[0], role, start, end, ...extra });
      if (role === 'contents' || role === 'member' || role === 'reference') masks.push([start, end]);
    };
    const titleView = withoutMarketplaceLotIdentifiers(text).replace(/^\s*lot\s+\d+\s*[:–—-]\s*/i, match => ' '.repeat(match.length));
    const selecting = /\b(?:pick|choose|select)\b[^.;!?\n]{0,70}\bcards?\b/i.test(text);
    if (selecting) { selector = true; add({ ...base, raw: text, role: 'restriction' }); }
    const packaging = /\b(?:empty\s+(?:(?:set|wax|hobby)\s+)?box|(?:box|container|packaging|wrapper)\s+only|set\s+not\s+included)\b/i.test(text);
    if (packaging) { packagingOnly = true; add({ ...base, raw: text, role: 'restriction' }); }
    const ambiguousContainer = /\bbox\s*\/\s*container\b/i.test(text);
    if (ambiguousContainer) { unresolvedContainer = true; add({ ...base, raw: text, role: 'restriction' }); }
    const summaryMember = channel === 'description' && /(?:^|\.)shortDescription$/i.test(path) && completeSetSummarySubject
      && !/\b(?:single|individual|loose)\s+(?:(?:trading|sports)\s+)?card\b|\b(?:offered|offering|for\s+sale|listing\s+is\s+for)\b/i.test(text);
    let offeredSet = false;
    for (const match of text.matchAll(/\bsets?\b/gi)) {
      const start = match.index ?? 0, end = start + match[0].length;
      const prefix = clausePrefix(text, start), suffix = text.slice(end, end + 100);
      if (/^[\s-]*(?:break|brake|pull(?:ed)?)\b/i.test(suffix) || referenced(text, start, end) || selecting || packaging || ambiguousContainer
        || channel === 'description' && inventoryProvenance(text, start)) {
        mark(match, 'provenance'); continue;
      }
      const modified = /\b(?:complete|factory|sealed|master|partial|incomplete|near[- ]complete)\b/i.test(prefix)
        || /\bteam\s+(?:card\s+)?$/i.test(prefix)
        || /\d[\s-]*cards?\b/i.test(prefix)
        || /\b(?:trading\s+)?card\s+$/i.test(prefix)
        || /^\s*(?:\(\d+\)|(?:of\s+)?\d+[\s-]*cards?\b|factory\s+sealed\b)/i.test(suffix);
      if (modified && !(channel === 'description' && incidentalDescription(text, start))) {
        offeredSet = true;
        mark(match, 'form', { form: 'card_set' });
        if (/\b(?:partial|incomplete|near[- ]complete|high[- ]numbers?[- ]only)\b/i.test(prefix)) partial = true;
        else if (/\bcomplete\b/i.test(prefix)) complete = true;
        if (/sets/i.test(match[0])) explicitMulti = true;
      } else mark(match, 'provenance');
    }
    // A set's box and included members do not create a second offered form.
    const offeredUnopened = !offeredSet && !packaging && !ambiguousContainer && !selecting && sportsCardTitleOffersUnopenedProduct(text);
    if (offeredUnopened) add({ ...base, raw: text, role: 'form', form: 'unopened_product' });
    if (offeredUnopened && sportsCardTitleOffersUnopenedProduct(text, 'boxes')) explicitMulti = true;
    if (offeredUnopened && /\b(?:single|individual|loose)\s+(?:(?:trading|sports)\s+)?card\b/i.test(text)) {
      add({ ...base, raw: text, role: 'form', form: 'single_card' });
    }
    if (offeredSet) {
      for (const match of text.matchAll(CARD_RANGE)) mark(match, 'member', { unit: 'card_range' });
      for (const match of text.matchAll(/\bset\s*\(\s*(\d+)\s*\)/gi)) mark(match, 'contents', { quantity: Number(match[1]), unit: 'card' });
    }
    const numberEvidence = assessSportsCardNumber({ title: text });
    const enumerationSpans = numberEvidence.ambiguousSpans.filter(observation => observation.role === 'ambiguous_prefix');
    const markedNumbers = [...text.matchAll(CARD_MARKER)].filter(match => !/\blot\s*$/i.test(text.slice(0, match.index))
      && !enumerationSpans.some(span => span.start === match.index && span.end === (match.index ?? 0) + match[0].length)
      && !referenced(text, match.index ?? 0, (match.index ?? 0) + match[0].length)
      && !/^\s*card\s+(?:not\s+(?:offered|included|for sale)|for reference)/i.test(text.slice((match.index ?? 0) + match[0].length)));
    for (const match of text.matchAll(CARD_MARKER)) mark(match, offeredSet || summaryMember ? 'member' : 'reference', { unit: 'card_identifier' });
    if (!offeredSet && !offeredUnopened && !packaging && !ambiguousContainer && !selecting) {
      const single = /\b(?:single|individual|loose)\s+(?:(?:trading|sports)\s+)?card\b/i.exec(text)
        ?? /\b(?:rookie|trading|baseball|basketball|hockey|football)\s+card\b/i.exec(text);
      const validSingle = single && !referenced(text, single.index, single.index + single[0].length)
        && !(channel === 'description' && /\b(?:of\s+(?:this|the)\s+set|set\s+(?:includes|features|contains)|includes?\b[^;!?\n]{0,80})/i.test(text.slice(Math.max(0, single.index - 120), single.index)))
        && !(channel === 'description' && incidentalDescription(text, single.index));
      if (summaryMember && single) add({ ...base, raw: single[0], role: 'member', start: single.index, end: single.index + single[0].length, unit: 'card' });
      else if (markedNumbers.length && channel === 'title' || validSingle) add({ ...base, raw: validSingle ? single![0] : text, role: 'form', form: 'single_card' });
      const identities = new Set(markedNumbers.map(match => match[0].replace(/\s/g, '').toLowerCase()));
      if (channel === 'title') for (const identity of identities) originalTitleNumbers.add(identity);
      if (identities.size > 1 && /(?:\band\b|\bplus\b|[+&,])/i.test(titleView)) explicitMulti = true;
      else if (identities.size > 1) conflicts.push('Competing candidate-owned card identifiers');
    }
    if (!offeredSet && !offeredUnopened && !packaging && !selecting) {
      for (const match of text.matchAll(/\bcards?\s+#?\s*(\d{1,4})\s*[-–—]\s*#?\s*(\d{1,4})\b/gi)) {
        const start = match.index ?? 0, end = start + match[0].length;
        if (Number(match[2]) > Number(match[1]) && !referenced(text, start, end) && !(channel === 'description' && incidentalDescription(text, start))) {
          explicitMulti = true; mark(match, 'form', { form: 'multi_item' });
        }
      }
    }
    for (const match of text.matchAll(/\bcollection\b/gi)) mark(match, 'provenance');
    for (const match of titleView.matchAll(/\b(?:lot|bundle|multipack|multi[ -]?pack|pair|duo|trio|assortment|collection\s+of|entire\s+collection|card\s+collection)\b/gi)) {
      const start = match.index ?? 0, end = start + match[0].length;
      if (channel === 'description' && (/collection/i.test(match[0]) && collectionProvenance(text, start) || auctionProvenance(text, start, end))) {
        mark(match, 'provenance'); continue;
      }
      if (channel === 'description' && offeredSet && /^(?:collection\s+of|assortment)$/i.test(match[0]) && setContentsRelation(text, start, end)) {
        mark(match, 'member'); continue;
      }
      if (!referenced(titleView, match.index ?? 0, (match.index ?? 0) + match[0].length)
        && !(channel === 'description' && incidentalDescription(text, match.index ?? 0))) {
        explicitMulti = true; mark(match, 'form', { form: 'multi_item' });
      }
    }
    // Additive units are separate offers. Uncounted hologram/packaging modifiers
    // are not removed globally and do not by themselves establish another unit.
    if (new RegExp(`(?:\\bplus\\b|\\+)\\s*(?:(?:a|one|\\d+)\\s*)?(?:(?:bonus|extra|additional|loose|sealed|wax)\\s+)*${UNIT}\\b`, 'i').test(text)
      || /\b(?:box|set)\s*(?:and|&)\s*(?:(?:a|one|\d+)\s*)?(?:loose\s+)?(?:cards?|packs?|boxes|sets?)\b/i.test(text)
      || /\bwith\s*(?:\d+\s*)?(?:bonus|extra|additional|loose)\s+(?:cards?|packs?|boxes|sets?)\b/i.test(text)) {
      if (channel === 'title' || /\b(?:offered|listing|sale|includes)\b/i.test(text)) explicitMulti = true;
    }
    if (offeredUnopened) {
      for (const match of text.matchAll(/\b(?:\d+\s+)?item\s+#?\s*\d+[a-z]?\b/gi)) mark(match, 'reference', { unit: 'item_identifier' });
      for (const match of text.matchAll(/\bbox\s*[\[(]\s*(\d+)\s*[\])]/gi)) {
        const following = text.slice((match.index ?? 0) + match[0].length);
        if (/^\s*(?:(?:sealed|unopened)\s+)?(?:packs?|cards?)\b/i.test(following)) mark(match, 'contents', { quantity: Number(match[1]), unit: /^\s*(?:sealed\s+)?cards?/i.test(following) ? 'card' : 'pack' });
        else mark(match, 'transaction_quantity', { quantity: Number(match[1]), unit: 'box' });
      }
    }
    const masked = (start: number, end: number) => masks.some(([left, right]) => left < end && right > start);
    const counts = new RegExp(`(?:\\b|\\()(${PROSE_NUMBER}|one|two|three|four|five|six|seven|eight|nine|ten)\\)?[\\s-]*(?:x\\s*)?(?:(?:sealed|unopened|wax|hobby|retail|complete|factory|signed|autographed|loose|sports|trading|baseball|basketball|hockey|football)\\s+)*(${UNIT})\\b`, 'gi');
    for (const match of text.matchAll(counts)) {
      const start = match.index ?? 0, end = start + match[0].length;
      const quantity = proseQuantity(text, start + match[0].indexOf(match[1]), match[1], false, end);
      if (quantity == null) continue;
      const unit = match[2].toLowerCase();
      if (channel === 'description' && auctionInventoryProvenance(text, start, end)) {
        mark(match, 'provenance', { quantity, unit }); continue;
      }
      if (selecting || masked(start, end) || referenced(text, start, end, true)
        || (channel === 'description' && incidentalDescription(text, start))) continue;
      if (quantity >= 1700 && quantity <= 2099 && match[1].length === 4) continue;
      const before = clausePrefix(text, start);
      const additive = /(?:\bplus\b|\+|\b(?:bonus|additional|extra|loose)\b)\s*$/i.test(before) || /\bloose\b/i.test(match[0]);
      const contents = !additive && ((offeredSet || originalSet) && /^cards?$/.test(unit) || (offeredUnopened || originalUnopened) && /^(?:cards?|packs?)$/.test(unit));
      mark(match, contents ? 'contents' : 'transaction_quantity', { quantity, unit });
    }
    const explicitCounts = new RegExp(`\\b(?:qty\\.?|quantity|lot\\s+of|bundle\\s+of|collection\\s+of|x)\\s*[:=]?\\s*(${PROSE_NUMBER})\\b|\\b(${PROSE_NUMBER})\\s*x\\s*(?:box|pack|case|set|card)\\b`, 'gi');
    for (const match of text.matchAll(explicitCounts)) {
      const start = match.index ?? 0, end = start + match[0].length;
      const token = match[1] ?? match[2];
      const quantity = proseQuantity(text, start + match[0].indexOf(token), token, match[1] != null, end);
      if (quantity == null) continue;
      if (!selecting && !masked(start, end) && !referenced(text, start, end) && !(channel === 'description' && incidentalDescription(text, start))) {
        const contents = offeredSet && /^collection\s+of/i.test(match[0]) && setContentsRelation(text, start, end) && /^\s*(?:(?:standard-sized|trading)\s+)*cards?\b/i.test(text.slice(end));
        mark(match, contents ? 'contents' : 'transaction_quantity', { quantity, unit: contents ? 'card' : 'offered_unit' });
      }
    }
    if (channel === 'title' && path === 'title') {
      // Retain every unprotected character and its offset for downstream parsing.
      quantityTitle = text.split('').map((character, index) => masks.some(([left, right]) => index >= left && index < right) ? ' ' : character).join('');
    }
  }

  for (const [key, states] of flags) {
    if (states.size > 1) conflicts.push(`Opposing original ${key} flags`);
    if (states.has('no') && (key === 'isset' ? forms.has('card_set') : explicitMulti || forms.has('multi_item') || [...quantities].some(quantity => quantity > 1))) conflicts.push(`Original ${key}=No opposes offered product evidence`);
  }
  const substantiveForms = [...forms].filter(form => form !== 'multi_item');
  if (originalTitleNumbers.size > 1 && !explicitMulti) conflicts.push('Competing original title card identifiers');
  if (substantiveForms.length > 1) conflicts.push('Opposing original offered-product forms');
  const structuredForms = new Set(witnesses.filter(witness => witness.channel === 'structured').map(witness => witness.form).filter(Boolean));
  if (archiveForms.length && [...structuredForms].some(form => form !== 'multi_item')) {
    conflicts.push('Opposing original structured single-product and lot forms');
    explicitMulti = true;
  }
  if (structuredForms.has('multi_item') && [...structuredForms].some(form => form !== 'multi_item')) conflicts.push('Opposing original structured single-product and lot forms');
  if (quantities.size > 1) conflicts.push('Opposing original transaction quantities');
  if (packagingOnly && substantiveForms.length) conflicts.push('Packaging-only evidence opposes offered product evidence');
  if (complete && partial) conflicts.push('Opposing original set completeness');
  const conflicted = conflicts.length > 0;
  const multiItem = explicitMulti || forms.has('multi_item') || [...quantities].some(quantity => quantity > 1);
  const unresolved = selector || packagingOnly || unresolvedContainer || truncated || malformed;
  const form: SportsCardOfferedForm = conflicted || unresolved ? 'unknown' : multiItem ? 'multi_item' : substantiveForms[0] ?? 'unknown';
  const transactionQuantity = quantities.size === 1 && !truncated && !malformed ? [...quantities][0] : null;
  const reason = conflicted ? conflicts.join('; ') : multiItem ? 'Explicit multiple offered transaction units'
    : packagingOnly ? 'Packaging-only or unresolved container offer' : selector ? 'Selected card variant is unresolved'
    : unresolvedContainer ? 'Offered set or container contents are unresolved'
    : truncated ? 'Original offered-product evidence exceeds bounded read' : malformed ? 'Malformed original transaction evidence'
    : partial ? 'Partial offered set' : form === 'unknown' ? 'Offered product is not established' : null;
  return { form, status: conflicted ? 'conflicted' : form === 'unknown' ? 'unknown' : 'established', transactionQuantity,
    multiItem, conflicted, reason, quantityTitle, witnesses,
    contents: witnesses.filter(witness => witness.role === 'contents'),
    memberReferences: witnesses.filter(witness => witness.role === 'member'),
    completeness: complete && partial ? 'conflicted' : partial ? 'partial' : complete ? 'complete' : 'unknown',
    packagingOnly, selector, truncated, conflicts };
}
