import { collectOriginalMetadataObservations, meaningfulMetadataText } from './testAiMetadataValues';

export type SportsCardRookieState = 'yes' | 'no' | 'unknown' | 'conflicted';
export type SportsCardRookieWitness = {
  state: 'yes' | 'no' | null;
  raw: unknown;
  field: string;
  physicalPath: string;
  source: 'title' | 'structured';
};
export type SportsCardRookieAssessment = {
  state: SportsCardRookieState;
  observations: SportsCardRookieWitness[];
  witness?: SportsCardRookieWitness;
  truncated: boolean;
};

function rookieState(value: unknown): 'yes' | 'no' | null {
  const text = meaningfulMetadataText(value).toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (/^(?:yes|true|1|rookie(?: card)?|rc|present|included)$/.test(text)) return 'yes';
  if (/^(?:no|false|0|none|non ?rookie|not (?:a )?rookie|non ?rc|not (?:a )?rc)$/.test(text)) return 'no';
  return null;
}

/** A title token is evidence of rookie status, never a new provider field. */
export function assessSportsCardRookieFromTitle(value: string): SportsCardRookieAssessment {
  const truncated = value.length > 20000;
  const title = truncated ? '' : value;
  const observations: SportsCardRookieWitness[] = [];
  for (const match of title.matchAll(/\b(?:non[-\s]?(?:rookie(?:\s+card)?|rc)|rookie(?:\s+card)?|rc)\b/gi)) {
    const start = match.index!, end = start + match[0].length;
    const before = title.slice(Math.max(0, start - 80), start).split(/[.;!?]/).at(-1) ?? '';
    const after = title.slice(end, end + 40);
    const negativePrefix = before.match(/\b(?:not|no|without)\s+(?:(?:a|an|the|true|actual|yet|longer)\s+){0,4}$/i)?.[0];
    const negative = /^non/i.test(match[0]) || Boolean(negativePrefix);
    const uncertain = /\b(?:possibly|possible|maybe|uncertain|unconfirmed|if|whether|style|like|not\s+sure|(?:could|might|may)\s+be)\b[^.!?;]{0,55}$/i.test(before)
      || /^[\s(\-–—:]*(?:\?|(?:style|like|maybe|possibly|possible|unknown|uncertain|unconfirmed)\b)/i.test(after)
      || /^rc$/i.test(match[0]) && /^[-/]\d/.test(after);
    observations.push({ state: uncertain ? null : negative ? 'no' : 'yes', raw: `${negativePrefix ?? ''}${match[0]}`,
      field: 'rookieCard', physicalPath: 'title', source: 'title' });
  }
  return resolve(observations, truncated);
}

function resolve(observations: SportsCardRookieWitness[], truncated: boolean): SportsCardRookieAssessment {
  const states = new Set(observations.map(observation => observation.state).filter(Boolean));
  const state: SportsCardRookieState = states.size > 1 ? 'conflicted'
    : truncated || observations.some(observation => observation.state === null) ? 'unknown'
    : observations[0]?.state ?? 'unknown';
  const witness = state === 'yes' || state === 'no' ? observations.find(observation => observation.state === state) : undefined;
  return { state, observations, ...(witness ? { witness } : {}), truncated };
}

/** Resolve every original alias before allowing title fallback; never enrich or mutate inputs. */
export function assessSportsCardRookie(input: unknown): SportsCardRookieAssessment {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const observations: SportsCardRookieWitness[] = [];
  let truncated = false;
  for (const channel of [{ value: record, prefix: '' }, { value: record.raw, prefix: 'raw.' }]) {
    const ledger = collectOriginalMetadataObservations(channel.value);
    truncated ||= ledger.truncated;
    for (const original of ledger.observations) {
      if (!['rookiecard', 'rookiestatus'].includes(original.normalizedLookupLabel)) continue;
      if (!meaningfulMetadataText(original.rawScalar)) continue;
      observations.push({ state: rookieState(original.rawScalar), raw: original.rawScalar, field: original.originalField,
        physicalPath: channel.prefix + original.physicalPath, source: 'structured' });
    }
  }
  const title = assessSportsCardRookieFromTitle(typeof record.title === 'string' ? record.title : '');
  truncated ||= title.truncated;
  observations.push(...title.observations);
  return resolve(observations, truncated);
}
