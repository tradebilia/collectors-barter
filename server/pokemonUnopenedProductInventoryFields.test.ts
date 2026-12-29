// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddInventoryForm } from '../client/src/hooks/useAddInventoryForm';
import { FieldWithCustomInput } from '../client/src/components/FieldWithCustomInput';
import { POKEMON_UNOPENED_PRODUCT_FIELDS } from '../client/src/lib/fieldDefinitionsGenerated';
import { ALL_FIELD_DEFINITIONS } from '../client/src/lib/fieldDefinitionsComplete';
import { pokemonUnopenedproductLayout } from '../client/src/lib/layoutConfigs/layouts/pokemon_unopened_product';

const EDITIONS = ['1st Edition', 'Unlimited', 'Standard / Unmarked', 'Unknown / Unverified', 'Not Applicable'];
const LANGUAGES = ['English', 'Japanese', 'Chinese', 'Korean', 'French', 'German', 'Italian', 'Spanish', 'Portuguese', 'Other', 'Unknown'];
const BASE = {
  category: 'pokemon' as const, itemType: 'unopened_product',
  listingTitle: 'Synthetic Pokemon sealed booster box', tradeValue: '100',
  condition: 'mint', productName: 'Pokemon', setName: 'Base Set',
  productType: 'Booster Box', releaseYear: '1999', era: 'Vintage (WOTC)',
  factorySealed: 'yes', authenticated: 'no', quantity: '1',
  shippingAvailable: 'yes', description: 'Synthetic inventory form fixture.',
};
const PHOTOS = [{}]; // Inert presence only: no upload, database or provider access.
type Form = ReturnType<typeof useAddInventoryForm>;
let form: Form;
let root: Root;
let container: HTMLDivElement;
let previousActEnvironment: unknown;

function Probe({ renderFields = false }: { renderFields?: boolean }) {
  form = useAddInventoryForm(PHOTOS);
  if (!renderFields) return null;
  return createElement('div', {}, ...(['required', 'recommended'] as const).map(requirement =>
    createElement('section', { key: requirement, 'data-section': requirement },
      ...form.getFieldsByRequirement(requirement).filter(field => ['edition', 'language'].includes(field.name)).map(field =>
        createElement(FieldWithCustomInput, {
          key: field.name, field, value: form.formData[field.name], formData: form.formData,
          onChange: value => form.updateField(field.name, value),
          onOtherChange: value => form.updateOtherField(field.name, value), error: form.errors[field.name],
        }),
      ),
    ),
  ));
}
async function mount(data = BASE, renderFields = false) {
  await act(async () => { root.render(createElement(Probe, { renderFields })); });
  await act(async () => { form.setFormData(data); });
}
async function update(name: string, value: unknown) {
  await act(async () => { form.updateField(name, value); });
}
async function validate() {
  let valid = false;
  await act(async () => { valid = form.validateForm(); });
  return valid;
}

