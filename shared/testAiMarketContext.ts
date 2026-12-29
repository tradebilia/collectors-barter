import type { CandidateDisplayRow } from './testAiCandidateLedger';
import { candidateExecutionReceipt, formatCandidateDisplayPrice, hasActualVisualResponse, isHardCandidateDisplayException } from './testAiCandidateStatus';
import { hasCandidateImageReference } from './testAiCandidateImages';
import { extractCandidateStructuredMetadata, meaningfulMetadataText, metadataBooleanState, readMetadataValue } from './testAiMetadataValues';
import { parseComparableGrade, readSourceGradeClaimsFromTitle } from './testAiGradeComparison';
import { isRetiredTestAiSource } from './testAiRetiredSources';
import { hasStrongVisualContradiction, highScoreVisualAdmission, isNonMaterialComicProtectiveSleeveDifference, isNonMaterialComicSignaturePresentationDifference, isNonMaterialComicUnlabeledClearHolderDifference, isNonMaterialGradedHolderPresentationDifference } from './testAiHighScoreAdmission';
import { isComicsOriginalArt } from './testAiCriteria';
import { candidateVisualFinalDecision } from './testAiVisualDecision';
import { determineExplicitGradingState } from './testAiExplicitGradingState';
import { isSportsCardBoxProduct, sportsCardBoxGradingFormat } from './testAiSportsCardBoxPolicy';
import { isCertificationOnlyUnopenedProduct } from './testAiUnopenedProductCertification';

export function isCurrentMarketContextSource(input: {
  sourceId?: string | null;
  role?: string | null;
  kind?: string | null;
  saleStatus?: string | null;
  priceBasis?: string | null;
}): boolean {
  if (isRetiredTestAiSource(input.sourceId)) return false;
  return input.sourceId === 'ebay_active'
    || input.sourceId === 'ebay_active_listings'
    // Exact canonical HIPStamp Active ID, never a retired-source alias.
    || input.sourceId === 'hipstamp'
    || input.role === 'asking_price_context'
    || input.saleStatus === 'active'
    || input.priceBasis === 'asking';
}

/** Cardsight live listings are valid current-market asking context, but their
 * non-sale economics must never authorize completed-sale valuation. */
export function isCardsightLiveAskingContext(row: CandidateDisplayRow): boolean {
  const sourceEconomics = (row as any).sourceEconomics;
  return row.sourceId === 'cardsight_ai'
    && (row.saleStatus === 'active'
      || (row as any).sourceEndpoint === 'marketplace'
      || sourceEconomics?.convention === 'active_ask');
}

const CARDSIGHT_LIVE_CONTEXT_ALLOWED_BLOCKERS = new Set([
  'SOURCE_DISPOSITION_RESTRICTIVE', 'NOT_COMPLETED', 'UNKNOWN_PRICE_BASIS',
]);

export function cardsightLiveContextHasBlockingCode(row: CandidateDisplayRow, codes: readonly string[] | undefined): boolean {
  if (!codes?.length) return false;
  if (!isCardsightLiveAskingContext(row)) return true;
  return codes.some((code) => !CARDSIGHT_LIVE_CONTEXT_ALLOWED_BLOCKERS.has(code));
}

/** Completed-sale diagnostics are retained, not reused as live-context denials.
 * This reads a reconciled server result for display; it never issues authority. */
const CARDSIGHT_CONTEXT_SALE_ONLY_CODES = new Set([
  ...CARDSIGHT_LIVE_CONTEXT_ALLOWED_BLOCKERS, 'AUCTION_AMOUNT_UNRESOLVED',
  'REQUIRED_APPROVAL_MISSING', 'INVALID_DATE', 'HISTORICAL_DATE',
]);
export function hasFinalCardsightCurrentMarketContext(row: CandidateDisplayRow): boolean {
  const final = row.valuationUse;
  const source = final?.sourceAdmission;
  const identity = final?.identityAdmission;
  return row.sourceId === 'cardsight_ai'
    && final?.use?.code === 'CURRENT_MARKET_CONTEXT' && final.use.currentMarketContext === true
    && final.use.currentMarketContextCurrency === 'USD'
    && typeof final.use.currentMarketContextPrice === 'number'
    && Number.isFinite(final.use.currentMarketContextPrice) && final.use.currentMarketContextPrice > 0
    && source?.verification === 'verified' && source.verifiedSourceId === 'cardsight_ai'
    && source.currentMarketContextEligible === true && !source.approvalFailure
    && identity?.accepted === true && identity.serverCurrentMarketContextApprovalVerified === true
    && identity.basis === 'server_current_market_visual'
    && !identity.blockerCodes?.length && !identity.categoryIdentity?.conflicts?.length
    && (source.blockerCodes ?? []).every((code: string) => CARDSIGHT_CONTEXT_SALE_ONLY_CODES.has(code))
    && !(final.use.reasonCodes ?? []).some((code: string) => !CARDSIGHT_CONTEXT_SALE_ONLY_CODES.has(code)
      && code !== 'VERIFIED_MATCHED_ACTIVE_ASK_CONTEXT_ONLY')
    && isConfirmedCurrentMarketVisualMatch(row)
    && !isHardCandidateDisplayException(row)
    && row.evidenceDisposition !== 'rejected_objective_conflict'
    && !currentMarketContextGradingHold(row);
}

