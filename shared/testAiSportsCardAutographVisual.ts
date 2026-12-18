export type SportsCardSignatureObservation = 'hand_signed' | 'printed_facsimile_only' | 'unsigned' | 'unreadable';
export type SportsCardAutographLabel = 'autograph_authenticated' | 'ordinary_card_grade' | 'unreadable' | 'not_applicable';
export type SportsCardAutographImageObservation = {
  signature: SportsCardSignatureObservation;
  label: SportsCardAutographLabel;
  labelText: string;
  observation: string;
};
export type SportsCardAutographVisualAssessment = {
  target: SportsCardAutographImageObservation;
  candidate: SportsCardAutographImageObservation;
};

/** Single physical cards only; a box/set's printed card images are not autograph evidence. */
export function isSportsCardAutographVisualScope(category: unknown, itemType: unknown): boolean {
  const normalize = (value: unknown) => String(value ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  return normalize(category) === 'sports_cards'
    && ['', 'unknown', 'single_card', 'individual_card', 'card', 'single', 'individual', 'trading_card'].includes(normalize(itemType));
}

export function normalizeSportsCardAutographVisualAssessment(value: unknown): SportsCardAutographVisualAssessment | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const read = (value: unknown): SportsCardAutographImageObservation | undefined => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const row = value as Record<string, unknown>;
    if (typeof row.signature !== 'string' || !['hand_signed', 'printed_facsimile_only', 'unsigned', 'unreadable'].includes(row.signature)
      || typeof row.label !== 'string' || !['autograph_authenticated', 'ordinary_card_grade', 'unreadable', 'not_applicable'].includes(row.label)
      || typeof row.labelText !== 'string' || row.labelText.length > 300
      || typeof row.observation !== 'string' || !row.observation.trim() || row.observation.length > 600) return undefined;
    return { signature: row.signature as SportsCardSignatureObservation, label: row.label as SportsCardAutographLabel,
      labelText: row.labelText.trim(), observation: row.observation.trim() };
  };
  const row = value as Record<string, unknown>, target = read(row.target), candidate = read(row.candidate);
  return target && candidate ? { target, candidate } : undefined;
}

/** Consistency check only: a contradiction never fabricates a model no_match or match. */
export function sportsCardAutographVisualStatus(value: unknown, targetState?: string): 'match' | 'conflict' | 'unresolved' {
  const assessment = normalizeSportsCardAutographVisualAssessment(value);
  if (!assessment) return 'unresolved';
  const { target, candidate } = assessment;
  if ([target, candidate].some(row => row.signature === 'unreadable'
    || row.label === 'unreadable'
    || row.label === 'autograph_authenticated' && row.signature !== 'hand_signed')) return 'unresolved';
  const signed = (row: SportsCardAutographImageObservation) => row.signature === 'hand_signed';
  if (targetState === 'conflicted' || targetState === 'yes' && !signed(target) || targetState === 'no' && signed(target)) return 'unresolved';
  if (signed(target) !== signed(candidate)) return 'conflict';
  // An explicit autograph-authentication designation is material, not holder layout.
  if ((target.label === 'autograph_authenticated') !== (candidate.label === 'autograph_authenticated')) return 'conflict';
  return 'match';
}

export const SPORTS_CARD_AUTOGRAPH_VISUAL_SCHEMA = {
  type: 'object',
  properties: Object.fromEntries(['target', 'candidate'].map(side => [side, {
    type: 'object', properties: {
      signature: { type: 'string', enum: ['hand_signed', 'printed_facsimile_only', 'unsigned', 'unreadable'] },
      label: { type: 'string', enum: ['autograph_authenticated', 'ordinary_card_grade', 'unreadable', 'not_applicable'] },
      labelText: { type: 'string', maxLength: 300 }, observation: { type: 'string', minLength: 1, maxLength: 600 },
    }, required: ['signature', 'label', 'labelText', 'observation'], additionalProperties: false,
  }])),
  required: ['target', 'candidate'], additionalProperties: false,
} as const;

export const SPORTS_CARD_AUTOGRAPH_VISUAL_INSTRUCTION = 'SPORTS CARD AUTOGRAPH IDENTITY: Inspect TARGET and CANDIDATE separately. Return visualEvidence.autographAssessment with target and candidate objects, each containing signature (hand_signed, printed_facsimile_only, unsigned, or unreadable), label (autograph_authenticated, ordinary_card_grade, unreadable, or not_applicable), labelText (literal visible autograph/card-grade label text, empty if absent), and observation (where added ink is visible or which clear surfaces establish its absence). A factory-printed facsimile signature is part of card artwork, NOT a hand-added autograph. Compare any additional ink separately even if both cards have an identical printed signature. AUTO 10, PSA/DNA CERT or an explicit autograph authentication designation concerns the autograph, not the physical card grade; do not discard the signed status while correctly separating those grades. Same PSA NM 7, artwork, player, year and number cannot make a signed and unsigned card equivalent. If one clearly has an added hand autograph and the other clearly does not, or a mandatory autograph-authentication designation actually differs, return finalDecision=no_match and describe the material autograph difference. Holder shape, label layout, centering and ordinary descriptor lines remain harmless only when all material facts INCLUDING autograph agree. Missing AUTO in a listing title or a cropped label alone does NOT establish an unsigned card. A printed-only/unsigned observation requires a clear view of relevant card surfaces, not merely a title omission or unreadable area. For raw cards set label=not_applicable, not unreadable. If required autograph or designation evidence is obscured, inconsistent with the original target facts, or unconfirmed, return finalDecision=inconclusive. Never infer hand_signed solely from target/candidate text, borrow one image observation for the other, or copy a preliminary verdict. Return the model-owned finalDecision match/no_match/inconclusive consistent with BOTH image observations.';
