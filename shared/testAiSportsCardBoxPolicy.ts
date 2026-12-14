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

/** A model-owned reason classification, not a prose-based second verdict engine. */
export type SportsCardBoxIdentityAssessment = 'same_product' | 'form_or_presentation_only' | 'unresolved' | 'different_identity_or_contents';
export function normalizeSportsCardBoxIdentityAssessment(value: unknown): SportsCardBoxIdentityAssessment | undefined {
  return value === 'same_product' || value === 'form_or_presentation_only' || value === 'unresolved'
    || value === 'different_identity_or_contents' ? value : undefined;
}
