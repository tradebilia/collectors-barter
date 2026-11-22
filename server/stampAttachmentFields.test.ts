// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddInventoryForm } from '../client/src/hooks/useAddInventoryForm';
import { FieldWithCustomInput } from '../client/src/components/FieldWithCustomInput';
import type { FieldDefinition } from '../client/src/lib/formFieldDefinitions';
import { ALL_FIELD_DEFINITIONS } from '../client/src/lib/fieldDefinitionsComplete';
import { REMAINING_FIELD_DEFINITIONS } from '../client/src/lib/fieldDefinitionsRemaining';
import { STAMPS_SINGLE_STAMP_FIELDS } from '../client/src/lib/fieldDefinitionsGenerated';
import { stampsSinglestampLayout } from '../client/src/lib/layoutConfigs/layouts/stamps_single_stamp';
import { stampsStampsetsheetLayout } from '../client/src/lib/layoutConfigs/layouts/stamps_stamp_set___sheet';
import { stampsCollectionlotLayout } from '../client/src/lib/layoutConfigs/layouts/stamps_collection_lot';

// This suite exercises only client state and markup. The hook's photo-presence
// guard receives inert synthetic records: no image files, providers, or services.
// For a fully isolated run, disable the repository's dotenv-loading setupFiles
// via Vitest's programmatic config overrides; no config-file edits are needed.
const SYNTHETIC_PHOTOS = [{}];
const ATTACHMENT_KEYS = ['stampsAttached', 'stampArrangement', 'customStampArrangement'] as const;
const BASE_SINGLE_STAMP = {
  category: 'stamps' as const,
  itemType: 'single_stamp',
  listingTitle: 'Synthetic single-stamp listing',
  tradeValue: '10',
  country: 'United States',
  year: '1950',
  scottNumber: '123',
  mintOrUsed: 'Used',
  gum: 'No Gum',
  hinged: 'Not Applicable',
  isGraded: 'no',
  condition: 'excellent',
  quantity: '1',
  shippingAvailable: 'yes',
  description: 'Synthetic inventory-form fixture.',
};
const ACTIVE_OTHER = {
  ...BASE_SINGLE_STAMP,
  quantity: '3',
  stampsAttached: 'yes',
  stampArrangement: 'Other',
  customStampArrangement: 'L-shaped group',
};

type Form = ReturnType<typeof useAddInventoryForm>;
type FormData = Form['formData'];
let form: Form;
let container: HTMLDivElement;
let root: Root;
let previousActEnvironment: unknown;

function FormProbe({ renderFields = false }: { renderFields?: boolean }) {
  form = useAddInventoryForm(SYNTHETIC_PHOTOS);
  if (!renderFields) return null;
  return createElement(
    'section',
    { 'data-testid': 'recommended-attachment-fields' },
    ...form.getFieldsByRequirement('recommended')
      .filter(field => ATTACHMENT_KEYS.includes(field.name as typeof ATTACHMENT_KEYS[number]))
      .map(field => createElement(FieldWithCustomInput, {
        key: field.name,
        field,
        value: form.formData[field.name],
        formData: form.formData,
        onChange: value => form.updateField(field.name, value),
        onOtherChange: value => form.updateOtherField(field.name, value),
        error: form.errors[field.name],
      })),
  );
}