type GradingContextHold = { kind: 'conflict' | 'review'; reason: string };
const fieldKey = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const bareValue = (value: unknown) => String(value ?? '').replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+title\)\s*$/i, '').trim();

/** Only mutually coherent actual target declarations select this policy. */
function isCertificationOnlyContextRow(row: CandidateDisplayRow): boolean {
  const rows = Array.isArray(row.metadataFieldComparisons) ? row.metadataFieldComparisons : [];
  const targetTypes = [readMetadataValue(row.identityApproval?.targetFields, ['itemType']), ...rows
    .filter(comparison => comparison && typeof comparison === 'object'
      && fieldKey(comparison.fieldKey ?? comparison.targetField) === 'itemtype')
    .map(comparison => bareValue(comparison.targetValue))].map(meaningfulMetadataText).filter(Boolean);
  return targetTypes.length > 0 && targetTypes.every(isCertificationOnlyUnopenedProduct);
}

/** A retained initial response cannot stand in for a failed or pending deciding pass. */
export function hasCompletedUsableVisualResponse(row: CandidateDisplayRow): boolean {
  const receipt = candidateExecutionReceipt(row);
  if (!hasActualVisualResponse(row) || receipt?.state !== 'completed'
    || receipt.identity?.origin !== 'visual' || receipt.attempts.at(-1)?.outcome !== 'usable_review') return false;
  const audit = row.visualAudit;
  if (audit?.retryStatus === 'failed' || audit?.adjudicationStatus === 'unavailable') return false;
  if (audit?.finalPass === 'high_resolution_retry'
    && !receipt.attempts.some(attempt => attempt.stage === 'high_resolution_retry' && attempt.outcome === 'usable_review')) return false;
  return true;
}
function gradingState(value: unknown): 'graded' | 'raw' | null {
  const text = bareValue(value);
  const boolean = metadataBooleanState(text);
  if (boolean === 'yes' || /^(?:graded|slabbed|encapsulated)$/i.test(text)) return 'graded';
  if (boolean === 'no' || /^(?:raw|ungraded|not[\s-]*graded)$/i.test(text)) return 'raw';
  return null;
}

/** Context is still a comparable cohort: a score or asking price cannot clear a grading hold.
 * Use recorded comparison/review facts, never infer ungraded from an exposed Stamp photo.
 * This rule is shared with context summaries and can be reused by the Trade Room analyzer.
 */
