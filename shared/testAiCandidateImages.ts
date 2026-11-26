import type { CandidateDisplayRow } from './testAiCandidateLedger';

function imageValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(imageValues);
  if (!value || typeof value !== 'object') return [];
  const image = value as Record<string, unknown>;
  return [image.imageUrl, image.thumbnailUrl, image.url, image.src].flatMap(imageValues);
}

function imageDetails(row: CandidateDisplayRow): Record<string, unknown>[] {
  return [row.normalizedStructuredMetadata, row.fullItemDetails, row.itemDetails, row.details].flatMap(value => {
    let details = value;
    if (typeof details === 'string') {
      try { details = JSON.parse(details); } catch { return []; }
    }
    return details && typeof details === 'object' && !Array.isArray(details) ? [details] : [];
  });
}

function presentationImages(row: CandidateDisplayRow): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const details of imageDetails(row)) {
    for (const key of ['imageUrls', 'imageUrl', 'thumbnailUrl', 'images']) {
      if (result[key] === undefined && details[key] !== undefined) result[key] = details[key];
    }
  }
  return result;
}

/** Same aliases used by visual preparation. Raw references are not proof that a
 * URL can be fetched: a broken or rejected URL must not become a no-image bypass.
 * The server keeps its existing URL promotion/validation after this collection.
 */
export function candidateImageReferences(row: CandidateDisplayRow, presentation = presentationImages(row)): string[] {
  return [row.imageUrls, row.imageUrl, row.thumbnailUrl, row.image, row.images,
    row.galleryImages, row.image_url, presentation.imageUrls, presentation.imageUrl,
    presentation.thumbnailUrl, presentation.images].flatMap(imageValues);
}

export function hasCandidateImageReference(row: CandidateDisplayRow): boolean {
  // Availability is deliberately stricter than presentation precedence. A null
  // primary field cannot turn a recorded secondary photo into a missing image.
  return [candidateImageReferences(row), ...imageDetails(row).map(details =>
    candidateImageReferences({}, details))].flat().some(value => Boolean(value.trim()));
}
