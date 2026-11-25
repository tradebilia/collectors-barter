/**
 * User-supplied raw-condition reference. These approximate US equivalents
 * describe condition, not certified prices or eligibility for guide valuation.
 * Do not use this display table to select a price or infer numeric intervals.
 */
const NUMISTA_RAW_CONDITION_REFERENCE = [
  { code: 'G', meaning: 'Good', approximateUsGrade: 'G-4' },
  { code: 'VG', meaning: 'Very Good', approximateUsGrade: 'VG-8' },
  { code: 'F', meaning: 'Fine', approximateUsGrade: 'F-12' },
  { code: 'VF', meaning: 'Very Fine', approximateUsGrade: 'VF-20' },
  { code: 'XF', meaning: 'Extremely Fine', approximateUsGrade: 'XF-40' },
  { code: 'AU', meaning: 'About Uncirculated', approximateUsGrade: 'AU-50' },
  { code: 'UNC', meaning: 'Uncirculated', approximateUsGrade: 'MS-60 or better' },
] as const;

export function numistaRawConditionReference(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const code = value.trim().toUpperCase();
  return NUMISTA_RAW_CONDITION_REFERENCE.find(condition => condition.code === code);
}
