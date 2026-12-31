import { describe, expect, it } from 'vitest';
import { getEligibleTestAiSources, TEST_AI_SOURCE_APPLICABILITY } from '../shared/testAiSourceApplicability';
import { SANDBOX_SPECIALIST_SOURCES } from '../shared/sandboxSpecialistSources';

describe('internal Test AI source-category applicability policy', () => {
  it('limits grading and marketplace sources to valid categories and certificate prerequisites', () => {
    const ids = getEligibleTestAiSources({ category: 'sports_cards', gradingCompany: 'PSA', hasTitle: true }).map((source) => source.sourceId);
    expect(ids).toEqual(expect.arrayContaining(['ebay_active', 'sold_comps', 'the_card_api', 'cardsight_ai']));
    expect(ids).not.toContain('pcgs');
    expect(ids).not.toContain('smithsonian');
  });

  it('uses specialist sources only for their designated category', () => {
    expect(getEligibleTestAiSources({ category: 'stamps', hasTitle: true }).map((source) => source.sourceId)).toEqual(expect.arrayContaining(['ebay_active', 'sold_comps', 'smithsonian']));
    for (const category of ['movies', 'autographs']) {
      const ids = getEligibleTestAiSources({ category, hasTitle: true }).map((source) => source.sourceId);
      expect(ids).not.toContain('wikidata');
      expect(ids).toEqual(expect.arrayContaining(['ebay_active', 'sold_comps', 'mercari_sold_comps', 'goldin']));
    }
    expect(getEligibleTestAiSources({ category: 'coins', gradingCompany: 'PCGS', hasTitle: true }).map((source) => source.sourceId)).toContain('pcgs');
    expect(getEligibleTestAiSources({ category: 'coins', gradingCompany: 'PCGS', hasTitle: true }).map((source) => source.sourceId)).not.toContain('pricecharting');
    const videoGameIds = getEligibleTestAiSources({ category: 'video_games', hasTitle: true }).map((source) => source.sourceId);
    expect(videoGameIds).toContain('igdb');
    expect(videoGameIds).not.toContain('pricecharting');
    expect(videoGameIds).not.toContain('tcgdex');
    const pokemonIds = getEligibleTestAiSources({ category: 'pokemon', hasTitle: true }).map((source) => source.sourceId);
    expect(pokemonIds).toContain('pokemon_price_tracker');
    expect(pokemonIds).toContain('the_card_api');
    expect(pokemonIds).toContain('cardsight_ai');
    expect(getEligibleTestAiSources({ category: 'stamps', hasTitle: true }).map((source) => source.sourceId)).not.toContain('pokemon_price_tracker');
    expect(getEligibleTestAiSources({ category: 'stamps', hasTitle: true }).map((source) => source.sourceId)).not.toContain('the_card_api');
    expect(getEligibleTestAiSources({ category: 'stamps', hasTitle: true }).map((source) => source.sourceId)).not.toContain('cardsight_ai');
  });

  it('does not expose the removed Parse.bot sources in any category', () => {
    for (const category of ['sports cards', 'pokemon', 'comics', 'coins', 'video games', 'stamps', 'movies', 'music', 'autographs']) {
      const ids = getEligibleTestAiSources({ category, hasTitle: true, gradingCompany: 'PSA' }).map(source => source.sourceId);
      for (const id of ['comc_parse', 'lelands', 'pristine_auction', 'collect_auction', 'cgc', 'psa', 'bgs', 'sgc', 'pwcc', 'pricecharting', 'one_thirty_point']) {
        expect(ids).not.toContain(id);
      }
    }
  });

  it('enables Discogs only for titled Music items', () => {
    expect(getEligibleTestAiSources({ category: 'music', hasTitle: true }).map((source) => source.sourceId)).toContain('discogs');
    expect(getEligibleTestAiSources({ category: 'Music', hasTitle: true }).map((source) => source.sourceId)).toContain('discogs');
    expect(getEligibleTestAiSources({ category: 'music', hasTitle: false }).map((source) => source.sourceId)).not.toContain('discogs');
    expect(getEligibleTestAiSources({ category: 'vinyl', hasTitle: true }).map((source) => source.sourceId)).not.toContain('discogs');
  });

  it('keeps Numista for single coins but excludes it for Coin Set targets', () => {
    expect(getEligibleTestAiSources({ category: 'coins', itemType: 'single_coin', hasTitle: true }).map((source) => source.sourceId)).toContain('numista');
    expect(getEligibleTestAiSources({ category: 'coins', itemType: 'coin_set', hasTitle: true }).map((source) => source.sourceId)).not.toContain('numista');
  });

  it('shows active specialist sources in their researched categories while excluding Goldin from Stamps, Music, and Disney Pins plus Weiss/Hake’s from Video Games', () => {
    const coinIds = getEligibleTestAiSources({ category: 'coins', gradingCompany: 'NGC', hasTitle: true }).map((source) => source.sourceId);
    expect(coinIds).not.toContain('coin_archives');
    expect(coinIds).not.toContain('cng');
    expect(coinIds).not.toContain('heritage');
    expect(coinIds).not.toContain('rumsey');

    const stampIds = getEligibleTestAiSources({ category: 'stamps', hasTitle: true }).map((source) => source.sourceId);
    expect(stampIds).toEqual(expect.arrayContaining(['rumsey', 'cherrystone', 'raritan']));
    expect(stampIds).not.toContain('heritage');
    expect(stampIds).not.toContain('goldin');

    const musicIds = getEligibleTestAiSources({ category: 'music', hasTitle: true }).map((source) => source.sourceId);
    expect(musicIds).toContain('discogs');
    expect(musicIds).not.toContain('goldin');

    const disneyPinsIds = getEligibleTestAiSources({ category: 'disney pins', hasTitle: true }).map((source) => source.sourceId);
    expect(disneyPinsIds).not.toContain('goldin');

    const gameIds = getEligibleTestAiSources({ category: 'video_games', hasTitle: true }).map((source) => source.sourceId);
    expect(gameIds).toContain('goldin');
    expect(gameIds).not.toContain('weiss');
    expect(gameIds).not.toContain('hakes');
    expect(getEligibleTestAiSources({ category: 'vintage_toys', hasTitle: true }).map((source) => source.sourceId)).toContain('lcg');
    expect(gameIds).not.toContain('lcg');
    expect(gameIds).not.toContain('heritage');
    expect(gameIds).not.toContain('swann');
    const autographIds = getEligibleTestAiSources({ category: 'autographs', hasTitle: true }).map((source) => source.sourceId);
    for (const removed of ['university_archives', 'swann', 'rr_auction', 'alexander_historical', 'heritage']) expect(autographIds).not.toContain(removed);

    for (const category of ['comics', 'sports_cards', 'vintage_toys', 'coins', 'pokemon', 'movies', 'autographs']) {
      const sourceIds = getEligibleTestAiSources({ category, hasTitle: true }).map((source) => source.sourceId);
      expect(sourceIds, `Goldin should be eligible for ${category}`).toContain('goldin');
      if (category === 'movies') { expect(sourceIds).not.toContain('weiss'); expect(sourceIds).not.toContain('hakes'); }
      else expect(sourceIds, `Weiss should be eligible for ${category}`).toContain('weiss');
    }
  });

  it('keeps every active specialist source synchronized with the yellow-highlight applicability matrix', () => {
    for (const specialist of SANDBOX_SPECIALIST_SOURCES) {
      const applicability = TEST_AI_SOURCE_APPLICABILITY.find((source) => source.sourceId === specialist.id);
      expect(applicability, `${specialist.id} needs a source-applicability entry`).toBeDefined();
      for (const category of specialist.categories) {
        const eligibleIds = getEligibleTestAiSources({ category, hasTitle: true, gradingCompany: specialist.id === 'ngc' ? 'NGC' : undefined }).map((source) => source.sourceId);
        expect(eligibleIds, `${specialist.id} should highlight for ${category}`).toContain(specialist.id);
      }
    }
    expect(getEligibleTestAiSources({ category: 'comics', gradingCompany: 'CGC', hasTitle: true }).map((source) => source.sourceId)).toContain('comic_book_realm');
  });

  it('keeps Comic Book Realm configured for automatic title searching', () => {
    expect(SANDBOX_SPECIALIST_SOURCES.find((source) => source.id === 'comic_book_realm')?.searchContract).toBe('automatic_title_search');
    expect(SANDBOX_SPECIALIST_SOURCES.some((source) => source.id === 'cng')).toBe(false);
    expect(TEST_AI_SOURCE_APPLICABILITY.some((source) => source.sourceId === 'cng')).toBe(false);
  });

  it('associates Nate D. Sanders with Autographs only', () => {
    const comicsIds = getEligibleTestAiSources({ category: 'comics', hasTitle: true }).map((source) => source.sourceId);
    expect(comicsIds).not.toContain('nate_sanders');
    expect(SANDBOX_SPECIALIST_SOURCES.find((source) => source.id === 'nate_sanders')?.categories).not.toContain('comics');
    const source = SANDBOX_SPECIALIST_SOURCES.find((entry) => entry.id === 'nate_sanders');
    expect(source?.categories).toEqual(['autographs']);
    expect(getEligibleTestAiSources({ category: 'autographs', hasTitle: true }).map((entry) => entry.sourceId)).toContain('nate_sanders');
    for (const category of ['sports_cards', 'movies', 'music']) {
      expect(getEligibleTestAiSources({ category, hasTitle: true }).map((entry) => entry.sourceId), `Nate D. Sanders should not be eligible for ${category}`).not.toContain('nate_sanders');
    }
  });
});
