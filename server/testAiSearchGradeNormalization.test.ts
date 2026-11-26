import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Import the real router normalizer and shared parser only behind denied DB,
// model and HTTP seams. Run with the external offline Vitest config, never the
// application's dotenv-loading vitest.setup.ts.
const offline = vi.hoisted(() => ({
  denied: [] as string[],
  fetch: vi.fn(() => { throw new Error('HTTP forbidden in offline grade normalization tests'); }),
  model: vi.fn(() => { throw new Error('Model execution forbidden in offline grade normalization tests'); }),
  db: vi.fn(() => { throw new Error('DB access forbidden in offline grade normalization tests'); }),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'synthetic-search-grade-signing-key', appId: 'offline-search-grade',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { normalizeSearchGrade } from './testAIRouter';
import { compareComparableGrades, parseComparableGrade } from '../shared/testAiGradeComparison';

const GRADERS = ['NGC', 'ANACS', 'ICG', 'SEGS', 'SGS'] as const;
const COMPARABLE_OPTIONS = { allowBareNumeric: true, category: 'coins' } as const;

// Frozen HEAD 33943522 contract (baseline testAIRouter.ts:372-385). This is
// strictly a differential compatibility oracle, NOT the implementation under
// test or an oracle for newly admitted non-PCGS compound coin grades.
function baselineNormalizeSearchGrade(value: string | undefined, category: string, certificationCompany: string): string | null {
  const normalized = String(value ?? '').trim();
  if (!normalized) return null;
  if (/^psa$/i.test(certificationCompany.trim()) && category !== 'video_games') {
    const psaGrade = Number(normalized);
    return Number.isFinite(psaGrade) && psaGrade > 0 ? String(Math.round(psaGrade)) : null;
  }
  const isPcgsCoin = category === 'coins' && /^pcgs$/i.test(certificationCompany.trim());
  if (isPcgsCoin && /^[A-Za-z]{1,8}\s*\d{1,3}(?:\+)?(?:\s*[A-Za-z]{1,12})?$/i.test(normalized)) {
    return normalized.replace(/\s+/g, '').toUpperCase();
  }
  const parsedGrade = parseFloat(normalized);
  return Number.isFinite(parsedGrade) && parsedGrade > 0 ? (normalized.includes('.') ? parsedGrade.toFixed(1) : String(parsedGrade)) : null;
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  offline.fetch.mockImplementation(() => {
    offline.denied.push('HTTP');
    throw new Error('HTTP forbidden in offline grade normalization tests');
  });
  vi.stubGlobal('fetch', offline.fetch);
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.fetch).not.toHaveBeenCalled();
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  }
});

const POSITIVE_LABELS = [
  ['MS66', 'MS66'],
  [' ms 66+ ', 'MS66+'],
  ['PF69 DCAM', 'PF69 DCAM'],
  ['PR69 CAM', 'PR69 CAM'],
  ['SP70', 'SP70'],
  ['AU58', 'AU58'],
  ['MS66PL', 'MS66PL'],
  ['MS66 (PL)', 'MS66 (PL)'],
  ['MS66+ RD PL', 'MS66+ RD PL'],
  ['MS66 PL/RD', 'MS66 PL/RD'],
  ['66+', '66+'],
  ['66 PL', '66 PL'],
  ['MS66 STAR', 'MS66 STAR'],
  [' ms\t66+  rd\t pl ', 'MS66+ RD PL'],
  ['MS66.0', 'MS66.0'],
  ['66.00 PL', '66.00 PL'],
] as const;
const INVALID_LABELS = [
  'MS0', 'MS71', 'MS999', 'XY66', 'NM66', 'MS66 XYZ', 'MS66 (XYZ)',
  'MS66 Unknown', 'MS66++', 'MS66.5', 'NGC MS66', 'Morgan NGC MS66',
  'MS66*', 'AU Details', '66 Unknown', '66++', '66 (XYZ)',
  'MS66 Unreadable', '66 Unspecified', 'MS66 N/A', 'MS66 ?',
  'PF0 DCAM', '66.5 PL', '71+', '0 PL',
] as const;