async function mount(data?: FormData, renderFields = false) {
  await act(async () => { root.render(createElement(FormProbe, { renderFields })); });
  if (data) await hydrate(data);
}
async function hydrate(data: FormData | ((previous: FormData) => FormData)) {
  await act(async () => { form.setFormData(data); });
}
async function update(name: string, value: unknown) {
  await act(async () => { form.updateField(name, value); });
}
async function validate() {
  let result = false;
  await act(async () => { result = form.validateForm(); });
  return result;
}
function field(name: string): FieldDefinition {
  const definition = form.currentFields.find(candidate => candidate.name === name);
  expect(definition, `Expected real hook definition for ${name}`).toBeDefined();
  return definition!;
}
function expectVisibility(attached: boolean, arrangement: boolean) {
  expect(form.shouldShowField(field('stampsAttached'))).toBe(attached);
  expect(form.shouldShowField(field('stampArrangement'))).toBe(arrangement);
  const recommended = form.getFieldsByRequirement('recommended').map(candidate => candidate.name);
  expect(recommended.includes('stampsAttached')).toBe(attached);
  expect(recommended.includes('stampArrangement')).toBe(arrangement);
}
function expectPruned(...keys: readonly string[]) {
  const details = form.getItemDetails();
  for (const key of keys) {
    // Missing keys, not merely blank values: edit state and save payload must agree.
    expect(form.formData, `Stale local field ${key}`).not.toHaveProperty(key);
    expect(details, `Stale payload field ${key}`).not.toHaveProperty(key);
  }
}
function layoutOrder(layout: Record<string, { position: number }>) {
  return Object.entries(layout).sort(([, left], [, right]) => left.position - right.position).map(([name]) => name);
}

