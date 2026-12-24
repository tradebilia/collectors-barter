import { describe, expect, it } from 'vitest';
import { assessPokemonPriceTrackerIdentity as assess, assessPokemonPriceTrackerDetail as detail,
  pokemonPriceTrackerCatalogRowsAgree as agree } from './pokemonPriceTrackerIdentity';
import { POKEMON_PRICE_TRACKER_QUERY_VERSION, pokemonPriceTrackerSetMatches } from '../shared/testAiPokemonPriceTracker';

const metadata = { cardName: 'Charizard', cardNumber: '154', cardType: 'V', setName: 'Pokemon Sword & Shield',
  editionEra: 'Sword & Shield', finish: 'Full Art', language: 'English', year: '2022', isGraded: 'yes', quantity: '1' };
const input = { title: '2022 Charizard', category: 'pokemon', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify(metadata) };
const card = { tcgPlayerId: 263873, name: 'Charizard V (Alternate Full Art)', setName: 'SWSH09: Brilliant Stars',
  setId: 2948, cardNumber: '154/172', artist: 'Ryota Murayama' };
const sets = [{ tcgPlayerNumericId: 2948, name: 'SWSH09: Brilliant Stars', series: 'Sword & Shield', releaseDate: '2022-02-25T00:00:00.000Z' }];
const target = (patch: Record<string, unknown> = {}, title = input.title) => ({ ...input, title, itemDetails: JSON.stringify({ ...metadata, ...patch }) });
const exact = (patch: Record<string, unknown> = {}, targetInput = input, setRows: Record<string, unknown>[] = sets) => assess(targetInput, { ...card, ...patch }, setRows).exactIdentity;