export function currentMarketContextGradingHold(row: CandidateDisplayRow): GradingContextHold | null {
  const list = (value: unknown): any[] => Array.isArray(value) ? value : [];
  const rows: CandidateDisplayRow[] = list(row.metadataFieldComparisons).filter(comparison => comparison && typeof comparison === 'object');
  const key = (comparison: CandidateDisplayRow) => fieldKey(comparison.fieldKey ?? comparison.targetField);
  const category = row.comparisonTargetCategory ?? row.category ?? row.identityApproval?.targetFields?.category
    ?? rows.find(comparison => key(comparison) === 'category')?.targetValue;
  if (fieldKey(category) === 'disneypins') return null;
  const statusRows = rows.filter(comparison => /^(?:isgraded|graded|gradingstatus|gradingstate)$/.test(key(comparison)));
  const gradeRows = rows.filter(comparison => /^(?:grade|numericgrade|professionalgrade|finalgrade|gamegrade)$/.test(key(comparison)));
  const companyRows = rows.filter(comparison => /^(?:certificationcompany|gradingcompany|grader)$/.test(key(comparison)));
  // Use target-side context actually retained by the producer. A candidate Box
  // title or BBCE name alone cannot establish the target category/product scope.
  const targetFields = row.identityApproval?.targetFields;
  const targetContextValue = (aliases: string[]) => rows.filter(comparison => aliases.includes(key(comparison)))
    .map(comparison => meaningfulMetadataText(bareValue(comparison.targetValue))).find(Boolean)
    || readMetadataValue(targetFields, aliases);
  // Only actual, mutually compatible target declarations select this policy.
  // Never use row.itemType (a candidate fact), its Box title or factory sealing.
  if (isCertificationOnlyContextRow(row)) {
    const authenticationRows = rows.filter(comparison => /^(?:authenticationcompany|authenticator|certificationcompany|gradingcompany|grader|authenticated|authentication|authenticationincluded|authenticationstatus|isauthenticated)$/.test(key(comparison)));
    const recorded = [...list(row.preVisionExclusionReasons), ...list(row.evidenceReasons),
      ...list(row.valuationUse?.sourceAdmission?.reasonDetails), ...list(row.valuationUse?.identityAdmission?.reasonDetails)]
      .find(reason => typeof reason === 'string' && /(?:authentication|certification|grading) company differs|authentication (?:state|status) differs/i.test(reason));
    if (recorded) return { kind: 'conflict', reason: recorded };
    const conflicting = authenticationRows.find(comparison => comparison.status === 'different'
      || comparison.titleDerivedStatus === 'different');
    if (conflicting) return { kind: 'conflict', reason: `Authentication ${/company|grader|authenticator/.test(key(conflicting)) ? 'company' : 'status'} differs: target “${conflicting.targetValue}”; candidate “${meaningfulMetadataText(bareValue(conflicting.candidateValue)) || conflicting.titleDerivedValue}”.` };
    const unresolved = authenticationRows.find(comparison => {
      const target = meaningfulMetadataText(bareValue(comparison.targetValue));
      const company = /company|grader|authenticator/.test(key(comparison));
      const required = company ? Boolean(target) : metadataBooleanState(target) === 'yes';
      // Title evidence can fill missing facts, never erase malformed,
      // conflicting, bounded-out or otherwise unresolved original evidence.
      const resolution = comparison.candidateResolution;
      const unresolvedOriginal = resolution && !['resolved', 'missing'].includes(resolution.state);
      const missingOriginal = !meaningfulMetadataText(bareValue(comparison.candidateValue));
      const titleFillsMissing = comparison.titleDerivedStatus === 'match' && missingOriginal;
      return [comparison.targetValue, comparison.candidateValue, comparison.titleDerivedValue]
        .some(value => /^conflicted\b/i.test(bareValue(value)))
        || unresolvedOriginal || required && comparison.status !== 'match' && !titleFillsMissing;
    });
    if (unresolved) return { kind: 'review', reason: 'Required unopened-product authentication/certification is not confirmed. Verify the authenticator and any required certification before including this listing in Current Market Context.' };
    // Product, seal, quantity, deciding visual, signed-source and financial
    // gates remain owned by the surrounding final-admission flow.
    return null;
  }
  const targetTitle = meaningfulMetadataText(row.comparisonTargetTitle) || readMetadataValue(targetFields, ['title']);
  const boxTarget = isSportsCardBoxProduct(category, targetContextValue(['itemtype']),
    targetContextValue(['productformat', 'format']), targetTitle);
  const sportsTarget = fieldKey(category) === 'sportscards';
  const originalTarget = sportsTarget ? determineExplicitGradingState({ ...targetFields, aspects: [...statusRows, ...gradeRows, ...companyRows]
    .map(comparison => ({ name: key(comparison), value: bareValue(comparison.targetValue) })) },
  { category, title: targetTitle, itemType: targetContextValue(['itemtype']),
    productFormat: targetContextValue(['productformat', 'format']) }) : null;
  const explicitTarget = originalTarget?.state === 'raw' || originalTarget?.state === 'graded' ? originalTarget.state
    : statusRows.map(comparison => gradingState(comparison.targetValue)).find(Boolean);
  const targetRaw = explicitTarget === 'raw';
  const targetGrade = targetRaw ? null : gradeRows.map(comparison => parseComparableGrade(bareValue(comparison.targetValue), { allowBareNumeric: true, category })).find(Boolean);
  const gradingCompanyRows = boxTarget ? companyRows.filter(comparison => !/^BBCE$/i.test(bareValue(comparison.targetValue))
    || [comparison.candidateValue, comparison.titleDerivedValue].some(value => {
      const company = meaningfulMetadataText(bareValue(value));
      return Boolean(company) && !/^BBCE$/i.test(company);
    })) : companyRows;
  const targetCompany = targetRaw ? '' : companyRows.map(comparison => meaningfulMetadataText(bareValue(comparison.targetValue)))
    .find(company => company && (!boxTarget || !/^BBCE$/i.test(company))) ?? '';
  const targetState = explicitTarget ?? (sportsTarget && originalTarget?.state === 'unknown' ? null : targetGrade || targetCompany ? 'graded' : null);
  const gradingRows = [...statusRows, ...(targetRaw ? [] : [...gradeRows, ...gradingCompanyRows])];
  const finalDecision = candidateVisualFinalDecision(row);
  const details = [
    ...list(row.preVisionExclusionReasons), ...list(row.evidenceReasons),
    ...list(row.valuationUse?.sourceAdmission?.reasonDetails),
    ...list(row.valuationUse?.identityAdmission?.reasonDetails),
    row.valuationUse?.sourceAdmission?.approvalFailure?.detail,
    ...(finalDecision === undefined ? [row.visualReviewRationale] : []),
  ].filter((value): value is string => typeof value === 'string' && Boolean(value.trim()));
  const conflict = details.find(reason => /grading state differs|raw\/graded state differs|\b(?:numeric )?grade differs:|\bgrading company differs:/i.test(reason));
  if (conflict) return { kind: 'conflict', reason: conflict };
  const candidateDetails = sportsTarget ? extractCandidateStructuredMetadata(row) : null;
  const originalCandidate = sportsTarget ? determineExplicitGradingState({ ...row,
    structuredMetadata: [row.structuredMetadata ?? {}, { aspects: row.localizedAspects }] }, {
    category, title: row.title,
    itemType: readMetadataValue(candidateDetails, ['itemType']) || (/\bbox\b/i.test(String(row.title ?? '')) ? 'unopened_product' : undefined),
    productFormat: sportsCardBoxGradingFormat(readMetadataValue(candidateDetails, ['productFormat', 'format']), row.title),
  }) : null;
  if (originalTarget?.state === 'conflicted' || originalCandidate?.state === 'conflicted'
    || gradingRows.some(comparison => [comparison.targetValue, comparison.candidateValue, comparison.titleDerivedValue]
    .some(value => /^conflicted\b/i.test(bareValue(value))))) return { kind: 'review',
    reason: 'The grading declarations are conflicting. Resolve the grading status before including this listing in Current Market Context.' };
  if (sportsTarget && originalTarget?.state === 'unknown' && originalCandidate?.state === 'graded') return {
    kind: 'review',
    reason: 'Independent candidate grading is declared, but target grading compatibility remains Unknown; hold for required grading review.' };
  const candidateStates = statusRows.flatMap(comparison => [comparison.candidateValue, comparison.titleDerivedValue])
    .map(gradingState).filter(Boolean);
  if (originalCandidate?.state === 'raw' || originalCandidate?.state === 'graded') candidateStates.push(originalCandidate.state);
  if (targetState && candidateStates.some(candidate => candidate !== targetState)) return { kind: 'conflict',
    reason: `Grading status differs: target is ${targetState === 'raw' ? 'ungraded' : 'graded'}, but the candidate is ${targetState === 'raw' ? 'graded' : 'ungraded'}.` };
  // Respect the producer's normalized grade/company comparison, including
  // category-specific equivalent graders. Never compare raw display strings.
  const different = gradingRows.find(comparison => comparison.status === 'different' && meaningfulMetadataText(bareValue(comparison.targetValue)));
  if (different) return { kind: 'conflict', reason: `${different.targetField ?? different.fieldKey} differs: target “${different.targetValue}”; candidate “${meaningfulMetadataText(bareValue(different.candidateValue)) || different.titleDerivedValue}”.` };
  const codes = new Set([
    ...list(row.valuationUse?.use?.reasonCodes), ...list(row.valuationUse?.sourceAdmission?.blockerCodes),
    ...list(row.valuationUse?.identityAdmission?.blockerCodes),
  ]);
  if (codes.has('GRADE_ADJACENT') || codes.has('CERTIFICATION_ADJACENT')) return { kind: 'review',
    reason: 'The final grading or certification check did not establish a compatible comparable. This listing is not included in Current Market Context.' };
  const approvalFailure = row.valuationUse?.sourceAdmission?.approvalFailure;
  const gradingFailure = /APPROVAL_(?:GRADED_EVIDENCE_INCOMPLETE|UNGRADED_STATE_UNCONFIRMED)/;
  const recordedFailure = details.find(reason => gradingFailure.test(reason));
  if (recordedFailure || gradingFailure.test(String(approvalFailure?.code ?? ''))) return { kind: 'review',
    reason: recordedFailure || approvalFailure?.detail || 'The final approval did not confirm the required grading compatibility.' };

  const requiredRows = gradingRows.filter(comparison => meaningfulMetadataText(bareValue(comparison.targetValue)));
  const missing = requiredRows.some(comparison => comparison.status === 'unknown');
  const receipt = candidateExecutionReceipt(row);
  const audit = row.visualAudit;
  const decidingVerdict = finalDecision === 'match' ? 'match'
    : finalDecision === 'no_match' ? 'mismatch'
    : finalDecision === 'inconclusive' ? 'unreadable'
    : audit?.finalPass === 'high_resolution_retry' ? audit.retryVerdict
    : audit?.finalPass === 'initial' ? audit.initialVerdict : receipt?.identity?.reviewVerdict;
  const confirmed = hasCompletedUsableVisualResponse(row)
    && (finalDecision === 'match' || receipt?.identity?.result === 'match') && decidingVerdict === 'match';
  // Display pixels are not pass-bound. A retry must carry its own final
  // evidence; missing retry evidence cannot borrow an earlier label reading.
  const evidence = audit?.finalPass === 'high_resolution_retry' ? audit.finalEvidence
    : audit?.finalEvidence ?? row.visualEvidence ?? audit?.initialEvidence;
  const visibleProof = targetState === 'raw' ? evidence?.rawOrLooseVisible === true && evidence?.slabVisible === false
    : evidence?.graderVisible === true && (!targetGrade || evidence?.numericGradeVisible === true && evidence?.gradeMatches === true);
  const visualDifferenceText = list(row.visualDifferences).flatMap(difference => {
    if (!difference || typeof difference !== 'object') return [];
    const value = difference as Record<string, unknown>;
    return [value.field, value.targetObservation, value.candidateObservation, value.impact];
  }).filter(value => typeof value === 'string').join(' ');
  const visualRawPresentationConflict = finalDecision === undefined && targetState === 'graded'
    && /\bcandidate\b[^.]{0,220}\b(?:raw|ungraded|loose|opened|no\s+(?:visible\s+)?(?:grading\s+)?(?:slab|holder|label|grade)|outside\s+(?:a\s+)?(?:grading\s+)?holder)\b/i.test(
      `${String(row.visualReviewRationale ?? '')} ${visualDifferenceText}`);
  const visiblyRawAgainstGradedTarget = fieldKey(category) === 'vintagetoys'
    && targetState === 'graded'
    && evidence?.rawOrLooseVisible === true
    && evidence?.slabVisible === false
    && evidence?.gradingLabelVisible !== true
    && evidence?.graderVisible !== true;
  if (visiblyRawAgainstGradedTarget || visualRawPresentationConflict) return { kind: 'conflict',
    reason: 'Grading status differs: the target is graded, but visual evidence shows the candidate as raw or outside a grading holder.' };
  // PSE numeric certificates can document the grade without a slab. Require
  // the real declared grade and PSE, never a date, serial, price or bare match.
  const certificateCategory = fieldKey(category) === 'stamps' || !category && /^PSE$/i.test(targetCompany);
  const claims = certificateCategory ? readSourceGradeClaimsFromTitle(String(row.title ?? ''), { category: 'stamps' }) : [];
  const titlePse = String(row.title ?? '').match(/\bPSE\b/i);
  const pseNotNegated = titlePse && !/\b(?:not|no|without|non)\b[^.!?;]{0,48}$/i.test(String(row.title).slice(Math.max(0, (titlePse.index ?? 0) - 48), titlePse.index));
  const certificateGrade = targetGrade && [...claims.map(claim => claim.comparable),
    ...gradeRows.flatMap(comparison => [comparison.candidateValue, comparison.titleDerivedValue])
      .map(value => parseComparableGrade(bareValue(value), { category: 'stamps', allowBareNumeric: true }))]
    .some(grade => grade && !grade.qualifierUncertain && grade.numeric === targetGrade.numeric);
  const certificateCompany = companyRows.some(comparison => comparison.status === 'match') || Boolean(pseNotNegated);
  const certificateProof = certificateCategory && /^PSE$/i.test(targetCompany) && certificateGrade && certificateCompany;
  const serverProof = row.valuationUse?.identityAdmission?.serverFinalApprovalVerified === true;
  const gradingConfirmed = serverProof || confirmed && (visibleProof || certificateProof);
  const gradingUnknownReason = details.find(reason => /\b(?:required\s+)?(?:numeric\s+)?grad(?:e|ing(?:\s+status)?)\b[^.]{0,100}\b(?:not\s+(?:confirmed|verified|stated|readable)|cannot\s+be\s+(?:verified|confirmed)|unknown|unconfirmed|unreadable)\b|\b(?:unknown|unconfirmed|missing)\b[^.]{0,60}\bgrad(?:e|ing)/i.test(reason));
  if ((missing || gradingUnknownReason) && !gradingConfirmed) return { kind: 'review',
    reason: gradingUnknownReason ?? details.find(reason => /grad(?:e|ed|ing)|certif/i.test(reason))
      ?? 'Required grading compatibility is not confirmed. Verify that both items have compatible grading status and any required grade and certification before including this listing in Current Market Context.' };
  return null;
}

