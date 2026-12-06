import { describe, expect, it } from 'vitest';
import { buildVisualTargetMetadata, conservativeGradedVisualReviews } from './testAiVisualSourceFilter';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';

describe('comic signature visual policy', () => {
  it('normalizes specimen-level signature appearance variation to a match', () => {
    const target = {
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee',
      category: 'comics',
      itemType: 'single_comic',
      grade: '9.6',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({
        issueNumber: '300',
        publisher: 'Marvel',
        signed: 'Yes',
        signatures: ['Todd McFarlane', 'Stan Lee'],
      }),
    };
    const review = conservativeGradedVisualReviews([{
      candidateIndex: 0,
      verdict: 'mismatch',
      confidence: 'high',
      rationale: 'The comic identity, cover, holder, grader, and numeric grade match. Visible specimen-level signature variation does not change the comic identity.',
      visualDifferences: [{
        field: 'signature appearance and placement',
        targetObservation: 'A prominent gray autograph crosses Venom in the center of the cover; no prominent white autograph-like marks are visible on the upper-right red 300 background.',
        candidateObservation: 'A gray autograph crosses the lower central figure, and prominent white autograph-like marks appear on the upper-right red 300 background.',
        impact: 'Visible specimen-level signature variation; does not change the comic identity.',
      }],
      visualEvidence: {
        slabVisible: true,
        gradingLabelVisible: true,
        graderVisible: true,
        numericGradeVisible: true,
        gradeMatches: true,
        rawOrLooseVisible: false,
        identityMatches: true,
        artworkMatches: true,
      },
    }], [{ title: target.title }], buildVisualTargetMetadata(target))[0];

    expect(review).toMatchObject({
      verdict: 'match',
      visualAudit: { normalizations: [{ rule: 'comic_signature_specimen_presentation', verdictAfter: 'match' }] },
    });
  });

  it('does not normalize a missing-signature conflict', () => {
    const target = {
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee',
      category: 'comics',
      itemType: 'single_comic',
      grade: '9.6',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ signed: 'Yes', signatures: ['Todd McFarlane', 'Stan Lee'] }),
    };
    const review = conservativeGradedVisualReviews([{
      candidateIndex: 0,
      verdict: 'mismatch',
      confidence: 'high',
      rationale: 'The candidate does not show the target signatures.',
      visualDifferences: [{
        field: 'signatures',
        targetObservation: 'Two signatures are visible.',
        candidateObservation: 'No signatures are visible.',
        impact: 'Material signed-copy identity difference.',
      }],
      visualEvidence: {
        slabVisible: true,
        gradingLabelVisible: true,
        graderVisible: true,
        numericGradeVisible: true,
        gradeMatches: true,
        rawOrLooseVisible: false,
        identityMatches: true,
        artworkMatches: true,
      },
    }], [{ title: target.title }], buildVisualTargetMetadata(target))[0];

    expect(review?.verdict).toBe('mismatch');
    expect(review?.visualAudit?.normalizations ?? []).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'comic_signature_specimen_presentation' }),
    ]));
  });

  it('does not emit a visual-mismatch blocker for the known-good presentation variation', () => {
    const result = normalizeAnalysisMarketSale({
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee',
      price: 2500,
      currency: 'USD',
      date: '2026-11-20T00:00:00.000Z',
      saleStatus: 'completed',
      priceBasis: 'sold',
      sourceId: 'sold_comps',
      sourceAdapter: 'sold_comps',
      saleId: 'known-good-comic-presentation',
      visualRequirement: 'required',
      evidenceDisposition: 'warning_review',
      visualReviewStatus: 'mismatch',
      metadataMatchScore: 82,
      visualDifferences: [{
        field: 'signature appearance and placement',
        targetObservation: 'A prominent gray autograph crosses Venom in the center of the cover.',
        candidateObservation: 'A gray autograph crosses the lower central figure.',
        impact: 'Visible specimen-level signature variation; does not change the comic identity.',
      }],
    }, new Date('2026-12-01T00:00:00.000Z'), {
      category: 'comics',
      target: {
        title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee',
        category: 'comics',
        itemType: 'single_comic',
        grade: '9.6',
        certificationCompany: 'CGC',
        itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signatures: ['Todd McFarlane', 'Stan Lee'] }),
      },
    });

    expect(result.reasons).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/visual comparison requires review/i),
    ]));
    expect(result.sale.valuationUse?.sourceAdmission?.blockerCodes ?? []).not.toContain('VISUAL_MISMATCH');
  });
});