beforeEach(() => {
  previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // Fail closed if an accidental browser-service dependency is introduced.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network calls are forbidden in this local suite'); }));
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

describe('single-stamp attachment definitions and layout', () => {
  it('defines Stamps Attached? with stored yes/no values, display labels, and required-when-visible semantics', () => {
    for (const definitions of [STAMPS_SINGLE_STAMP_FIELDS, ALL_FIELD_DEFINITIONS.stamps.single_stamp, REMAINING_FIELD_DEFINITIONS.stamps.single_stamp]) {
      expect(definitions.find(candidate => candidate.name === 'stampsAttached')).toMatchObject({
        name: 'stampsAttached', label: 'Stamps Attached?', inputType: 'dropdown',
        dropdownOptions: ['yes', 'no'], displayLabels: { yes: 'Yes', no: 'No' },
        requirement: 'recommended', requiredWhenVisible: true, conditionalLogic: 'Quantity > 1',
      });
    }
  });

  it('defines Arrangement and its inline Custom Arrangement child without altering its recommended placement', () => {
    for (const definitions of [STAMPS_SINGLE_STAMP_FIELDS, ALL_FIELD_DEFINITIONS.stamps.single_stamp, REMAINING_FIELD_DEFINITIONS.stamps.single_stamp]) {
      expect(definitions.find(candidate => candidate.name === 'stampArrangement')).toMatchObject({
        name: 'stampArrangement', label: 'Arrangement', inputType: 'dropdown',
        dropdownOptions: ['Strip', 'Block', 'Sheet', 'Other', 'Unknown'],
        requirement: 'recommended', requiredWhenVisible: true,
        conditionalLogic: 'Quantity > 2 AND Stamps Attached? = Yes',
        supportsOther: true, otherFieldName: 'Custom Arrangement', inlineCustomField: true,
      });
    }
  });

  it('defaults only Quantity to the string 1 and never seeds attachment, arrangement, or custom defaults', () => {
    expect(STAMPS_SINGLE_STAMP_FIELDS.find(candidate => candidate.name === 'quantity')?.defaultValue).toBe('1');
    for (const name of ATTACHMENT_KEYS) {
      const definition = STAMPS_SINGLE_STAMP_FIELDS.find(candidate => candidate.name === name);
      expect(definition?.defaultValue).toBeUndefined();
    }
  });

  it('places both children immediately after Quantity and preserves preexisting recommended/required order', () => {
    const recommended = stampsSinglestampLayout.sections.recommended.fieldLayout;
    expect(layoutOrder(recommended)).toEqual([
      'quantity', 'stampsAttached', 'stampArrangement', 'denomination', 'perforation', 'watermark', 'overprintSurcharge',
    ]);
    expect(recommended.stampsAttached?.position).toBe(recommended.quantity.position + 1);
    expect(recommended.stampArrangement?.position).toBe(recommended.quantity.position + 2);
    expect(layoutOrder(stampsSinglestampLayout.sections.required.fieldLayout)).toEqual([
      'listingTitle', 'tradeValue', 'country', 'year', 'mintOrUsed', 'gum', 'hinged', 'isGraded',
      'stampGrade', 'condition', 'gradingCompany', 'grade', 'certificationNumber',
    ]);
    expect(stampsSinglestampLayout.sections.optional.fieldLayout).toEqual({});
  });

  it('adds neither child to any other category/item-type definitions or the other stamp layouts', () => {
    for (const definitionsMap of [ALL_FIELD_DEFINITIONS, REMAINING_FIELD_DEFINITIONS]) {
      for (const [category, itemTypes] of Object.entries(definitionsMap)) {
        for (const [itemType, definitions] of Object.entries(itemTypes)) {
          if (category === 'stamps' && itemType === 'single_stamp') continue;
          expect(definitions.map(candidate => candidate.name), `${category}/${itemType}`).not.toEqual(expect.arrayContaining(['stampsAttached']));
          expect(definitions.map(candidate => candidate.name), `${category}/${itemType}`).not.toEqual(expect.arrayContaining(['stampArrangement']));
        }
      }
    }
    for (const layout of [stampsStampsetsheetLayout, stampsCollectionlotLayout]) {
      for (const section of Object.values(layout.sections)) {
        expect(section.fieldLayout).not.toHaveProperty('stampsAttached');
        expect(section.fieldLayout).not.toHaveProperty('stampArrangement');
      }
    }
  });
});

describe('real useAddInventoryForm attachment visibility', () => {
  it('seeds Quantity 1 on normal item-type selection and leaves children absent, including after reset/reselect', async () => {
    await mount();
    await act(async () => { form.setCategory('stamps'); });
    await act(async () => { form.setItemType('single_stamp'); });
    expect(form.formData.quantity).toBe('1');
    expectVisibility(false, false);
    expectPruned(...ATTACHMENT_KEYS);
    await hydrate(ACTIVE_OTHER);
    await act(async () => { form.resetForm(); });
    expect(form.formData).toEqual({ category: '', itemType: '' });
    await act(async () => { form.setCategory('stamps'); });
    await act(async () => { form.setItemType('single_stamp'); });
    expect(form.formData.quantity).toBe('1');
    expectPruned(...ATTACHMENT_KEYS);
  });

  it('keeps both children hidden at the Quantity 1 boundary', async () => {
    await mount(BASE_SINGLE_STAMP);
    expectVisibility(false, false);
  });

  it('shows attachment but never arrangement at the Quantity 2 boundary, even when attachment is yes', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '2', stampsAttached: 'yes' });
    expectVisibility(true, false);
    expectPruned('stampArrangement', 'customStampArrangement');
  });

  it('shows only attachment above 2 while its value is unset or no and does not select children automatically', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3' });
    expectVisibility(true, false);
    expect(form.formData).not.toHaveProperty('stampsAttached');
    expectPruned('stampArrangement', 'customStampArrangement');
    await update('stampsAttached', 'no');
    expectVisibility(true, false);
  });

  it('shows arrangement at Quantity 3 and for larger positive integer quantities only when attached is yes', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes' });
    expectVisibility(true, true);
    expect(form.formData).not.toHaveProperty('stampArrangement');
    expect(form.formData).not.toHaveProperty('customStampArrangement');
    await update('quantity', '9999');
    expectVisibility(true, true);
    await update('quantity', 3);
    expectVisibility(true, true);
  });

  it('rejects blank, zero, negative, fractional, nonfinite, and partially numeric quantities for both visibility gates', async () => {
    await mount(BASE_SINGLE_STAMP);
    for (const quantity of ['', '   ', undefined, null, '0', 0, '-1', -1, '2.5', '3.5', 3.5, '3abc', 'NaN', NaN, Infinity]) {
      await hydrate({ ...ACTIVE_OTHER, quantity });
      expectVisibility(false, false);
      expectPruned(...ATTACHMENT_KEYS);
    }
  });
});