/** Context cohort only, never completed-sale approval or signing authority.
 * An earlier usable response cannot authorize an unresolved deciding attempt.
 */
export function isConfirmedCurrentMarketVisualMatch(row: CandidateDisplayRow): boolean {
  const receipt = candidateExecutionReceipt(row);
  if (!hasCompletedUsableVisualResponse(row) || receipt?.hardExclusion) return false;
  const finalDecision = candidateVisualFinalDecision(row);
  if (finalDecision !== undefined) return finalDecision === 'match';
  if (receipt?.identity?.result !== 'match' || receipt.identity.reviewVerdict !== 'match') return false;
  if ([row.visualReviewStatus, row.visualIdentityResult].some(value => ['mismatch', 'rough_match', 'unreadable', 'manual_unknown'].includes(value))) return false;
  const audit = row.visualAudit;
  if (audit?.retryStatus === 'failed' || audit?.adjudicationStatus === 'unavailable') return false;
  if (audit?.finalPass === 'high_resolution_retry') {
    if (audit.retryVerdict !== 'match' || !receipt.attempts.some(attempt => attempt.stage === 'high_resolution_retry' && attempt.outcome === 'usable_review')) return false;
  } else if (audit?.finalPass === 'initial' && audit.initialVerdict !== 'match') {
    const explicitlyNormalizedUngradedMatch = audit.initialVerdict === 'rough_match'
      && audit.normalizations?.some((normalization: { rule?: string; verdictAfter?: string }) => normalization.rule === 'explicit_ungraded_nonmaterial_presentation_match'
        && normalization.verdictAfter === 'match') === true;
    if (!explicitlyNormalizedUngradedMatch) return false;
  }
  return true;
}

