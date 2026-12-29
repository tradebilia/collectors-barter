import { meaningfulMetadataText } from '../shared/testAiMetadataValues';
import { itemDescriptionForParsing } from '../shared/testAiItemDescription';

type MetadataSource = Record<string, unknown>;

export type DescriptionMetadataOptions = {
  title: string;
  description: string;
  provider?: MetadataSource | null;
  allowedFields?: readonly string[];
  existing?: Record<string, string>;
};

export type DescriptionMetadataResult = {
  metadata: Record<string, string>;
  descriptionMetadataFields: string[];
};

const DEFAULT_FIELDS = [
  'brand', 'manufacturer', 'year', 'packagingType', 'complete',
  'accessoriesIncluded', 'workingFeatures', 'condition', 'publisher',
  'issueNumber', 'modelNumber', 'line', 'franchise', 'rookieCard',
] as const;

function clean(value: unknown): string {
  return meaningfulMetadataText(value);
}

function firstMeaningful(provider: MetadataSource | null | undefined, keys: readonly string[]): string {
  if (!provider) return '';
  for (const key of keys) {
    const value = clean(provider[key]);
    if (value) return value;
  }
  return '';
}

/**
 * Extract only explicit, named facts from a public lot title/description.
 * Provider values are first; title evidence is second; prose is fallback-only.
 * This is deliberately not a general NLP or inference engine.
 */
export function extractDescriptionMetadata(options: DescriptionMetadataOptions): Record<string, string> {
  return extractDescriptionMetadataWithSources(options).metadata;
}

/**
 * Extract metadata and retain which fields were found in the free-form lot
 * description. Provider fields remain structured evidence and title matches
 * remain title evidence; this marker is presentation provenance only.
 */
