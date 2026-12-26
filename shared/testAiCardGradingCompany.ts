export type TestAiCardGradingCompanyRead = {
  identity: string | null;
  status: 'company' | 'missing' | 'invalid';
};

// Complete, finite verified names only. No containing-prose or brand-token aliases.
const COMPANIES: Readonly<Record<string, string>> = {
  psa: 'PSA', 'professional sports authenticator': 'PSA',
  'professional sports authenticator (psa)': 'PSA',
  bgs: 'BGS', bvg: 'BVG', bccg: 'BCCG', sgc: 'SGC', cgc: 'CGC',
  'cgc cards': 'CGC', csg: 'CSG', hga: 'HGA', isa: 'ISA', gma: 'GMA',
  ksa: 'KSA', tag: 'TAG', 'tag grading': 'TAG', wata: 'WATA',
};
const MISSING = /^(?:other|unknown|n\s*\/?\s*a|not\s+applicable|not\s+(?:available|provided|specified|known)|none|null|undefined|unspecified|unavailable|missing|unreadable|see\s+(?:details|description)|refer\s+to\s+(?:details|description)|[-–—?]+)$/i;
const UNCERTAIN = /\?|\b(?:not|no|without|fake|style|possibly|maybe|uncertain|replica|imitation)\b|\bgraded\s+by\b/i;
const AUTOGRAPH = /^(?:psa\s*\/\s*dna|professional sports authenticator\s*\/\s*dna(?:\s*\(psa\s*\/\s*dna\))?)$/i;
const CORPORATE_COMMA = /^[^,]+,\s*(?:ltd\.?|limited|inc\.?|incorporated|llc|llp|plc|corp\.?|corporation|co\.?|company)$/i;

/** Comparison identity only: never rewrite provider/inventory values or grades. */
export function readTestAiCardGradingCompany(value: unknown): TestAiCardGradingCompanyRead {
  const missing: TestAiCardGradingCompanyRead = { identity: null, status: 'missing' };
  const invalid: TestAiCardGradingCompanyRead = { identity: null, status: 'invalid' };
  if (value === null || value === undefined) return missing;
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return invalid;
  const company = value.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!company || MISSING.test(company)) return missing;
  if (!/\p{L}/u.test(company) || UNCERTAIN.test(company)) return invalid;
  if (AUTOGRAPH.test(company)) return { identity: 'PSA/DNA', status: 'company' };
  const alias = company.toLowerCase().replace(/\(\s*psa\s*\)/, '(psa)').replace(/\s*\(/, ' (');
  if (Object.hasOwn(COMPANIES, alias)) return { identity: COMPANIES[alias], status: 'company' };
  // Corporate punctuation is material, not removed to reach a known alias.
  // Unknown wrappers and list syntax cannot select even an identical UUID.
  if (!/^[\p{L}\p{N} .,&'’\-–—]+$/u.test(company)) return invalid;
  if (company.includes(',') && !CORPORATE_COMMA.test(company)) return invalid;
  const members = company.toLowerCase().split(/\s*&\s*|\s+and\s+/i);
  if (members.length > 1 && members.filter(member => Object.hasOwn(COMPANIES, member.trim())).length > 1) return invalid;
  return { identity: company.toUpperCase(), status: 'company' };
}