describe('real hook visible-required validation and progress', () => {
  it.each([
    { fieldName: 'stampsAttached', invalidValue: false },
    { fieldName: 'stampsAttached', invalidValue: 0 },
    { fieldName: 'stampArrangement', invalidValue: false },
    { fieldName: 'stampArrangement', invalidValue: 0 },
  ])('rejects programmatic $fieldName = $invalidValue instead of accepting a non-option value', async ({ fieldName, invalidValue }) => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes', stampArrangement: 'Block' });
    await update(fieldName, invalidValue);
    expect(await validate()).toBe(false);
    expect(form.errors[fieldName]).toMatch(/Select a valid/);
    expect(form.getCompletedRequiredFieldsCount()).toBeLessThan(form.getRequiredFieldsCount());
  });

  it('validates a complete Quantity 1 listing without any hidden attachment requirements', async () => {
    await mount(BASE_SINGLE_STAMP);
    expect(await validate()).toBe(true);
    expect(form.errors).toEqual({});
    expect(form.getCompletedRequiredFieldsCount()).toBe(form.getRequiredFieldsCount());
  });

  it('requires an explicit attachment choice when Quantity becomes 2 and accepts no as a completed selection', async () => {
    await mount(BASE_SINGLE_STAMP);
    await update('quantity', '2');
    expect(await validate()).toBe(false);
    expect(form.errors).toHaveProperty('stampsAttached');
    expect(form.errors).not.toHaveProperty('stampArrangement');
    for (const invalidChoice of ['maybe', '   ']) {
      await update('stampsAttached', invalidChoice);
      expect(await validate()).toBe(false);
      expect(form.errors).toHaveProperty('stampsAttached');
    }
    await update('stampsAttached', 'no');
    expect(await validate()).toBe(true);
    expect(form.errors).toEqual({});
  });

  it('requires Arrangement only for more than 2 attached stamps, including when attachment toggles back to yes', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes' });
    expect(await validate()).toBe(false);
    expect(form.errors).toHaveProperty('stampArrangement');
    for (const invalidChoice of ['Circle', '   ']) {
      await update('stampArrangement', invalidChoice);
      expect(await validate()).toBe(false);
      expect(form.errors).toHaveProperty('stampArrangement');
    }
    await update('stampsAttached', 'no');
    expect(await validate()).toBe(true);
    expect(form.errors).not.toHaveProperty('stampArrangement');
    await update('stampsAttached', 'yes');
    expect(await validate()).toBe(false);
    expect(form.errors).toHaveProperty('stampArrangement');
  });

  it('accepts Strip, Block, Sheet, and Unknown without a custom arrangement', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes' });
    for (const arrangement of ['Strip', 'Block', 'Sheet', 'Unknown']) {
      await update('stampArrangement', arrangement);
      expect(await validate(), arrangement).toBe(true);
      expectPruned('customStampArrangement');
      expect(form.getCompletedRequiredFieldsCount()).toBe(form.getRequiredFieldsCount());
    }
  });

  it('requires nonblank Custom Arrangement when Other is selected, including whitespace-only text', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes', stampArrangement: 'Other' });
    for (const customValue of ['', '   ', '\t\n']) {
      await act(async () => { form.updateOtherField('stampArrangement', customValue); });
      expect(await validate()).toBe(false);
      expect(Boolean(form.errors.stampArrangement || form.errors.customStampArrangement)).toBe(true);
    }
  });

  it('accepts explicit custom arrangement text through updateOtherField and includes all active values in details', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '4', stampsAttached: 'yes', stampArrangement: 'Other' });
    await act(async () => { form.updateOtherField('stampArrangement', 'L-shaped group'); });
    expect(await validate()).toBe(true);
    expect(form.formData.customStampArrangement).toBe('L-shaped group');
    expect(form.getItemDetails()).toMatchObject({
      quantity: '4', stampsAttached: 'yes', stampArrangement: 'Other', customStampArrangement: 'L-shaped group',
    });
  });

  it('counts visible attachment and arrangement as required while retaining recommended classification', async () => {
    await mount(BASE_SINGLE_STAMP);
    const baseRequired = form.getRequiredFieldsCount();
    const baseCompleted = form.getCompletedRequiredFieldsCount();
    await update('quantity', '2');
    expect(form.getRequiredFieldsCount()).toBe(baseRequired + 1);
    expect(form.getCompletedRequiredFieldsCount()).toBe(baseCompleted);
    await update('stampsAttached', 'no');
    expect(form.getCompletedRequiredFieldsCount()).toBe(baseCompleted + 1);
    await update('quantity', '3');
    expect(form.getRequiredFieldsCount()).toBe(baseRequired + 1);
    await update('stampsAttached', 'yes');
    expect(form.getRequiredFieldsCount()).toBe(baseRequired + 2);
    expect(form.getCompletedRequiredFieldsCount()).toBe(baseCompleted + 1);
    await update('stampArrangement', 'Block');
    expect(form.getCompletedRequiredFieldsCount()).toBe(baseCompleted + 2);
    expect(form.getFieldsByRequirement('required').map(candidate => candidate.name)).not.toContain('stampArrangement');
    expect(form.getFieldsByRequirement('recommended').map(candidate => candidate.name)).toEqual(expect.arrayContaining(['stampsAttached', 'stampArrangement']));
    await update('quantity', '1');
    expect(form.getRequiredFieldsCount()).toBe(baseRequired);
    expect(form.getCompletedRequiredFieldsCount()).toBe(baseCompleted);
  });

  it('counts Other custom input separately and does not count whitespace as completed progress', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes', stampArrangement: 'Block' });
    const required = form.getRequiredFieldsCount();
    const completed = form.getCompletedRequiredFieldsCount();
    await update('stampArrangement', 'Other');
    expect(form.getRequiredFieldsCount()).toBe(required + 1);
    expect(form.getCompletedRequiredFieldsCount()).toBe(completed);
    await act(async () => { form.updateOtherField('stampArrangement', '   '); });
    expect(form.getCompletedRequiredFieldsCount()).toBe(completed);
    await act(async () => { form.updateOtherField('stampArrangement', 'Triangle'); });
    expect(form.getCompletedRequiredFieldsCount()).toBe(completed + 1);
    await update('stampArrangement', 'Unknown');
    expect(form.getRequiredFieldsCount()).toBe(required);
    expect(form.getCompletedRequiredFieldsCount()).toBe(completed);
    expectPruned('customStampArrangement');
  });
});