export type CurrentMarketContextAdmission = {
  eligible: boolean;
  basis: 'visual_match' | 'high_score_visual_uncertainty' | 'original_art_context' | 'candidate_image_unavailable' | 'held';
};
/** Workflow scope, not provider metadata or visual evidence. Older Cardsight
 * projections may omit target category; that source is Sports Cards only.
 */
function isSportsCardContextRow(row: CandidateDisplayRow): boolean {
  const comparisons = Array.isArray(row.metadataFieldComparisons) ? row.metadataFieldComparisons : [];
  const categories = [row.comparisonTargetCategory, row.identityApproval?.targetFields?.category, row.category,
    ...comparisons.filter(comparison => comparison && typeof comparison === 'object'
      && fieldKey(comparison.fieldKey ?? comparison.targetField) === 'category').map(comparison => comparison.targetValue)];
  return row.sourceId === 'cardsight_ai' || categories.some(category => fieldKey(category) === 'sportscards');
}
function isOriginalArtContextRow(row: CandidateDisplayRow): boolean {
  if (isSportsCardContextRow(row)) return false;
  const category = fieldKey(row.category ?? row.identityApproval?.targetFields?.category);
  return isComicsOriginalArt(row.itemType)
    || category === 'originalart'
    || row.metadataRanking?.scorerRole === 'original_art_relevance'
    || /^not_required_original_art(?:$|_)/i.test(String(row.visualRequirement ?? ''));
}

