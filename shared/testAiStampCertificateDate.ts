/** Parsing-only view: never rewrite stored/provider titles or signed source facts. */
export function stampCertificateMetadataText(value: unknown, category: string): string {
  const text = String(value ?? '');
  if (category.toLowerCase().replace(/[^a-z0-9]+/g, '') !== 'stamps') return text;
  // Consume the entire numeric pair and optional presentation wrappers. A
  // nonnumeric sentinel preserves PSE evidence but prevents whitespace bridging
  // from manufacturing `PSE 90` out of `PSE (09/13) 90`.
  return text.replace(/\bPSE(?=\b|\d)(?:\s*[(“"'‘])*\s*\d+\s*\/\s*\d+(?![\w/]|\.\d)(?:\s*[)”"'’])*/gi,
    'PSE [certificate date]');
}

/** Disregard date notation misplaced inside a structured item-metadata field. */
export function stampCertificateMetadataFieldText(value: unknown, category: string, field = ''): string {
  const original = String(value ?? '');
  // A provider may put the complete certificate label in any structured
  // field. In non-certifier fields, PSE plus its month/year is not metadata
  // for that field and must become unknown.
  if (category.toLowerCase().replace(/[^a-z0-9]+/g, '') === 'stamps'
    && /^\s*PSE\s*(?:[(“"'‘]\s*)?\d+\s*\/\s*\d+(?:\s*[)”"'’])?\s*(?:cert(?:ificate)?\.?)?\s*$/i.test(original)
    && !/^(?:certificationcompany|gradingcompany|grader)$/i.test(field.toLowerCase().replace(/[^a-z0-9]/g, ''))) return '';
  const semantic = stampCertificateMetadataText(original, category);
  if (semantic === original) return original;
  // PSE remains evidence only in a certification-company field. Otherwise keep
  // independent real values (e.g. `1895 PSE (09/2013)` -> `1895`), not date noise.
  const certifier = /^(?:certificationcompany|gradingcompany|grader)$/.test(field.toLowerCase().replace(/[^a-z0-9]/g, ''));
  return semantic.replace(/\bPSE \[certificate date\](?:\s+cert(?:ificate)?\.?)?/gi, certifier ? 'PSE' : ' ')
    .replace(/\s+/g, ' ').trim();
}

/** A misplaced standalone date in HIPStamp's grade field is unknown, not 09. */
export function isStampCertificateDateValue(value: unknown): boolean {
  return /^(?:\s*[(“"'‘])*\s*\d+\s*\/\s*\d+(?:\s*[)”"'’])*\s*$/.test(String(value ?? ''));
}
