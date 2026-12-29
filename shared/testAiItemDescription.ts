/** Item parsing only. Never replace the provider's original description. */
export function itemDescriptionForParsing(description: string): string {
  // Match headings before flattening HTML/whitespace. Masking keeps every raw
  // code-unit offset, including inline emphasis and nonbreaking-space entities.
  const scan = description.slice(0, 200000);
  // Two real continuation characters establish LF/CRLF or colon at the bound.
  // A sentinel prevents an artificial EOF from accepting incidental prose.
  const continuation = description.length > scan.length ? description.slice(scan.length, scan.length + 2) + '\0' : '';
  const blocks = /^(?:<\s*\/?\s*(?:p|div|h[1-6]|section|article|header|br|li)\b)/i;
  const view = scan.replace(/<[^>]*>/g, tag =>
    blocks.test(tag) ? '\n' + ' '.repeat(tag.length - 1) : ' '.repeat(tag.length))
    .replace(/&(?:nbsp|#160|#x0*a0);/gi, entity => ' '.repeat(entity.length)) + continuation;
  // A standalone heading, or a heading with a colon introducing its section.
  // "Learn more about us" and other incidental mid-sentence prose stay intact.
  const heading = /(?:^|\n)[^\S\n]*about[^\S\n]+us[^\S\n]*(?::|(?=\r?\n|$))/i.exec(view);
  if (!heading) return description;
  // The newline can be a masked opening tag. Include that tag in the ignored
  // section, but preserve a genuine preceding item paragraph's closing tag.
  let start = heading.index + (view[heading.index] === '\n' ? 1 : 0);
  if (start > 0 && scan[start - 1] === '<') start--;
  return description.slice(0, start);
}

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const DESCRIPTION_FIELDS = new Set([
  'description', 'shortdescription', 'itemdescription', 'listingdescription',
  'fulldescription', 'descriptiontext', 'itemdetailsdescription', 'descriptionhtml',
]);
export function isItemDescriptionField(name: string): boolean {
  return DESCRIPTION_FIELDS.has(key(name));
}
const JSON_CARRIERS = new Set([
  'itemdetails', 'fullitemdetails', 'details', 'catalog', 'metadata', 'rawmetadata',
  'structuredmetadata', 'normalizedstructuredmetadata', 'soldcompsmetadata',
  'itemspecifics', 'specifics', 'aspects', 'localizedaspects', 'raw',
  'originalprovidermetadata', 'providermetadata', 'rawinputsnapshot',
]);

/** Ephemeral evidence/serialization view; independent facts and titles survive.
 * Valid JSON metadata carriers retain their transport type. No original is
 * mutated or discarded, and this view never supplies scoring/visual authority.
 */
export function itemDescriptionEvidenceView<T>(input: T): T {
  const seen = new WeakMap<object, unknown>();
  let remaining = 100000;
  function visit(value: unknown, field: string, depth: number): unknown {
    if (typeof value === 'string') {
      if (isItemDescriptionField(field)) return itemDescriptionForParsing(value);
      if ((!field || JSON_CARRIERS.has(key(field))) && /^\s*[\[{]/.test(value) && value.length <= 200000) {
        let parsed: unknown;
        try { parsed = JSON.parse(value); } catch { return value; }
        const projected = visit(parsed, '', depth + 1);
        return projected === parsed ? value : JSON.stringify(projected);
      }
      return value;
    }
    if (!value || typeof value !== 'object') return value;
    const cached = seen.get(value);
    if (cached !== undefined) return cached;
    // Do not silently drop independent facts or return unsanitized text on a
    // bounded-out traversal. Existing callers fail closed on invalid evidence.
    if (depth > 32 || remaining-- <= 0) throw new Error('Item description evidence view exceeds bounded read');
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return value;
    const result: Record<string, unknown> | unknown[] = Array.isArray(value) ? [] : {};
    seen.set(value, result);
    let changed = false;
    const entries = Object.entries(value);
    const label = entries.find(([name, child]) => /^(?:name|key|label|propertyname)$/.test(key(name)) && typeof child === 'string')?.[1];
    const descriptionLabel = typeof label === 'string' && isItemDescriptionField(label) ? label : null;
    for (const [name, child] of entries) {
      const childField = Array.isArray(value) ? field : descriptionLabel && /^(?:value|values|propertyvalue)$/.test(key(name)) ? descriptionLabel : name;
      const projected = visit(child, childField, depth + 1);
      Object.defineProperty(result, name, { value: projected, enumerable: true, configurable: true, writable: true });
      changed ||= projected !== child;
    }
    if (!changed) { seen.set(value, value); return value; }
    return result;
  }
  return visit(input, '', 0) as T;
}
