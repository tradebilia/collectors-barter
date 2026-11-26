/** Single-coin comparison presentation only; never scorer/admission authority. */
export const COIN_COMPARISON_COMPONENTS = [
  { fieldKey: 'coinTitleSeriesType', scorerField: 'coinTitleSeriesType', label: 'Coin title / series / type', rowAliases: ['coinTitleSeriesType'], valueAliases: ['series', 'coinSeries', 'coinType', 'coin', 'type', 'name', 'subject'] },
  { fieldKey: 'year', scorerField: 'yearDate', label: 'Year', rowAliases: ['yearDate', 'year', 'issueYear', 'mintYear'], valueAliases: ['year', 'issueYear', 'mintYear'] },
  { fieldKey: 'denomination', scorerField: 'denomination', label: 'Denomination', rowAliases: ['denomination', 'coinDenomination'], valueAliases: ['denomination', 'coinDenomination'] },
  { fieldKey: 'mintMark', scorerField: 'mintMark', label: 'Mint Mark', rowAliases: ['mintMark', 'mint'], valueAliases: ['mintMark', 'mint'] },
  { fieldKey: 'variety', scorerField: 'variety', label: 'Variety', rowAliases: ['variety', 'varietyName', 'coin', 'coinType', 'series', 'coinSeries'], valueAliases: ['variety', 'varietyName', 'coin', 'series', 'coinSeries', 'coinType'] },
  { fieldKey: 'grade', scorerField: 'numericGrade', label: 'Grade', rowAliases: ['numericGrade', 'grade', 'professionalGrade', 'finalGrade'], valueAliases: ['grade', 'numericGrade', 'professionalGrade', 'finalGrade'] },
  { fieldKey: 'certificationCompany', scorerField: 'gradingCompany', label: 'Grading Company', rowAliases: ['gradingCompany', 'certificationCompany', 'grader'], valueAliases: ['certificationCompany', 'gradingCompany', 'grader'] },
  { fieldKey: 'designation', scorerField: 'designationStrikeFinish', label: 'Strike / Designation (as printed on holder)', rowAliases: ['designationStrikeFinish', 'designation', 'strike', 'finish'], valueAliases: ['designation', 'strike', 'finish'] },
  { fieldKey: 'composition', scorerField: 'compositionMetal', label: 'Composition', rowAliases: ['compositionMetal', 'composition', 'metal'], valueAliases: ['composition', 'metal'] },
  { fieldKey: 'country', scorerField: 'countryIssuingAuthority', label: 'Country', rowAliases: ['countryIssuingAuthority', 'country', 'issuingCountry', 'issuingAuthority'], valueAliases: ['country', 'issuingCountry', 'issuingAuthority'] },
] as const;

export type CoinComparisonComponent = typeof COIN_COMPARISON_COMPONENTS[number];
const identifier = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const rowComponents = new Map<string, CoinComparisonComponent>();
for (const component of COIN_COMPARISON_COMPONENTS) {
  for (const alias of component.rowAliases) rowComponents.set(identifier(alias), component);
}

/** Row aliases identify a component, not additional accepted raw facts. */
export function coinComparisonComponent(field: string): CoinComparisonComponent | undefined {
  return rowComponents.get(identifier(field));
}

/** Components may read the same source field without sharing points or identity. */
export function coinComponentReadsField(component: CoinComparisonComponent, field: string): boolean {
  return component.valueAliases.some(alias => identifier(alias) === identifier(field));
}
