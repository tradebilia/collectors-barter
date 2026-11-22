// Inventory-form policy only. This does not change source matching or lot admission.
type StampFormData = Record<string, any>;
export const STAMP_ATTACHMENT_FIELDS = ['stampsAttached', 'stampArrangement', 'customStampArrangement'] as const;

export function isSingleStampForm(data: StampFormData): boolean {
  return data.category === 'stamps' && data.itemType === 'single_stamp';
}

export function stampFormQuantity(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (String(value).trim() === '') return null;
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity >= 1 ? quantity : null;
}

// Undefined means this is not one of the scoped fields; use normal form logic.
export function stampAttachmentFieldVisibility(fieldName: string, data: StampFormData): boolean | undefined {
  if (!isSingleStampForm(data)) return undefined;
  const quantity = stampFormQuantity(data.quantity);
  if (fieldName === 'stampsAttached') return quantity !== null && quantity > 1;
  if (fieldName === 'stampArrangement') {
    return quantity !== null && quantity > 2 && String(data.stampsAttached ?? '').trim().toLowerCase() === 'yes';
  }
  return undefined;
}

// Preserve the object reference when nothing changes, including other categories.
export function normalizeStampAttachmentForm<T extends StampFormData>(data: T): T {
  if (!isSingleStampForm(data)) return data;
  let next = data;
  const remove = (key: string) => {
    if (!Object.prototype.hasOwnProperty.call(next, key)) return;
    if (next === data) next = { ...data };
    delete next[key];
  };
  if (!stampAttachmentFieldVisibility('stampsAttached', data)) {
    STAMP_ATTACHMENT_FIELDS.forEach(remove);
    return next;
  }
  const attachment = String(data.stampsAttached ?? '').trim().toLowerCase();
  if (['yes', 'no'].includes(attachment) && data.stampsAttached !== attachment) {
    next = { ...data, stampsAttached: attachment };
  }
  if (!stampAttachmentFieldVisibility('stampArrangement', next)) {
    remove('stampArrangement');
    remove('customStampArrangement');
  } else if (next.stampArrangement !== 'Other') {
    remove('customStampArrangement');
  }
  return next;
}
