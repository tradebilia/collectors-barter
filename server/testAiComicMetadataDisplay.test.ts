import { describe, expect, it } from 'vitest';
import { buildMetadataFieldComparisons, buildVisualTargetMetadata } from './testAiVisualSourceFilter';

describe('comic signature metadata display', () => {
  it('shows title-derived signer names and a match for a complete signer set', () => {
    const targetMetadata = buildVisualTargetMetadata({
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed',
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
    });
    const [row] = buildMetadataFieldComparisons(targetMetadata, {
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee (1988, Marvel)',
    }).filter((candidate) => candidate.fieldKey === 'signatures');

    expect(row).toMatchObject({
      targetValue: 'Todd McFarlane, Stan Lee',
      candidateValue: 'Unknown',
      titleDerivedValue: 'Todd McFarlane, Stan Lee (detected in title)',
      status: 'match',
      titleDerivedStatus: 'match',
    });
  });
});
