import { describe, expect, it } from 'vitest';
import { assessCardsightPokemonCatalogSiblings, assessCardsightPokemonDetail,
  assessCardsightPokemonIdentity, selectCardsightPokemonPartition } from './cardsightPokemonIdentity';

// Synthetic provider-owned facts only: no specimen photos, certificates or live requests.
// Exact independent public evidence: pokemon.com/.../series/sv4pt5/232/ and
// tcgplayer.com/product/534919/pokemon-sv-paldean-fates-mew-ex-232-091 (Holofoil).
const details = { cardName: 'Mew', cardType: 'ex', cardNumber: '232/091', year: '2024',
  setName: 'Paldean Fates', series: 'Scarlet & Violet', language: 'English', finish: 'Holo', editionEra: 'Other' };
const target = { title: '2024 Mew ex 232/091', category: 'pokemon', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify(details) };
const card = { id: 'synthetic-mew-232', name: 'Mew ex', number: '232', releaseName: 'Paldean Fates',
  releaseYear: '2024', attributes: ['pokemon-ex', 'pokemon-illustration-rare'], fields: [
    { key: 'SERIES', value: 'Scarlet & Violet' }, { key: 'LANGUAGE', value: 'en' },
    { key: 'ARTIST', value: 'USGMEN' }, { key: 'RELEASE_CODE', value: 'PAF' },
    { key: 'PRINTED_TOTAL', value: '91' }, { key: 'RARITY', value: 'Special Illustration Rare' },
  ], parallels: [{ id: 'synthetic-reverse-holo', name: 'Reverse Holo' }], url: 'https://example.test/mew-232' };
const base = { id: null, name: null, status: 'base' };
const held = { id: null, name: null, status: 'review_required' };
const input = (patch: Record<string, unknown> = {}) => ({ ...target, itemDetails: JSON.stringify({ ...details, ...patch }) });
const field = (key: string, value?: unknown) => ({ ...card,
  fields: [...card.fields.filter(f => f.key !== key), ...(value === undefined ? [] : [{ key, value }])] });
const extra = (key: string, value: unknown) => ({ ...card, fields: [...card.fields, { key, value }] });

