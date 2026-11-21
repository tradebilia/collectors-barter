function stampStatusKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Marketplace Mint describes an unused stamp; it is not a separate use state. */
export function normalizeStampStatus(value: unknown): string {
  const normalized = stampStatusKey(value);
  if (!normalized || normalized === 'unknown') return '';
  if (['mint', 'unused', 'mint never hinged', 'never hinged', 'mnh', 'nh'].includes(normalized)) return 'unused';
  if (['used', 'cancelled', 'canceled'].includes(normalized)) return 'used';
  if (['cto', 'cancelled to order', 'canceled to order'].includes(normalized)) return 'cto';
  return normalized;
}

/** Mint is a use-state prefix, never part of the canonical hinge status. */
export function normalizeStampHingeStatus(value: unknown): string {
  const normalized = stampStatusKey(value);
  if (!normalized || normalized === 'unknown') return '';
  if (['nh', 'never hinged', 'mint never hinged', 'unhinged', 'mnh'].includes(normalized)) return 'never_hinged';
  if (['lh', 'lightly hinged'].includes(normalized)) return 'lightly_hinged';
  if (['h', 'hinged', 'mh'].includes(normalized)) return 'hinged';
  if (['hh', 'heavily hinged'].includes(normalized)) return 'heavily_hinged';
  if (['hr', 'hinge remnant'].includes(normalized)) return 'hinge_remnant';
  if (['n a', 'not applicable'].includes(normalized)) return 'not_applicable';
  return normalized;
}
