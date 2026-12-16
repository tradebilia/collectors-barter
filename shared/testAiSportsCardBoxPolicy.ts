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
