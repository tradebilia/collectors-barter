import { parseTestAiDetails } from './testAiCriteria';

/** Product-format labels describe packaging; they do not establish offered contents. */
export type SportsCardProductFormat = 'pack' | 'rack_pack' | 'box' | 'case';
export function sportsCardProductFormat(value: unknown): SportsCardProductFormat | null {
  if (typeof value !== 'string') return null;
  const label = value.trim().toLowerCase().replace(/[ _-]+/g, ' ');
  if (/^(?:rack|rack pack)$/.test(label)) return 'rack_pack';
  if (/^(?:pack|(?:wax|cello|hanger) pack|cello|hanger)$/.test(label)) return 'pack';
  if (/^(?:case|sealed case)$/.test(label)) return 'case';
  if (/^(?:(?:wax|cello|rack|hobby|jumbo|retail|blaster|mega|sealed) )?box$/.test(label)
    || /^(?:hobby|jumbo|retail|blaster|mega)$/.test(label)) return 'box';
  return null;
}

export function isSportsCardBoxProduct(category: unknown, itemType: unknown, format: unknown, title: unknown = ''): boolean {
  const categoryName = String(category ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  const type = String(itemType ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  if (categoryName !== 'sports_cards' || !/unopened|box_set|sealed_box|bundle|product/.test(type)) return false;
  const explicitFormat = sportsCardProductFormat(format);
  if (explicitFormat) return explicitFormat === 'box';
  return /(?:^|_)box(?:$|_)|box_set/.test(type) || /\bbox\b/i.test(String(title ?? ''));
}

/** Candidate-own title context, not a declaration of contents, sealing or identity. */
export function sportsCardTitleOffersUnopenedProduct(title: string, format?: 'box' | 'boxes'): boolean {
  const products = format ? new RegExp(`\\b(?:(?:factory[\\s-]+sealed|sealed|unopened|wax|hobby|jumbo|retail|blaster|mega|cello|rack)[\\s-]+)*${format}\\b`, 'gi')
    : /\b(?:(?:factory[\s-]+sealed|sealed|unopened|wax|hobby|jumbo|retail|blaster|mega|cello|rack)[\s-]+)*(?:boxes|box|packs?|case)\b|\bunopened[\s-]+product\b/gi;
  return [...title.matchAll(products)].some((match) => {
    const index = match.index ?? 0;
    const prefix = title.slice(Math.max(0, index - 120), index)
      .split(/[.;!?\n]|\bbut\b/i).at(-1)?.replace(/[^a-z0-9]+/gi, ' ') ?? '';
    const suffix = title.slice(index + match[0].length);
    return !/\b(?:no|not|without|empty|replacement|from|inside|in|with)\b/i.test(prefix)
      && !/^[\s,;:()\u2010-\u2015-]*(?:(?:(?:packaging|wrapper|container)\s+)?only\b|(?:(?:pictured|shown|illustrated)\s+)?for\s+(?:reference|illustration|display)\b|(?:(?:is|are)\s+)?(?:not|never)\s+(?:included|available|offered|for\s+sale)\b)/i.test(suffix);
  });
}

export function isSportsCardBoxContentsTarget(metadata: string): boolean {
  const value = (key: string) => metadata.match(new RegExp(`(?:^|;)\\s*${key}=([^;]*)`, 'i'))?.[1]?.trim() ?? '';
  const category = value('category').toLowerCase().replace(/[ -]+/g, '_');
  const type = value('itemType').toLowerCase().replace(/[ -]+/g, '_');
  if (category !== 'sports_cards' || type !== 'unopened_product') return false;
  const details = parseTestAiDetails(value('itemDetails'));
  return isSportsCardBoxProduct(category, type, details.productFormat ?? details.format ?? value('productFormat'), value('title'));
}

/** Multiple offered boxes are not the packs/cards contained in one box. */
export function hasMultipleSportsCardBoxes(title: string, metadata: string): boolean {
  if (!isSportsCardBoxContentsTarget(metadata)) return false;
  return sportsCardTitleOffersUnopenedProduct(title, 'boxes')
    || /\b(?:[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten|pair\s+of)[\s-]*(?:x\s*)?(?:(?:sealed|wax|hobby|retail|unopened)[\s-]+)*box\b/i.test(title)
    || /\bbox\s*[-:(]*\s*(?:x|qty[.\s]*[:=]?|quantity\s*[:=]?)\s*(?:[2-9]|[1-9]\d+)\b/i.test(title)
    || /\bbox\s*[\[(]\s*(?:[2-9]|[1-9]\d+)\s*[\])]/i.test(title)
    || /\b(?:x|qty\s*[:=]?|quantity\s*[:=]?)\s*(?:[2-9]|[1-9]\d+)\s*(?:(?:sealed|wax|hobby|retail|unopened)[\s-]+)*box\b/i.test(title);
}

export function hasSeparateSportsCardBoxItems(title: string, metadata: string): boolean {
  if (!isSportsCardBoxContentsTarget(metadata) || !/\bbox\b/i.test(title)) return false;
  const units = '(?:an?\\s+|one\\s+|\\d+\\s*)?(?:(?:bonus|extra|additional|loose|sealed|wax)\\s+)*(?:cards?|packs?|boxes|box)\\b';
  return new RegExp(`(?:\\bplus\\b|\\+)\\s*${units}`, 'i').test(title)
    || new RegExp(`\\bbox\\s*(?:and|&)\\s*${units}`, 'i').test(title)
    || /\bwith\s*(?:\d+\s*)?(?:bonus|extra|additional|loose)\s+(?:cards?|packs?|boxes)\b/i.test(title);
}

/** A parsing view only. Originals and independently declared transaction counts remain intact. */
export function sportsCardBoxContentsTitle(title: string, metadata: string): string | null {
  if (!isSportsCardBoxContentsTarget(metadata) || !sportsCardTitleOffersUnopenedProduct(title, 'box')
    || hasMultipleSportsCardBoxes(title, metadata) || hasSeparateSportsCardBoxItems(title, metadata)) return null;
  if (/\b(?:loose|single|individual)\s+(?:(?:sports|trading)\s+)?cards?\b|\bcards?\s*(?:plus|and|with|[+&])\s*(?:a\s+)?(?:wax\s+)?box\b|\bbox\s*(?:plus|and|[+&])\s*\d+\s*(?:loose\s+)?cards?\b/i.test(title)) return null;
  return title.replace(/\b\d{1,4}\)?[\s-]*(?:(?:sports|trading)\s+)?cards?\b/gi, 'enclosed card contents');
}

/** Descriptive format differences must not turn BBCE box authentication into grading. */
export function sportsCardBoxGradingFormat(format: unknown, title: unknown): unknown {
  return /\bbox\b/i.test(String(title ?? '')) ? 'Box' : format;
}

/** A model-owned reason classification, not a prose-based second verdict engine. */
export type SportsCardBoxIdentityAssessment = 'same_product' | 'form_or_presentation_only' | 'unresolved' | 'different_identity_or_contents';
export function normalizeSportsCardBoxIdentityAssessment(value: unknown): SportsCardBoxIdentityAssessment | undefined {
  return value === 'same_product' || value === 'form_or_presentation_only' || value === 'unresolved'
    || value === 'different_identity_or_contents' ? value : undefined;
}

/** Comparison instructions, not a keyword exclusion gate or a substitute model verdict. */
export const SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION = ` WAX BOX BOTTOM PRINTING POLICY: For the same issue/year of a Sports Card wax box, bottom panels can have different random player illustrations, artwork, text, layout and printing. Those bottom-printing variations are irrelevant to box identity. A player printed on the bottom (including Gretzky versus Roy) is not the identity of the box or its enclosed cards. Compare the actual issue/season, manufacturer, set/product and required certification or grading facts instead. Assess identityMatches, artworkMatches, dateMatches and varietyMatches against the box product, not against random bottom printing; do not mark them false solely because the bottoms differ.
The listing phrase BOX BOTTOM, a close-up of a bottom panel, or a cropped bottom photograph alone must not imply a detached panel, empty/opened box, different collectible or unconfirmed contents. When the box-product anchors and other mandatory facts agree, these observations are presentation only: do not return unresolved or inconclusive solely because a bottom is shown or named. You do not need every side or visible internal packs solely to resolve such a crop; an identified sealed box need not be opened to show ordinary enclosed contents. Matching bottom artwork alone still cannot establish an otherwise unknown box product.
Preserve affirmative, independent evidence of a detached piece being offered, an empty/opened box, loose or different contents/quantity, a different issue/manufacturer/product, or a mandatory certification/grading conflict. Those are separate from random bottom printing. Return your actual final decision and boxIdentityAssessment: same_product for an established compatible box product, unresolved only for genuine remaining identity/contents uncertainty, and different_identity_or_contents only for an independently established conflict. This policy never supplies a MATCH without your structured deciding evidence.`;
