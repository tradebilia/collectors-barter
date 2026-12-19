import { STRUCTURED_GRADE_ALIASES, type OriginalMetadataObservation } from './testAiMetadataValues';
import { comparePokemonCardNumbers, parsePokemonCardNumber, readPokemonCardNumbersFromTitle } from './testAiPokemonCardNumber';
import { compareComparableGrades, parseComparableGrade, readSourceGradeClaimsFromTitle } from './testAiGradeComparison';

type Field = 'cardNumber' | 'grade';
export type PokemonOriginalObservation = Pick<OriginalMetadataObservation, 'inputSide' | 'originalField' | 'rawScalar' | 'physicalPath'> & {
  field: Field;
  sourceChannel: 'structured' | 'title';
};
export type PokemonOriginalEvidence = {
  observations: PokemonOriginalObservation[];
  /** An incomplete read is unknown, never proof of absence or agreement. */
  truncated: boolean;
};
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const wrappers = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata',
  'fullitemdetails', 'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
const gradeLabels = new Set<string>(STRUCTURED_GRADE_ALIASES.map(normalized));
function fieldFor(label: string): Field | null {
  const key = normalized(label).replace(/^custom/, '');
  return ['cardnumber', 'cardno', 'number'].includes(key) ? 'cardNumber' : gradeLabels.has(key) ? 'grade' : null;
}

/** Narrow physical reader only; all parsing and equivalence remain parser-owned. */
export function collectPokemonOriginalEvidence(input: unknown, inputSide: 'target' | 'candidate' = 'candidate'): PokemonOriginalEvidence {
  const observations: PokemonOriginalObservation[] = [];
  const ancestors = new WeakSet<object>();
  let remaining = 2048;
  let truncated = false;
  const pathFor = (path: string, name: string) => path ? `${path}.${name}` : name;
  const spend = () => {
    if (remaining <= 0) { truncated = true; return false; }
    remaining--;
    return true;
  };
  function add(field: Field, label: string, value: unknown, path: string, depth: number): void {
    if (!spend()) return;
    if (depth > 6) { truncated = true; return; }
    if (Array.isArray(value)) {
      if (value.length > 256) truncated = true;
      value.slice(0, 256).forEach((child, index) => add(field, label, child, `${path}[${index}]`, depth + 1));
      return;
    }
    // Never String(array/object/boolean), join arrays, or salvage numeric tails.
    if (value === null || value === undefined || ['string', 'number', 'boolean'].includes(typeof value)) {
      observations.push({ field, inputSide, originalField: label,
        rawScalar: value as PokemonOriginalObservation['rawScalar'], physicalPath: path, sourceChannel: 'structured' });
    }
  }
  function visit(value: unknown, depth: number, path: string): void {
    if (!spend()) return;
    if (depth > 6) { truncated = true; return; }
    if (typeof value === 'string') {
      if (!/^\s*[\[{]/.test(value)) return;
      if (value.length > 200000) { truncated = true; return; }
      try { visit(JSON.parse(value), depth + 1, path); } catch { /* malformed wrapper stays unknown */ }
      return;
    }
    if (!value || typeof value !== 'object' || ancestors.has(value)) return;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 256) truncated = true;
        value.slice(0, 256).forEach((child, index) => visit(child, depth + 1, `${path}[${index}]`));
        return;
      }
      const allEntries = Object.entries(value);
      if (allEntries.length > 512) truncated = true;
      const entries = allEntries.slice(0, 512);
      const labels = entries.filter(([name, child]) => ['name', 'key', 'label', 'propertyname'].includes(normalized(name))
        && typeof child === 'string' && fieldFor(child));
      for (const [, label] of labels) {
        for (const [name, child] of entries) {
          if (['value', 'values', 'propertyvalue'].includes(normalized(name))) {
            add(fieldFor(label as string)!, label as string, child, pathFor(path, name), depth);
          }
        }
      }
      // Named carriers do not own unrelated direct fields or wrapper siblings.
      for (const [name, child] of entries) {
        const field = fieldFor(name);
        if (field) add(field, name, child, pathFor(path, name), depth);
        if (wrappers.has(normalized(name))) visit(child, depth + 1, pathFor(path, name));
      }
    } finally { ancestors.delete(value); }
  }
  visit(input, 0, '');
  return { observations, truncated };
}

function valid(observation: PokemonOriginalObservation): boolean {
  const raw = observation.rawScalar;
  if (typeof raw !== 'string' && typeof raw !== 'number') return false;
  return observation.field === 'cardNumber' ? Boolean(parsePokemonCardNumber(raw))
    : Boolean(parseComparableGrade(raw, { category: 'pokemon', allowBareNumeric: true }));
}
function differs(left: PokemonOriginalObservation, right: PokemonOriginalObservation): boolean {
  return left.field === 'cardNumber'
    ? comparePokemonCardNumbers(left.rawScalar, right.rawScalar) === 'different'
    : compareComparableGrades(left.rawScalar, right.rawScalar, { category: 'pokemon', allowBareNumeric: true }) === 'different';
}
function withTitle(evidence: PokemonOriginalEvidence, title: string, inputSide: 'target' | 'candidate'): PokemonOriginalObservation[] {
  return [...evidence.observations.filter(valid),
    ...readPokemonCardNumbersFromTitle(title).observations.map(observation => ({
      field: 'cardNumber' as const, inputSide, originalField: 'title', rawScalar: observation.raw,
      physicalPath: `title[${observation.index}]`, sourceChannel: 'title' as const,
    })),
    ...readSourceGradeClaimsFromTitle(title, { category: 'pokemon' }).map(observation => ({
      field: 'grade' as const, inputSide, originalField: 'title', rawScalar: observation.grade,
      physicalPath: 'title', sourceChannel: 'title' as const,
    })),
  ];
}

/** Restrictive known contradictions only; no inference from missing/partial values. */
export function pokemonOriginalNumberGradeConflicts(target: unknown, candidate: unknown, targetTitle: string, candidateTitle: string) {
  const targetEvidence = collectPokemonOriginalEvidence(target, 'target');
  const candidateEvidence = collectPokemonOriginalEvidence(candidate, 'candidate');
  const a = withTitle(targetEvidence, targetTitle, 'target');
  const b = withTitle(candidateEvidence, candidateTitle, 'candidate');
  const conflicts: Array<{ field: Field; targetValue: string; candidateValue: string; reason: string }> = [];
  const seen = new Set<string>();
  function compare(left: PokemonOriginalObservation, right: PokemonOriginalObservation): void {
    if (left.field !== right.field || !differs(left, right)) return;
    const identity = `${left.inputSide}:${left.physicalPath}=${left.rawScalar}|${right.inputSide}:${right.physicalPath}=${right.rawScalar}`;
    if (seen.has(identity)) return;
    seen.add(identity);
    conflicts.push({ field: left.field, targetValue: String(left.rawScalar), candidateValue: String(right.rawScalar),
      reason: `${left.field} differs in independent original Pokémon evidence (${left.inputSide}:${left.physicalPath}; ${right.inputSide}:${right.physicalPath})` });
  }
  a.forEach(left => b.forEach(right => compare(left, right)));
  for (const side of [a, b]) side.forEach((left, index) => side.slice(index + 1).forEach(right => compare(left, right)));
  return { conflicts, truncated: targetEvidence.truncated || candidateEvidence.truncated };
}