for (const grader of GRADERS) {
  describe(`${grader} bounded structured coin search grade`, () => {
    it.each(POSITIVE_LABELS)('preserves %j as %j with identical comparable semantics', (input, expected) => {
      const actual = normalizeSearchGrade(input, 'coins', grader);
      expect(actual).toBe(expected);
      const originalComparable = parseComparableGrade(input, COMPARABLE_OPTIONS);
      expect(originalComparable).not.toBeNull();
      expect(originalComparable?.qualifierUncertain).toBe(false);
      expect(parseComparableGrade(actual, COMPARABLE_OPTIONS)).toEqual(originalComparable);
      expect(compareComparableGrades(input, actual, COMPARABLE_OPTIONS)).toBe('match');
    });

    it.each(INVALID_LABELS)('rejects the whole invalid/uncertain label %j without numeric or title salvage', input => {
      expect(normalizeSearchGrade(input, 'coins', grader)).toBeNull();
    });

    it('matches the configured grader case-insensitively after trimming', () => {
      expect(normalizeSearchGrade(' ms 66+ rd pl ', 'coins', `  ${grader.toLowerCase()}  `)).toBe('MS66+ RD PL');
    });

    it.each(['MS', 'PR', 'PF', 'SP', 'AU', 'AG', 'PO', 'FR', 'VG', 'VF', 'XF', 'EF', 'G', 'F'])('retains known coin designation %s, not arbitrary alphabetic prefixes', designation => {
      const input = `${designation}1`;
      expect(normalizeSearchGrade(input, 'coins', grader)).toBe(input);
      expect(parseComparableGrade(normalizeSearchGrade(input, 'coins', grader), COMPARABLE_OPTIONS))
        .toEqual(parseComparableGrade(input, COMPARABLE_OPTIONS));
    });

    it.each(['PL', 'DMPL', 'DPL', 'CAM', 'DCAM', 'RD', 'RB', 'BN', 'FH', 'FBL', 'FB', 'FS', 'FT', 'SMS', 'STAR', 'CAC'])('preserves the existing parser qualifier %s without inventing company eligibility rules', qualifier => {
      const input = `MS66 ${qualifier}`;
      expect(normalizeSearchGrade(input, 'coins', grader)).toBe(input);
      expect(parseComparableGrade(normalizeSearchGrade(input, 'coins', grader), COMPARABLE_OPTIONS))
        .toEqual(parseComparableGrade(input, COMPARABLE_OPTIONS));
    });

    it.each([
      ['MS66+', 'MS66', 'different'],
      ['PF69 DCAM', 'PR69 DCAM', 'different'],
      ['MS66 PL', 'MS66 DMPL', 'different'],
      ['MS66 PL', 'MS66', 'unknown'],
      ['MS66+ RD PL', 'MS66+ PL RD', 'match'],
    ] as const)('retains actual comparison %j versus %j as %s', (left, right, expected) => {
      expect(compareComparableGrades(left, right, COMPARABLE_OPTIONS)).toBe(expected);
      const normalizedLeft = normalizeSearchGrade(left, 'coins', grader);
      const normalizedRight = normalizeSearchGrade(right, 'coins', grader);
      expect(normalizedLeft).not.toBeNull(); expect(normalizedRight).not.toBeNull();
      expect(compareComparableGrades(normalizedLeft, normalizedRight, COMPARABLE_OPTIONS)).toBe(expected);
    });

    it('leaves scalar numerics and legacy decimal projection to the baseline fallback', () => {
      for (const input of ['66', '66.0', '66.00', '66.51', '66.5', '.5', '66.', '+66', '+66.0', '71', '999', '0', '0.0', '-66', '-.5']) {
        expect(normalizeSearchGrade(input, 'coins', grader), input)
          .toBe(baselineNormalizeSearchGrade(input, 'coins', grader));
      }
    });

    it.each(['6.6e1', '66e0', '66E+0', '660e-1', '+6.6e1', '.66e2', '66.e0', '0e1', '-66e0', '1e999'])('preserves legacy scalar scientific notation %j without accepting free-form labels', input => {
      expect(normalizeSearchGrade(input, 'coins', grader))
        .toBe(baselineNormalizeSearchGrade(input, 'coins', grader));
    });

    it.each([undefined, '', '  ', '0', '0.0', '-1', '-66.0', 'Infinity', '-Infinity', 'NaN', 'raw', 'ungraded', 'N/A', 'none', 'null', 'undefined'])('keeps empty, nonpositive and nonfinite %j null', input => {
      expect(normalizeSearchGrade(input, 'coins', grader)).toBeNull();
    });
  });
}