describe('Cardsight exact Mew ex independent Holofoil fallback', () => {
  it('retains catalog/detail identity and resolves the exact base, never the Reverse Holo submarket', () => {
    const original = JSON.stringify({ target, card });
    expect(assessCardsightPokemonIdentity(target, card).exactIdentity).toBe(true);
    expect(assessCardsightPokemonDetail(target, card, card)).toEqual([]);
    expect(selectCardsightPokemonPartition(card, target)).toEqual(base);
    expect(JSON.stringify({ target, card })).toBe(original);
  });
  it.each(['Holo', 'Holofoil', 'HOLOFOIL'])('accepts only the independently verified %s foil', finish => {
    expect(selectCardsightPokemonPartition(card, input({ finish }))).toEqual(base);
  });
  it.each(['232', '232/091', '232/91'])('uses complete provider number/printed-total evidence for %s', number => {
    expect(selectCardsightPokemonPartition({ ...card, number }, target)).toEqual(base);
  });
  it('does not bind the independent evidence to any provider UUID or copy a target finish', () => {
    const candidate = { ...card, id: 'another-synthetic-mew', parallels: [], attributes: ['pokemon-ex'] };
    expect(selectCardsightPokemonPartition(candidate, target)).toEqual(base);
    expect(selectCardsightPokemonPartition(candidate, input({ finish: 'Other' }))).toEqual(base);
    expect(candidate).not.toHaveProperty('finish');
    expect(candidate).not.toHaveProperty('artwork');
  });
  it.each(['Special Illustration Rare', 'Common', 'Unknown', 'Rare Ultra'])('does not use %s rarity as foil evidence', rarity => {
    expect(selectCardsightPokemonPartition(field('RARITY', rarity), target)).toEqual(base);
    expect(selectCardsightPokemonPartition({ ...field('RARITY', rarity), name: 'Mewtwo ex' }, target)).toEqual(held);
  });
  it('accepts coherent repeated and direct independent language/artist/mechanic claims', () => {
    const candidate = { ...extra('LANGUAGE', 'English'), language: 'English', artist: 'USGMEN', mechanic: 'ex',
      cardType: 'ex', releaseYear: 2024 };
    expect(selectCardsightPokemonPartition(candidate, target)).toEqual(base);
  });
  it.each(['SERIES', 'LANGUAGE', 'ARTIST', 'RELEASE_CODE', 'PRINTED_TOTAL'])(
    'requires independent provider %s even when the target supplies that fact', key => {
      expect(selectCardsightPokemonPartition(field(key), input({ artist: 'USGMEN' }))).toEqual(held);
    });
  it.each([
    ['name', { name: undefined }], ['mechanic', { name: 'Mew', attributes: ['pokemon-illustration-rare'] }],
    ['number', { number: undefined }], ['release', { releaseName: undefined }], ['year', { releaseYear: undefined }],
  ])('requires independent provider %s', (_label, patch) => {
    expect(selectCardsightPokemonPartition({ ...card, ...patch }, target)).toEqual(held);
  });
  it.each([
    ['subject', { name: 'Mewtwo ex' }], ['mechanic', { name: 'Mew V' }], ['opposing mechanic', { mechanic: 'GX' }],
    ['release', { releaseName: 'Scarlet & Violet' }], ['year', { releaseYear: '2023' }],
    ['number', { number: '233/091' }], ['namespace', { number: 'SV232/091' }], ['suffix', { number: '232a/091' }],
    ['total', { number: '232/092' }], ['malformed number', { number: '232/091/091' }],
    ['negative year', { releaseYear: '-2024' }], ['punctuated year', { releaseYear: '2024-' }],
    ['decimal year', { releaseYear: '2024.0' }], ['language', { language: 'Japanese' }], ['artist', { artist: 'Other Artist' }],
    ['malformed name', { name: ['Mew ex'] }], ['malformed year', { releaseYear: ['2024'] }],
    ['direct series', { series: 'Sword & Shield' }], ['malformed direct series', { series: ['Scarlet & Violet'] }],
    ['opposing attribute mechanic', { attributes: [...card.attributes, 'pokemon-v'] }],
    ['malformed attributes', { attributes: { value: 'pokemon-ex' } }],
    ['bounded-out attributes', { attributes: [...Array.from({ length: 256 }, () => 'pokemon-ex'), 'pokemon-v'] }],
  ])('fails closed on provider %s rather than borrowing target identity', (_label, patch) => {
    expect(selectCardsightPokemonPartition({ ...card, ...patch }, target)).toEqual(held);
  });
  it.each([
    ['SERIES', 'Sword & Shield'], ['SERIES', 'Scarlet & Violet Paldean Fates'], ['SERIES', { value: 'Scarlet & Violet' }],
    ['LANGUAGE', 'ja'], ['LANGUAGE', ['en']], ['ARTIST', 'Other Artist'], ['ARTIST', { value: 'USGMEN' }],
    ['RELEASE_CODE', 'SVI'], ['RELEASE_CODE', ['PAF']], ['PRINTED_TOTAL', '92'], ['PRINTED_TOTAL', '-91'],
    ['PRINTED_TOTAL', '91.0'], ['PRINTED_TOTAL', ['91']],
  ])('fails closed on opposing/malformed provider field %s=%j', (key, value) => {
    expect(selectCardsightPokemonPartition(field(key, value), target)).toEqual(held);
  });
  it.each([
    ['SERIES', 'Sword & Shield'], ['LANGUAGE', 'ja'], ['ARTIST', 'Other Artist'], ['RELEASE_CODE', 'SVI'],
    ['PRINTED_TOTAL', '92'], ['PRINTED_TOTAL', { value: '91' }],
  ])('checks every original provider %s claim, not merely the first', (key, value) => {
    expect(selectCardsightPokemonPartition(extra(key, value), target)).toEqual(held);
  });
  it('requires PRINTED_TOTAL even when the provider number already contains a denominator', () => {
    expect(selectCardsightPokemonPartition({ ...field('PRINTED_TOTAL'), number: '232/091' }, target)).toEqual(held);
  });
  it.each([
    { cardName: 'Mewtwo' }, { cardType: 'V' }, { cardNumber: '233/091' }, { cardNumber: 'SV232/091' },
    { cardNumber: '232/092' }, { language: 'Japanese' }, { year: '2023' }, { year: '-2024' },
    { series: 'Sword & Shield' }, { setName: 'Obsidian Flames' }, { artist: 'Other Artist' },
  ])('never clears an independently opposing target identity: %j', patch => {
    expect(selectCardsightPokemonPartition(card, input(patch))).toEqual(held);
  });
});

