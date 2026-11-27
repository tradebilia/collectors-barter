import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TestAiNumistaGuideReference, numistaReferencePrices, type NumistaGuideReferencePacket } from '../client/src/components/test-ai/TestAiNumistaGuideReference';
import { numistaCoinGuideQuote } from './testAiGuideEvidence';
import { mapNumistaGradeToCatalogueBand } from './numistaMetadata';
import { guideAnchorFields, normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { buildAnalysisSnapshot } from './testAiAnalysisSnapshot';
const target = { title: '1903 Morgan Dollar PCGS MS65', category: 'coins', grade: 'MS65', certificationCompany: 'PCGS', itemType: 'single_coin',
  itemDetails: JSON.stringify({ country: 'United States', denomination: '$1', year: '1903', mintMark: '', variety: 'Morgan Dollar' }) };
const result = { status: 'success' as const, data: {
  id: 12, title: '1903 Morgan Dollar', sourceUrl: 'https://en.numista.com/catalogue/pieces12.html', imageUrl: null, query: 'United States Morgan Dollar year=1903', matchNote: 'Synthetic provider facts',
  guideValue: 102.39, guideCurrency: 'USD', guideGrade: 'UNC', guideSelectedGrade: 'MS65', guideMatchType: 'mapped' as const,
  guideIssueId: 35, guideIssueYear: 1903, guideIssueMintMark: '',
  guidePrices: [{ grade: 'F', value: 49.19, currency: 'USD' }, { grade: 'UNC', value: 102.39, currency: 'USD' }],
  facts: [{ label: 'Issuer', value: 'United States' }, { label: 'Value', value: '1 Dollar' }, { label: 'Year', value: '1903' }, { label: 'Object type', value: 'Coin' }],
} };
const options = { signingKey: 'synthetic-numista-reference-signing-key', now: new Date('2026-11-25T16:00:00Z') };
const html = (packet: NumistaGuideReferencePacket) => renderToStaticMarkup(createElement(TestAiNumistaGuideReference, { packet }));

describe('Numista certified proof-to-raw condition mapping', () => {
  it.each(['PF60', 'PF 61', 'PF62', 'PF63', 'PF64', 'PF65', 'PF66', 'PF67', 'PF68', 'PF69', 'PF70'])
    ('maps %s to the raw UNC catalogue band', (grade) => {
      expect(mapNumistaGradeToCatalogueBand(grade)).toBe('UNC');
    });

  it.each(['PF59', 'PF71', 'PR70', 'Proof', 'PF70UC'])
    ('does not broaden the mapping for unsupported proof form %s', (grade) => {
      expect(mapNumistaGradeToCatalogueBand(grade)).toBeNull();
    });
});

describe('Numista reference presentation is separate from actual guide authority', () => {
  it('highlights a genuine signed MS65-to-UNC guide while preserving the existing guide-only provisional policy', () => {
    const quote = numistaCoinGuideQuote(result, target, options);
    expect(quote.guideAnchor?.provenanceToken).toBeTruthy();
    const markup = html({ ...result, ...quote });
    expect(quote.guideAnchor?.value).toBe(102.39); expect(markup).toContain('$102.39');
    expect(markup).toContain('bg-emerald-950'); expect(markup).toContain('MS65 → UNC');
    expect(markup).toContain('Server-verified guide candidate');
    expect(markup).not.toContain('used in valuation');
    const summary = normalizeTestAiEvidence(target, [{ id: 'numista', label: 'Numista Coin Catalog', kind: 'reference', status: 'success', fields: guideAnchorFields(quote.guideAnchor) }]);
    const profile = buildAnalysisSnapshot({ target, sales: [], evidenceSummary: summary, now: options.now }, options).profile;
    expect(profile.guideAnchorValue).toBe(102); expect(profile.primaryValue).toBe(102);
    expect(profile.valuationBasis).toBe('guide_fallback'); expect(profile.authoritativeSaleCount).toBe(0);
  });
  it('still displays all grades but preserves the actual server rejection for a contrary selected mint', () => {
    const wrong = { ...result, data: { ...result.data, guideIssueMintMark: 'S' } };
    const quote = numistaCoinGuideQuote(wrong, target, options);
    expect(quote.guideAnchor).toBeNull();
    const markup = html({ ...wrong, ...quote });
    expect(markup).toContain('bg-amber-950'); expect(markup).toContain('selected issue does not independently confirm');
    expect(markup).toContain('$49.19'); expect(markup).toContain('$102.39');
    const summary = normalizeTestAiEvidence(target, [{ id: 'numista', label: 'Numista Coin Catalog', kind: 'reference', status: 'success', fields: { guideValue: 102.39, guideGrade: 'UNC', guideSelectedGrade: 'MS65', guideMatchType: 'mapped' } }]);
    expect(buildAnalysisSnapshot({ target, sales: [], evidenceSummary: summary, now: options.now }, options).profile.primaryValue).toBeNull();
  });
  it('highlights an exact catalogue grade without falsely claiming a coarse mapping', () => {
    const markup = html({ ...result, data: { ...result.data, guideSelectedGrade: 'UNC', guideMatchType: 'exact' } });
    expect(markup).toContain('data-guide-selected="true"'); expect(markup).not.toContain('→'); expect(markup).not.toContain('coarse grade-band');
  });
  it.each([
    { grade: 'AU' }, { value: 200 }, { currency: 'EUR' }, { selectedGrade: 'MS64' }, { provenanceToken: null },
  ])('does not claim a mismatched/missing signed anchor is verified: %j', change => {
    const quote = numistaCoinGuideQuote(result, target, options);
    const markup = html({ ...result, ...quote, guideAnchor: { ...quote.guideAnchor!, ...change } });
    expect(markup).toContain('Reference only — not verified for valuation'); expect(markup).not.toContain('Server-verified');
  });
  it('returns no rows for failed or malformed packets and never labels a foreign price in dollars', () => {
    expect(numistaReferencePrices({ ...result, status: 'error' })).toEqual([]);
    expect(numistaReferencePrices({ status: 'success', data: { guidePrices: {} as any } })).toEqual([]);
    expect(numistaReferencePrices({ status: 'success', data: { guidePrices: [null, { grade: 'UNC', value: 123, currency: 'EUR' }, { grade: 'F', value: -1, currency: 'USD' }] as any } })).toEqual([]);
    expect(html({ status: 'success', data: { guidePrices: [] } })).toBe('');
  });
});

describe('Numista prices use raw condition correspondence, not certified pricing', () => {
  it.each([
    ['G', 'Good', 'G-4'], ['VG', 'Very Good', 'VG-8'], ['F', 'Fine', 'F-12'],
    ['VF', 'Very Fine', 'VF-20'], ['XF', 'Extremely Fine', 'XF-40'],
    ['AU', 'About Uncirculated', 'AU-50'], ['UNC', 'Uncirculated', 'MS-60 or better'],
  ])('shows the raw %s meaning and approximate US equivalent without altering its price', (grade, meaning, approximateUsGrade) => {
    const markup = html({ status: 'success', data: {
      guidePrices: [{ grade, value: 102.39, currency: 'USD' }],
      guideGrade: grade, guideSelectedGrade: grade, guideMatchType: 'exact', guideValue: 102.39, guideCurrency: 'USD',
    } });
    expect(markup).toContain('raw / ungraded');
    expect(markup).toContain(meaning);
    expect(markup).toContain(`Approx. US condition: ${approximateUsGrade}`);
    expect(markup).toContain('$102.39');
    expect(markup).toContain('Selected raw-condition reference');
    expect(markup).toContain('not certified-grade prices');
    expect(markup).toContain('No certification premium is added');
    expect(markup).not.toContain('Target-grade reference');
  });
  it('does not invent a US grade equivalent for a provider condition outside the supplied table', () => {
    const markup = html({ status: 'success', data: { guidePrices: [{ grade: 'BAND1', value: 77, currency: 'USD' }] } });
    expect(markup).toContain('raw / ungraded');
    expect(markup).toContain('BAND1'); expect(markup).toContain('$77');
    expect(markup).not.toContain('Approx. US condition:');
    expect(markup).not.toContain('data-guide-selected="true"');
  });
  it('an exact raw UNC match remains raw and never claims an exact certified MS60 price', () => {
    const markup = html({ ...result, data: { ...result.data, guideSelectedGrade: 'UNC', guideMatchType: 'exact' } });
    expect(markup).toContain('Selected raw-condition reference: UNC');
    expect(markup).toContain('Approx. US condition: MS-60 or better');
    expect(markup).toContain('not certified-grade prices');
    expect(markup).not.toContain('→');
    expect(markup).not.toContain('Target-grade reference');
  });
});
