import { resolveTestAiDetailValue } from '../shared/testAiCriteria';

export type PokemonSoldCompsIdentityQueryInput = {
  category: string;
  itemType?: string;
  details: Record<string, unknown>;
  certificationCompany?: string;
  grade?: string;
};

const usableScalar = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  const text = String(value).trim().replace(/\s+/g, ' ');
  return !text || /^(?:unknown|other|n\/?a|none|null|undefined|nan|[-+]?infinity|raw|ungraded|unspecified|not specified|-)$/i.test(text)
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ? '' : text;
};

/** Source-local discovery only; it never changes original matching or sale authority. */
export function buildPokemonSoldCompsIdentityQuery(input: PokemonSoldCompsIdentityQueryInput): string | null {
  const itemType = typeof input.itemType === 'string'
    ? input.itemType.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  if (input.category !== 'pokemon' || !['single_card', 'individual_card'].includes(itemType)
    || !input.details || typeof input.details !== 'object' || Array.isArray(input.details)) return null;

  const value = (...keys: string[]): string => {
    for (const key of keys) {
      const original = input.details[key];
      if (typeof original === 'number' && !Number.isFinite(original)) continue;
      const text = usableScalar(resolveTestAiDetailValue(input.details, key));
      if (text) return text;
    }
    return '';
  };
  const cardName = value('cardName', 'pokemonName', 'name');
  const cardNumber = value('cardNumber', 'cardNo', 'number');
  if (!cardName || !cardNumber) return null;
  const setName = value('setName', 'set', 'cardSet');
  const grade = usableScalar(input.grade);
  const company = usableScalar(input.certificationCompany);
  // Match the existing search-context owner: a company without a known grade
  // is not added. Unknown/raw context never becomes a keyword or target fact.
  const gradingContext = grade ? [company, grade].filter(Boolean) : [];
  const query = [cardName, cardNumber, setName, ...gradingContext].filter(Boolean).join(' ');
  // Do not truncate identities into different cards. Oversized discovery stays
  // unavailable and the adapter keeps its existing bounded query behavior.
  return query.length <= 240 ? query : null;
}
