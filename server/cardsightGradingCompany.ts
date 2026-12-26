import { readTestAiCardGradingCompany } from '../shared/testAiCardGradingCompany';

/** Comparison identity only. Output/provider company labels are never rewritten. */
export function cardsightGradingCompanyIdentity(value: unknown): string | null {
  return readTestAiCardGradingCompany(value).identity;
}

/** Two missing/malformed labels never agree; custom identities match only themselves. */
export function cardsightGradingCompaniesMatch(left: unknown, right: unknown): boolean {
  const identity = cardsightGradingCompanyIdentity(left);
  return identity !== null && identity === cardsightGradingCompanyIdentity(right);
}