describe('Pokémon Price Tracker source-local identity', () => {
  it('admits the captured original only with independently bound coherent series/year set facts', () => {
    const before = JSON.stringify([input, card, sets]);
    expect(assess(input, card, sets)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    expect(JSON.stringify([input, card, sets])).toBe(before);
    expect(exact({}, input, [])).toBe(false);
  });
  it('matches the named release and the documented prefix without generic series aliases', () => {
    expect(exact({}, target({ setName: 'Brilliant Stars' }), [])).toBe(true);
    expect(pokemonPriceTrackerSetMatches('Brilliant Stars', 'SWSH09: Brilliant Stars')).toBe(true);
    expect(pokemonPriceTrackerSetMatches('Pokemon Sword & Shield', 'SWSH09: Brilliant Stars')).toBe(false);
    expect(POKEMON_PRICE_TRACKER_QUERY_VERSION).toBe('ppt-first-character-discovery-v5');
  });
  it.each(['SWSH90: Brilliant Stars', 'ABC09: Brilliant Stars', 'SWSH08: Brilliant Stars', 'SWSH09: Lost Origin'])('does not erase unrecognized or opposing release code %s', setName => {
    expect(exact({ setName }, target({ setName: 'Brilliant Stars' }), [])).toBe(false);
  });
  it.each([
    { name: 'Charizard VMAX (Alternate Full Art)' }, { name: 'Charizard GX (Alternate Full Art)' },
    { name: 'Charizard ex (Alternate Full Art)' }, { name: 'Charizard V (Rainbow Rare)' },
    { name: 'Charizard V (Special Illustration Rare)' }, { name: 'Charizard V (Alternate Full Art) Promo' },
    { name: 'Mega Charizard V (Alternate Full Art)' }, { name: 'Charizard X V (Alternate Full Art)' },
    { name: 'Dark Charizard V (Alternate Full Art)' }, { name: 'Blastoise V (Alternate Full Art)' },
    { setName: 'SWSH08: Fusion Strike' }, { cardNumber: '155/172' }, { cardNumber: 'TG154/172' },
    { cardNumber: '154a/172' }, { cardNumber: '154/172', totalSetNumber: '173' },
    { cardNumber: '154/172/172' }, { cardNumber: true }, { name: {} }, { year: '2021' },
    { year: '20-22' }, { year: 2022.5 }, { language: 'Japanese' }, { edition: 'First Edition' },
    { cardNo: '155/172' }, { rawMetadata: { pokemonName: 'Blastoise' } },
    { rawMetadata: { finish: 'Rainbow Rare' } }, { rawMetadata: { language: 'Japanese' } },
    { rawMetadata: { setName: 'Lost Origin' } }, { mechanic: 'VMAX' },
    { rawMetadata: { description: 'Mechanic: GX' } }, { rawMetadata: { description: 'Year: 2021' } },
    { setName: {} }, { language: {} }, { cardNumber: ['154/172', {}] },
    { finish: 'Non-Holo' }, { prices: { primaryPrinting: 'Non-Holo' } },
  ])('holds independently opposing or malformed provider originals %j', patch => {
    const item = patch.edition ? target({ edition: 'Unlimited' })
      : patch.finish === 'Non-Holo' || patch.prices ? target({ finish: 'Full Art Holofoil' }) : input;
    expect(exact(patch, item)).toBe(false);
  });
  it.each([
    { cardType: 'VMAX' }, { cardType: undefined }, { finish: 'Rainbow Rare' }, { cardName: 'Dark Charizard' },
    { cardName: 'Charizard X' }, { setName: 'Lost Origin' }, { cardNumber: '155' }, { year: '2021' },
    { year: '2,022' }, { year: 2022.5 }, { year: true }, { year: {} }, { cardNo: '155' },
    { rawMetadata: { mechanic: 'GX' } }, { rawMetadata: { setName: 'Lost Origin' } },
    { rawMetadata: { language: 'Japanese' } }, { cardNumber: {} }, { finish: {} },
  ])('holds opposing target originals %j', patch => { expect(exact({}, target(patch))).toBe(false); });
  it.each(['2021 Charizard', '2022 Charizard VMAX', '2022 Charizard V and GX', '2022/2021 Charizard', '2022-2023 Charizard', '2022.5 Charizard'])('retains title contradictions and malformed punctuation %s', title => {
    expect(exact({}, target({}, title))).toBe(false);
  });
  it('requires target artwork evidence rather than provider rarity inference', () => {
    expect(exact({ rarity: 'Ultra Rare' }, target({ finish: undefined }))).toBe(false);
    expect(exact({ name: 'Charizard V', rarity: 'Alternate Full Art' })).toBe(false);
    expect(exact({ name: 'Charizard V (Full Art)' })).toBe(true);
  });
  it.each([
    [], [{ ...sets[0], tcgPlayerNumericId: 2949 }], [{ ...sets[0], name: 'Lost Origin' }],
    [{ ...sets[0], series: 'Sun & Moon' }], [{ ...sets[0], releaseDate: '2021-02-25T00:00:00.000Z' }],
    [{ ...sets[0], releaseDate: '2022-02-30T00:00:00.000Z' }], [{ ...sets[0], releaseDate: '20-22' }],
    [{ ...sets[0], series: undefined }], [{ ...sets[0], tcgPlayerNumericId: {} }],
    [sets[0], { ...sets[0], series: 'Sun & Moon' }], [sets[0], { ...sets[0], tcgPlayerNumericId: 999 }],
    [sets[0], { ...sets[0], releaseDate: '2023-01-01T00:00:00.000Z' }],
  ].map(setRows => ({ setRows })))('requires complete, bound, unique coherent independent set metadata $setRows', ({ setRows }) => { expect(exact({}, input, setRows)).toBe(false); });
  it('permits identical independent set facts and ignores unrelated releases', () => {
    expect(exact({}, input, [sets[0], { ...sets[0] }, { tcgPlayerNumericId: 999, name: 'Lost Origin', series: 'Sword & Shield', releaseDate: '2022-09-09' }])).toBe(true);
  });
  it('does not accept unbound missing candidate set IDs for generic series', () => { expect(exact({ setId: undefined })).toBe(false); });
  it('preserves final-catalog denominator strictness, namespace and original total opposition', () => {
    expect(exact({}, target({ cardNumber: '154/172' }))).toBe(true);
    expect(exact({ cardNumber: '154', totalSetNumber: '172' }, target({ cardNumber: '154/172' }))).toBe(true);
    expect(exact({ cardNumber: '154' }, target({ cardNumber: '154/172' }))).toBe(false);
    expect(exact({ cardNumber: '154/173' }, target({ cardNumber: '154/172' }))).toBe(false);
    expect(exact({ cardNumber: '154', totalSetNumber: 'Other' })).toBe(true);
    expect(exact({ rawMetadata: { cardNumber: '154/173' } }, target({ cardNumber: '154/172' }))).toBe(false);
    expect(exact({ rawMetadata: { cardNumber: 'TG154/172' } })).toBe(false);
  });
  it('retains all named-carrier siblings, not just the first value', () => {
    expect(exact({ rawMetadata: { itemSpecifics: [{ name: 'Mechanic', value: 'V', values: ['GX'] }] } })).toBe(false);
    expect(exact({ rawMetadata: { itemSpecifics: [{ name: 'Card Number', value: '154/172', propertyValue: '155/172' }] } })).toBe(false);
    expect(exact({ rawMetadata: { itemSpecifics: [{ name: 'Year', value: '2022', values: [2021] }] } })).toBe(false);
  });
  it('treats placeholders as absent rather than conflicting facts', () => {
    expect(exact({ language: 'Other', printing: 'Unknown', year: 'N/A', rawMetadata: { cardNo: 'Other', finish: 'None' } })).toBe(true);
  });
  it.each(['{malformed', '[]', 'null', 'true'])('holds malformed item details %s', itemDetails => {
    expect(assess({ ...input, itemDetails }, card, sets).exactIdentity).toBe(false);
  });
  it('allows public flattened English facts without mutating embedded originals', () => {
    expect(exact({ language: 'english', number: '154/172', set: { id: 2948, name: 'SWSH09: Brilliant Stars' } })).toBe(true);
  });
  it('retains the existing affirmative Shiny helper behavior on legacy named-release catalogs', () => {
    const shinyInput = { title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', category: 'pokemon',
      itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends', finish: 'Holo', editionEra: 'Other', language: 'English' }) };
    const shiny = { tcgPlayerId: '88629', name: 'Rayquaza (Shiny)', setName: 'Call of Legends', cardNumber: 'SL10', totalSetNumber: null };
    expect(assess(shinyInput, shiny).exactIdentity).toBe(true);
    expect(assess({ ...shinyInput, itemDetails: JSON.stringify({ ...JSON.parse(shinyInput.itemDetails), cardName: 'Shiny Rayquaza' }) }, shiny).exactIdentity).toBe(true);
    for (const title of ['Rayquaza #SL10', 'Not Shiny Rayquaza', 'Maybe Shiny Rayquaza', 'Non-Shiny Rayquaza', 'Rayquaza Shiny style']) expect(assess({ ...shinyInput, title }, shiny).exactIdentity).toBe(false);
    for (const name of ['Rayquaza GX', 'Mega Rayquaza (Shiny)', 'Rayquaza ex']) expect(assess(shinyInput, { ...shiny, name }).exactIdentity).toBe(false);
  });
});

describe('independent selected detail and same-ID siblings', () => {
  it('accepts identical duplicate facts and exact independent detail', () => {
    expect(agree([card, { ...card }])).toBe(true);
    expect(agree([card, { ...card, cardNumber: '154' }])).toBe(true);
    expect(detail(input, card, { ...card, language: 'English' }, sets)).toEqual([]);
    expect(agree([card, { ...card, tcgPlayerId: 999 }])).toBe(true);
  });
  it.each([{ name: 'Charizard VMAX (Alternate Full Art)' }, { name: 'Charizard V (Full Art)' },
    { setId: 999 }, { setName: 'SWSH08: Fusion Strike' }, { cardNumber: '155/172' }, { cardNumber: '154/173' },
    { language: 'Japanese' }, { year: '2021' }, { finish: 'Rainbow Rare' }, { cardNo: '155/172' },
    { rawMetadata: { mechanic: 'GX' } }, { cardNumber: {} }])('holds conflicting same-ID siblings %j', patch => {
    const known = { ...card, language: 'English', year: '2022' };
    expect(agree([known, { ...known, ...patch }])).toBe(false);
    expect(detail(input, card, { ...card, ...patch }, sets)).not.toEqual([]);
  });
  it.each([{ tcgPlayerId: 999 }, { tcgPlayerId: undefined }, { setId: undefined }, { setName: undefined },
    { name: undefined }, { cardNumber: undefined }, { cardNumber: '154' }])('holds missing or changed required selected/detail facts %j', patch => {
    expect(detail(input, card, { ...card, ...patch }, sets)).not.toEqual([]);
  });
  it('does not allow optional known language/year/edition/printing facts to vanish', () => {
    for (const known of [{ language: 'English' }, { year: '2022' }, { edition: 'Unlimited' }, { printing: 'Holofoil' }]) {
      expect(detail(target({ edition: 'Unlimited' }), { ...card, ...known }, card, sets)).not.toEqual([]);
    }
  });
  it('holds empty/malformed detail and malformed catalog siblings', () => {
    expect(detail(input, card, {}, sets)).toEqual(['detail']);
    expect(agree([{}])).toBe(false);
    expect(agree([{ ...card, tcgPlayerId: {} }])).toBe(false);
  });
});

// Full API capture: database IDs are synthetic namespace controls; all card and price facts remain captured.
const capturedPayload = {
  "data": {
    "id": "0123456789abcdef01234567",
    "tcgPlayerId": "263873",
    "setId": 2948,
    "setName": "SWSH09: Brilliant Stars",
    "name": "Charizard V (Alternate Full Art)",
    "cardNumber": "154/172",
    "totalSetNumber": null,
    "rarity": "Ultra Rare",
    "cardType": "Pokemon",
    "pokedexNumbers": [
      6
    ],
    "hp": "220",
    "stage": "Basic",
    "attacks": [
      "[1RR] Incinerate (90)\r\n<br>Before doing damage, discard all Pokemon Tools from your opponent's Active Pokemon.",
      "[1RRR] Heat Blast (180)"
    ],
    "weakness": "Wx2",
    "resistance": "None",
    "retreatCost": "2",
    "artist": "Ryota Murayama",
    "pokemonType": "Fire",
    "energyType": [
      "Fire"
    ],
    "flavorText": null,
    "tcgPlayerUrl": "https://www.tcgplayer.com/product/263873",
    "prices": {
      "market": 258.42,
      "low": 160,
      "sellers": 73,
      "listings": 90,
      "recentSales": 0,
      "primaryPrinting": "Holofoil",
      "lastUpdated": "2026-12-24T12:03:10.799Z",
      "variants": {
        "Holofoil": {
          "Near Mint Holofoil": {
            "price": 258.42,
            "listings": null,
            "priceString": "$258.42",
            "lastUpdated": "2026-12-24T12:03:10.799Z"
          }
        }
      }
    },
    "imageCdnUrl": "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_800x800.jpg",
    "imageCdnUrl200": "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_200x200.jpg",
    "imageCdnUrl400": "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_400x400.jpg",
    "imageCdnUrl800": "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_800x800.jpg",
    "imageUrl": "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_200x200.jpg",
    "needsDetailedScrape": false,
    "dataCompleteness": "complete",
    "lastScrapedAt": "2026-12-24T12:03:10.799Z",
    "createdAt": "2026-01-20T11:20:32.546Z",
    "updatedAt": "2026-12-24T12:03:15.775Z",
    "variants": {
      "Holofoil": {
        "printing": "Holofoil",
        "marketPrice": 258.42,
        "lowPrice": 160,
        "conditionUsed": "Near Mint Holofoil"
      }
    },
    "printingsAvailable": [
      "Holofoil"
    ],
    "externalCatalogId": "swsh9-154",
    "ebay": {
      "updatedAt": "2026-12-24T15:00:41.683Z",
      "lastScrapedDate": "2026-12-24T15:00:41.683Z",
      "lastEbayCheck": "2026-12-24T15:00:41.683Z",
      "salesByGrade": {
        "psa8": {
          "count": 48,
          "totalValue": 10265.8,
          "averagePrice": 228.12888888888887,
          "medianPrice": 230,
          "minPrice": 117.6,
          "maxPrice": 309.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.666Z",
          "lastSaleDate": "2026-12-15T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 201.25,
            "confidence": "high",
            "method": "30day_filtered_weighted",
            "daysUsed": 30
          },
          "salesBySource": {
            "ebay": 39,
            "fanatics": 9
          },
          "labels": null
        },
        "psa10": {
          "count": 806,
          "totalValue": 565192.66,
          "averagePrice": 774.2365205479452,
          "medianPrice": 753.77,
          "minPrice": 420,
          "maxPrice": 1080.3,
          "marketPrice7Day": 689.2758333333333,
          "marketPriceMedian7Day": 688.995,
          "dailyVolume7Day": 1.7142857142857142,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.667Z",
          "lastSaleDate": "2026-12-23T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 684.5,
            "confidence": "high",
            "method": "7day_filtered_weighted",
            "daysUsed": 7
          },
          "salesBySource": {
            "ebay": 642,
            "fanatics": 164
          },
          "labels": null
        },
        "psa9": {
          "count": 482,
          "totalValue": 132170.48,
          "averagePrice": 284.85017241379313,
          "medianPrice": 284.99,
          "minPrice": 150,
          "maxPrice": 410,
          "marketPrice7Day": 253.58571428571426,
          "marketPriceMedian7Day": 257.51,
          "dailyVolume7Day": 1,
          "marketTrend": "stable",
          "lastMarketUpdate": "2026-12-24T15:00:41.668Z",
          "lastSaleDate": "2026-12-23T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 253.75,
            "confidence": "high",
            "method": "7day_filtered_weighted",
            "daysUsed": 7
          },
          "salesBySource": {
            "ebay": 392,
            "fanatics": 90
          },
          "labels": null
        },
        "cgc9_5": {
          "count": 16,
          "totalValue": 5202.65,
          "averagePrice": 325.165625,
          "medianPrice": 313.5,
          "minPrice": 216,
          "maxPrice": 485,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "stable",
          "lastMarketUpdate": "2026-12-24T15:00:41.668Z",
          "lastSaleDate": "2026-12-04T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 230.96,
            "confidence": "medium",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "ebay": 8,
            "fanatics": 8
          },
          "labels": null
        },
        "cgc10": {
          "count": 131,
          "totalValue": 48312.43,
          "averagePrice": 420.10808695652173,
          "medianPrice": 405,
          "minPrice": 186,
          "maxPrice": 780,
          "marketPrice7Day": 503.405,
          "marketPriceMedian7Day": 503.405,
          "dailyVolume7Day": 0.2857142857142857,
          "marketTrend": "stable",
          "lastMarketUpdate": "2026-12-24T15:00:41.670Z",
          "lastSaleDate": "2026-12-21T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 323.15,
            "confidence": "medium",
            "method": "14day_filtered_weighted",
            "daysUsed": 14
          },
          "salesBySource": {
            "ebay": 78,
            "fanatics": 53
          },
          "labels": {
            "gemMint": {
              "count": 73,
              "totalValue": 28163.78,
              "averagePrice": 385.805205479452,
              "medianPrice": 389.99,
              "minPrice": 186,
              "maxPrice": 549,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": "up",
              "lastMarketUpdate": "2026-12-24T15:00:41.670Z",
              "lastSaleDate": "2026-12-15T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 337.5,
                "confidence": "medium",
                "method": "30day_filtered_weighted",
                "daysUsed": 30
              },
              "salesBySource": {
                "ebay": 28,
                "fanatics": 45
              },
              "labels": null
            },
            "pristine": {
              "count": 25,
              "totalValue": 22028.17,
              "averagePrice": 881.1267999999999,
              "medianPrice": 870,
              "minPrice": 444,
              "maxPrice": 1250,
              "marketPrice7Day": 675,
              "marketPriceMedian7Day": 675,
              "dailyVolume7Day": 0.14285714285714285,
              "marketTrend": "down",
              "lastMarketUpdate": "2026-12-24T15:00:41.670Z",
              "lastSaleDate": "2026-12-21T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 675,
                "confidence": "low",
                "method": "30day_filtered_weighted",
                "daysUsed": 30
              },
              "salesBySource": {
                "ebay": 18,
                "fanatics": 7
              },
              "labels": null
            },
            "unlabeled": {
              "count": 33,
              "totalValue": 12564.45,
              "averagePrice": 405.3048387096774,
              "medianPrice": 399.99,
              "minPrice": 271.93,
              "maxPrice": 576.16,
              "marketPrice7Day": 331.81,
              "marketPriceMedian7Day": 331.81,
              "dailyVolume7Day": 0.14285714285714285,
              "marketTrend": "down",
              "lastMarketUpdate": "2026-12-24T15:00:41.670Z",
              "lastSaleDate": "2026-12-19T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 323.15,
                "confidence": "medium",
                "method": "30day_filtered_weighted",
                "daysUsed": 30
              },
              "salesBySource": {
                "ebay": 32,
                "fanatics": 1
              },
              "labels": null
            }
          }
        },
        "cgc9": {
          "count": 40,
          "totalValue": 9981.09,
          "averagePrice": 249.52725,
          "medianPrice": 238.5,
          "minPrice": 138,
          "maxPrice": 399.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.670Z",
          "lastSaleDate": "2026-12-14T04:26:38.000Z",
          "smartMarketPrice": {
            "price": 203.5,
            "confidence": "medium",
            "method": "30day_filtered_weighted",
            "daysUsed": 30
          },
          "salesBySource": {
            "ebay": 20,
            "fanatics": 20
          },
          "labels": null
        },
        "tag9": {
          "count": 8,
          "totalValue": 2589,
          "averagePrice": 323.625,
          "medianPrice": 339.995,
          "minPrice": 240.5,
          "maxPrice": 400,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "stable",
          "lastMarketUpdate": "2026-12-24T15:00:41.670Z",
          "lastSaleDate": "2026-11-28T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 269,
            "confidence": "medium",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "ebay": 8
          },
          "labels": null
        },
        "tag10": {
          "count": 18,
          "totalValue": 14287.98,
          "averagePrice": 793.7766666666666,
          "medianPrice": 765,
          "minPrice": 580,
          "maxPrice": 1000,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-12-13T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 605.5,
            "confidence": "medium",
            "method": "30day_filtered_weighted",
            "daysUsed": 30
          },
          "salesBySource": {
            "ebay": 18
          },
          "labels": {
            "gemMint": {
              "count": 9,
              "totalValue": 6712.98,
              "averagePrice": 745.8866666666667,
              "medianPrice": 729.99,
              "minPrice": 580,
              "maxPrice": 1000,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": "down",
              "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
              "lastSaleDate": "2026-12-13T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 605.5,
                "confidence": "low",
                "method": "30day_filtered_weighted",
                "daysUsed": 30
              },
              "salesBySource": {
                "ebay": 9
              },
              "labels": null
            },
            "unlabeled": {
              "count": 9,
              "totalValue": 7575,
              "averagePrice": 841.6666666666666,
              "medianPrice": 850,
              "minPrice": 700,
              "maxPrice": 1000,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": "down",
              "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
              "lastSaleDate": "2026-12-01T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 730,
                "confidence": "low",
                "method": "90day_filtered_weighted",
                "daysUsed": 90
              },
              "salesBySource": {
                "ebay": 9
              },
              "labels": null
            }
          }
        },
        "bgs9": {
          "count": 7,
          "totalValue": 1549.9,
          "averagePrice": 221.41428571428574,
          "medianPrice": 222.5,
          "minPrice": 110.4,
          "maxPrice": 325,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-08-16T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 222.5,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 1676
          },
          "salesBySource": {
            "ebay": 3,
            "fanatics": 4
          },
          "labels": null
        },
        "ace10": {
          "count": 25,
          "totalValue": 11247.87,
          "averagePrice": 449.9148,
          "medianPrice": 449.15,
          "minPrice": 318.85,
          "maxPrice": 558.87,
          "marketPrice7Day": 337.98,
          "marketPriceMedian7Day": 337.98,
          "dailyVolume7Day": 0.2857142857142857,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-12-18T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 303.54,
            "confidence": "medium",
            "method": "14day_filtered_weighted",
            "daysUsed": 14
          },
          "salesBySource": {
            "ebay": 25
          },
          "labels": null
        },
        "sgc9_5": {
          "count": 5,
          "totalValue": 1163.99,
          "averagePrice": 232.798,
          "medianPrice": 210,
          "minPrice": 150,
          "maxPrice": 324.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-12-13T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 210,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 1473
          },
          "salesBySource": {
            "ebay": 2,
            "fanatics": 3
          },
          "labels": null
        },
        "psa7": {
          "count": 10,
          "totalValue": 2186.98,
          "averagePrice": 218.698,
          "medianPrice": 233.25,
          "minPrice": 138,
          "maxPrice": 276,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-12-16T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 234.5,
            "confidence": "medium",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "ebay": 8,
            "fanatics": 2
          },
          "labels": null
        },
        "bgs9_5": {
          "count": 19,
          "totalValue": 6863,
          "averagePrice": 403.70588235294116,
          "medianPrice": 432,
          "minPrice": 126,
          "maxPrice": 600,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-12-14T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 429,
            "confidence": "medium",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "ebay": 13,
            "fanatics": 6
          },
          "labels": null
        },
        "bgs8": {
          "count": 2,
          "totalValue": 429.25,
          "averagePrice": 214.625,
          "medianPrice": 214.625,
          "minPrice": 173.5,
          "maxPrice": 255.75,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
          "lastSaleDate": "2026-10-26T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 214.62,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 193
          },
          "salesBySource": {
            "ebay": 2
          },
          "labels": null
        },
        "bgs10": {
          "count": 3,
          "totalValue": 4749.99,
          "averagePrice": 2374.995,
          "medianPrice": 2374.995,
          "minPrice": 2000,
          "maxPrice": 2749.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-10-05T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 2168.75,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 1326
          },
          "salesBySource": {
            "ebay": 2,
            "fanatics": 1
          },
          "labels": {
            "blackLabel": {
              "count": 1,
              "totalValue": 50000,
              "averagePrice": 50000,
              "medianPrice": 50000,
              "minPrice": 50000,
              "maxPrice": 50000,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": null,
              "lastMarketUpdate": "2026-12-24T15:00:41.671Z",
              "lastSaleDate": "2026-06-16T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 50000,
                "confidence": "low",
                "method": "all_filtered_weighted",
                "daysUsed": 191
              },
              "salesBySource": {
                "ebay": 1
              },
              "labels": null
            },
            "pristine": {
              "count": 2,
              "totalValue": 4749.99,
              "averagePrice": 2374.995,
              "medianPrice": 2374.995,
              "minPrice": 2000,
              "maxPrice": 2749.99,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": null,
              "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
              "lastSaleDate": "2026-10-05T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 2168.75,
                "confidence": "low",
                "method": "all_filtered_weighted",
                "daysUsed": 147
              },
              "salesBySource": {
                "ebay": 2
              },
              "labels": null
            },
            "unlabeled": {
              "count": 1,
              "totalValue": 372,
              "averagePrice": 372,
              "medianPrice": 372,
              "minPrice": 372,
              "maxPrice": 372,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": null,
              "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
              "lastSaleDate": "2023-05-08T02:00:00.000Z",
              "smartMarketPrice": {
                "price": 372,
                "confidence": "low",
                "method": "all_filtered_weighted",
                "daysUsed": 1326
              },
              "salesBySource": {
                "fanatics": 1
              },
              "labels": null
            }
          }
        },
        "sgc10": {
          "count": 3,
          "totalValue": 1389.5,
          "averagePrice": 463.1666666666667,
          "medianPrice": 500,
          "minPrice": 335,
          "maxPrice": 554.5,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-10-25T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 500,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 163
          },
          "salesBySource": {
            "ebay": 3
          },
          "labels": {
            "unlabeled": {
              "count": 2,
              "totalValue": 889.5,
              "averagePrice": 444.75,
              "medianPrice": 444.75,
              "minPrice": 335,
              "maxPrice": 554.5,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": null,
              "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
              "lastSaleDate": "2026-10-25T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 444.75,
                "confidence": "low",
                "method": "all_filtered_weighted",
                "daysUsed": 163
              },
              "salesBySource": {
                "ebay": 2
              },
              "labels": null
            },
            "gemMint": {
              "count": 1,
              "totalValue": 500,
              "averagePrice": 500,
              "medianPrice": 500,
              "minPrice": 500,
              "maxPrice": 500,
              "marketPrice7Day": null,
              "marketPriceMedian7Day": null,
              "dailyVolume7Day": 0,
              "marketTrend": null,
              "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
              "lastSaleDate": "2026-08-07T00:00:00.000Z",
              "smartMarketPrice": {
                "price": 500,
                "confidence": "low",
                "method": "all_filtered_weighted",
                "daysUsed": 139
              },
              "salesBySource": {
                "ebay": 1
              },
              "labels": null
            }
          }
        },
        "tag8": {
          "count": 1,
          "totalValue": 265,
          "averagePrice": 265,
          "medianPrice": 265,
          "minPrice": 265,
          "maxPrice": 265,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-07-19T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 265,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 158
          },
          "salesBySource": {
            "ebay": 1
          },
          "labels": null
        },
        "psa3": {
          "count": 1,
          "totalValue": 173.81,
          "averagePrice": 173.81,
          "medianPrice": 173.81,
          "minPrice": 173.81,
          "maxPrice": 173.81,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-07-04T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 173.81,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 173
          },
          "salesBySource": {
            "ebay": 1
          },
          "labels": null
        },
        "cgc8_5": {
          "count": 11,
          "totalValue": 2447,
          "averagePrice": 222.45454545454547,
          "medianPrice": 240,
          "minPrice": 79,
          "maxPrice": 333,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-10-05T03:43:30.000Z",
          "smartMarketPrice": {
            "price": 240,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 1178
          },
          "salesBySource": {
            "ebay": 2,
            "fanatics": 9
          },
          "labels": null
        },
        "psa1": {
          "count": 3,
          "totalValue": 491.99,
          "averagePrice": 163.99666666666667,
          "medianPrice": 177.5,
          "minPrice": 114.5,
          "maxPrice": 199.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-11-25T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 142.25,
            "confidence": "low",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "ebay": 3
          },
          "labels": null
        },
        "ace9": {
          "count": 10,
          "totalValue": 2721.75,
          "averagePrice": 272.175,
          "medianPrice": 272.17999999999995,
          "minPrice": 216.18,
          "maxPrice": 319.35,
          "marketPrice7Day": 219.87,
          "marketPriceMedian7Day": 219.87,
          "dailyVolume7Day": 0.14285714285714285,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-12-18T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 219.87,
            "confidence": "medium",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "ebay": 10
          },
          "labels": null
        },
        "tag8_5": {
          "count": 1,
          "totalValue": 253.04,
          "averagePrice": 253.04,
          "medianPrice": 253.04,
          "minPrice": 253.04,
          "maxPrice": 253.04,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-09-12T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 215.08,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 103
          },
          "salesBySource": {
            "ebay": 1
          },
          "labels": null
        },
        "psa5": {
          "count": 2,
          "totalValue": 472.98,
          "averagePrice": 236.49,
          "medianPrice": 236.49,
          "minPrice": 224.99,
          "maxPrice": 247.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-09-24T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 219.62,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 94
          },
          "salesBySource": {
            "ebay": 2
          },
          "labels": null
        },
        "psa6": {
          "count": 2,
          "totalValue": 375.55,
          "averagePrice": 187.775,
          "medianPrice": 187.775,
          "minPrice": 135.55,
          "maxPrice": 240,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.672Z",
          "lastSaleDate": "2026-10-20T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 187.78,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 94
          },
          "salesBySource": {
            "ebay": 2
          },
          "labels": null
        },
        "bgs8_5": {
          "count": 1,
          "totalValue": 249.99,
          "averagePrice": 249.99,
          "medianPrice": 249.99,
          "minPrice": 249.99,
          "maxPrice": 249.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-09-30T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 249.99,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 85
          },
          "salesBySource": {
            "ebay": 1
          },
          "labels": null
        },
        "cgc6": {
          "count": 2,
          "totalValue": 360,
          "averagePrice": 180,
          "medianPrice": 180,
          "minPrice": 168,
          "maxPrice": 192,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-12-14T04:27:40.000Z",
          "smartMarketPrice": {
            "price": 168,
            "confidence": "low",
            "method": "90day_filtered_weighted",
            "daysUsed": 90
          },
          "salesBySource": {
            "fanatics": 2
          },
          "labels": null
        },
        "cgc8": {
          "count": 4,
          "totalValue": 938,
          "averagePrice": 234.5,
          "medianPrice": 228,
          "minPrice": 132,
          "maxPrice": 350,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "down",
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-09-28T03:19:33.000Z",
          "smartMarketPrice": {
            "price": 228,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 1326
          },
          "salesBySource": {
            "fanatics": 4
          },
          "labels": null
        },
        "cgc7_5": {
          "count": 1,
          "totalValue": 210,
          "averagePrice": 210,
          "medianPrice": 210,
          "minPrice": 210,
          "maxPrice": 210,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-09-21T03:29:45.000Z",
          "smartMarketPrice": {
            "price": 210,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 94
          },
          "salesBySource": {
            "fanatics": 1
          },
          "labels": null
        },
        "cgc5_5": {
          "count": 1,
          "totalValue": 206,
          "averagePrice": 206,
          "medianPrice": 206,
          "minPrice": 206,
          "maxPrice": 206,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-04-01T14:56:22.000Z",
          "smartMarketPrice": {
            "price": 206,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 267
          },
          "salesBySource": {
            "fanatics": 1
          },
          "labels": null
        },
        "cgc7": {
          "count": 3,
          "totalValue": 488.99,
          "averagePrice": 162.99666666666667,
          "medianPrice": 170,
          "minPrice": 144,
          "maxPrice": 174.99,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": "up",
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-12-16T00:01:05.000Z",
          "smartMarketPrice": {
            "price": 170,
            "confidence": "low",
            "method": "30day_filtered_weighted",
            "daysUsed": 30
          },
          "salesBySource": {
            "fanatics": 2,
            "ebay": 1
          },
          "labels": null
        },
        "bgs3_5": {
          "count": 1,
          "totalValue": 120,
          "averagePrice": 120,
          "medianPrice": 120,
          "minPrice": 120,
          "maxPrice": 120,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-12-01T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 120,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 23
          },
          "salesBySource": {
            "ebay": 1
          },
          "labels": null
        },
        "cgc4_5": {
          "count": 1,
          "totalValue": 165,
          "averagePrice": 165,
          "medianPrice": 165,
          "minPrice": 165,
          "maxPrice": 165,
          "marketPrice7Day": null,
          "marketPriceMedian7Day": null,
          "dailyVolume7Day": 0,
          "marketTrend": null,
          "lastMarketUpdate": "2026-12-24T15:00:41.673Z",
          "lastSaleDate": "2026-12-17T00:00:00.000Z",
          "smartMarketPrice": {
            "price": 165,
            "confidence": "low",
            "method": "all_filtered_weighted",
            "daysUsed": 7
          },
          "salesBySource": {
            "ebay": 1
          },
          "labels": null
        }
      },
      "smartPriceOutlierByGrade": {
        "psa8": false,
        "psa10": false,
        "psa9": false,
        "cgc9_5": false,
        "cgc10": false,
        "cgc9": false,
        "tag9": false,
        "tag10": false,
        "bgs9": false,
        "ace10": false,
        "sgc9_5": false,
        "psa7": false,
        "bgs9_5": false,
        "bgs8": false,
        "bgs10": false,
        "sgc10": false,
        "tag8": false,
        "psa3": false,
        "cgc8_5": false,
        "psa1": false,
        "ace9": false,
        "tag8_5": false,
        "psa5": false,
        "psa6": false,
        "bgs8_5": false,
        "cgc6": false,
        "cgc8": false,
        "cgc7_5": false,
        "cgc5_5": false,
        "cgc7": false,
        "bgs3_5": false,
        "cgc4_5": false
      },
      "salesVelocity": {
        "dailyAverage": 4.633333333333334,
        "weeklyAverage": 32.32558139534884,
        "monthlyTotal": 139
      },
      "priceHistory": {
        "psa8": {},
        "psa10": {
          "2026-12-22": {
            "average": 670,
            "count": 2,
            "totalValue": 1340,
            "sevenDayAverage": 685.2506249999999,
            "sevenDayVolumeAvg": 2.2857142857142856,
            "sevenDayValueAvg": 1566.2871428571427,
            "rollingWindow": null
          },
          "2026-12-23": {
            "average": 695,
            "count": 2,
            "totalValue": 1390,
            "sevenDayAverage": 686.1881249999999,
            "sevenDayVolumeAvg": 2.2857142857142856,
            "sevenDayValueAvg": 1568.4299999999998,
            "rollingWindow": null
          }
        },
        "psa9": {
          "2026-12-23": {
            "average": 275,
            "count": 1,
            "totalValue": 275,
            "sevenDayAverage": 255.1523076923077,
            "sevenDayVolumeAvg": 1.8571428571428572,
            "sevenDayValueAvg": 473.8542857142857,
            "rollingWindow": null
          }
        },
        "cgc9_5": {},
        "cgc10": {},
        "cgc9": {},
        "tag9": {},
        "tag10": {},
        "bgs9": {},
        "ace10": {},
        "sgc9_5": {},
        "psa7": {},
        "bgs9_5": {},
        "bgs8": {},
        "bgs10": {},
        "sgc10": {},
        "tag8": {},
        "psa3": {},
        "cgc8_5": {},
        "psa1": {},
        "ace9": {},
        "tag8_5": {},
        "psa5": {},
        "psa6": {},
        "bgs8_5": {},
        "cgc6": {},
        "cgc8": {},
        "cgc7_5": {},
        "cgc5_5": {},
        "cgc7": {},
        "bgs3_5": {},
        "cgc4_5": {}
      },
      "totalSales": 1669,
      "totalValue": 877521.6700000002,
      "gradesTracked": [
        "psa8",
        "psa10",
        "psa9",
        "cgc9_5",
        "cgc10",
        "cgc9",
        "tag9",
        "tag10",
        "bgs9",
        "ace10",
        "sgc9_5",
        "psa7",
        "bgs9_5",
        "bgs8",
        "bgs10",
        "sgc10",
        "tag8",
        "psa3",
        "cgc8_5",
        "psa1",
        "ace9",
        "tag8_5",
        "psa5",
        "psa6",
        "bgs8_5",
        "cgc6",
        "cgc8",
        "cgc7_5",
        "cgc5_5",
        "cgc7",
        "bgs3_5",
        "cgc4_5"
      ],
      "dateRangeStart": "2026-05-13T00:00:00.000Z",
      "dateRangeEnd": "2026-12-23T00:00:00.000Z"
    }
  },
  "metadata": {
    "total": 1,
    "count": 1,
    "limit": 1,
    "offset": 0,
    "hasMore": false,
    "language": "english",
    "includes": {
      "priceHistory": false,
      "ebayData": true,
      "cardmarketData": false
    },
    "historyWindow": {
      "days": 3,
      "from": "2026-12-21",
      "to": "2026-12-24",
      "maxDataPoints": 30,
      "granularityNote": "Data points limited to 30. Use ?maxDataPoints=N for higher granularity (plan limits apply)."
    },
    "apiCallsConsumed": {
      "total": 2,
      "breakdown": {
        "cards": 1,
        "history": 0,
        "ebay": 1,
        "cardmarket": 0
      },
      "costPerCard": 2
    },
    "planRestrictions": {
      "message": "Free plan limited to 3 days of historical data. Upgrade to API plan for full history access.",
      "limitedTo": "3 days",
      "maxDataPoints": 30
    }
  }
};
const capturedReleases = {
  "data": [
    {
      "id": "000000000000000000000001",
      "tcgPlayerId": "swsh09-brilliant-stars",
      "tcgPlayerNumericId": 2948,
      "name": "SWSH09: Brilliant Stars",
      "series": "Sword & Shield",
      "releaseDate": "2022-02-25T00:00:00.000Z",
      "cardCount": 206,
      "priceGuideUrl": "https://www.tcgplayer.com/search/product?productLineName=Pokemon&setName=SWSH09%3A%20Brilliant%20Stars",
      "hasPriceGuide": true,
      "noPriceGuideReason": null,
      "imageCdnUrl": "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      "imageCdnUrl200": "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      "imageCdnUrl400": "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      "imageCdnUrl800": "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      "imageUrl": "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      "createdAt": "2026-01-19T14:16:06.585Z",
      "updatedAt": "2026-12-24T12:12:59.745Z"
    },
    {
      "id": "000000000000000000000002",
      "tcgPlayerId": "swsh09-brilliant-stars-trainer-gallery",
      "tcgPlayerNumericId": 3020,
      "name": "SWSH09: Brilliant Stars Trainer Gallery",
      "series": "Sword & Shield",
      "releaseDate": "2022-02-25T00:00:00.000Z",
      "cardCount": 30,
      "priceGuideUrl": "https://www.tcgplayer.com/search/product?productLineName=Pokemon&setName=SWSH09%3A%20Brilliant%20Stars%20Trainer%20Gallery",
      "hasPriceGuide": true,
      "noPriceGuideReason": null,
      "imageCdnUrl": "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      "imageCdnUrl200": "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      "imageCdnUrl400": "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      "imageCdnUrl800": "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      "imageUrl": "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      "createdAt": "2026-01-19T14:16:06.652Z",
      "updatedAt": "2026-12-24T12:03:11.376Z"
    }
  ],
  "metadata": {
    "total": 2,
    "count": 2,
    "limit": 3,
    "offset": 0,
    "hasMore": false,
    "language": "english",
    "apiCallsConsumed": {
      "total": 1,
      "breakdown": {
        "sets": 1
      }
    }
  }
};
// Original approved request without member certification number or specimen image URL.
const capturedInput = {
  "title": "2022 Charizard",
  "category": "pokemon",
  "lookupVersion": "ppt-dated-sales-v3",
  "grade": "10",
  "condition": "mint",
  "certificationCompany": "PSA",
  "itemDetails": "{\"cardName\":\"Charizard\",\"cardNumber\":\"154\",\"cardType\":\"V\",\"editionEra\":\"Sword & Shield\",\"finish\":\"Full Art\",\"isGraded\":\"yes\",\"language\":\"English\",\"quantity\":\"1\",\"setName\":\"Pokemon Sword & Shield\",\"shippingAvailable\":\"yes\",\"year\":\"2022\"}",
  "itemType": "single_card",
  "visualProvider": "openai"
};

