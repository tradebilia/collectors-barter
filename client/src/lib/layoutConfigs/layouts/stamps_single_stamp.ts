import type { ItemTypeLayoutConfig } from '../layoutTypes';

/**
 * Stamps - Single Stamp Layout
 * 
 * Independent layout configuration for Stamps Single Stamp item type.
 * Changes here do NOT affect any other item type.
 */

export const stampsSinglestampLayout: ItemTypeLayoutConfig = {
  itemType: 'single_stamp',
  category: 'stamps',
  sections: {
    required: {
      columns: 2,
      fieldLayout: {
        listingTitle: { colSpan: 'half', position: 1 },
        tradeValue: { colSpan: 'half', position: 2 },
        country: { colSpan: 'half', position: 3 },
        year: { colSpan: 'half', position: 4 },
        mintOrUsed: { colSpan: 'half', position: 5 },
        gum: { colSpan: 'half', position: 6 },
        hinged: { colSpan: 'half', position: 7 },
        isGraded: { colSpan: 'half', position: 8 },
        stampGrade: { colSpan: 'half', position: 9 },
        condition: { colSpan: 'half', position: 10 },
        gradingCompany: { colSpan: 'half', position: 11 },
        grade: { colSpan: 'half', position: 12 },
        certificationNumber: { colSpan: 'half', position: 13 },
      },
    },
    recommended: {
      columns: 2,
      fieldLayout: {
        quantity: { colSpan: 'half', position: 1 },
        stampsAttached: { colSpan: 'half', position: 2 },
        stampArrangement: { colSpan: 'half', position: 3 },
        denomination: { colSpan: 'half', position: 4 },
        perforation: { colSpan: 'half', position: 5 },
        watermark: { colSpan: 'half', position: 6 },
        overprintSurcharge: { colSpan: 'full', position: 7 },
      },
    },
    optional: {
      columns: 1,
      fieldLayout: {},
    },
  },
  spacing: {
    gap: 'gap-6',
    padding: 'p-4',
  },
  conditionalFieldPlacement: {
    isGraded: 'right',
    signed: 'right',
    sealed: 'right',
  },
};
