/**
 * Unopened Product is authenticated/certified, not numerically graded.
 * Scope must come from the actual target item type, never the candidate's
 * title, a seal, a company name or an absent/ambiguous item type.
 */
export function isCertificationOnlyUnopenedProduct(itemType: unknown): boolean {
  return typeof itemType === 'string'
    && itemType.length <= 128
    && itemType.normalize('NFKC').trim().toLowerCase().replace(/[\s_-]+/g, '') === 'unopenedproduct';
}

/** These are not identity/score requirements in the explicit target scope. */
export function isUnopenedProductNumericGradingField(field: unknown): boolean {
  return typeof field === 'string' && /^(?:isgraded|graded|gradingstatus|gradingstate|gradestate|gradedorraw|raworgraded|gradedstate|grade|numericgrade|professionalgrade|finalgrade|gamegrade|gradequalifier|qualifier|gradedesignation|labeldesignation|designation|certificationlabelstatus)$/.test(
    field.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );
}