export function extractDescriptionMetadataWithSources(options: DescriptionMetadataOptions): DescriptionMetadataResult {
  const allowed = new Set(options.allowedFields ?? DEFAULT_FIELDS);
  const result: Record<string, string> = {};
  const descriptionMetadataFields = new Set<string>();
  const title = options.title.replace(/\s+/g, ' ').trim();
  const description = itemDescriptionForParsing(options.description).replace(/\s+/g, ' ').trim();
  const body = `${title} ${description}`.trim();
  const put = (field: string, value: unknown, source: 'provider' | 'title' | 'description' = 'description') => {
    if (!allowed.has(field)) return;
    const candidate = clean(value);
    if (candidate && !clean(result[field])) {
      result[field] = candidate;
      if (source === 'description') descriptionMetadataFields.add(field);
    }
  };

  const structured = options.provider;
  put('brand', firstMeaningful(structured, ['brand', 'brand_name', 'manufacturer', 'maker']), 'provider');
  put('manufacturer', firstMeaningful(structured, ['manufacturer', 'brand', 'brand_name', 'maker']), 'provider');
  put('year', firstMeaningful(structured, ['year', 'manufacture_year', 'release_year', 'issue_year']), 'provider');
  put('packagingType', firstMeaningful(structured, ['packagingType', 'packaging_type', 'package_type', 'packageStatus', 'packaging']), 'provider');
  put('complete', firstMeaningful(structured, ['complete', 'is_complete', 'completeness', 'completeInBox', 'cib']), 'provider');
  put('accessoriesIncluded', firstMeaningful(structured, ['accessoriesIncluded', 'accessories_included', 'accessories']), 'provider');
  put('workingFeatures', firstMeaningful(structured, ['workingFeatures', 'working_features', 'functional_condition', 'working']), 'provider');
  put('condition', firstMeaningful(structured, ['condition', 'condition_description']), 'provider');
  put('publisher', firstMeaningful(structured, ['publisher', 'publisher_name']), 'provider');
  put('issueNumber', firstMeaningful(structured, ['issueNumber', 'issue_number', 'issueNo', 'number']), 'provider');
  put('modelNumber', firstMeaningful(structured, ['modelNumber', 'model_number', 'model', 'itemNumber', 'item_number']), 'provider');
  put('line', firstMeaningful(structured, ['line', 'toyLine', 'series']), 'provider');
  put('franchise', firstMeaningful(structured, ['franchise', 'theme']), 'provider');
  put('rookieCard', firstMeaningful(structured, ['rookieCard', 'rookieStatus', 'rookie_card', 'rookie_status']), 'provider');

  const titleYear = title.match(/\b((?:17|18|19|20)\d{2})\b/)?.[1];
  put('year', titleYear, 'title');
  if (/\b(?:moc|mint\s+on\s+card|carded|on\s+card)\b/i.test(title)) put('packagingType', 'carded', 'title');
  else if (/\b(?:nib|nfrb|nrfb|new\s+in\s+box|with\s+(?:the\s+)?original\s+box|boxed|in\s+box)\b/i.test(title)) put('packagingType', 'boxed', 'title');
  else if (/\b(?:loose|unboxed|without\s+(?:the\s+)?box)\b/i.test(title)) put('packagingType', 'loose', 'title');
  if (/\b(?:complete|complete\s+with\s+all\s+parts)\b/i.test(title)) put('complete', 'yes', 'title');
  else if (/\b(?:incomplete|missing\s+parts|parts\s+missing)\b/i.test(title)) put('complete', 'no', 'title');

  const maker = body.match(/\b(?:manufactured|made|produced)\s+by\s+([A-Za-z][A-Za-z0-9&'-]*(?:\s+[A-Za-z][A-Za-z0-9&'-]*){0,3})/i)?.[1]
    ?? body.match(/\b(?:manufacturer|maker|brand)\s*[:\-]\s*([A-Za-z0-9&'-]+(?:\s+[A-Za-z0-9&'-]+){0,3})/i)?.[1];
  const normalizedMaker = maker?.replace(/\s+(?:in|from|on|with|and)\b[\s\S]*$/i, '').trim();
  put('brand', normalizedMaker, 'description');
  put('manufacturer', normalizedMaker, 'description');
  const catalogMakerYear = description.match(/(?:^|[.;]\s*)([A-Z][A-Za-z0-9&'-]*(?:\s+[A-Z][A-Za-z0-9&'-]*){0,2})\s*,\s*((?:17|18|19|20)\d{2})\b/);
  put('brand', catalogMakerYear?.[1], 'description');
  put('manufacturer', catalogMakerYear?.[1], 'description');
  const descriptionYear = description.match(/\b(?:manufactured|made|produced)\s+(?:by\s+[A-Za-z][A-Za-z0-9&.'-]*(?:\s+[A-Za-z][A-Za-z0-9&.'-]*){0,2}\s+)?(?:in\s+)?((?:17|18|19|20)\d{2})\b/i)?.[1]
    ?? description.match(/\b(?:from|circa|c\.)\s*(?:in\s+)?((?:17|18|19|20)\d{2})\b/i)?.[1]
    ?? description.match(/\b(?:0?[1-9]|1[0-2])\s*\/\s*((?:17|18|19|20)\d{2})\b/)?.[1];
  put('year', descriptionYear, 'description');
  const publisher = description.match(/\bpublisher\s*[:\-]\s*([^.;]{2,80})/i)?.[1];
  const comicsPublisher = description.match(/(?:^|[.;]\s*)([A-Z][A-Za-z&.'-]*(?:\s+[A-Z][A-Za-z&.'-]*){0,3}\s+Comics(?:\s+Group)?)(?=[.;]|$)/)?.[1];
  put('publisher', publisher ?? comicsPublisher, 'description');
  if (/\b(?:non[-\s]?rookie|not\s+(?:a\s+)?rookie|no\s+rookie|non[-\s]?rc)\b/i.test(description)) put('rookieCard', 'no', 'description');
  else if (/\b(?:rookie(?:\s+card)?|RC)\b/i.test(description)) put('rookieCard', 'yes', 'description');
  if (/\b(?:original|in the original)\s+(?:box|packaging)\b/i.test(description)) put('packagingType', 'boxed', 'description');
  else if (/\b(?:loose|unboxed|without the box|no box)\b/i.test(description)) put('packagingType', 'loose', 'description');
  if (/\b(?:complete|complete with all parts)\b/i.test(description)) put('complete', 'yes', 'description');
  else if (/\b(?:incomplete|missing parts|parts missing)\b/i.test(description)) put('complete', 'no', 'description');
  const accessory = description.match(/\b(?:accessories|accessory|include(?:s|d)?)\s*(?:include(?:s|d)?|:)??\s*([^.;]{3,160})/i)?.[1]
    ?? description.match(/\bcomplete\s+with\s+([^.;]{3,160})/i)?.[1];
  if (accessory && /\b(?:accessor|clothing|stand|shoes?|hat|outfit|manual|box|parts?)\b/i.test(accessory)) put('accessoriesIncluded', accessory.trim(), 'description');
  if (/\b100\s*%\s*intact\b/i.test(description)) put('complete', 'yes', 'description');
  const working = description.match(/\b((?:wind[- ]?up|working|works|functional)[^.;]{0,100})/i)?.[1];
  if (working) put('workingFeatures', working.trim(), 'description');
  const condition = description.match(/\b(?:condition|grade condition)\s*[:\-]\s*([^.;]{3,160})/i)?.[1];
  if (condition) put('condition', condition.trim(), 'description');

  // Existing record values are never overwritten; this makes the helper safe
  // for adapters that already have provider/title metadata on the record.
  for (const [field, value] of Object.entries(options.existing ?? {})) {
    const current = clean(value);
    if (current) result[field] = current;
  }
  return { metadata: result, descriptionMetadataFields: [...descriptionMetadataFields] };
}

export function extractComicDescriptionMetadata(title: string, description: string, existing?: Record<string, string>): Record<string, string> {
  return extractDescriptionMetadata({
    title,
    description,
    existing,
    allowedFields: ['year', 'publisher', 'issueNumber', 'condition'],
  });
}
