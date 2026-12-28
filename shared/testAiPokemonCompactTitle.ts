import { POKEMON_TITLE_RELEASE_NAMES } from './testAiPokemonReleaseNames';

export type PokemonCompactTitleEvidence = Readonly<{
  field: 'cardName' | 'gender' | 'edition' | 'finish' | 'rarity' | 'setName' | 'cardNumber' | 'condition';
  source: 'title';
  value: string;
  raw: string;
  start: number;
  end: number;
}>;
export type PokemonCompactTitle = Readonly<{
  title: string;
  subject: PokemonCompactTitleEvidence;
  gender: PokemonCompactTitleEvidence | null;
  edition: PokemonCompactTitleEvidence;
  finish: PokemonCompactTitleEvidence;
  rarity: PokemonCompactTitleEvidence;
  release: PokemonCompactTitleEvidence;
  cardNumber: PokemonCompactTitleEvidence;
  condition: PokemonCompactTitleEvidence;
  evidence: readonly PokemonCompactTitleEvidence[];
}>;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const releases = [...new Set([...POKEMON_TITLE_RELEASE_NAMES, 'Base Set'])]
  .sort((a, b) => b.length - a.length);
const releasePattern = releases.map(label => escape(label).replace(/\s+/g, '[ \\t]+').replace(/&/g, '(?:&|and)')).join('|');
// Every slot is mandatory. The bare collector is owned ONLY by this complete
// format. No prices, years, grading, language, IDs or target values are inputs.
const grammar = new RegExp(`^[ \\t]*(?<subject>.+?)[ \\t]+(?<edition>1st[ \\t]+Edition|First[ \\t]+Edition|Unlimited)[ \\t]+(?<finish>Normal|Regular)[ \\t]+(?<rarity>C|Common)[ \\t]+(?<release>${releasePattern})[ \\t]+(?<number>#?[0-9]{1,3}(?:[ \\t]*/[ \\t]*[0-9]{1,3})?)[ \\t]+(?<condition>LP|MP|HP|NM|Mint|Near[ \\t]+Mint|Lightly[ \\t]+Played|Moderately[ \\t]+Played|Heavily[ \\t]+Played)[ \\t]*$`, 'id');
const unsafeSubject = /\b(?:not|no|without|maybe|possibly|perhaps|probably|unknown|uncertain|unsure|style|inspired|reference|proxy|replica|reproduction|fake|lot|bundle|collection|choose|pick|select|selection|mystery|random|assorted|either|or|versus|vs|similar|wanted|looking|poster|sleeves?|packs?|boxes?|cards?|copies|items?|price|usd|eur|gbp|quantity|qty|serial|numbered|cert|certificate|certification|grade|graded|psa|bgs|cgc|sgc|tag|date|year|edition|finish|normal|regular|holo|foil|common|uncommon|rare|shipping|deal|bargain|discount|offer|sale|selling|buy|including|with|the|this|and)\b/iu;
const word = "[\\p{L}][\\p{L}\\p{M}\\p{N}]*(?:['’.-][\\p{L}\\p{M}\\p{N}]+)*\\.?";
const namePart = new RegExp(`^${word}(?:[ \\t]+${word}){0,3}$`, 'u');
const genderSuffix = /(?<![\p{L}\p{N}])(?:Male|Female)$|[♂♀]$/iu;

function completeSubject(subject: string): boolean {
  const normalized = subject.normalize('NFKC');
  // Explicit gender is a suffix on the named subject, not a discarded token.
  const name = normalized.replace(genderSuffix, '').trim()
    .replace(/(?:[ \t]+|-)(?:GX|EX|V|VMAX|VSTAR)$/iu, '').trim();
  if (!name || /\b(?:male|female)\b|[♂♀]/iu.test(name)) return false;
  // Type: Null is a name-shaped colon, never an arbitrary field/value clause.
  const colonSafe = name.replace(/^(\p{L}+):[ \t]+(\p{L}+)$/u, '$1 $2');
  const pair = colonSafe.split(/[ \t]*&[ \t]*|[ \t]+and[ \t]+/iu);
  // Two joined names require an explicit paired mechanic to avoid offer prose.
  if (pair.length > 2 || pair.length === 2 && !/(?:[ \t]+|-)(?:GX|EX)$/iu.test(normalized)) return false;
  return pair.every(part => !unsafeSubject.test(part) && namePart.test(part));
}

/** Complete candidate-owned grammar only; null means no compact inference.
 * Low-level release vocabulary is the sole import, avoiding initialization cycles.
 * Condition is an observation, never a replacement for provider marketplace state.
 */
export function readPokemonCompactTitle(title: unknown): PokemonCompactTitle | null {
  if (typeof title !== 'string' || title.length > 4096
    || /[\r\n\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u.test(title.replace(/\t/g, ''))) return null;
  const match = grammar.exec(title);
  if (!match?.groups || !match.indices?.groups || !completeSubject(match.groups.subject)) return null;
  // Base Set 2 LP cannot choose between release Base Set 2 with a missing
  // collector and Base Set collector2. A labeled #2 remains unambiguous.
  const releaseAndNumber = `${match.groups.release} ${match.groups.number}`.toLowerCase().replace(/[ \t]+/g, ' ');
  if (releases.some(release => release.toLowerCase() === releaseAndNumber)) return null;
  const bareFraction = /^(\d+)\s*\/\s*(\d+)$/u.exec(match.groups.number);
  if (bareFraction && Number(bareFraction[1]) >= 1 && Number(bareFraction[1]) <= 12
    && Number(bareFraction[2]) >= 1 && Number(bareFraction[2]) <= 31) return null;
  const witness = (slot: string, field: PokemonCompactTitleEvidence['field'], value: string): PokemonCompactTitleEvidence => {
    const [start, end] = match.indices!.groups![slot];
    return { field, source: 'title', value, raw: title.slice(start, end), start, end };
  };
  const subject = witness('subject', 'cardName', match.groups.subject);
  const genderMatch = genderSuffix.exec(subject.raw);
  const gender: PokemonCompactTitleEvidence | null = genderMatch ? {
    field: 'gender', source: 'title', value: /^(?:male|♂)$/iu.test(genderMatch[0]) ? 'male' : 'female',
    raw: genderMatch[0], start: subject.start + genderMatch.index, end: subject.end,
  } : null;
  const edition = witness('edition', 'edition', /^unlimited$/i.test(match.groups.edition) ? 'Unlimited' : '1st Edition');
  const finish = witness('finish', 'finish', /^normal$/i.test(match.groups.finish) ? 'Normal' : 'Regular');
  const rarity = witness('rarity', 'rarity', 'Common');
  const release = witness('release', 'setName', match.groups.release);
  const cardNumber = witness('number', 'cardNumber', match.groups.number);
  const conditionValues: Record<string, string> = { lp: 'Lightly Played', mp: 'Moderately Played', hp: 'Heavily Played', nm: 'Near Mint', mint: 'Mint' };
  const conditionText = match.groups.condition.toLowerCase().replace(/[ \t]+/g, ' ');
  const condition = witness('condition', 'condition', conditionValues[conditionText] ?? match.groups.condition);
  const evidence = [subject, ...(gender ? [gender] : []), edition, finish, rarity, release, cardNumber, condition];
  return { title, subject, gender, edition, finish, rarity, release, cardNumber, condition, evidence };
}
