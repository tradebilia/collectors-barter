import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('TITLE_FIELDS_FORBIDS_MODEL'); } }));
vi.mock('./db', () => { throw new Error('TITLE_FIELDS_FORBIDS_DATABASE'); });
import { buildVisualTargetMetadata, pokemonVisualScore, buildMetadataFieldComparisons,
  buildDeclaredIdentityReviews, type VisualSourceCandidate } from './testAiVisualSourceFilter';

const details = { cardName: 'Pikachu', cardNumber: '044/185', setName: 'Vivid Voltage',
  finish: 'Holo', cardType: 'VMAX', rarity: 'Holo Rare', language: 'English', isGraded: 'no' };
const metadata = (patch: Record<string, unknown> = {}) => buildVisualTargetMetadata({
  title: 'Pikachu', category: 'pokemon', itemType: 'single_card', fullItemDetails: { ...details, ...patch } });
function assess(candidate: VisualSourceCandidate, target = metadata()) {
  const original = JSON.stringify(candidate);
  const score = pokemonVisualScore(candidate, target);
  const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
  expect(JSON.stringify(candidate)).toBe(original);
  const row = (field: string) => rows.find(value => value.fieldKey === field)!;
  const points = (field: string) => score.awards.filter(award => award.field === field)
    .reduce((sum, award) => sum + award.awardedPoints, 0);
  return { score, row, points };
}
beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('TITLE_FIELDS_FORBIDS_NETWORK'); }));
afterAll(() => vi.unstubAllGlobals());

describe('shared complete Pokémon Finish evidence, not one card', () => {
  it.each(['Full Art Holo', 'Holo Full Art', 'Full-Art Holo', 'Holographic Full Art',
    'Full Art Holofoil', 'Alternate Full Art Holo', 'Holo Alternate Full Art'])
    ('retains Holo in complete %s and shares the native witness with its table', finish => {
      const { points, row, score } = assess({ title: `Pikachu VMAX 044/185 ${finish} English` });
      expect(points('finish')).toBe(10);
      expect(row('finish').status).toBe('match');
      expect(row('finish').candidateValue).toBe('Unknown');
      expect(row('finish').rankingContribution?.awardedPoints).toBe(10);
      expect(row('finish').rankingContribution?.titleDerived).toBe(true);
      const witness = score.awards.find(award => award.field === 'finish')!.evidence![0];
      expect(row('finish').titleDerivedValue).toBe(`${witness.value} (detected in title)`);
      expect(String(witness.value).toLowerCase()).toMatch(/holo/);
    });
  it.each(['Full Art', 'Reverse Holo Full Art', 'Full Art Reverse Holo', 'Non Holo Full Art',
    'Normal Holo', 'Holo Reverse Holo', 'not Holo', 'maybe Holo', 'Holo replica', 'Holo'.repeat(1500)])
    ('never awards Holo from incomplete, opposing or unsafe %s', finish => {
      const { points, row } = assess({ title: `Pikachu VMAX 044/185 ${finish}` });
      expect(points('finish')).toBe(0);
      expect(row('finish').rankingContribution?.awardedPoints).toBe(0);
      expect(row('finish').rankingContribution?.matched).toBe(false);
    });
  it('does not hide independent title opposition behind structured agreement', () => {
    const { points, row } = assess({ title: 'Pikachu VMAX 044/185 Reverse Holo', finish: 'Holo' });
    expect(points('finish')).toBe(0); expect(row('finish').status).toBe('different');
    expect(row('finish').candidateValue).toBe('Holo');
    expect(row('finish').titleDerivedValue).toMatch(/Reverse Holo/);
  });
  it('preserves opposing originals even if the title matches', () => {
    const { points, row } = assess({ title: 'Pikachu VMAX 044/185 Full Art Holo',
      finish: 'Holo', rawMetadata: { finishVariant: 'Reverse Holo' } });
    expect(points('finish')).toBe(0); expect(row('finish').status).toBe('different');
  });
  it('does not double-pay agreeing title and original finish', () => {
    const candidate = { title: 'Pikachu VMAX 044/185 Full Art Holo', finish: 'Full Art Holo' };
    const { points, row, score } = assess(candidate);
    expect(points('finish')).toBe(10); expect(score.awards.filter(a => a.field === 'finish')).toHaveLength(1);
    expect(row('finish').rankingContribution?.structured).toBe(true);
    expect(row('finish').rankingContribution?.titleDerived).toBe(false);
  });
  it('rejects actual opposing artwork despite an agreeing foil', () => {
    expect(assess({ title: 'Pikachu VMAX 044/185 Rainbow Holo' }, metadata({ finish: 'Full Art Holo' })).points('finish')).toBe(0);
  });
  it('keeps a mechanic misfiled in Finish Variant independent', () => {
    expect(assess({ title: 'Pikachu VMAX 044/185 Full Art Holo', finish: 'Holo', finishVariant: 'VMAX' }).points('finish')).toBe(10);
  });
});