/** The explicit signed-item source policy is broad market relevance, not exact pixels. */
function isSignedItemNonVisualContextRow(row: CandidateDisplayRow): boolean {
  if (isSportsCardContextRow(row)) return false;
  return /^not_required_autograph(?:$|_)/i.test(String(row.visualRequirement ?? ''))
    || row.metadataRanking?.scorerRole === 'signed_item_relevance'
    || fieldKey(row.category ?? row.identityApproval?.targetFields?.category) === 'autographs'
      && row.visualRequirement === 'not_required';
}

/** Original Art sold rows are broad market evidence, not exact comparables. */
export function isPositiveOriginalArtSoldContextPrice(row: CandidateDisplayRow): boolean {
  const reasons = [...(Array.isArray(row.evidenceReasons) ? row.evidenceReasons : []), String(row.visualReviewRationale ?? '')].join(' ');
  const rawPrice = typeof row.price === 'object' && row.price !== null ? (row.price as any).value : row.price;
  const price = Number(rawPrice);
  return row.sourceId === 'sold_comps'
    && row.evidenceDisposition === 'context_only'
    && Number.isFinite(price) && price > 0
    && row.metadataRanking?.scorerRole === 'original_art_relevance'
    && !row.valuationUse?.use?.code?.includes('HARD_EXCLUDED')
    && !/rejected_objective_conflict|unproven|printed comic|reproduction|replica|copy|non[- ]original/i.test(reasons)
    && /Original Art market-range context only/i.test(reasons);
}
function requiresCompletedExactVisualMatch(row: CandidateDisplayRow): boolean {
  // Missing pixels mean review is unavailable, never that Sports Cards review
  // is optional. This closes both high-score and missing-image compatibility
  // paths, including legacy rows with no required flag or dispatch receipt.
  if (isSportsCardContextRow(row) || isCertificationOnlyContextRow(row)) return true;
  if (isOriginalArtContextRow(row) || isSignedItemNonVisualContextRow(row)) return false;
  const receipt = candidateExecutionReceipt(row);
  return row.visualRequirement === 'required' || hasCandidateImageReference(row)
    || Boolean(receipt?.selectedForReview || receipt?.attempts.length);
}
function highScoreContextAdmission(row: CandidateDisplayRow) {
  const finalDecision = candidateVisualFinalDecision(row);
  const hard = isHardCandidateDisplayException(row) || candidateExecutionReceipt(row)?.hardExclusion === true
    || row.evidenceDisposition === 'rejected_objective_conflict'
    || row.valuationUse?.use?.code === 'FINAL_HARD_EXCLUDED'
    || finalDecision !== undefined && (finalDecision !== 'match' || !hasCompletedUsableVisualResponse(row));
  const nonMaterialComicSignaturePresentation = finalDecision === undefined && fieldKey(row.category ?? row.identityApproval?.targetFields?.category) === 'comics'
    && isNonMaterialComicSignaturePresentationDifference(row.visualDifferences);
  const nonMaterialComicProtectiveSleeve = finalDecision === undefined && fieldKey(row.category ?? row.identityApproval?.targetFields?.category) === 'comics'
    && isNonMaterialComicProtectiveSleeveDifference(row.visualDifferences);
  const nonMaterialComicUnlabeledClearHolder = finalDecision === undefined && fieldKey(row.category ?? row.identityApproval?.targetFields?.category) === 'comics'
    && isNonMaterialComicUnlabeledClearHolderDifference(row.visualDifferences);
  const nonMaterialGradedHolderPresentation = finalDecision === undefined && isNonMaterialGradedHolderPresentationDifference(row.visualDifferences);
  const nonMaterialComicPresentation = nonMaterialComicSignaturePresentation || nonMaterialComicProtectiveSleeve || nonMaterialComicUnlabeledClearHolder;
  const nonMaterialPresentation = nonMaterialComicPresentation || nonMaterialGradedHolderPresentation;
  return highScoreVisualAdmission({ metadataMatchScore: row.metadataMatchScore,
    requiredVisualReview: requiresCompletedExactVisualMatch(row),
    completedVisualMatch: isConfirmedCurrentMarketVisualMatch(row),
    visualReviewStatus: finalDecision === 'match' ? 'match' : finalDecision === 'no_match' ? 'mismatch' : finalDecision === 'inconclusive' ? 'unreadable' : nonMaterialPresentation ? 'unreadable' : row.visualReviewStatus,
    strongVisualContradiction: finalDecision === 'no_match'
      || (!finalDecision && ((row.visualReviewStatus === 'mismatch' && !nonMaterialPresentation)
        || (row.visualIdentityResult === 'mismatch' && !nonMaterialPresentation)
        || hasStrongVisualContradiction(row.visualDifferences))), existingHardSafeguard: hard });
}