describe('real hook stale-value pruning and edit hydration', () => {
  it('removes all children from local state and payload when Quantity drops to 1 and does not resurrect them', async () => {
    await mount(ACTIVE_OTHER);
    await update('quantity', '1');
    expectVisibility(false, false);
    expectPruned(...ATTACHMENT_KEYS);
    expect(await validate()).toBe(true);
    await update('quantity', '3');
    expectVisibility(true, false);
    expectPruned(...ATTACHMENT_KEYS);
  });

  it('drops arrangement and custom values at Quantity 2 but preserves the active attachment choice', async () => {
    await mount(ACTIVE_OTHER);
    await update('quantity', '2');
    expectVisibility(true, false);
    expect(form.formData.stampsAttached).toBe('yes');
    expect(form.getItemDetails().stampsAttached).toBe('yes');
    expectPruned('stampArrangement', 'customStampArrangement');
    await update('quantity', '3');
    expectVisibility(true, true);
    expectPruned('stampArrangement', 'customStampArrangement');
    expect(await validate()).toBe(false);
  });

  it('drops arrangement and custom values when attached becomes no and does not resurrect them on yes', async () => {
    await mount(ACTIVE_OTHER);
    await update('stampsAttached', 'no');
    expectVisibility(true, false);
    expect(form.formData.stampsAttached).toBe('no');
    expect(form.getItemDetails().stampsAttached).toBe('no');
    expectPruned('stampArrangement', 'customStampArrangement');
    await update('stampsAttached', 'yes');
    expectVisibility(true, true);
    expectPruned('stampArrangement', 'customStampArrangement');
  });

  it('removes Custom Arrangement when leaving Other and never restores the old text when Other is reselected', async () => {
    await mount(ACTIVE_OTHER);
    await update('stampArrangement', 'Sheet');
    expect(form.getItemDetails()).toMatchObject({ stampsAttached: 'yes', stampArrangement: 'Sheet' });
    expectPruned('customStampArrangement');
    await update('stampArrangement', 'Other');
    expectPruned('customStampArrangement');
    expect(await validate()).toBe(false);
  });

  it('preserves valid active edit values through object and functional setFormData hydration', async () => {
    await mount(ACTIVE_OTHER);
    expect(form.formData).toMatchObject(ACTIVE_OTHER);
    expect(form.getItemDetails()).toMatchObject({ stampsAttached: 'yes', stampArrangement: 'Other', customStampArrangement: 'L-shaped group' });
    await hydrate(previous => ({ ...previous, denomination: '5c' }));
    expect(form.formData).toMatchObject({ ...ACTIVE_OTHER, denomination: '5c' });
    expect(await validate()).toBe(true);
  });

  it('prunes inactive legacy edit values during object hydration for each hiding condition', async () => {
    await mount(BASE_SINGLE_STAMP);
    const fixtures = [
      { data: { ...ACTIVE_OTHER, quantity: '1' }, absent: ATTACHMENT_KEYS },
      { data: { ...ACTIVE_OTHER, quantity: '2' }, absent: ['stampArrangement', 'customStampArrangement'] },
      { data: { ...ACTIVE_OTHER, stampsAttached: 'no' }, absent: ['stampArrangement', 'customStampArrangement'] },
      { data: { ...ACTIVE_OTHER, stampArrangement: 'Strip' }, absent: ['customStampArrangement'] },
    ];
    for (const { data, absent } of fixtures) {
      await hydrate(data);
      expectPruned(...absent);
      expect(form.formData.scottNumber).toBe(BASE_SINGLE_STAMP.scottNumber);
      expect(form.getItemDetails().scottNumber).toBe(BASE_SINGLE_STAMP.scottNumber);
    }
  });

  it('also prunes stale fields on functional hydration rather than relying solely on updateField', async () => {
    await mount(ACTIVE_OTHER);
    await hydrate(previous => ({ ...previous, quantity: '2' }));
    expect(form.formData.stampsAttached).toBe('yes');
    expectPruned('stampArrangement', 'customStampArrangement');
    await hydrate(previous => ({ ...previous, ...ACTIVE_OTHER, quantity: '1' }));
    expectPruned(...ATTACHMENT_KEYS);
  });
});