describe('candidate-owned Pokémon Rarity, not target-word echo', () => {
  it.each(['Pikachu VMAX 044/185 Full Art Holo', 'Umbreon VMAX 215/203 Holo',
    'Mew ex 232/091 Holographic', 'Rare Candy 256/198 Full Art Holo'])
    ('does not fabricate Holo Rare from %s', title => {
      const { points, row } = assess({ title });
      expect(points('rarity')).toBe(0); expect(row('rarity').status).toBe('unknown');
      expect(row('rarity').titleDerivedValue).toBe('Unknown');
      expect(row('rarity').titleDerivedStatus).toBe('unknown');
    });
  it.each(['Holo Rare', 'Rare Holo'])('awards complete actual %s once', rarity => {
    const { points, row, score } = assess({ title: `Pikachu VMAX 044/185 ${rarity}` });
    expect(points('rarity')).toBe(5); expect(row('rarity').status).toBe('match');
    expect(row('rarity').candidateValue).toBe('Unknown');
    expect(row('rarity').rankingContribution?.awardedPoints).toBe(5);
    expect(row('rarity').rankingContribution?.titleDerived).toBe(true);
    expect(row('rarity').titleDerivedValue).toBe(`${score.awards.find(a => a.field === 'rarity')!.evidence![0].value} (detected in title)`);
  });
  it.each(['Ultra Rare', 'Secret Rare', 'Illustration Rare', 'Special Illustration Rare',
    'Double Rare', 'Hyper Rare', 'Shiny Rare', 'Shiny Ultra Rare', 'Common', 'Uncommon'])
    ('displays actual differing %s without five points or a rarity hard hold', rarity => {
      const candidate = { title: `Pikachu VMAX 044/185 ${rarity} Holo` };
      const { points, row } = assess(candidate);
      expect(points('rarity')).toBe(0); expect(row('rarity').status).toBe('different');
      expect(row('rarity').titleDerivedValue).toBe(`${rarity} (detected in title)`);
      expect(buildDeclaredIdentityReviews([candidate], metadata()).filter(review => /rarity/i.test(review.rationale))).toEqual([]);
    });
  it('withholds five when a structured rarity agrees but actual title rarity opposes', () => {
    const { points, row } = assess({ title: 'Pikachu VMAX 044/185 Ultra Rare Holo', rarity: 'Holo Rare' });
    expect(points('rarity')).toBe(0); expect(row('rarity').status).toBe('different');
    expect(row('rarity').candidateValue).toBe('Holo Rare');
    expect(row('rarity').titleDerivedValue).toBe('Ultra Rare (detected in title)');
  });
  it('preserves opposing named original rarity aliases without adding a hard hold', () => {
    const candidate = { title: 'Pikachu VMAX 044/185 Holo Rare', rarity: 'Holo Rare',
      localizedAspects: [{ name: 'Rarity', value: 'Holo Rare', values: ['Ultra Rare'] }] };
    const { points, row } = assess(candidate);
    expect(points('rarity')).toBe(0); expect(row('rarity').status).toBe('different');
    expect(buildDeclaredIdentityReviews([candidate], metadata()).filter(review => /rarity/i.test(review.rationale))).toEqual([]);
  });
  it.each(['Holo Rare Ultra Rare', 'not Holo Rare', 'maybe Holo Rare', 'Holo Rare replica', 'Holo Rare'.repeat(500)])
    ('does not let structured metadata rescue unsafe rarity title %s', rarity => {
      const { points, row } = assess({ title: `Pikachu VMAX 044/185 ${rarity}`, rarity: 'Holo Rare' });
      expect(points('rarity')).toBe(0); expect(row('rarity').rankingContribution?.matched).toBe(false);
    });
  it('pays original agreement once without requiring an actual title declaration', () => {
    const { points, row, score } = assess({ title: 'Pokémon card', rarity: 'Holo Rare' });
    expect(points('rarity')).toBe(5); expect(score.awards.filter(a => a.field === 'rarity')).toHaveLength(1);
    expect(row('rarity').rankingContribution?.structured).toBe(true);
    expect(row('rarity').titleDerivedValue).toBe('Unknown');
  });
  it('requires a known target rarity rather than inferring one', () => {
    const { points, row } = assess({ title: 'Pikachu VMAX 044/185 Holo Rare' }, metadata({ rarity: 'Unknown' }));
    expect(points('rarity')).toBe(0); expect(row('rarity').status).toBe('unknown');
    expect(row('rarity').titleDerivedValue).toBe('Holo Rare (detected in title)');
  });
});

describe('legacy declared variant gate shares validated Pokémon finish semantics', () => {
  it.each(['Holofoil', 'Full Art Holofoil', 'Holofoil Full Art', 'Foil', 'Full Art Foil'])
    ('does not invent a spelling conflict for supported %s', finish => {
      const candidate = { title: `Pikachu VMAX 044/185 ${finish} English` };
      expect(assess(candidate).points('finish')).toBe(10);
      expect(buildDeclaredIdentityReviews([candidate], metadata())).toEqual([]);
    });
  it.each(['Reverse Holofoil', 'Non Holofoil', 'Reverse Foil', 'Non Foil'])
    ('keeps actual %s opposition restrictive', finish => {
      const candidate = { title: `Pikachu VMAX 044/185 ${finish} English` };
      expect(assess(candidate).points('finish')).toBe(0);
      expect(buildDeclaredIdentityReviews([candidate], metadata())).not.toEqual([]);
    });
  it('does not ignore an opposing original finish behind an agreeing Holofoil title', () => {
    const candidate = { title: 'Pikachu VMAX 044/185 Full Art Holofoil English', finish: 'Reverse Holo' };
    expect(assess(candidate).points('finish')).toBe(0);
    expect(buildDeclaredIdentityReviews([candidate], metadata())).not.toEqual([]);
  });
});