const capturedSelected = { id: 263873, tcgPlayerId: 263873, name: 'Charizard V (Alternate Full Art)',
  number: '154/172', cardNumber: '154/172', set: { id: 2948, name: 'SWSH09: Brilliant Stars' },
  setId: 2948, setName: 'SWSH09: Brilliant Stars', language: 'english' };
const boundDetail = (selected: Record<string, unknown> = capturedSelected,
  row: Record<string, unknown> = capturedPayload.data, responseLanguage: unknown = capturedPayload.metadata.language,
  item = capturedInput) => detail(item, selected, row, capturedReleases.data, responseLanguage);
const frozen = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
};

describe('captured API detail response language and ID namespaces', () => {
  it('admits the FULL captured API response against public selected identity without rewriting originals', () => {
    const originals = frozen(structuredClone({ payload: capturedPayload, selected: capturedSelected,
      releases: capturedReleases, input: capturedInput }));
    const before = JSON.stringify(originals);
    expect(detail(originals.input, originals.selected, originals.payload.data, originals.releases.data,
      originals.payload.metadata.language)).toEqual([]);
    expect(JSON.stringify(originals)).toBe(before);
    expect(Object.hasOwn(originals.payload.data, 'language')).toBe(false);
    expect(originals.payload.data.id).toBe('0123456789abcdef01234567');
    expect(originals.payload.data.tcgPlayerId).toBe('263873');
    expect(originals.payload.data.name).toBe('Charizard V (Alternate Full Art)');
    expect(originals.payload.data.prices.primaryPrinting).toBe('Holofoil');
    expect(originals.payload.data.ebay.salesByGrade.psa10).toMatchObject({ count: 806,
      averagePrice: 774.2365205479452, medianPrice: 753.77, minPrice: 420, maxPrice: 1080.3 });
    expect(originals.payload.data.ebay).not.toHaveProperty('soldListings');
  });
  it('binds missing detail language from independent response metadata with numeric IDs isolated', () => {
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, id: 263873 })).toEqual([]);
  });
  it('uses the existing semantic English label equivalence for response language', () => {
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, id: 263873 }, 'English (US)')).toEqual([]);
  });
  it('retains explicit coherent detail language without requiring response metadata for legacy callers', () => {
    expect(detail(capturedInput, capturedSelected, { ...capturedPayload.data, language: 'English' },
      capturedReleases.data)).toEqual([]);
  });
  it('treats the valid Mongo ID as separate from the coherent TCGplayer numeric ID', () => {
    expect(assess(capturedInput, capturedPayload.data, capturedReleases.data).exactIdentity).toBe(true);
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, language: 'English' })).toEqual([]);
  });
  it('allows coherent API-only database ID legacy selected/detail pairs', () => {
    const { tcgPlayerId: _publicId, ...databaseOnly } = capturedPayload.data;
    expect(detail(capturedInput, databaseOnly, { ...databaseOnly }, capturedReleases.data)).toEqual([]);
  });
  it('requires release facts even for database-only identity', () => {
    const { tcgPlayerId: _publicId, ...databaseOnly } = capturedPayload.data;
    expect(detail(capturedInput, databaseOnly, { ...databaseOnly }, capturedReleases.data)).toEqual([]);
    expect(detail(capturedInput, databaseOnly, { ...databaseOnly })).toContain('setMetadata');
  });
  it.each([undefined, null, '', 'Other', 'Unknown', {}, [], ['english'], true, 263873, NaN])(
    'holds missing/malformed response language %j when selected language would otherwise vanish', responseLanguage => {
      expect(detail(capturedInput, capturedSelected, { ...capturedPayload.data, id: 263873 },
        capturedReleases.data, responseLanguage)).toContain('language');
    });
  it.each(['japanese', 'French', 'not english'])('holds independent opposing response language %s', responseLanguage => {
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, id: 263873, language: 'English' },
      responseLanguage)).toContain('language');
  });
  it.each([{ language: 'Japanese' }, { rawMetadata: { language: 'Japanese' } },
    { rawMetadata: { cardLanguage: 'Japanese' } },
    { rawMetadata: { itemSpecifics: [{ name: 'Language', value: 'English', values: ['Japanese'] }] } },
    { language: {} }, { rawMetadata: { language: {} } }])(
    'does not use bound English metadata to erase opposing/malformed detail originals %j', patch => {
      expect(boundDetail(capturedSelected, { ...capturedPayload.data, id: 263873, ...patch })).toContain('language');
    });
  it.each([{ language: 'Japanese' }, { rawMetadata: { language: 'Japanese' } },
    { rawMetadata: { cardLanguage: 'Japanese' } }, { rawMetadata: { language: {} } }])(
    'validates response language against every selected original %j', patch => {
      expect(boundDetail({ ...capturedSelected, ...patch }, { ...capturedPayload.data, id: 263873 })).toContain('language');
    });
  it.each([{ language: 'Japanese' }, { rawMetadata: { language: 'Japanese' } }])(
    'validates response language independently against target originals %j', patch => {
      const item = { ...capturedInput, itemDetails: JSON.stringify({ ...JSON.parse(capturedInput.itemDetails), ...patch }) };
      expect(boundDetail({ ...capturedSelected, language: undefined }, { ...capturedPayload.data, id: 263873 },
        'english', item)).toContain('language');
    });
  it('checks independent language in target/selected/detail titles using the semantic owner', () => {
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, id: 263873, title: 'Japanese Charizard V' })).toContain('language');
    expect(boundDetail({ ...capturedSelected, title: 'Japanese Charizard V' }, { ...capturedPayload.data, id: 263873 })).toContain('language');
    expect(boundDetail({ ...capturedSelected, language: undefined }, { ...capturedPayload.data, id: 263873 }, 'english',
      { ...capturedInput, title: '2022 Japanese Charizard' })).toContain('language');
  });
  it('requires known selected Mongo IDs to agree independently of matching public IDs', () => {
    const selected = { ...capturedSelected, id: capturedPayload.data.id };
    const row = { ...capturedPayload.data, language: 'English' };
    expect(boundDetail(selected, row)).toEqual([]);
    expect(boundDetail(selected, { ...row, id: 'abcdef0123456789abcdef01' })).toContain('catalogId');
    expect(agree([selected, { ...selected, id: 'abcdef0123456789abcdef01' }])).toBe(false);
  });
  it('compares database ID hexadecimal spelling case-insensitively within its namespace', () => {
    expect(boundDetail({ ...capturedSelected, id: capturedPayload.data.id.toUpperCase() },
      { ...capturedPayload.data, language: 'English' })).toEqual([]);
  });
  it.each([999, '263873.0', '2.63873e5', '0263873', '263873oops', '696f650067063f37df81efcg', {}, [], true,
    263873.5, 0, -1, NaN, Infinity, ''])('holds opposing/malformed generic ID aliases %j even with a valid public ID', id => {
    const row = { ...capturedPayload.data, language: 'English', id };
    expect(assess(capturedInput, row, capturedReleases.data).failingDimensions).toContain('catalogId');
    expect(boundDetail(capturedSelected, row)).toContain('catalogId');
    expect(agree([row])).toBe(false);
  });
  it.each([999, '263873.0', '2.63873e5', '0263873', '263873oops', '0123456789abcdef01234567', {}, [], true,
    263873.5, 0, -1, NaN, Infinity, ''])('holds opposing/malformed public ID aliases %j despite a valid database ID', tcgPlayerId => {
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, language: 'English', tcgPlayerId })).toContain('catalogId');
  });
  it('does not infer missing public IDs from a database namespace for a public selection', () => {
    expect(boundDetail(capturedSelected, { ...capturedPayload.data, tcgPlayerId: undefined,
      language: 'English' })).toContain('catalogId');
  });
});