/** One cohort for cards, Run Summary and asking-price metrics. Sports Cards
 * require completed deciding Match even when no image reference exists. Other
 * legacy missing-image context is not a failed fetch, missing target, pending
 * review, score/cap exclusion or an unconfirmed response.
 */
export function currentMarketContextAdmission(row: CandidateDisplayRow): CurrentMarketContextAdmission {
  const held: CurrentMarketContextAdmission = { eligible: false, basis: 'held' };
  const finalDecision = candidateVisualFinalDecision(row);
  const sourceAdmissionCodes = row.valuationUse?.sourceAdmission?.blockerCodes;
  const useReasonCodes = row.valuationUse?.use?.reasonCodes;
  // A separate target/image-bound asking approval survives the sale-only audit.
  // A negative or incomplete final context result must not fall back to source UI.
  if (row.sourceId === 'cardsight_ai' && row.valuationUse?.use?.code === 'CURRENT_MARKET_CONTEXT') {
    return hasFinalCardsightCurrentMarketContext(row) ? { eligible: true, basis: 'visual_match' } : held;
  }
  // New decisions only classify visual identity. They never clear final source,
  // signed approval, economic or deterministic identity holds.
  if (finalDecision !== undefined && (finalDecision !== 'match' || !hasCompletedUsableVisualResponse(row)
    || row.valuationUse?.sourceAdmission?.approvalFailure
    || cardsightLiveContextHasBlockingCode(row, sourceAdmissionCodes)
    || row.valuationUse?.identityAdmission?.accepted === false
    || row.valuationUse?.identityAdmission?.blockerCodes?.length
    || row.valuationUse?.identityAdmission?.categoryIdentity?.conflicts?.length
    || cardsightLiveContextHasBlockingCode(row, useReasonCodes))) return held;
  if (!isCurrentMarketContextSource({ ...row, role: row.sourceRole ?? row.sourceRelevance?.role ?? row.role })
    || ['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT'].includes(row.valuationUse?.use?.code)
    || row.valuationUse?.use?.code === 'FINAL_HARD_EXCLUDED'
    || isHardCandidateDisplayException(row) || candidateExecutionReceipt(row)?.hardExclusion
    || row.evidenceDisposition === 'rejected_objective_conflict'
    || row.evidenceDisposition === 'pre_vision_score_excluded') return held;
  const gradingHold = currentMarketContextGradingHold(row);
  const highScoreAdmission = highScoreContextAdmission(row);
  if (gradingHold?.kind === 'conflict' || gradingHold && (finalDecision !== undefined || !highScoreAdmission.eligible)) return held;
  // Original Art is intentionally a broad market-context cohort, not an
  // exact visual comparable. The source route marks it as non-visual, so an
  // available candidate image must not create a visual-confirmation hold.
  // Keep this after the hard and grading gates above so material conflicts
  // remain excluded.
  if (isOriginalArtContextRow(row)) return { eligible: true, basis: 'original_art_context' };
  if (isConfirmedCurrentMarketVisualMatch(row)) return { eligible: true, basis: 'visual_match' };
  // References establish review eligibility, not retrieval success. A failed,
  // skipped or inconclusive deciding review cannot use the high-score fallback.
  if (requiresCompletedExactVisualMatch(row)) return held;
  if (highScoreAdmission.eligible) return { eligible: true, basis: 'high_score_visual_uncertainty' };
  if (hasCandidateImageReference(row) || formatCandidateDisplayPrice(row) === 'Price unavailable') return held;
  if ([row.visualReviewStatus, row.visualIdentityResult].some(value => value && value !== 'not_reviewed')) return held;
  const receipt = candidateExecutionReceipt(row);
  if (receipt && (receipt.attempts.length || receipt.selectedForReview
    || receipt.state !== 'not_dispatched'
    || !['candidate_image_unavailable', 'workflow_context_only'].includes(receipt.reasonCode)
    || receipt.identity?.origin === 'visual' || receipt.identity?.result === 'mismatch')) return held;
  // A malformed/unknown receipt is not evidence of a missing candidate image.
  if (row.visualExecution && !receipt) return held;
  if (row.visualAudit) return held;
  return { eligible: true, basis: 'candidate_image_unavailable' };
}