describe('foil spelling closure is not an unconditional variant bypass', () => {
  it('retains the independent Chrome declaration even with supported Holo', () => {
    const candidate = { title: 'Pikachu VMAX 044/185 Chrome Holo English' };
    expect(assess(candidate).points('finish')).toBe(10);
    expect(buildDeclaredIdentityReviews([candidate], metadata())).not.toEqual([]);
  });
  it.each(['not Holofoil', 'Holofoil / Blastoise'])('retains unresolved %s', finish => {
    const candidate = { title: `Pikachu VMAX 044/185 ${finish}` };
    expect(assess(candidate).points('finish')).toBe(0);
    expect(buildDeclaredIdentityReviews([candidate], metadata())).not.toEqual([]);
  });
  it('does not claim finish compatibility without original target evidence', () => {
    const candidate = { title: 'Pikachu VMAX 044/185 Holofoil' };
    const target = metadata({ finish: 'Unknown' });
    expect(assess(candidate, target).points('finish')).toBe(0);
    expect(buildDeclaredIdentityReviews([candidate], target)).not.toEqual([]);
  });
});

describe('score-owned Pokémon field projection validates the complete transported award', () => {
  for (const field of ['cardName', 'finish', 'rarity'] as const) {
    it.each(['inflated', 'opposing', 'wrong-field', 'duplicate-evidence'])
      ('rejects ' + field + ' %s transport rather than highlighting fabricated points', mode => {
        const candidate = { title: 'Pikachu VMAX 044/185 Full Art Holo Rare English' };
        const score = pokemonVisualScore(candidate, metadata());
        const award = structuredClone(score.awards.find(award => award.field === field)!);
        expect(award.awardedPoints).toBe(field === 'cardName' ? 20 : field === 'finish' ? 10 : 5);
        if (mode === 'inflated') award.awardedPoints = 999;
        if (mode === 'opposing') award.evidence!.push({ field, source: 'title',
          value: field === 'cardName' ? 'Blastoise' : field === 'finish' ? 'Reverse Holo' : 'Common' });
        if (mode === 'wrong-field') award.evidence!.push({ field: 'unrelated', source: 'title', value: 'fabricated' });
        if (mode === 'duplicate-evidence') award.evidence!.push(structuredClone(award.evidence![0]));
        const row = buildMetadataFieldComparisons(metadata(), { ...candidate, metadataScoreAwards: [award] })
          .find(row => row.fieldKey === field)!;
        expect(row.rankingContribution?.awardedPoints).toBe(0);
        expect(row.rankingContribution?.matched).toBe(false);
        expect(row.rankingContribution?.scoringEvidence).toEqual([]);
      });
    it('pays ' + field + ' once when exact transported awards are duplicated', () => {
      const candidate = { title: 'Pikachu VMAX 044/185 Full Art Holo Rare English' };
      const score = pokemonVisualScore(candidate, metadata());
      const award = score.awards.find(award => award.field === field)!;
      const row = buildMetadataFieldComparisons(metadata(), { ...candidate,
        metadataScoreAwards: [...score.awards, structuredClone(award)] }).find(row => row.fieldKey === field)!;
      expect(row.rankingContribution?.awardedPoints).toBe(award.awardedPoints);
      expect(row.rankingContribution?.awards).toHaveLength(1);
    });
  }
});

describe('complete named releases are not separately offered collections', () => {
  it.each(['Legendary Collection', 'Celebrations: Classic Collection', "McDonald's Collection 2021"])
    ('retains a single offered card from %s without a collection hard hold', setName => {
      const candidate = { title: `Pikachu 3/110 ${setName} Holo Rare English` };
      const target = metadata({ cardNumber: '3/110', setName, cardType: 'Regular' });
      expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    });
  it.each(['collection', 'lot', 'bundle', 'mixed group', 'collection of 2 cards'])
    ('retains actual %s wording outside a named release', offer => {
      const candidate = { title: `Pikachu 3/110 Legendary Collection Holo Rare ${offer}` };
      const target = metadata({ cardNumber: '3/110', setName: 'Legendary Collection', cardType: 'Regular' });
      expect(buildDeclaredIdentityReviews([candidate], target)).not.toEqual([]);
    });
  it('preserves an explicit original collection form even when its release is named', () => {
    const candidate = { title: 'Pikachu 3/110 Legendary Collection Holo Rare', itemType: 'collection_lot' };
    expect(buildDeclaredIdentityReviews([candidate], metadata({ cardNumber: '3/110', setName: 'Legendary Collection' }))).not.toEqual([]);
  });
});
