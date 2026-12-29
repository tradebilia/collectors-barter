/*
 * useAddInventoryForm Hook
 * Manages form state, validation, and conditional field logic
 */

import { useState, useCallback, useMemo, useEffect } from 'react';
import { FieldDefinition, CollectibleCategory, COMMON_FIELDS } from '@/lib/formFieldDefinitions';
import { ALL_FIELD_DEFINITIONS } from '@/lib/fieldDefinitionsComplete';
import { REMAINING_FIELD_DEFINITIONS } from '@/lib/fieldDefinitionsRemaining';
import { normalizeVideoGameMetadata } from '../../../shared/videoGameMetadata';
import { isAlphanumericCoinGrade } from '@shared/gradingCompanyConfig';
import { isSingleStampForm, normalizeStampAttachmentForm, stampAttachmentFieldVisibility, stampFormQuantity } from '@/lib/stampAttachmentFields';
import { getPokemonUnopenedInventoryFieldErrors } from '@shared/pokemonUnopenedInventoryFields';

const ALL_DEFINITIONS: Record<string, Record<string, FieldDefinition[]>> = {
  ...ALL_FIELD_DEFINITIONS,
  ...REMAINING_FIELD_DEFINITIONS,
} as const;

interface FormErrors {
  [key: string]: string;
}

interface FormData {
  category: CollectibleCategory | '';
  itemType: string | '';
  [key: string]: any;
}

interface UseAddInventoryFormReturn {
  formData: FormData;
  setFormData: (data: FormData | ((prev: FormData) => FormData)) => void;
  errors: FormErrors;
  currentFields: FieldDefinition[];
  updateField: (fieldName: string, value: any) => void;
  updateOtherField: (fieldName: string, customValue: string) => void;
  setCategory: (category: CollectibleCategory) => void;
  setItemType: (itemType: string) => void;
  resetForm: () => void;
  validateForm: (options?: { allowMissingEdition?: boolean }) => boolean;
  getRequiredFieldsCount: () => number;
  getCompletedRequiredFieldsCount: () => number;
  getFieldsByRequirement: (requirement: string) => FieldDefinition[];
  shouldShowField: (field: FieldDefinition) => boolean;
  getItemDetails: () => Record<string, string>;
}