describe('Cardsight exact Mew printing and parallel restrictions', () => {
  it.each(['Reverse Holo', 'Non-Holo', 'Rainbow', '1st Edition'])(
    'does not substitute the target %s even if an exact named submarket exists', finish => {
      const candidate = { ...card, parallels: [{ id: 'synthetic-opposed-parallel', name: finish }] };
      expect(selectCardsightPokemonPartition(candidate, input({ finish }))).toEqual(held);
    });
  it.each([
    { finishVariant: 'Reverse Holo' }, { holoType: 'Non Holo' }, { edition: '1st Edition' }, { finish: 'Holo Reverse Holo' },
    { finish: { value: 'Holo' } }, { finishVariant: ['ex', 'Reverse Holo'] },
    { rawMetadata: { finish: 'Non Holo' } }, { itemSpecifics: [{ name: 'Finish', value: 'Holo', values: 'Reverse Holo' }] },
  ])('retains opposing, mixed and malformed target original aliases: %j', patch => {
    expect(selectCardsightPokemonPartition(card, input(patch))).toEqual(held);
  });
  it.each([
    { finish: 'Reverse Holo' }, { finishVariant: 'Non Holo' }, { foil: 'Reverse Holo' }, { foilType: 'Non-Holo' },
    { holoType: 'Reverse Holo' }, { printing: 'Rainbow' }, { edition: '1st Edition' },
    { finish: 'Holo Reverse Holo' }, { printing: ['Holo'] }, { foil: { value: 'Holo' } },
    { finishVariant: 'V' }, { printing: 'GX' },
    { artwork: 'Rainbow' }, { artwork: { value: 'Holo' } },
  ])('never overrides a direct opposing or malformed provider claim: %j', patch => {
    expect(selectCardsightPokemonPartition({ ...card, ...patch }, target)).toEqual(held);
  });
  it.each([
    ['FINISH', 'Reverse Holo'], ['FINISH_VARIANT', 'Non Holo'], ['FOIL', 'Reverse Holo'], ['HOLO_TYPE', 'Non Holo'],
    ['PRINTING', 'Rainbow'], ['EDITION', '1st Edition'], ['ARTWORK', 'Rainbow'],
    ['FOIL', ['Holo']], ['PRINTING', { value: 'Holo' }], ['ARTWORK', { value: 'Holo' }],
  ])('retains original provider %s=%j beside exact independent identity', (key, value) => {
    expect(selectCardsightPokemonPartition(field(key, value), target)).toEqual(held);
  });
  it('does not conceal opposed or mixed provider claims behind a unique explicit Holo parallel', () => {
    const exact = { ...card, parallels: [{ id: 'synthetic-holo', name: 'Holo' }] };
    expect(selectCardsightPokemonPartition({ ...exact, finish: 'Reverse Holo' }, target)).toEqual(held);
    expect(selectCardsightPokemonPartition({ ...exact, artwork: ['Holo', 'Rainbow'] }, target)).toEqual(held);
  });
  it.each(['Holo', 'Holofoil'])('preserves unique exact %s parallel priority over the verified base', name => {
    const candidate = { ...card, parallels: [...card.parallels, { id: 'synthetic-exact-holo', name }] };
    expect(selectCardsightPokemonPartition(candidate, target)).toEqual({ id: 'synthetic-exact-holo', name, status: 'exact' });
  });
  it.each([
    { parallels: [{ id: 'synthetic-a', name: 'Holo' }, { id: 'synthetic-b', name: 'Holofoil' }] },
    { parallels: [{ name: 'Holo' }] }, { parallels: [{ id: { value: 'synthetic-a' }, name: 'Holo' }] },
  ])('holds ambiguous or malformed matching parallel claims: %j', ({ parallels }) => {
    expect(selectCardsightPokemonPartition({ ...card, parallels }, target)).toEqual(held);
  });
  it.each([{ parallels: {} }, { parallels: 'Holo' },
    { parallels: Array.from({ length: 257 }, () => ({ id: 'synthetic-a', name: 'Holo' })) }])(
    'holds a malformed or bounded-out parallel population', ({ parallels }) => {
      expect(selectCardsightPokemonPartition({ ...card, parallels }, target)).toEqual(held);
    });
  it('does not treat a partial Reverse Holo submarket as base foil evidence', () => {
    expect(selectCardsightPokemonPartition({ ...card, parallels: [{ name: 'Reverse Holo' }] }, target)).toEqual(base);
    expect(selectCardsightPokemonPartition({ ...field('ARTIST'), parallels: [{ name: 'Reverse Holo' }] }, target)).toEqual(held);
  });
  it.each([{ finish: 'Holofoil' }, { holoType: 'Holo' }, { foil: 'Holofoil' }])(
    'preserves agreeing provider foil claims without mutating them: %j', patch => {
      const candidate = { ...card, ...patch }; const original = JSON.stringify(candidate);
      expect(selectCardsightPokemonPartition(candidate, target)).toEqual(base);
      expect(JSON.stringify(candidate)).toBe(original);
    });
  it('keeps an independently equal whole ex mechanic misfiled under finish distinct from foil', () => {
    expect(selectCardsightPokemonPartition({ ...card, finishVariant: 'ex' }, target)).toEqual(base);
  });
});