describe('scope and existing grading regression guards', () => {
  it('preserves unrelated Other fields and inactive-looking data outside stamps/single_stamp', async () => {
    await mount(BASE_SINGLE_STAMP);
    for (const scope of [
      { category: 'stamps' as const, itemType: 'stamp_set', fieldName: 'sheetType', customName: 'customSheetType' },
      { category: 'stamps' as const, itemType: 'collection_lot', fieldName: 'notableStamps', customName: 'customNotableStamps' },
      { category: 'coins' as const, itemType: 'single_coin', fieldName: 'gradingCompany', customName: 'customGradingCompany' },
    ]) {
      const fixture = {
        category: scope.category, itemType: scope.itemType, quantity: '1',
        [scope.fieldName]: 'Other', [scope.customName]: 'Untouched custom value',
        stampsAttached: 'no', stampArrangement: 'Other', customStampArrangement: 'Unrelated legacy metadata',
      };
      await hydrate(fixture);
      await update('quantity', '2');
      await act(async () => { form.updateOtherField(scope.fieldName, 'Updated unrelated custom value'); });
      expect(form.formData).toMatchObject({
        [scope.customName]: 'Updated unrelated custom value', stampsAttached: 'no',
        stampArrangement: 'Other', customStampArrangement: 'Unrelated legacy metadata',
      });
      expect(form.getItemDetails()).toMatchObject({
        [scope.customName]: 'Updated unrelated custom value', stampArrangement: 'Other',
        customStampArrangement: 'Unrelated legacy metadata',
      });
      expect(form.currentFields.map(candidate => candidate.name)).not.toContain('stampsAttached');
      expect(form.currentFields.map(candidate => candidate.name)).not.toContain('stampArrangement');
    }
    await act(async () => { form.setCategory('coins'); });
    expect(form.formData).toEqual({ category: 'coins', itemType: '' });
  });

  it('preserves Is Graded yes/no visibility and validation independently of attachment fields', async () => {
    await mount(BASE_SINGLE_STAMP);
    expect(form.shouldShowField(field('condition'))).toBe(true);
    for (const name of ['stampGrade', 'gradingCompany', 'grade', 'certificationNumber', 'centering']) {
      expect(form.shouldShowField(field(name))).toBe(false);
    }
    await update('isGraded', 'yes');
    expect(form.shouldShowField(field('condition'))).toBe(false);
    for (const name of ['stampGrade', 'gradingCompany', 'grade', 'certificationNumber', 'centering']) {
      expect(form.shouldShowField(field(name))).toBe(true);
    }
    expectVisibility(false, false);
    expect(await validate()).toBe(false);
    expect(form.errors).toHaveProperty('stampGrade');
    expect(form.errors).toHaveProperty('gradingCompany');
    for (const [name, value] of Object.entries({ stampGrade: 'VF', gradingCompany: 'PSE', grade: '80', certificationNumber: 'TEST-123', centering: 'VF' })) {
      await update(name, value);
    }
    expect(await validate()).toBe(true);
    await update('quantity', '3');
    await update('stampsAttached', 'yes');
    await update('stampArrangement', 'Block');
    expect(await validate()).toBe(true);
    await update('quantity', '1');
    expectPruned(...ATTACHMENT_KEYS);
    expect(form.formData.grade).toBe('80');
    expect(form.formData.gradingCompany).toBe('PSE');
    expect(await validate()).toBe(true);
  });
});