describe('Regular base-card type remains distinct from enhanced mechanics', () => {
  const baseTarget = { title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7 English', category: 'pokemon',
    itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10', cardType: 'Regular', setName: 'Call of Legends', finish: 'Holo', language: 'English', year: '2011' }) };
  const baseCard = { tcgPlayerId: '88629', name: 'Rayquaza (Shiny)', cardNumber: 'SL10', cardType: 'Regular', setName: 'Call of Legends', language: 'English', year: '2011' };
  it('matches independently coherent Regular target and provider facts without mutation', () => {
    const before = JSON.stringify([baseTarget, baseCard]);
    expect(assess(baseTarget, baseCard)).toMatchObject({ exactIdentity: true, failingDimensions: [] });
    expect(detail(baseTarget, baseCard, { ...baseCard, prices: { primaryPrinting: 'Holofoil' } }, [], 'english')).toEqual([]);
    expect(JSON.stringify([baseTarget, baseCard])).toBe(before);
  });
  it.each([
    { cardType: 'GX' }, { mechanic: 'GX' }, { name: 'Rayquaza GX (Shiny)' },
    { rawMetadata: { cardType: 'GX' } }, { cardType: 'Regular GX' },
  ])('holds an independently enhanced or mixed provider mechanic %j', patch => {
    expect(assess(baseTarget, { ...baseCard, ...patch }).exactIdentity).toBe(false);
  });
  it('does not convert an enhanced V target into Regular', () => {
    expect(assess(input, { ...card, cardType: 'Regular' }, sets).exactIdentity).toBe(false);
  });
});