const BASELINE_INPUTS: Array<string | undefined> = [
  undefined, '', ' ', '0', '0.0', '-1', 'NaN', 'Infinity', 'raw', 'ungraded', 'N/A', 'none', 'null', 'undefined',
  '66', '66.0', '66.00', '66.51', '.5', '66.', '+66', '71', '999',
  '7.50', '7.5', '9.80', '7.51', 'MS66', ' ms 66+ ', 'MS66 PL', 'PF69 DCAM',
  'MS66 RD PL', 'MS66 (PL)', 'MS66*', 'XY66', 'MS999', '66+', '66 Unknown', '66 (XYZ)', '66++',
];

describe('PCGS and all out-of-scope contracts are differential baseline-compatible', () => {
  it.each(['PCGS', ' pcgs ', 'PcGs'])('preserves the full legacy %j coin output matrix', grader => {
    for (const input of BASELINE_INPUTS) {
      expect(normalizeSearchGrade(input, 'coins', grader), String(input))
        .toBe(baselineNormalizeSearchGrade(input, 'coins', grader));
    }
  });

  it.each([
    ['ms 66+', 'MS66+'], ['MS66 PL', 'MS66PL'], ['PF69 DCAM', 'PF69DCAM'], ['66.00', '66.0'],
    ['MS66 RD PL', null], ['MS66 (PL)', null], ['XY66', 'XY66'], ['MS999', 'MS999'],
  ] as const)('retains PCGS golden %j -> %j, including permissive compatibility exceptions', (input, expected) => {
    expect(baselineNormalizeSearchGrade(input, 'coins', 'PCGS')).toBe(expected);
    expect(normalizeSearchGrade(input, 'coins', 'PCGS')).toBe(expected);
  });

  it.each(['video_games', 'sports_cards', 'comics', 'pokemon', 'stamps', 'vintage_toys', 'music', 'Coins', ' coins '])('does not change any grader contract outside the exact coins category: %j', category => {
    for (const grader of [...GRADERS, 'PCGS', 'PSA', ' psa ', 'CGC', 'Other', 'Raw', '']) {
      for (const input of BASELINE_INPUTS) {
        expect(normalizeSearchGrade(input, category, grader), `${grader}: ${String(input)}`)
          .toBe(baselineNormalizeSearchGrade(input, category, grader));
      }
    }
  });

  it.each(['Other', '', 'Raw', 'PSA', 'CGC', 'PMG', 'NGC Grading', 'NGCX'])('does not extend structured coin grade admission to %j', grader => {
    expect(normalizeSearchGrade('MS66', 'coins', grader)).toBeNull();
    for (const input of BASELINE_INPUTS) {
      expect(normalizeSearchGrade(input, 'coins', grader), String(input))
        .toBe(baselineNormalizeSearchGrade(input, 'coins', grader));
    }
  });

  it.each([
    ['7.50', 'video_games', 'PSA', '7.5'],
    ['7.5', 'sports_cards', 'PSA', '8'],
    ['9.80', 'comics', 'CGC', '9.8'],
    ['7.51', 'comics', 'CGC', '7.5'],
    ['MS66', 'comics', 'NGC', null],
  ] as const)('keeps explicit existing contract %j / %s / %s -> %j', (input, category, grader, expected) => {
    expect(normalizeSearchGrade(input, category, grader)).toBe(expected);
    expect(baselineNormalizeSearchGrade(input, category, grader)).toBe(expected);
  });

  it('does not use the shared parser title channel to admit grader-prefixed or full-title input', () => {
    for (const input of ['NGC MS66', 'Morgan NGC MS66']) {
      // Demonstrate that an unanchored parse-only implementation would be too broad.
      expect(parseComparableGrade(input, COMPARABLE_OPTIONS)).not.toBeNull();
      expect(normalizeSearchGrade(input, 'coins', 'NGC')).toBeNull();
    }
  });
});