export const useAddInventoryForm = (photos: any[] = []): UseAddInventoryFormReturn => {
  const [formData, setFormData] = useState<FormData>({
    category: '',
    itemType: '',
  });

  const [errors, setErrors] = useState<FormErrors>({});

  // Add/edit/draft hydration uses this setter too. Never keep inactive Stamp
  // children in local form state or silently restore them when a parent changes.
  const setScopedFormData = useCallback<UseAddInventoryFormReturn['setFormData']>((update) => {
    setFormData(previous => normalizeStampAttachmentForm(typeof update === 'function' ? update(previous) : update));
  }, []);

  useEffect(() => {
    if (formData.category !== 'video_games' || !/^(?:yes|true|1)$/i.test(String(formData.sealed ?? '').trim()) || formData.completeInBox === 'Yes') {
      return;
    }
    setFormData((previous) => normalizeVideoGameMetadata(previous));
  }, [formData.category, formData.sealed, formData.completeInBox]);

  // Get current fields based on selected category and item type
  const currentFields = useMemo(() => {
    if (!formData.category || !formData.itemType) return [];

    // Get category-specific fields (which already include common fields like listingTitle, tradeValue)
    const categoryDef = ALL_DEFINITIONS[formData.category as any] as Record<string, FieldDefinition[]> | undefined;
    const categorySpecificFields = categoryDef ? (categoryDef[formData.itemType] || []) : [];

    if (formData.category === 'autographs' && formData.itemType === 'signed_item') {
      console.log(`[currentFields] Autographs Signed Item: found ${categorySpecificFields.length} fields BEFORE filter`);
      console.log('[currentFields] Field names BEFORE filter:', categorySpecificFields.map(f => f.name));
      const afterFilter = categorySpecificFields.filter(f => f.name !== 'photos');
      console.log(`[currentFields] After filtering photos: ${afterFilter.length} fields`);
      console.log('[currentFields] Field names AFTER filter:', afterFilter.map(f => f.name));
      const conditionField = afterFilter.find(f => f.name === 'condition');
      if (conditionField) {
        console.log(`[currentFields] condition field found:`, conditionField);
      } else {
        console.log('[currentFields] condition field NOT found!');
      }
    }
    
    if (formData.category === 'comics' && formData.itemType === 'single_comic') {
      console.log(`[currentFields] Comics Single Comic: found ${categorySpecificFields.length} fields`);
      const numberOfSignaturesField = categorySpecificFields.find(f => f.name === 'numberOfSignatures');
      if (numberOfSignaturesField) {
        console.log(`[currentFields] numberOfSignatures field found:`, numberOfSignaturesField);
      }
    }

    if (formData.category === 'pokemon' && formData.itemType === 'single_card') {
      console.log(`[currentFields] Pokemon Single Card: found ${categorySpecificFields.length} fields BEFORE filter`);
      console.log('[currentFields] Field names BEFORE filter:', categorySpecificFields.map(f => f.name));
      const afterFilter = categorySpecificFields.filter(f => f.name !== 'photos');
      console.log(`[currentFields] After filtering photos: ${afterFilter.length} fields`);
      console.log('[currentFields] Field names AFTER filter:', afterFilter.map(f => f.name));
      const conditionField = afterFilter.find(f => f.name === 'condition');
      if (conditionField) {
        console.log(`[currentFields] condition field found:`, conditionField);
      } else {
        console.log('[currentFields] condition field NOT found!');
      }
    }

    // Filter out photos field since it has its own dedicated sticky panel
    return categorySpecificFields.filter(f => f.name !== 'photos');
  }, [formData.category, formData.itemType]);


  // Evaluate conditional logic
  const evaluateCondition = useCallback(
    (condition: string | undefined): boolean => {
      if (!condition) return true;

      // Handle numeric comparisons like "numberOfSignatures > 0" (but not "Signed = Yes")
      // Only match comparison operators: >, <, >=, <=, !=, <>, ==  (NOT single =)
      const numericComparisonMatch = condition.match(/^([a-zA-Z]+)\s*(>=|<=|!=|<>|==|[><])\s*(.+)$/);
      if (numericComparisonMatch) {
        const [, fieldName, operator, expectedValue] = numericComparisonMatch;
        // Convert field name to camelCase if needed
        const fieldKey = fieldName
          .split(' ')
          .map((word, index) => {
            if (index === 0) return word.toLowerCase();
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
          })
          .join('');

        const actualValue = formData[fieldKey];
        const actualNum = parseInt(actualValue) || 0;
        const expectedNum = parseInt(expectedValue) || 0;

        let result = false;
        if (operator === '>') result = actualNum > expectedNum;
        else if (operator === '<') result = actualNum < expectedNum;
        else if (operator === '>=') result = actualNum >= expectedNum;
        else if (operator === '<=') result = actualNum <= expectedNum;
        else if (operator === '=' || operator === '==') result = actualNum === expectedNum;
        else if (operator === '!=' || operator === '<>') result = actualNum !== expectedNum;

        return result;
      }

      // Handle string equality like "isGraded = Yes" or "Condition = Mint" or "Is Graded = Yes" or "completeInBox = No"
      const stringEqualityMatch = condition.match(/^([a-zA-Z0-9\s]+)\s*=\s*(.+)$/);
      if (stringEqualityMatch) {
        const [, fieldName, expectedValue] = stringEqualityMatch;
        const trimmedFieldName = fieldName.trim();
        
        // Check if it's already in camelCase (contains uppercase letters not at start)
        const isCamelCase = /[a-z][A-Z]/.test(trimmedFieldName);
        
        let fieldKey: string;
        if (isCamelCase) {
          // Already camelCase, use as-is
          fieldKey = trimmedFieldName;
        } else {
          // Convert from Title Case or space-separated to camelCase
          fieldKey = trimmedFieldName
            .split(' ')
            .map((word, index) => {
              if (index === 0) return word.toLowerCase();
              return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
            })
            .join('');
        }

        const actualValue = formData[fieldKey];
        // Case-insensitive comparison for enum values
        const actualValueStr = String(actualValue).toLowerCase().trim();
        const expectedValues = expectedValue.split('|').map(value => value.trim().toLowerCase()).filter(Boolean);
        const result = expectedValues.includes(actualValueStr);
        console.log(`[evaluateCondition] Comparing: "${actualValue}" (${actualValueStr}) against "${expectedValues.join('|')}", result: ${result}`);
        return result;
      }

      // If condition string doesn't match any pattern, return false (safer than true)
      console.warn('[evaluateCondition] Unparseable condition:', condition);
      return false;
    },
    [formData]
  );

  // Check if field should be shown based on visibility conditions
  const shouldShowField = useCallback(
    (field: FieldDefinition): boolean => {
      const stampVisibility = stampAttachmentFieldVisibility(field.name, formData);
      if (stampVisibility !== undefined) return stampVisibility;
      if (!field.conditionalLogic) return true;
      return evaluateCondition(field.conditionalLogic);
    },
    [evaluateCondition, formData]
  );

  // Get fields by requirement type
  const getFieldsByRequirement = useCallback(
    (requirement: string): FieldDefinition[] => {
      return currentFields.filter(
        (field: FieldDefinition) =>
          field.requirement === requirement && shouldShowField(field)
      );
    },
    [currentFields, shouldShowField]
  );

  // Count required fields
  const getRequiredFieldsCount = useCallback((): number => {
    // Count only visible required fields (exclude conditional fields that aren't activated)
    const requiredFieldsCount = currentFields.filter((field: FieldDefinition) => (field.requirement === 'required' || field.requiredWhenVisible) && shouldShowField(field)).length;
    
    // Count conditional fields whose parent is a required field and the condition is met
    const conditionalRequiredFieldsCount = currentFields.filter((field: FieldDefinition) => {
      if (field.requirement !== 'conditional') return false;
      if (!field.conditionalLogic) return false;
      if (!shouldShowField(field)) return false;
      
      // Find the parent field by parsing the conditional logic
      // The parent is the field mentioned in the conditional logic
      const parentFieldMatch = field.conditionalLogic.match(/^([a-zA-Z0-9\s]+)\s*=/);
      if (!parentFieldMatch) return false;
      
      const parentFieldName = parentFieldMatch[1].trim();
      const parentFieldKey = parentFieldName
        .split(' ')
        .map((word, index) => {
          if (index === 0) return word.toLowerCase();
          return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        })
        .join('');
      
      // Check if parent field exists and is required
      const parentField = currentFields.find(f => f.name === parentFieldKey);
      return parentField && parentField.requirement === 'required';
    }).length;
    
    // Count custom "Other" fields for fields that have "Other" selected
    // These are counted as SEPARATE required fields that must be completed
    // Include required, recommended, and conditional fields
    const customOtherFieldsCount = currentFields.filter((field: FieldDefinition) => {
      if (!field.supportsOther) return false;
      if (!shouldShowField(field)) return false;
      // Only count if the parent field is set to "Other"
      // This means the custom field is now required to be filled
      return formData[field.name] === 'Other';
    }).length;
    
    // Add 3 for: Shipping (1), Description (1), Photos (1)
    const sectionCount = 3;
    
    return requiredFieldsCount + conditionalRequiredFieldsCount + customOtherFieldsCount + sectionCount;
  }, [currentFields, shouldShowField, formData]);

  // Count completed required fields
  const getCompletedRequiredFieldsCount = useCallback((): number => {
    // Count completed visible required fields only (not conditional fields that aren't shown)
    const completedFieldsCount = currentFields.filter((field: FieldDefinition) => {
      if (field.requirement !== 'required' && !field.requiredWhenVisible) return false;
      if (!shouldShowField(field)) return false;

      const value = formData[field.name];
      if (field.requiredWhenVisible && field.dropdownOptions && !field.dropdownOptions.includes(value)) return false;
      if (field.name === 'edition' && getPokemonUnopenedInventoryFieldErrors({
        category: formData.category, itemType: formData.itemType, itemDetails: formData,
      }).edition) return false;
      
      // Check if field has a value
      if (field.inputType === 'image-upload') {
        return Array.isArray(value) && value.length > 0;
      }
      
      return value !== undefined && value !== null && value !== '';
    }).length;
    
    // Count completed conditional fields whose parent is a required field
    const completedConditionalRequiredFieldsCount = currentFields.filter((field: FieldDefinition) => {
      if (field.requirement !== 'conditional') return false;
      if (!field.conditionalLogic) return false;
      if (!shouldShowField(field)) return false;
      
      // Find the parent field by parsing the conditional logic
      const parentFieldMatch = field.conditionalLogic.match(/^([a-zA-Z0-9\s]+)\s*=/);
      if (!parentFieldMatch) return false;
      
      const parentFieldName = parentFieldMatch[1].trim();
      const parentFieldKey = parentFieldName
        .split(' ')
        .map((word, index) => {
          if (index === 0) return word.toLowerCase();
          return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        })
        .join('');
      
      // Check if parent field exists and is required
      const parentField = currentFields.find(f => f.name === parentFieldKey);
      if (!parentField || parentField.requirement !== 'required') return false;
      
      // Check if the conditional field has a value
      const value = formData[field.name];
      if (field.inputType === 'image-upload') {
        return Array.isArray(value) && value.length > 0;
      }
      
      return value !== undefined && value !== null && value !== '';
    }).length;
    
    // Count completed custom "Other" fields for fields that have "Other" selected
    // Include required, recommended, and conditional fields
    const completedCustomOtherFieldsCount = currentFields.filter((field: FieldDefinition) => {
      if (!field.supportsOther) return false;
      if (!shouldShowField(field)) return false;
      if (formData[field.name] !== 'Other') return false;
      
      // Check if the custom field has a value
      const customFieldKey = `custom${field.name.charAt(0).toUpperCase() + field.name.slice(1)}`;
      const customValue = formData[customFieldKey];
      if (field.requiredWhenVisible && !String(customValue ?? '').trim()) return false;
      return customValue !== undefined && customValue !== null && customValue !== '';
    }).length;
    
    // Count completed sections: Shipping, Description, Photos
    let completedSections = 0;
    
    // Shipping is always required
    if (formData.shippingAvailable !== undefined && formData.shippingAvailable !== null && formData.shippingAvailable !== '') {
      completedSections++;
    }
    
    // Description is always required
    if (formData.description !== undefined && formData.description !== null && formData.description !== '') {
      completedSections++;
    }
    
    // Photos are always required (at least 1)
    if (Array.isArray(photos) && photos.length > 0) {
      completedSections++;
    }
    
    return completedFieldsCount + completedConditionalRequiredFieldsCount + completedCustomOtherFieldsCount + completedSections;
  }, [currentFields, formData, shouldShowField, photos]);

  // Update field value
  const updateField = useCallback((fieldName: string, value: any) => {
    setFormData((prev) => {
      const next = { ...prev, [fieldName]: value };
      if (next.category === 'video_games' && fieldName === 'sealed') {
        return normalizeVideoGameMetadata(next);
      }
      return normalizeStampAttachmentForm(next);
    });

    // Clear error for this field
    setErrors((prev) => {
      const newErrors = { ...prev };
      delete newErrors[fieldName];
      return newErrors;
    });
  }, []);

  // Update "Other" custom field
  const updateOtherField = useCallback((fieldName: string, customValue: string) => {
    const customFieldName = `custom${fieldName.charAt(0).toUpperCase() + fieldName.slice(1)}`;
    setFormData((prev) => normalizeStampAttachmentForm({
      ...prev,
      [customFieldName]: customValue,
    }));
  }, []);

  // Set category (resets item type and form data)
  const setCategory = useCallback((category: CollectibleCategory) => {
    setFormData({
      category,
      itemType: '',
    });
    setErrors({});
  }, []);

  // Set item type (resets form data for category-specific fields)
  const setItemType = useCallback((itemType: string) => {
    setFormData((prev) => {
      // Get the fields for this category/item type to seed defaults
      const categoryDef = ALL_DEFINITIONS[prev.category as any] as Record<string, FieldDefinition[]> | undefined;
      const fields = categoryDef ? (categoryDef[itemType] || []) : [];
      
      // Initialize form data with default values from field definitions
      const initialData: FormData = {
        category: prev.category,
        itemType,
      };
      
      fields.forEach((field) => {
        if (field.defaultValue !== undefined) {
          initialData[field.name] = field.defaultValue;
        }
      });
      
      return initialData;
    });
  }, []);

  // Reset form
  const resetForm = useCallback(() => {
    setFormData({
      category: '',
      itemType: '',
    });
    setErrors({});
  }, []);

  // Validate form
  const validateForm = useCallback((options: { allowMissingEdition?: boolean } = {}): boolean => {
    const newErrors: FormErrors = {};

    // Check required and conditional fields
    currentFields.forEach((field: FieldDefinition) => {
      // Draft updates may omit the new Edition choice; other requirements stay intact.
      if (options.allowMissingEdition && field.name === 'edition'
          && formData.category === 'pokemon' && formData.itemType === 'unopened_product') return;
      if ((field.requirement === 'required' || field.requirement === 'conditional' || field.requiredWhenVisible) && shouldShowField(field)) {
        const value = formData[field.name];
        if (value === undefined || value === null || value === '') {
          newErrors[field.name] = `${field.label} is required`;
        }
        if (field.requiredWhenVisible && value !== undefined && value !== null && value !== '' && field.dropdownOptions && !field.dropdownOptions.includes(value)) {
          newErrors[field.name] = `Select a valid ${field.label} option`;
        }

        const allowsAlphanumericCoinGrade = field.name === 'grade'
          && formData.category === 'coins'
          && String(formData.isGraded || '').trim().toLowerCase() === 'yes';
        if (field.name === 'grade' && value !== undefined && value !== null && value !== '') {
          const normalizedGrade = String(value).trim();
          const validGrade = allowsAlphanumericCoinGrade
            ? (/^\d+(?:\.\d+)?$/.test(normalizedGrade) || isAlphanumericCoinGrade(normalizedGrade))
            : /^\d+(?:\.\d+)?$/.test(normalizedGrade);
          if (!validGrade) {
            newErrors[field.name] = allowsAlphanumericCoinGrade
              ? 'Enter a numeric grade or coin label such as MS69, AU58, or MS65+.'
              : 'Enter a numeric grade only (for example, 80 or 9.5); do not include + or other symbols.';
          }
        }
        
        // If field supports "Other" and value is "Other", check if custom field is filled
        if (field.supportsOther && value === 'Other') {
          const customFieldName = `custom${field.name.charAt(0).toUpperCase() + field.name.slice(1)}`;
          const customValue = formData[customFieldName];
          if (customValue === undefined || customValue === null || customValue === '' || (field.requiredWhenVisible && !String(customValue).trim())) {
            newErrors[field.name] = `Custom ${field.label} is required`;
          }
        }
      }
    });

    Object.assign(newErrors, getPokemonUnopenedInventoryFieldErrors({
      category: formData.category, itemType: formData.itemType, itemDetails: formData,
    }, options));

    if (isSingleStampForm(formData) && formData.quantity !== undefined && formData.quantity !== '' && stampFormQuantity(formData.quantity) === null) {
      newErrors.quantity = 'Quantity must be a whole number of stamps, at least 1';
    }

    const tradeValue = Number(formData.tradeValue);
    if (formData.tradeValue !== undefined && formData.tradeValue !== null && formData.tradeValue !== '' && (!Number.isFinite(tradeValue) || tradeValue < 1)) {
      newErrors.tradeValue = 'Trade Value must be at least $1';
    }

    const serialNumber = String(formData.serialNumber ?? '').trim();
    if (serialNumber && String(formData.serialNumbered ?? '').trim().toLowerCase() === 'yes' && !/^\d{1,5}\s*\/\s*\d{1,7}$/.test(serialNumber)) {
      newErrors.serialNumber = 'Enter the full serial number and print run, for example 10/100.';
    }

    const upc = String(formData.upc ?? '').trim();
    if (upc && !/^\d{8,14}$/.test(upc.replace(/\D/g, ''))) {
      newErrors.upc = 'Enter an 8- to 14-digit UPC or EAN, using digits only or standard separators.';
    }

    // Check shipping
    if (formData.shippingAvailable === undefined || formData.shippingAvailable === null || formData.shippingAvailable === '') {
      newErrors.shippingAvailable = 'Shipping availability is required';
    }

    // Check description
    if (formData.description === undefined || formData.description === null || formData.description === '') {
      newErrors.description = 'Description is required';
    }

    // Check photos
    if (!Array.isArray(photos) || photos.length === 0) {
      newErrors.photos = 'At least 1 photo is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [currentFields, formData, shouldShowField, photos]);

  // Get item details (all fields except category, itemType, shippingAvailable, description, photos)
  const getItemDetails = useCallback((): Record<string, string> => {
    const details: Record<string, string> = {};
    
    // Fields that should NOT be in itemDetails (they're sent separately or not needed)
    const excludeFields = [
      'category',           // sent as category
      'itemType',           // sent as itemType
      'listingTitle',       // sent as title
      'tradeValue',         // sent as estimatedValue
      'condition',          // sent as condition
      'description',        // sent as description
      'photos',             // sent as photos
      'gradingCompany',     // sent as certificationCompany
      'grade',              // sent as grade
      // certificationNumber is included in itemDetails
    ];
    
    // Collect all valid fields
    Object.entries(normalizeStampAttachmentForm(formData)).forEach(([key, value]) => {
      if (!excludeFields.includes(key) && value !== undefined && value !== '') {
        details[key] = String(value);
      }
    });

    if (formData.category === 'video_games') {
      const normalized = normalizeVideoGameMetadata(details);
      Object.assign(details, Object.fromEntries(Object.entries(normalized).map(([key, value]) => [key, String(value)])));
    }

    // Sort fields alphabetically for consistent ordering
    const sortedDetails: Record<string, string> = {};
    Object.keys(details)
      .sort()
      .forEach(key => {
        sortedDetails[key] = details[key];
      });

    return sortedDetails;
  }, [formData]);

  return {
    formData,
    setFormData: setScopedFormData,
    errors,
    currentFields,
    updateField,
    updateOtherField,
    setCategory,
    setItemType,
    resetForm,
    validateForm,
    getRequiredFieldsCount,
    getCompletedRequiredFieldsCount,
    getFieldsByRequirement,
    shouldShowField,
    getItemDetails,
  };
};