beforeEach(() => {
  previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network access is forbidden in this form suite'); }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
  if (previousActEnvironment === undefined) delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  else (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

describe('Pokemon unopened-product exact dropdown definitions and layout', () => {
  it.each([['edition', 'Edition', 'required', EDITIONS], ['language', 'Language', 'recommended', LANGUAGES]] as const)(
    'defines %s once with the exact requested labels and no inferred default or custom Other', (name, label, requirement, options) => {
      for (const definitions of [POKEMON_UNOPENED_PRODUCT_FIELDS, ALL_FIELD_DEFINITIONS.pokemon.unopened_product]) {
        const matches = definitions.filter(field => field.name === name);
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({ name, label, requirement, inputType: 'dropdown', dropdownOptions: [...options] });
        expect(matches[0].defaultValue).toBeUndefined();
        expect(matches[0].supportsOther).not.toBe(true);
        expect(matches[0].conditionalLogic).toBeUndefined();
      }
    },
  );
  it('places Edition only in Required and Language only in Recommended, without displacing Quantity', () => {
    const { required, recommended, optional } = pokemonUnopenedproductLayout.sections;
    expect(required.fieldLayout.edition).toEqual({ colSpan: 'half', position: 14 });
    expect(required.fieldLayout.releaseYear).toEqual({ colSpan: 'half', position: 13 });
    expect(recommended.fieldLayout.language).toEqual({ colSpan: 'half', position: 2 });
    expect(recommended.fieldLayout.quantity).toEqual({ colSpan: 'half', position: 1 });
    expect(required.fieldLayout).not.toHaveProperty('language');
    expect(recommended.fieldLayout).not.toHaveProperty('edition');
    expect(optional?.fieldLayout).toEqual({});
    for (const section of [required, recommended]) {
      const positions = Object.values(section.fieldLayout).map(field => field.position);
      expect(new Set(positions).size).toBe(positions.length);
    }
  });
});

describe('real inventory hook and rendered dropdown behavior', () => {
  it('seeds only existing Quantity 1 on normal selection and resets both new choices', async () => {
    await act(async () => { root.render(createElement(Probe)); });
    await act(async () => { form.setCategory('pokemon'); });
    await act(async () => { form.setItemType('unopened_product'); });
    expect(form.formData.quantity).toBe('1');
    expect(form.formData.edition).toBeUndefined();
    expect(form.formData.language).toBeUndefined();
    expect(form.getFieldsByRequirement('required').map(field => field.name)).toContain('edition');
    expect(form.getFieldsByRequirement('recommended').map(field => field.name)).toContain('language');
    await update('edition', '1st Edition');
    await update('language', 'Japanese');
    await act(async () => { form.resetForm(); });
    expect(form.formData).toEqual({ category: '', itemType: '' });
  });
  it('blocks missing Edition, leaves Language optional and counts Edition completion exactly once', async () => {
    await mount();
    const before = form.getCompletedRequiredFieldsCount();
    const total = form.getRequiredFieldsCount();
    expect(await validate()).toBe(false);
    expect(form.errors.edition).toBe('Edition is required');
    expect(form.errors.language).toBeUndefined();
    await update('edition', '1st Edition');
    expect(await validate()).toBe(true);
    expect(form.getCompletedRequiredFieldsCount()).toBe(before + 1);
    expect(form.getRequiredFieldsCount()).toBe(total);
    await update('language', 'English');
    expect(form.getCompletedRequiredFieldsCount()).toBe(before + 1);
  });
  it('permits missing Edition only for a draft update and still enforces all other existing required fields', async () => {
    await mount();
    let valid = false;
    await act(async () => { valid = form.validateForm({ allowMissingEdition: true }); });
    expect(valid).toBe(true);
    expect(form.getItemDetails()).not.toHaveProperty('edition');
    expect(await validate()).toBe(false);
    expect(form.errors.edition).toBe('Edition is required');
    await update('productName', '');
    await act(async () => { valid = form.validateForm({ allowMissingEdition: true }); });
    expect(valid).toBe(false);
    expect(form.errors.productName).toBe('Product Name is required');
  });
  it('does not let the draft-update exception accept an invalid supplied Edition or Language', async () => {
    await mount();
    await update('edition', 'First Edition');
    await update('language', 'Dutch');
    let valid = true;
    await act(async () => { valid = form.validateForm({ allowMissingEdition: true }); });
    expect(valid).toBe(false);
    expect(form.errors.edition).toBe('Select a valid Edition option');
    expect(form.errors.language).toBe('Select a valid Language option');
  });
  it.each(EDITIONS)('accepts and preserves the Edition choice %s without manufacturing Language', async edition => {
    await mount();
    await update('edition', edition);
    expect(await validate()).toBe(true);
    expect(form.getItemDetails().edition).toBe(edition);
    expect(form.getItemDetails()).not.toHaveProperty('language');
  });
  it.each(LANGUAGES)('preserves Language %s through the actual item-details JSON and edit/draft hydration', async language => {
    await mount();
    await update('edition', 'Standard / Unmarked');
    await update('language', language);
    expect(await validate()).toBe(true);
    const details = JSON.parse(JSON.stringify(form.getItemDetails()));
    expect(details).toMatchObject({ edition: 'Standard / Unmarked', language, quantity: '1' });
    await act(async () => { form.setFormData({ ...BASE, ...details }); });
    expect(form.formData).toMatchObject({ edition: 'Standard / Unmarked', language });
    expect(form.getItemDetails()).toEqual(details);
    expect(form.formData).not.toHaveProperty('customLanguage');
  });
  it.each(['First Edition', '1st', 'Unlimited ', 'Shadowless', false, 1])('rejects a non-option Edition %s and does not count it as complete', async edition => {
    await mount();
    const before = form.getCompletedRequiredFieldsCount();
    await update('edition', edition);
    expect(await validate()).toBe(false);
    expect(form.errors.edition).toBe('Select a valid Edition option');
    expect(form.getCompletedRequiredFieldsCount()).toBe(before);
  });
  it.each(['Dutch', 'English ', false, 1])('rejects a non-option supplied Language %s without making blank Language required', async language => {
    await mount();
    await update('edition', 'Unlimited');
    await update('language', language);
    expect(await validate()).toBe(false);
    expect(form.errors.language).toBe('Select a valid Language option');
    await update('language', '');
    expect(await validate()).toBe(true);
  });
  it('renders the selected values as two dropdowns in their proper sections without a Language custom input', async () => {
    await mount(BASE, true);
    await update('edition', 'Unknown / Unverified');
    await update('language', 'Other');
    const required = container.querySelector('[data-section="required"]')!;
    const recommended = container.querySelector('[data-section="recommended"]')!;
    expect(required.querySelector('[role="combobox"]')?.textContent).toContain('Unknown / Unverified');
    expect(recommended.querySelector('[role="combobox"]')?.textContent).toContain('Other');
    expect(required.textContent).toContain('Edition');
    expect(recommended.textContent).toContain('Language');
    expect(container.querySelectorAll('[role="combobox"]')).toHaveLength(2);
    expect(container.querySelector('input[type="text"]')).toBeNull();
  });
});