describe('Cardsight exact Mew original claims survive same-ID and detail gates', () => {
  it.each([
    { finish: 'Reverse Holo' }, { foil: 'Non Holo' }, { printing: 'Rainbow' }, { edition: '1st Edition' },
    { finish: ['Holo'] }, { artwork: 'Rainbow' }, { artwork: { value: 'Holo' } },
    { fields: [...card.fields, { key: 'HOLO_TYPE', value: 'Reverse Holo' }] },
    { fields: [...card.fields, { key: 'PRINTING', value: { value: 'Holo' } }] },
  ])('retains catalog-only/sibling-only original printing claims omitted by detail: %j', patch => {
    const selected = { ...card, ...patch }; const original = JSON.stringify({ selected, card });
    expect(assessCardsightPokemonDetail(target, selected, card)).toContain('printing/finish');
    expect(assessCardsightPokemonDetail(target, card, card, [card, selected])).toContain('printing/finish');
    expect(JSON.stringify({ selected, card })).toBe(original);
  });
  it.each([
    { finish: 'Reverse Holo' }, { foil: 'Non Holo' }, { printing: 'Rainbow' }, { edition: '1st Edition' },
    { finish: ['Holo'] }, { fields: [...card.fields, { key: 'FOIL', value: 'Reverse Holo' }] },
  ])('retains opposed/malformed same-ID provider foil in either order: %j', patch => {
    const affirmative = { ...card, foil: 'Holofoil' }, opposing = { ...card, ...patch };
    expect(assessCardsightPokemonCatalogSiblings([affirmative, opposing])).toContain('printing/finish');
    expect(assessCardsightPokemonCatalogSiblings([opposing, affirmative])).toContain('printing/finish');
  });
  it('keeps coherent Holo/Holofoil original aliases and absent optional claims compatible', () => {
    const selected = { ...card, foil: 'Holofoil' }, detail = { ...card, fields: [...card.fields, { key: 'HOLO_TYPE', value: 'Holo' }] };
    expect(assessCardsightPokemonCatalogSiblings([selected, detail, card])).toEqual([]);
    expect(assessCardsightPokemonDetail(target, selected, detail)).toEqual([]);
    expect(selectCardsightPokemonPartition(detail, target)).toEqual(base);
  });
  it('holds detail-only opposing or malformed provider foil', () => {
    expect(assessCardsightPokemonDetail(target, card, { ...card, foil: 'Reverse Holo' })).toContain('printing/finish');
    expect(assessCardsightPokemonDetail(target, card, { ...card, foil: { value: 'Holo' } })).toContain('printing/finish');
  });
  it.each([
    { number: '232/092' }, { language: 'Japanese' }, { releaseYear: '-2024' },
    { fields: [...card.fields, { key: 'SERIES', value: 'Sword & Shield' }] },
    { fields: [...card.fields, { key: 'ARTIST', value: 'Other Artist' }] },
  ])('retains independent same-ID/detail identity restrictions: %j', patch => {
    const opposing = { ...card, ...patch };
    expect(assessCardsightPokemonCatalogSiblings([card, opposing]).length).toBeGreaterThan(0);
    expect(assessCardsightPokemonDetail(target, card, opposing).length).toBeGreaterThan(0);
  });
});
