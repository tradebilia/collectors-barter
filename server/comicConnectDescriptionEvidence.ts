import type { ComicConnectSale } from './comicConnectMarketData';
import { itemDescriptionForParsing } from '../shared/testAiItemDescription';
import { extractMarketplaceLotQuantity } from '../shared/testAiMarketplaceCandidate';
import { collectOriginalMetadataObservations, meaningfulMetadataText, metadataBooleanState } from '../shared/testAiMetadataValues';

/** Spread after the original source row and before native comparison. This is
 * candidate text evidence, never a visual decision or permission to value. */
export type ComicConnectDescriptionEvidence = {
  itemDetails: Record<string, string>;
  descriptionMetadataFields: string[];
  lotQuantity?: number;
  evidenceReasons?: string[];
  evidenceDisposition?: 'context_only';
  valuationEligible?: false;
};

const DESCRIPTION_LIMIT = 8192;
const SIGNATURE_ALIASES = new Set(['autograph', 'autographed', 'isautographed', 'autographstatus',
  'issigned', 'signed', 'signaturepresent', 'hasautograph', 'hassignature']);
const COUNT_ALIASES = new Set(['quantity', 'lotquantity', 'itemcount', 'numberofitems', 'numberofcomics', 'copies']);
const WORD_COUNTS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const COMIC = /\b(?:comics?|comic[ -]*books?|copies)\b/i;
const SERVICE_OR_REFERENCE = /\b(?:shipping|delivery|postage|receipt|courier|seller|our\s+(?:store|shop|company)|we\s+(?:sell|offer|stock)|reference|example|compar(?:e[ds]?|ison)|elsewhere|previous(?:ly)?|other\s+(?:listing|sale)|sold\s+separately|not\s+(?:included|offered)|photograph|photo\s+of|picture\s+of)\b/i;

