// Inventory-only choices: do not infer or rewrite edition/language evidence.
export const POKEMON_UNOPENED_PRODUCT_EDITIONS = [
  '1st Edition',
  'Unlimited',
  'Standard / Unmarked',
  'Unknown / Unverified',
  'Not Applicable',
] as const;

export const POKEMON_UNOPENED_PRODUCT_LANGUAGES = [
  'English',
  'Japanese',
  'Chinese',
  'Korean',
  'French',
  'German',
  'Italian',
  'Spanish',
  'Portuguese',
  'Other',
  'Unknown',
] as const;

/** Complete-listing validation only; draft saves deliberately remain incomplete. */
export function getPokemonUnopenedInventoryFieldErrors(input: {
  category?: string;
  itemType?: string;
  itemDetails?: Record<string, unknown> | null;
}, options: { allowMissingEdition?: boolean } = {}): Record<string, string> {
  if (input.category !== 'pokemon' || input.itemType !== 'unopened_product') return {};
  const errors: Record<string, string> = {};
  const edition = input.itemDetails?.edition;
  if (edition === undefined || edition === null || edition === '') {
    if (!options.allowMissingEdition) errors.edition = 'Edition is required';
  } else if (!POKEMON_UNOPENED_PRODUCT_EDITIONS.some(option => option === edition)) {
    errors.edition = 'Select a valid Edition option';
  }
  const language = input.itemDetails?.language;
  if (language !== undefined && language !== null && language !== ''
      && !POKEMON_UNOPENED_PRODUCT_LANGUAGES.some(option => option === language)) {
    errors.language = 'Select a valid Language option';
  }
  return errors;
}