describe('actual FieldWithCustomInput attachment markup', () => {
  it('renders a blank Other input in the right column with Custom Arrangement above and no duplicate nested label', async () => {
    await mount({ ...BASE_SINGLE_STAMP, quantity: '3', stampsAttached: 'yes', stampArrangement: 'Other' }, true);
    const customInput = container.querySelector('input[type="text"]') as HTMLInputElement | null;
    expect(customInput).not.toBeNull();
    expect(customInput!.value).toBe('');
    expect(customInput!.placeholder).toBe('');
    const wrapper = customInput!.parentElement!.parentElement!.parentElement!;
    const labelsRow = wrapper.children[0];
    const inputsRow = wrapper.children[1];
    expect(Array.from(labelsRow.querySelectorAll('label')).map(label => label.textContent?.replace(/\*/g, '').trim())).toEqual(['Arrangement', 'Custom Arrangement']);
    expect(labelsRow.children[0].textContent).toContain('*');
    expect(inputsRow.classList.contains('flex')).toBe(true);
    expect(inputsRow.children).toHaveLength(2);
    expect(inputsRow.children[0].querySelector('[role="combobox"]')).not.toBeNull();
    expect(inputsRow.children[1].contains(customInput)).toBe(true);
    expect(inputsRow.querySelector('label')).toBeNull();
    await act(async () => { form.updateOtherField('stampArrangement', 'Triangle'); });
    expect((container.querySelector('input[type="text"]') as HTMLInputElement).value).toBe('Triangle');
  });

  it('omits the custom input for non-Other and removes the whole arrangement wrapper when attachment is no', async () => {
    await mount(ACTIVE_OTHER, true);
    expect(container.querySelector('input[type="text"]')).not.toBeNull();
    await update('stampArrangement', 'Block');
    expect(container.querySelector('input[type="text"]')).toBeNull();
    expect(container.textContent).not.toContain('Custom Arrangement');
    expect(container.textContent).toContain('Arrangement');
    await update('stampsAttached', 'no');
    expect(container.textContent).not.toContain('Arrangement');
    expect(container.textContent).toContain('Stamps Attached?');
    await update('quantity', '1');
    expect(container.querySelector('[role="combobox"]')).toBeNull();
    expect(container.textContent).not.toContain('Stamps Attached?');
  });
});