function positiveCount(value: unknown): number | null {
  const text = meaningfulMetadataText(value);
  if (!/^\d+$/.test(text)) return null;
  const count = Number(text);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

/** Deliberately narrow Comics-only clauses. Authentication, printed signatures,
 * service signatures and uncertain claims are not autograph-presence evidence. */
function signatureState(clause: string): 'yes' | 'no' | 'incomplete' | null {
  if (!/\b(?:signed|unsigned|autograph(?:ed)?|signature)\b/i.test(clause)) return null;
  if (SERVICE_OR_REFERENCE.test(clause) || /\b(?:poster|print|photo|t[- ]?shirt|certificate|letter|receipt)\b/i.test(clause)) return null;
  const offeredComic = COMIC.test(clause);
  const affirmative = /^(?:this\s+comic(?:\s+book)?\s+(?:is\s+)?)?signed\s+by\s+[a-z]/i.test(clause)
    || offeredComic && /\b(?:signed|autographed)\s+(?:(?:single|one|actual|offered)\s+)?comic(?:\s+book)?\b/i.test(clause)
    || offeredComic && /\bcomic(?:\s+book)?\s+(?:is\s+)?(?:signed|autographed)(?:\s+by\b|\s*$)/i.test(clause);
  const negative = (offeredComic || /^(?:unsigned|no\s+autograph|not\s+signed)\s*$/i.test(clause))
    && /\b(?:unsigned|no\s+autograph|not\s+(?:an?\s+)?(?:signed|autographed)|without\s+(?:an?\s+)?(?:autograph|signature))\b/i.test(clause);
  if (/\?|\b(?:maybe|possibly|possible|perhaps|unverified|uncertain|unknown|apparently|might|may|could|purported|believed|looks|seems)\b/i.test(clause)) return 'incomplete';
  if (/\b(?:printed|facsimile|reproduced|reproduction|pre[- ]?printed|stamped|replica)\b/i.test(clause)) return 'incomplete';
  if (negative && /\bsigned\s+by\b/i.test(clause)) return 'incomplete';
  return negative ? 'no' : affirmative ? 'yes' : null;
}

/** Use the existing marketplace count owner only on affirmative offered-count
 * clauses, not a prose-wide title parser. Singular issue descriptors do not
 * satisfy the count grammar; missing count is never defaulted to one. */
function offeredCounts(clause: string): number[] {
  if (SERVICE_OR_REFERENCE.test(clause) || /\b(?:not|no|without|neither|maybe|possibly|if|would|could|price|cost|worth|value|paid|sold\s+for)\b|[$€£?]/i.test(clause)) return [];
  const counts: number[] = [];
  if (/^(?:qty|quantity)\s*[:=]?\s*\d+\s*$/i.test(clause)) {
    const quantity = extractMarketplaceLotQuantity(clause, 'category=comics');
    if (quantity !== null && Number.isSafeInteger(quantity)) counts.push(quantity);
  }
  const grammar = /\b(?:lot|bundle|collection)\s+of\s+(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:comics|comic[ -]*books|copies)\b|\b(?:qty|quantity)\s*[:=]?\s*(\d+)\s+(?:comics|comic[ -]*books|copies)\b|\b(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:comics|comic[ -]*books|copies)\b/gi;
  for (const match of clause.matchAll(grammar)) {
    const raw = match[1] ?? match[2] ?? match[3];
    const numeric = WORD_COUNTS[raw.toLowerCase()] ?? positiveCount(raw);
    if (numeric === null || numeric === undefined) continue;
    // The exact matched offered-count span is the sole input to shared parsing.
    const countClause = match[0].replace(new RegExp(`\\b${raw}\\b`, 'i'), String(numeric));
    const quantity = extractMarketplaceLotQuantity(countClause, 'category=comics');
    if (quantity !== null && Number.isSafeInteger(quantity)) counts.push(quantity);
  }
  return counts;
}

export function prepareComicConnectDescriptionEvidence(row: ComicConnectSale): ComicConnectDescriptionEvidence {
  const transport = row as ComicConnectSale & { descriptionMetadataFields?: unknown; evidenceReasons?: unknown; lotQuantity?: unknown };
  const fields = new Set<string>(Array.isArray(transport.descriptionMetadataFields)
    ? transport.descriptionMetadataFields.filter((field): field is string => typeof field === 'string') : []);
  const result: ComicConnectDescriptionEvidence = { itemDetails: { ...row.itemDetails }, descriptionMetadataFields: [] };
  const reasons = new Set<string>();
  const hold = (reason: string) => reasons.add(reason);
  const ledger = collectOriginalMetadataObservations(row);
  if (ledger.truncated) hold('ComicConnect original metadata evidence is incomplete at the bounded read.');
  const signatureOriginals = ledger.observations.filter(observation => SIGNATURE_ALIASES.has(observation.normalizedLookupLabel)
    && meaningfulMetadataText(observation.rawScalar));
  const countOriginals = ledger.observations.filter(observation => COUNT_ALIASES.has(observation.normalizedLookupLabel)
    && meaningfulMetadataText(observation.rawScalar));
  const originalSignatureStates = signatureOriginals.map(observation => metadataBooleanState(observation.rawScalar));
  const originalCounts = countOriginals.map(observation => positiveCount(observation.rawScalar));
  const signatureOpposition = new Set(originalSignatureStates.filter(state => state !== null)).size > 1;
  const countOpposition = new Set(originalCounts.filter(count => count !== null)).size > 1;
  if (signatureOpposition) hold('ComicConnect original signed/autograph aliases conflict independently.');
  if (countOpposition) hold('ComicConnect original offered-count aliases conflict independently.');

  // The raw source string (including an empty string) owns section boundaries.
  // Do not fall back to an already flattened description when that string exists.
  const original = typeof row.rawMetadata?.description === 'string' ? row.rawMetadata.description
    : typeof row.description === 'string' ? row.description : '';
  const prefix = itemDescriptionForParsing(original);
  if (prefix.length > DESCRIPTION_LIMIT) {
    hold('ComicConnect item-description evidence is incomplete: bounded 8192-character read exceeded.');
  } else if (!ledger.truncated) {
    const text = prefix.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)\s*>/gi, ' ')
      .replace(/<\s*\/?\s*(?:p|div|h[1-6]|section|article|br|li)\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160|#x0*a0);/gi, ' ')
      .replace(/&amp;/gi, '&').replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'");
    const signatureStates = new Set<'yes' | 'no'>();
    const counts = new Set<number>();
    let incompleteSignature = false;
    for (const rawClause of text.split(/[.;\n\r]+/)) {
      const clause = rawClause.replace(/\s+/g, ' ').trim();
      if (!clause) continue;
      const state = signatureState(clause);
      if (state === 'incomplete') incompleteSignature = true;
      else if (state) signatureStates.add(state);
      offeredCounts(clause).forEach(count => counts.add(count));
    }
    if (incompleteSignature) hold('ComicConnect description signed/autograph evidence is explicitly incomplete or uncertain.');
    if (signatureStates.size > 1) hold('ComicConnect description signed/autograph claims conflict independently.');
    const signature = signatureStates.size === 1 && !incompleteSignature ? [...signatureStates][0] : null;
    if (signature && !signatureOpposition) {
      if (originalSignatureStates.some(state => state !== null && state !== signature)) {
        hold('ComicConnect description contradicts original signed/autograph evidence.');
      } else if (originalSignatureStates.some(state => state === null)) {
        hold('ComicConnect original signed/autograph evidence is incomplete; description cannot replace it.');
      } else {
        for (const field of ['autograph', 'signed']) {
          if (!meaningfulMetadataText(result.itemDetails[field])) {
            result.itemDetails[field] = signature === 'yes' ? 'Yes' : 'No';
            fields.add(field);
          }
        }
      }
    }
    if (counts.size > 1) hold('ComicConnect description offered counts conflict independently.');
    const quantity = counts.size === 1 ? [...counts][0] : null;
    if (quantity !== null && !countOpposition) {
      if (originalCounts.some(count => count !== null && count !== quantity)) {
        hold('ComicConnect description contradicts original offered-count evidence.');
      } else if (originalCounts.some(count => count === null)) {
        hold('ComicConnect original offered-count evidence is incomplete; description cannot replace it.');
      } else {
        if (!meaningfulMetadataText(result.itemDetails.quantity)) result.itemDetails.quantity = String(quantity);
        if (!meaningfulMetadataText(transport.lotQuantity)) result.lotQuantity = quantity;
        // Numeric transaction evidence comes from the same offered description.
        fields.add('quantity');
      }
    }
  }
  result.descriptionMetadataFields = [...fields];
  if (reasons.size) {
    result.evidenceDisposition = 'context_only';
    result.valuationEligible = false;
    result.evidenceReasons = [...new Set([
      ...(Array.isArray(transport.evidenceReasons) ? transport.evidenceReasons.filter((reason): reason is string => typeof reason === 'string') : []),
      ...reasons,
    ])];
  }
  return result;
}
