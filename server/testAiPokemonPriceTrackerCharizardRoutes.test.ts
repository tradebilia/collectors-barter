// @vitest-environment jsdom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync, writeFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const offline = vi.hoisted(() => ({
  fetch: vi.fn(),
  denied: [] as string[],
  mutate: vi.fn(),
  summary: vi.fn(),
  db: vi.fn(() => {
    throw new Error("Charizard fixtures forbid database access");
  }),
  model: vi.fn(() => {
    throw new Error("Charizard fixtures forbid model calls");
  }),
}));
vi.mock("./db", () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock("./_core/llm", () => ({ invokeLLM: offline.model }));
vi.mock("../client/src/lib/trpc", () => ({
  trpc: {
    testAI: new Proxy(
      {},
      {
        get: () => ({
          useQuery: () => ({
            data: undefined,
            error: null,
            isFetching: false,
            isLoading: false,
          }),
          useMutation: () => ({ mutate: offline.mutate, isPending: false }),
        }),
      }
    ),
  },
}));
import { testAIRouter } from "./testAIRouter";
import { DataColumn } from "../client/src/pages/TestAI";
import {
  POKEMON_PRICE_TRACKER_QUERY_VERSION,
  pokemonPriceTrackerReferenceFields,
} from "../shared/testAiPokemonPriceTracker";
import { sourceRequestDisplayData } from "../shared/testAiSourceDisplay";
import type { NormalizedEvidenceSummary } from "../shared/testAiEvidenceNormalization";

type Row = Record<string, any>;
type Side = "left" | "right";
const ORIGIN = "https://www.pokemonpricetracker.com";
const API_KEY = "offline-charizard-key";
const PHOTO = "https://controlled.example.test/charizard-target-front.png";
// Original request's identity facts and original title; certification number and
// user/upload identifiers are intentionally omitted. The photo is controlled.
const TARGET = {
  title: "2022 Charizard",
  category: "pokemon",
  lookupVersion: "ppt-catalog-identity-v4",
  grade: "10",
  condition: "mint",
  certificationCompany: "PSA",
  itemType: "single_card",
  itemDetails: JSON.stringify({
    cardName: "Charizard",
    cardNumber: "154",
    cardType: "V",
    editionEra: "Sword & Shield",
    finish: "Full Art",
    isGraded: "yes",
    language: "English",
    quantity: "1",
    setName: "Pokemon Sword & Shield",
    shippingAvailable: "yes",
    year: "2022",
  }),
  imageUrl: PHOTO,
  visualProvider: "openai" as const,
};
// Captured external API payloads, retained verbatim except irrelevant Mongo object IDs.
// Public HTML is intentionally not copied: only the minimal verified props below.
const BROAD: Row = {
  data: [
    {
      tcgPlayerId: "147234",
      setId: 1528,
      setName: "Jumbo Cards",
      name: "Ho-Oh BREAK - XY154 (XY Black Star Promo)",
      cardNumber: "XY154",
      totalSetNumber: null,
      rarity: "Promo",
      cardType: "Pokemon",
      pokedexNumbers: [250],
      hp: "150",
      stage: "BREAK Evolution",
      attacks: [
        "[2RRR] Shining Flame (160)\r\n<br>This Pokémon can't use Shining Flame during your next turn.",
      ],
      weakness: null,
      resistance: null,
      retreatCost: null,
      artist: "5ban Graphics",
      pokemonType: "Fire",
      energyType: ["Fire"],
      flavorText: null,
      tcgPlayerUrl: "https://www.tcgplayer.com/product/147234",
      prices: {
        market: 18.27,
        low: 4,
        sellers: 11,
        listings: 11,
        recentSales: 0,
        primaryPrinting: "Holofoil",
        lastUpdated: "2026-12-24T12:06:10.793Z",
        variants: {
          Holofoil: {
            "Near Mint Holofoil": {
              price: 18.27,
              listings: null,
              priceString: "$18.27",
              lastUpdated: "2026-12-24T12:06:10.793Z",
            },
          },
        },
      },
      imageCdnUrl:
        "https://tcgplayer-cdn.tcgplayer.com/product/147234_in_800x800.jpg",
      imageCdnUrl200:
        "https://tcgplayer-cdn.tcgplayer.com/product/147234_in_200x200.jpg",
      imageCdnUrl400:
        "https://tcgplayer-cdn.tcgplayer.com/product/147234_in_400x400.jpg",
      imageCdnUrl800:
        "https://tcgplayer-cdn.tcgplayer.com/product/147234_in_800x800.jpg",
      imageUrl:
        "https://tcgplayer-cdn.tcgplayer.com/product/147234_in_200x200.jpg",
      needsDetailedScrape: false,
      dataCompleteness: "complete",
      lastScrapedAt: "2026-12-24T12:06:10.793Z",
      createdAt: "2026-01-20T11:27:42.405Z",
      updatedAt: "2026-12-24T12:06:31.086Z",
      variants: {
        Holofoil: {
          printing: "Holofoil",
          marketPrice: 18.27,
          lowPrice: 4,
          conditionUsed: "Near Mint Holofoil",
        },
      },
      printingsAvailable: ["Holofoil"],
      externalCatalogId: null,
    },
    {
      tcgPlayerId: "253421",
      setId: 1528,
      setName: "Jumbo Cards",
      name: "Dragonite V - SWSH154",
      cardNumber: "SWSH154",
      totalSetNumber: null,
      rarity: "Promo",
      cardType: "Pokemon",
      pokedexNumbers: [149],
      hp: "230",
      stage: "Basic",
      attacks: [
        "[2] Shred (50)\r\n<br>This attack's damage isn't affected by any effects on your opponent's Active Pokémon.",
        "[WWL] Dragon Gale (250)\r\n<br>This attack also does 20 damage to each of your Benched Pokémon. <em>(Don't apply Weakness and Resistance for Benched Pokémon.)</em>",
      ],
      weakness: null,
      resistance: null,
      retreatCost: "3",
      artist: "Saki Hayashiro",
      pokemonType: "Dragon",
      energyType: ["Dragon"],
      flavorText: null,
      tcgPlayerUrl: "https://www.tcgplayer.com/product/253421",
      prices: {
        market: 6.12,
        low: 3,
        sellers: 25,
        listings: 27,
        recentSales: 0,
        primaryPrinting: "Holofoil",
        lastUpdated: "2026-12-24T12:06:10.793Z",
        variants: {
          Holofoil: {
            "Near Mint Holofoil": {
              price: 6.12,
              listings: null,
              priceString: "$6.12",
              lastUpdated: "2026-12-24T12:06:10.793Z",
            },
          },
        },
      },
      imageCdnUrl:
        "https://tcgplayer-cdn.tcgplayer.com/product/253421_in_800x800.jpg",
      imageCdnUrl200:
        "https://tcgplayer-cdn.tcgplayer.com/product/253421_in_200x200.jpg",
      imageCdnUrl400:
        "https://tcgplayer-cdn.tcgplayer.com/product/253421_in_400x400.jpg",
      imageCdnUrl800:
        "https://tcgplayer-cdn.tcgplayer.com/product/253421_in_800x800.jpg",
      imageUrl:
        "https://tcgplayer-cdn.tcgplayer.com/product/253421_in_200x200.jpg",
      needsDetailedScrape: false,
      dataCompleteness: "complete",
      lastScrapedAt: "2026-12-24T12:06:10.793Z",
      createdAt: "2026-01-20T11:27:41.075Z",
      updatedAt: "2026-12-24T12:06:23.470Z",
      variants: {
        Holofoil: {
          printing: "Holofoil",
          marketPrice: 6.12,
          lowPrice: 3,
          conditionUsed: "Near Mint Holofoil",
        },
      },
      printingsAvailable: ["Holofoil"],
      externalCatalogId: null,
    },
    {
      tcgPlayerId: "247298",
      setId: 2545,
      setName: "SWSH: Sword & Shield Promo Cards",
      name: "Dragonite V - SWSH154",
      cardNumber: "SWSH154",
      totalSetNumber: null,
      rarity: "Promo",
      cardType: "Pokemon",
      pokedexNumbers: [149],
      hp: "230",
      stage: "Basic",
      attacks: [
        "[2] Shred (50)\r\n<br>This attack's damage isn't affected by any effects on your opponent's Active Pokemon.",
        "[WWL] Dragon Gale (250)\r\n<br>This attack also does 20 damage to each of your Benched Pokemon. <em>(Don't apply Weakness and Resistance for Benched Pokemon.)</em>",
      ],
      weakness: "None",
      resistance: "None",
      retreatCost: "3",
      artist: "Saki Hayashiro",
      pokemonType: "Dragon",
      energyType: ["Dragon"],
      flavorText: null,
      tcgPlayerUrl: "https://www.tcgplayer.com/product/247298",
      prices: {
        market: 6.46,
        low: 2,
        sellers: 186,
        listings: 202,
        recentSales: 0,
        primaryPrinting: "Holofoil",
        lastUpdated: "2026-12-24T12:03:59.921Z",
        variants: {
          Holofoil: {
            "Near Mint Holofoil": {
              price: 6.46,
              listings: null,
              priceString: "$6.46",
              lastUpdated: "2026-12-24T12:03:59.921Z",
            },
          },
        },
      },
      imageCdnUrl:
        "https://tcgplayer-cdn.tcgplayer.com/product/247298_in_800x800.jpg",
      imageCdnUrl200:
        "https://tcgplayer-cdn.tcgplayer.com/product/247298_in_200x200.jpg",
      imageCdnUrl400:
        "https://tcgplayer-cdn.tcgplayer.com/product/247298_in_400x400.jpg",
      imageCdnUrl800:
        "https://tcgplayer-cdn.tcgplayer.com/product/247298_in_800x800.jpg",
      imageUrl:
        "https://tcgplayer-cdn.tcgplayer.com/product/247298_in_200x200.jpg",
      needsDetailedScrape: false,
      dataCompleteness: "complete",
      lastScrapedAt: "2026-12-24T12:03:59.921Z",
      createdAt: "2026-01-20T11:22:19.339Z",
      updatedAt: "2026-12-24T12:04:14.209Z",
      variants: {
        Holofoil: {
          printing: "Holofoil",
          marketPrice: 6.46,
          lowPrice: 2,
          conditionUsed: "Near Mint Holofoil",
        },
      },
      printingsAvailable: ["Holofoil"],
      externalCatalogId: "swshp-SWSH154",
    },
  ],
  metadata: {
    total: 313,
    count: 3,
    limit: 3,
    offset: 0,
    hasMore: true,
    language: "english",
    includes: { priceHistory: false, ebayData: false, cardmarketData: false },
    historyWindow: {
      days: 3,
      from: "2026-12-21",
      to: "2026-12-24",
      maxDataPoints: 30,
      granularityNote:
        "Data points limited to 30. Use ?maxDataPoints=N for higher granularity (plan limits apply).",
    },
    apiCallsConsumed: {
      total: 3,
      breakdown: { cards: 3, history: 0, ebay: 0, cardmarket: 0 },
      costPerCard: 1,
    },
    planRestrictions: {
      message:
        "Free plan limited to 3 days of historical data. Upgrade to API plan for full history access.",
      limitedTo: "3 days",
      maxDataPoints: 30,
    },
  },
};
const FALLBACK: Row = {
  data: [],
  metadata: {
    total: 0,
    count: 0,
    limit: 3,
    offset: 0,
    hasMore: false,
    language: "english",
    includes: { priceHistory: false, ebayData: false, cardmarketData: false },
    historyWindow: {
      days: 3,
      from: "2026-12-21",
      to: "2026-12-24",
      maxDataPoints: 30,
      granularityNote:
        "Data points limited to 30. Use ?maxDataPoints=N for higher granularity (plan limits apply).",
    },
    apiCallsConsumed: {
      total: 3,
      breakdown: { cards: 3, history: 0, ebay: 0, cardmarket: 0 },
      costPerCard: 1,
    },
    planRestrictions: {
      message:
        "Free plan limited to 3 days of historical data. Upgrade to API plan for full history access.",
      limitedTo: "3 days",
      maxDataPoints: 30,
    },
  },
};
const RELEASES: Row = {
  data: [
    {
      tcgPlayerId: "swsh09-brilliant-stars",
      tcgPlayerNumericId: 2948,
      name: "SWSH09: Brilliant Stars",
      series: "Sword & Shield",
      releaseDate: "2022-02-25T00:00:00.000Z",
      cardCount: 206,
      priceGuideUrl:
        "https://www.tcgplayer.com/search/product?productLineName=Pokemon&setName=SWSH09%3A%20Brilliant%20Stars",
      hasPriceGuide: true,
      noPriceGuideReason: null,
      imageCdnUrl:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      imageCdnUrl200:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      imageCdnUrl400:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      imageCdnUrl800:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      imageUrl:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/2948SWSH09BrilliantStars.png",
      createdAt: "2026-01-19T14:16:06.585Z",
      updatedAt: "2026-12-24T12:12:59.745Z",
    },
    {
      tcgPlayerId: "swsh09-brilliant-stars-trainer-gallery",
      tcgPlayerNumericId: 3020,
      name: "SWSH09: Brilliant Stars Trainer Gallery",
      series: "Sword & Shield",
      releaseDate: "2022-02-25T00:00:00.000Z",
      cardCount: 30,
      priceGuideUrl:
        "https://www.tcgplayer.com/search/product?productLineName=Pokemon&setName=SWSH09%3A%20Brilliant%20Stars%20Trainer%20Gallery",
      hasPriceGuide: true,
      noPriceGuideReason: null,
      imageCdnUrl:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      imageCdnUrl200:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      imageCdnUrl400:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      imageCdnUrl800:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      imageUrl:
        "https://tcgplayer-cdn.tcgplayer.com/set_icon/3020SWSH09BrilliantStarsTrainerGallery.png",
      createdAt: "2026-01-19T14:16:06.652Z",
      updatedAt: "2026-12-24T12:03:11.376Z",
    },
  ],
  metadata: {
    total: 2,
    count: 2,
    limit: 3,
    offset: 0,
    hasMore: false,
    language: "english",
    apiCallsConsumed: { total: 1, breakdown: { sets: 1 } },
  },
};
const EXACT: Row = {
  data: {
    tcgPlayerId: "263873",
    setId: 2948,
    setName: "SWSH09: Brilliant Stars",
    name: "Charizard V (Alternate Full Art)",
    cardNumber: "154/172",
    totalSetNumber: null,
    rarity: "Ultra Rare",
    cardType: "Pokemon",
    pokedexNumbers: [6],
    hp: "220",
    stage: "Basic",
    attacks: [
      "[1RR] Incinerate (90)\r\n<br>Before doing damage, discard all Pokemon Tools from your opponent's Active Pokemon.",
      "[1RRR] Heat Blast (180)",
    ],
    weakness: "Wx2",
    resistance: "None",
    retreatCost: "2",
    artist: "Ryota Murayama",
    pokemonType: "Fire",
    energyType: ["Fire"],
    flavorText: null,
    tcgPlayerUrl: "https://www.tcgplayer.com/product/263873",
    prices: {
      market: 258.42,
      low: 160,
      sellers: 73,
      listings: 90,
      recentSales: 0,
      primaryPrinting: "Holofoil",
      lastUpdated: "2026-12-24T12:03:10.799Z",
      variants: {
        Holofoil: {
          "Near Mint Holofoil": {
            price: 258.42,
            listings: null,
            priceString: "$258.42",
            lastUpdated: "2026-12-24T12:03:10.799Z",
          },
        },
      },
    },
    imageCdnUrl:
      "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_800x800.jpg",
    imageCdnUrl200:
      "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_200x200.jpg",
    imageCdnUrl400:
      "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_400x400.jpg",
    imageCdnUrl800:
      "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_800x800.jpg",
    imageUrl:
      "https://tcgplayer-cdn.tcgplayer.com/product/263873_in_200x200.jpg",
    needsDetailedScrape: false,
    dataCompleteness: "complete",
    lastScrapedAt: "2026-12-24T12:03:10.799Z",
    createdAt: "2026-01-20T11:20:32.546Z",
    updatedAt: "2026-12-24T12:03:15.775Z",
    variants: {
      Holofoil: {
        printing: "Holofoil",
        marketPrice: 258.42,
        lowPrice: 160,
        conditionUsed: "Near Mint Holofoil",
      },
    },
    printingsAvailable: ["Holofoil"],
    externalCatalogId: "swsh9-154",
    ebay: {
      updatedAt: "2026-12-24T15:00:41.683Z",
      lastScrapedDate: "2026-12-24T15:00:41.683Z",
      lastEbayCheck: "2026-12-24T15:00:41.683Z",
      salesByGrade: {
        psa8: {
          count: 48,
          totalValue: 10265.8,
          averagePrice: 228.12888888888887,
          medianPrice: 230,
          minPrice: 117.6,
          maxPrice: 309.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.666Z",
          lastSaleDate: "2026-12-15T00:00:00.000Z",
          smartMarketPrice: {
            price: 201.25,
            confidence: "high",
            method: "30day_filtered_weighted",
            daysUsed: 30,
          },
          salesBySource: { ebay: 39, fanatics: 9 },
          labels: null,
        },
        psa10: {
          count: 806,
          totalValue: 565192.66,
          averagePrice: 774.2365205479452,
          medianPrice: 753.77,
          minPrice: 420,
          maxPrice: 1080.3,
          marketPrice7Day: 689.2758333333333,
          marketPriceMedian7Day: 688.995,
          dailyVolume7Day: 1.7142857142857142,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.667Z",
          lastSaleDate: "2026-12-23T00:00:00.000Z",
          smartMarketPrice: {
            price: 684.5,
            confidence: "high",
            method: "7day_filtered_weighted",
            daysUsed: 7,
          },
          salesBySource: { ebay: 642, fanatics: 164 },
          labels: null,
        },
        psa9: {
          count: 482,
          totalValue: 132170.48,
          averagePrice: 284.85017241379313,
          medianPrice: 284.99,
          minPrice: 150,
          maxPrice: 410,
          marketPrice7Day: 253.58571428571426,
          marketPriceMedian7Day: 257.51,
          dailyVolume7Day: 1,
          marketTrend: "stable",
          lastMarketUpdate: "2026-12-24T15:00:41.668Z",
          lastSaleDate: "2026-12-23T00:00:00.000Z",
          smartMarketPrice: {
            price: 253.75,
            confidence: "high",
            method: "7day_filtered_weighted",
            daysUsed: 7,
          },
          salesBySource: { ebay: 392, fanatics: 90 },
          labels: null,
        },
        cgc9_5: {
          count: 16,
          totalValue: 5202.65,
          averagePrice: 325.165625,
          medianPrice: 313.5,
          minPrice: 216,
          maxPrice: 485,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "stable",
          lastMarketUpdate: "2026-12-24T15:00:41.668Z",
          lastSaleDate: "2026-12-04T00:00:00.000Z",
          smartMarketPrice: {
            price: 230.96,
            confidence: "medium",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { ebay: 8, fanatics: 8 },
          labels: null,
        },
        cgc10: {
          count: 131,
          totalValue: 48312.43,
          averagePrice: 420.10808695652173,
          medianPrice: 405,
          minPrice: 186,
          maxPrice: 780,
          marketPrice7Day: 503.405,
          marketPriceMedian7Day: 503.405,
          dailyVolume7Day: 0.2857142857142857,
          marketTrend: "stable",
          lastMarketUpdate: "2026-12-24T15:00:41.670Z",
          lastSaleDate: "2026-12-21T00:00:00.000Z",
          smartMarketPrice: {
            price: 323.15,
            confidence: "medium",
            method: "14day_filtered_weighted",
            daysUsed: 14,
          },
          salesBySource: { ebay: 78, fanatics: 53 },
          labels: {
            gemMint: {
              count: 73,
              totalValue: 28163.78,
              averagePrice: 385.805205479452,
              medianPrice: 389.99,
              minPrice: 186,
              maxPrice: 549,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: "up",
              lastMarketUpdate: "2026-12-24T15:00:41.670Z",
              lastSaleDate: "2026-12-15T00:00:00.000Z",
              smartMarketPrice: {
                price: 337.5,
                confidence: "medium",
                method: "30day_filtered_weighted",
                daysUsed: 30,
              },
              salesBySource: { ebay: 28, fanatics: 45 },
              labels: null,
            },
            pristine: {
              count: 25,
              totalValue: 22028.17,
              averagePrice: 881.1267999999999,
              medianPrice: 870,
              minPrice: 444,
              maxPrice: 1250,
              marketPrice7Day: 675,
              marketPriceMedian7Day: 675,
              dailyVolume7Day: 0.14285714285714285,
              marketTrend: "down",
              lastMarketUpdate: "2026-12-24T15:00:41.670Z",
              lastSaleDate: "2026-12-21T00:00:00.000Z",
              smartMarketPrice: {
                price: 675,
                confidence: "low",
                method: "30day_filtered_weighted",
                daysUsed: 30,
              },
              salesBySource: { ebay: 18, fanatics: 7 },
              labels: null,
            },
            unlabeled: {
              count: 33,
              totalValue: 12564.45,
              averagePrice: 405.3048387096774,
              medianPrice: 399.99,
              minPrice: 271.93,
              maxPrice: 576.16,
              marketPrice7Day: 331.81,
              marketPriceMedian7Day: 331.81,
              dailyVolume7Day: 0.14285714285714285,
              marketTrend: "down",
              lastMarketUpdate: "2026-12-24T15:00:41.670Z",
              lastSaleDate: "2026-12-19T00:00:00.000Z",
              smartMarketPrice: {
                price: 323.15,
                confidence: "medium",
                method: "30day_filtered_weighted",
                daysUsed: 30,
              },
              salesBySource: { ebay: 32, fanatics: 1 },
              labels: null,
            },
          },
        },
        cgc9: {
          count: 40,
          totalValue: 9981.09,
          averagePrice: 249.52725,
          medianPrice: 238.5,
          minPrice: 138,
          maxPrice: 399.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.670Z",
          lastSaleDate: "2026-12-14T04:26:38.000Z",
          smartMarketPrice: {
            price: 203.5,
            confidence: "medium",
            method: "30day_filtered_weighted",
            daysUsed: 30,
          },
          salesBySource: { ebay: 20, fanatics: 20 },
          labels: null,
        },
        tag9: {
          count: 8,
          totalValue: 2589,
          averagePrice: 323.625,
          medianPrice: 339.995,
          minPrice: 240.5,
          maxPrice: 400,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "stable",
          lastMarketUpdate: "2026-12-24T15:00:41.670Z",
          lastSaleDate: "2026-11-28T00:00:00.000Z",
          smartMarketPrice: {
            price: 269,
            confidence: "medium",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { ebay: 8 },
          labels: null,
        },
        tag10: {
          count: 18,
          totalValue: 14287.98,
          averagePrice: 793.7766666666666,
          medianPrice: 765,
          minPrice: 580,
          maxPrice: 1000,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-12-13T00:00:00.000Z",
          smartMarketPrice: {
            price: 605.5,
            confidence: "medium",
            method: "30day_filtered_weighted",
            daysUsed: 30,
          },
          salesBySource: { ebay: 18 },
          labels: {
            gemMint: {
              count: 9,
              totalValue: 6712.98,
              averagePrice: 745.8866666666667,
              medianPrice: 729.99,
              minPrice: 580,
              maxPrice: 1000,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: "down",
              lastMarketUpdate: "2026-12-24T15:00:41.671Z",
              lastSaleDate: "2026-12-13T00:00:00.000Z",
              smartMarketPrice: {
                price: 605.5,
                confidence: "low",
                method: "30day_filtered_weighted",
                daysUsed: 30,
              },
              salesBySource: { ebay: 9 },
              labels: null,
            },
            unlabeled: {
              count: 9,
              totalValue: 7575,
              averagePrice: 841.6666666666666,
              medianPrice: 850,
              minPrice: 700,
              maxPrice: 1000,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: "down",
              lastMarketUpdate: "2026-12-24T15:00:41.671Z",
              lastSaleDate: "2026-12-01T00:00:00.000Z",
              smartMarketPrice: {
                price: 730,
                confidence: "low",
                method: "90day_filtered_weighted",
                daysUsed: 90,
              },
              salesBySource: { ebay: 9 },
              labels: null,
            },
          },
        },
        bgs9: {
          count: 7,
          totalValue: 1549.9,
          averagePrice: 221.41428571428574,
          medianPrice: 222.5,
          minPrice: 110.4,
          maxPrice: 325,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-08-16T00:00:00.000Z",
          smartMarketPrice: {
            price: 222.5,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 1676,
          },
          salesBySource: { ebay: 3, fanatics: 4 },
          labels: null,
        },
        ace10: {
          count: 25,
          totalValue: 11247.87,
          averagePrice: 449.9148,
          medianPrice: 449.15,
          minPrice: 318.85,
          maxPrice: 558.87,
          marketPrice7Day: 337.98,
          marketPriceMedian7Day: 337.98,
          dailyVolume7Day: 0.2857142857142857,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-12-18T00:00:00.000Z",
          smartMarketPrice: {
            price: 303.54,
            confidence: "medium",
            method: "14day_filtered_weighted",
            daysUsed: 14,
          },
          salesBySource: { ebay: 25 },
          labels: null,
        },
        sgc9_5: {
          count: 5,
          totalValue: 1163.99,
          averagePrice: 232.798,
          medianPrice: 210,
          minPrice: 150,
          maxPrice: 324.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-12-13T00:00:00.000Z",
          smartMarketPrice: {
            price: 210,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 1473,
          },
          salesBySource: { ebay: 2, fanatics: 3 },
          labels: null,
        },
        psa7: {
          count: 10,
          totalValue: 2186.98,
          averagePrice: 218.698,
          medianPrice: 233.25,
          minPrice: 138,
          maxPrice: 276,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-12-16T00:00:00.000Z",
          smartMarketPrice: {
            price: 234.5,
            confidence: "medium",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { ebay: 8, fanatics: 2 },
          labels: null,
        },
        bgs9_5: {
          count: 19,
          totalValue: 6863,
          averagePrice: 403.70588235294116,
          medianPrice: 432,
          minPrice: 126,
          maxPrice: 600,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-12-14T00:00:00.000Z",
          smartMarketPrice: {
            price: 429,
            confidence: "medium",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { ebay: 13, fanatics: 6 },
          labels: null,
        },
        bgs8: {
          count: 2,
          totalValue: 429.25,
          averagePrice: 214.625,
          medianPrice: 214.625,
          minPrice: 173.5,
          maxPrice: 255.75,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.671Z",
          lastSaleDate: "2026-10-26T00:00:00.000Z",
          smartMarketPrice: {
            price: 214.62,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 193,
          },
          salesBySource: { ebay: 2 },
          labels: null,
        },
        bgs10: {
          count: 3,
          totalValue: 4749.99,
          averagePrice: 2374.995,
          medianPrice: 2374.995,
          minPrice: 2000,
          maxPrice: 2749.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-10-05T00:00:00.000Z",
          smartMarketPrice: {
            price: 2168.75,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 1326,
          },
          salesBySource: { ebay: 2, fanatics: 1 },
          labels: {
            blackLabel: {
              count: 1,
              totalValue: 50000,
              averagePrice: 50000,
              medianPrice: 50000,
              minPrice: 50000,
              maxPrice: 50000,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: null,
              lastMarketUpdate: "2026-12-24T15:00:41.671Z",
              lastSaleDate: "2026-06-16T00:00:00.000Z",
              smartMarketPrice: {
                price: 50000,
                confidence: "low",
                method: "all_filtered_weighted",
                daysUsed: 191,
              },
              salesBySource: { ebay: 1 },
              labels: null,
            },
            pristine: {
              count: 2,
              totalValue: 4749.99,
              averagePrice: 2374.995,
              medianPrice: 2374.995,
              minPrice: 2000,
              maxPrice: 2749.99,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: null,
              lastMarketUpdate: "2026-12-24T15:00:41.672Z",
              lastSaleDate: "2026-10-05T00:00:00.000Z",
              smartMarketPrice: {
                price: 2168.75,
                confidence: "low",
                method: "all_filtered_weighted",
                daysUsed: 147,
              },
              salesBySource: { ebay: 2 },
              labels: null,
            },
            unlabeled: {
              count: 1,
              totalValue: 372,
              averagePrice: 372,
              medianPrice: 372,
              minPrice: 372,
              maxPrice: 372,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: null,
              lastMarketUpdate: "2026-12-24T15:00:41.672Z",
              lastSaleDate: "2023-05-08T02:00:00.000Z",
              smartMarketPrice: {
                price: 372,
                confidence: "low",
                method: "all_filtered_weighted",
                daysUsed: 1326,
              },
              salesBySource: { fanatics: 1 },
              labels: null,
            },
          },
        },
        sgc10: {
          count: 3,
          totalValue: 1389.5,
          averagePrice: 463.1666666666667,
          medianPrice: 500,
          minPrice: 335,
          maxPrice: 554.5,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-10-25T00:00:00.000Z",
          smartMarketPrice: {
            price: 500,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 163,
          },
          salesBySource: { ebay: 3 },
          labels: {
            unlabeled: {
              count: 2,
              totalValue: 889.5,
              averagePrice: 444.75,
              medianPrice: 444.75,
              minPrice: 335,
              maxPrice: 554.5,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: null,
              lastMarketUpdate: "2026-12-24T15:00:41.672Z",
              lastSaleDate: "2026-10-25T00:00:00.000Z",
              smartMarketPrice: {
                price: 444.75,
                confidence: "low",
                method: "all_filtered_weighted",
                daysUsed: 163,
              },
              salesBySource: { ebay: 2 },
              labels: null,
            },
            gemMint: {
              count: 1,
              totalValue: 500,
              averagePrice: 500,
              medianPrice: 500,
              minPrice: 500,
              maxPrice: 500,
              marketPrice7Day: null,
              marketPriceMedian7Day: null,
              dailyVolume7Day: 0,
              marketTrend: null,
              lastMarketUpdate: "2026-12-24T15:00:41.672Z",
              lastSaleDate: "2026-08-07T00:00:00.000Z",
              smartMarketPrice: {
                price: 500,
                confidence: "low",
                method: "all_filtered_weighted",
                daysUsed: 139,
              },
              salesBySource: { ebay: 1 },
              labels: null,
            },
          },
        },
        tag8: {
          count: 1,
          totalValue: 265,
          averagePrice: 265,
          medianPrice: 265,
          minPrice: 265,
          maxPrice: 265,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-07-19T00:00:00.000Z",
          smartMarketPrice: {
            price: 265,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 158,
          },
          salesBySource: { ebay: 1 },
          labels: null,
        },
        psa3: {
          count: 1,
          totalValue: 173.81,
          averagePrice: 173.81,
          medianPrice: 173.81,
          minPrice: 173.81,
          maxPrice: 173.81,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-07-04T00:00:00.000Z",
          smartMarketPrice: {
            price: 173.81,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 173,
          },
          salesBySource: { ebay: 1 },
          labels: null,
        },
        cgc8_5: {
          count: 11,
          totalValue: 2447,
          averagePrice: 222.45454545454547,
          medianPrice: 240,
          minPrice: 79,
          maxPrice: 333,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-10-05T03:43:30.000Z",
          smartMarketPrice: {
            price: 240,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 1178,
          },
          salesBySource: { ebay: 2, fanatics: 9 },
          labels: null,
        },
        psa1: {
          count: 3,
          totalValue: 491.99,
          averagePrice: 163.99666666666667,
          medianPrice: 177.5,
          minPrice: 114.5,
          maxPrice: 199.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-11-25T00:00:00.000Z",
          smartMarketPrice: {
            price: 142.25,
            confidence: "low",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { ebay: 3 },
          labels: null,
        },
        ace9: {
          count: 10,
          totalValue: 2721.75,
          averagePrice: 272.175,
          medianPrice: 272.17999999999995,
          minPrice: 216.18,
          maxPrice: 319.35,
          marketPrice7Day: 219.87,
          marketPriceMedian7Day: 219.87,
          dailyVolume7Day: 0.14285714285714285,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-12-18T00:00:00.000Z",
          smartMarketPrice: {
            price: 219.87,
            confidence: "medium",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { ebay: 10 },
          labels: null,
        },
        tag8_5: {
          count: 1,
          totalValue: 253.04,
          averagePrice: 253.04,
          medianPrice: 253.04,
          minPrice: 253.04,
          maxPrice: 253.04,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-09-12T00:00:00.000Z",
          smartMarketPrice: {
            price: 215.08,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 103,
          },
          salesBySource: { ebay: 1 },
          labels: null,
        },
        psa5: {
          count: 2,
          totalValue: 472.98,
          averagePrice: 236.49,
          medianPrice: 236.49,
          minPrice: 224.99,
          maxPrice: 247.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-09-24T00:00:00.000Z",
          smartMarketPrice: {
            price: 219.62,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 94,
          },
          salesBySource: { ebay: 2 },
          labels: null,
        },
        psa6: {
          count: 2,
          totalValue: 375.55,
          averagePrice: 187.775,
          medianPrice: 187.775,
          minPrice: 135.55,
          maxPrice: 240,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.672Z",
          lastSaleDate: "2026-10-20T00:00:00.000Z",
          smartMarketPrice: {
            price: 187.78,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 94,
          },
          salesBySource: { ebay: 2 },
          labels: null,
        },
        bgs8_5: {
          count: 1,
          totalValue: 249.99,
          averagePrice: 249.99,
          medianPrice: 249.99,
          minPrice: 249.99,
          maxPrice: 249.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-09-30T00:00:00.000Z",
          smartMarketPrice: {
            price: 249.99,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 85,
          },
          salesBySource: { ebay: 1 },
          labels: null,
        },
        cgc6: {
          count: 2,
          totalValue: 360,
          averagePrice: 180,
          medianPrice: 180,
          minPrice: 168,
          maxPrice: 192,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-12-14T04:27:40.000Z",
          smartMarketPrice: {
            price: 168,
            confidence: "low",
            method: "90day_filtered_weighted",
            daysUsed: 90,
          },
          salesBySource: { fanatics: 2 },
          labels: null,
        },
        cgc8: {
          count: 4,
          totalValue: 938,
          averagePrice: 234.5,
          medianPrice: 228,
          minPrice: 132,
          maxPrice: 350,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "down",
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-09-28T03:19:33.000Z",
          smartMarketPrice: {
            price: 228,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 1326,
          },
          salesBySource: { fanatics: 4 },
          labels: null,
        },
        cgc7_5: {
          count: 1,
          totalValue: 210,
          averagePrice: 210,
          medianPrice: 210,
          minPrice: 210,
          maxPrice: 210,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-09-21T03:29:45.000Z",
          smartMarketPrice: {
            price: 210,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 94,
          },
          salesBySource: { fanatics: 1 },
          labels: null,
        },
        cgc5_5: {
          count: 1,
          totalValue: 206,
          averagePrice: 206,
          medianPrice: 206,
          minPrice: 206,
          maxPrice: 206,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-04-01T14:56:22.000Z",
          smartMarketPrice: {
            price: 206,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 267,
          },
          salesBySource: { fanatics: 1 },
          labels: null,
        },
        cgc7: {
          count: 3,
          totalValue: 488.99,
          averagePrice: 162.99666666666667,
          medianPrice: 170,
          minPrice: 144,
          maxPrice: 174.99,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: "up",
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-12-16T00:01:05.000Z",
          smartMarketPrice: {
            price: 170,
            confidence: "low",
            method: "30day_filtered_weighted",
            daysUsed: 30,
          },
          salesBySource: { fanatics: 2, ebay: 1 },
          labels: null,
        },
        bgs3_5: {
          count: 1,
          totalValue: 120,
          averagePrice: 120,
          medianPrice: 120,
          minPrice: 120,
          maxPrice: 120,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-12-01T00:00:00.000Z",
          smartMarketPrice: {
            price: 120,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 23,
          },
          salesBySource: { ebay: 1 },
          labels: null,
        },
        cgc4_5: {
          count: 1,
          totalValue: 165,
          averagePrice: 165,
          medianPrice: 165,
          minPrice: 165,
          maxPrice: 165,
          marketPrice7Day: null,
          marketPriceMedian7Day: null,
          dailyVolume7Day: 0,
          marketTrend: null,
          lastMarketUpdate: "2026-12-24T15:00:41.673Z",
          lastSaleDate: "2026-12-17T00:00:00.000Z",
          smartMarketPrice: {
            price: 165,
            confidence: "low",
            method: "all_filtered_weighted",
            daysUsed: 7,
          },
          salesBySource: { ebay: 1 },
          labels: null,
        },
      },
      smartPriceOutlierByGrade: {
        psa8: false,
        psa10: false,
        psa9: false,
        cgc9_5: false,
        cgc10: false,
        cgc9: false,
        tag9: false,
        tag10: false,
        bgs9: false,
        ace10: false,
        sgc9_5: false,
        psa7: false,
        bgs9_5: false,
        bgs8: false,
        bgs10: false,
        sgc10: false,
        tag8: false,
        psa3: false,
        cgc8_5: false,
        psa1: false,
        ace9: false,
        tag8_5: false,
        psa5: false,
        psa6: false,
        bgs8_5: false,
        cgc6: false,
        cgc8: false,
        cgc7_5: false,
        cgc5_5: false,
        cgc7: false,
        bgs3_5: false,
        cgc4_5: false,
      },
      salesVelocity: {
        dailyAverage: 4.633333333333334,
        weeklyAverage: 32.32558139534884,
        monthlyTotal: 139,
      },
      priceHistory: {
        psa8: {},
        psa10: {
          "2026-12-22": {
            average: 670,
            count: 2,
            totalValue: 1340,
            sevenDayAverage: 685.2506249999999,
            sevenDayVolumeAvg: 2.2857142857142856,
            sevenDayValueAvg: 1566.2871428571427,
            rollingWindow: null,
          },
          "2026-12-23": {
            average: 695,
            count: 2,
            totalValue: 1390,
            sevenDayAverage: 686.1881249999999,
            sevenDayVolumeAvg: 2.2857142857142856,
            sevenDayValueAvg: 1568.4299999999998,
            rollingWindow: null,
          },
        },
        psa9: {
          "2026-12-23": {
            average: 275,
            count: 1,
            totalValue: 275,
            sevenDayAverage: 255.1523076923077,
            sevenDayVolumeAvg: 1.8571428571428572,
            sevenDayValueAvg: 473.8542857142857,
            rollingWindow: null,
          },
        },
        cgc9_5: {},
        cgc10: {},
        cgc9: {},
        tag9: {},
        tag10: {},
        bgs9: {},
        ace10: {},
        sgc9_5: {},
        psa7: {},
        bgs9_5: {},
        bgs8: {},
        bgs10: {},
        sgc10: {},
        tag8: {},
        psa3: {},
        cgc8_5: {},
        psa1: {},
        ace9: {},
        tag8_5: {},
        psa5: {},
        psa6: {},
        bgs8_5: {},
        cgc6: {},
        cgc8: {},
        cgc7_5: {},
        cgc5_5: {},
        cgc7: {},
        bgs3_5: {},
        cgc4_5: {},
      },
      totalSales: 1669,
      totalValue: 877521.6700000002,
      gradesTracked: [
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
        "cgc4_5",
      ],
      dateRangeStart: "2026-05-13T00:00:00.000Z",
      dateRangeEnd: "2026-12-23T00:00:00.000Z",
    },
  },
  metadata: {
    total: 1,
    count: 1,
    limit: 1,
    offset: 0,
    hasMore: false,
    language: "english",
    includes: { priceHistory: false, ebayData: true, cardmarketData: false },
    historyWindow: {
      days: 3,
      from: "2026-12-21",
      to: "2026-12-24",
      maxDataPoints: 30,
      granularityNote:
        "Data points limited to 30. Use ?maxDataPoints=N for higher granularity (plan limits apply).",
    },
    apiCallsConsumed: {
      total: 2,
      breakdown: { cards: 1, history: 0, ebay: 1, cardmarket: 0 },
      costPerCard: 2,
    },
    planRestrictions: {
      message:
        "Free plan limited to 3 days of historical data. Upgrade to API plan for full history access.",
      limitedTo: "3 days",
      maxDataPoints: 30,
    },
  },
};
// Minimal safe props extracted from the captured public Next Flight record.
const PUBLIC_PROPS = {
  pokemonCards: [
    {
      id: "263873",
      name: "Charizard V (Alternate Full Art)",
      number: "154/172",
      set: { id: "2948", name: "SWSH09: Brilliant Stars" },
      language: "english",
    },
  ],
  totalPages: 1,
  currentPage: 1,
  searchName: "Charizard 154",
  language: "english",
};
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () =>
  testAIRouter.createCaller({
    user: { id: 1, role: "admin" } as any,
    req: { headers: {} } as any,
    res: {} as any,
  });
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function flight(props: unknown = PUBLIC_PROPS) {
  return `<html><script>self.__next_f.push(${JSON.stringify([1, `2:["$","$L2d",null,${JSON.stringify(props)}]\n`])})</script></html>`;
}
let root: Root | undefined,
  container: HTMLDivElement | undefined,
  client: QueryClient | undefined;
let broad: Row,
  fallback: Row,
  releases: Row,
  exact: Row,
  publicHtml: string,
  failure: number;
let publicQuery: string, language: string, searchName: string;
const paths = () =>
  offline.fetch.mock.calls.map(
    ([input]) =>
      new URL(
        typeof input === "object" && "url" in input ? input.url : String(input)
      ).pathname
  );
beforeEach(() => {
  vi.clearAllMocks();
  offline.denied.length = 0;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", API_KEY);
  vi.stubEnv("DATABASE_URL", "");
  broad = wire(BROAD);
  fallback = wire(FALLBACK);
  releases = wire(RELEASES);
  exact = wire(EXACT);
  publicHtml = flight();
  failure = 0;
  publicQuery = "Charizard 154";
  language = "english";
  searchName = "Charizard";
  offline.fetch.mockImplementation(
    async (input: string | URL | Request, init?: RequestInit) => {
      const href =
        typeof input === "object" && "url" in input ? input.url : String(input);
      try {
        const url = new URL(href),
          params = Object.fromEntries(url.searchParams);
        const request =
          typeof input === "object" && "url" in input ? input : undefined;
        expect(url.origin).toBe(ORIGIN);
        expect(url.hash).toBe("");
        expect(url.username).toBe("");
        expect(url.password).toBe("");
        expect(init?.method ?? request?.method ?? "GET").toBe("GET");
        expect(init?.body ?? null).toBeNull();
        const headers = new Headers(init?.headers ?? request?.headers);
        if (url.pathname.startsWith("/api/")) {
          expect(headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
          expect(headers.get("Accept")).toBe("application/json");
        }
        if (url.pathname === "/api/v2/cards") {
          if (params.set) {
            expect(params).toEqual({
              search: searchName,
              set: "Pokemon Sword & Shield",
              language,
              limit: "3",
            });
            return failure
              ? json({ error: "Controlled API failure" }, failure)
              : json(fallback);
          }
          expect(params).toEqual({ search: publicQuery, language, limit: "3" });
          return failure
            ? json({ error: "Controlled API failure" }, failure)
            : json(broad);
        }
        if (url.pathname === "/pokemon-prices") {
          expect(params).toEqual(
            language === "english"
              ? { name: publicQuery }
              : { name: publicQuery, language }
          );
          return new Response(publicHtml, {
            headers: { "Content-Type": "text/html" },
          });
        }
        if (url.pathname === "/api/v2/sets") {
          expect(params).toEqual({
            search: "SWSH09: Brilliant Stars",
            language,
            limit: "3",
          });
          return json(releases);
        }
        if (url.pathname === "/api/v2/cards/263873") {
          expect(params).toEqual({
            language,
            includeEbay: "true",
            includeHistory: "true",
            includeCardmarket: "true",
            days: "365",
          });
          return json(exact);
        }
        if (url.pathname === "/api/v2/population") {
          expect(params).toEqual({
            tcgPlayerId: "263873",
            language,
            limit: "1",
          });
          return json(
            {
              error: "Forbidden",
              message: "Population requires a Business or Enterprise plan.",
            },
            403
          );
        }
        throw new Error("Unconfigured HTTP request; live HTTP forbidden");
      } catch (error) {
        offline.denied.push(
          `${href}: ${error instanceof Error ? error.message : String(error)}`
        );
        throw error;
      }
    }
  );
  vi.stubGlobal("fetch", offline.fetch);
});
afterEach(async () => {
  try {
    if (root) await act(async () => root!.unmount());
    client?.clear();
    container?.remove();
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
  } finally {
    root = undefined;
    client = undefined;
    container = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});
describe("captured Charizard through the actual protected route", () => {
  it("resolves the original exact target to 263873 and successful actual guide detail", async () => {
    const packet: Row = wire(await caller().getPokemonPriceTrackerData(TARGET));
    expect(packet.status, packet.messages?.join(" ")).toBe("success");
    expect(String(packet.selected?.card?.tcgPlayerId)).toBe("263873");
    expect(packet.selected.exactIdentity).toBe(true);
    expect(packet.detail).toEqual(EXACT.data);
    expect(packet.gradeReference).toMatchObject({
      key: "psa10",
      label: "PSA 10",
      status: "available",
      summary: {
        count: 806,
        averagePrice: 774.2365205479452,
        medianPrice: 753.77,
        minPrice: 420,
        maxPrice: 1080.3,
      },
      soldListings: [],
      individualListingsStatus: "not_returned",
    });
    expect(paths()).toEqual([
      "/api/v2/cards",
      "/api/v2/cards",
      "/pokemon-prices",
      "/api/v2/sets",
      "/api/v2/cards/263873",
      "/api/v2/population",
    ]);
  });
});

function targetWith(details: Row) {
  return {
    ...TARGET,
    itemDetails: JSON.stringify({
      ...JSON.parse(TARGET.itemDetails),
      ...details,
    }),
  };
}
async function lookup(target = TARGET): Promise<Row> {
  return wire(await caller().getPokemonPriceTrackerData(target));
}
function contextOnly(packet: Row) {
  expect(packet.sales).toEqual([]);
  expect(packet.context).toEqual([]);
  for (const key of [
    "visualFilter",
    "listings",
    "activeListings",
    "marketContext",
    "canonicalObservationToken",
  ])
    expect(packet).not.toHaveProperty(key);
  const forbidden = new Set([
    "identityApproval",
    "canonicalObservation",
    "canonicalObservationToken",
    "provenanceToken",
    "visualEvidence",
    "visualExecution",
    "visualDecision",
    "finalVisualDecision",
    "currentMarketContextAdmission",
  ]);
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      expect(forbidden.has(key)).toBe(false);
      visit(child);
    }
  };
  visit(packet);
  expect(JSON.stringify(packet)).not.toContain(API_KEY);
}
function held(packet: Row) {
  expect(packet.status).not.toBe("success");
  expect(packet.detail).toBeNull();
  expect(packet.gradeReference?.status).not.toBe("available");
  contextOnly(packet);
  if (!paths().includes("/api/v2/cards/263873")) {
    expect(packet.population.status).toBe("not_checked");
    expect(paths()).not.toContain("/api/v2/population");
  }
}
async function renderPacket(
  packet: Row | undefined,
  side: Side,
  options: { loading?: boolean; enabled?: boolean; target?: Row } = {}
) {
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
  }
  const target = options.target ?? { ...TARGET, primaryPhotoUrl: PHOTO };
  await act(async () =>
    root!.render(
      createElement(
        QueryClientProvider,
        { client: client! },
        createElement(DataColumn, {
          item: target,
          searchItem: target,
          side,
          visualProvider: "openai",
          enabledSources: new Set(
            options.enabled === false
              ? ["sold_comps"]
              : ["pokemon_price_tracker", "sold_comps", "ebay_active"]
          ),
          pokemonPriceTrackerData: packet,
          pokemonPriceTrackerLoading: !!options.loading,
          onEvidenceSummary: offline.summary,
        } as any)
      )
    )
  );
}
const guide = () => container?.querySelector('[aria-label="Guide Reference"]');
const mainGuideReference = () =>
  guide()?.querySelector(
    '[aria-label="Pokémon Price Tracker guide reference"]'
  );
const latestSummary = (): NormalizedEvidenceSummary =>
  offline.summary.mock.calls.at(-1)![0];
function metric(label: string) {
  return Array.from(mainGuideReference()?.querySelectorAll("dt") ?? []).find(
    term => term.textContent === label
  )?.nextElementSibling?.textContent;
}
function zeroValuation() {
  const summary = latestSummary();
  expect(summary.guideAnchors).toEqual([]);
  expect(summary.evidenceSufficiency).toMatchObject({
    completedSaleCount: 0,
    askingListingCount: 0,
    historicalRecordCount: 0,
  });
  expect(
    summary.sourceDecisions?.every(
      source =>
        source.completed === 0 &&
        source.accepted === 0 &&
        source.currentValue === 0 &&
        source.historicalTrend === 0 &&
        source.acceptedPrices.length === 0 &&
        source.analyzerRecords.length === 0 &&
        source.treatment !== "valuation_guide"
    )
  ).toBe(true);
  const prices = container?.querySelector(
    '[aria-label="Prices from items used in valuation"]'
  );
  expect(prices?.textContent).toContain("0 candidates");
  expect(prices?.textContent?.match(/Not available/g)).toHaveLength(3);
  for (const amount of ["$774.24", "$753.77", "$420.00", "$1,080.30"])
    expect(prices?.textContent).not.toContain(amount);
  expect(
    container?.querySelector('[aria-label="Evidence review candidate results"]')
      ?.textContent
  ).toContain("No candidate records are available yet");
  expect(container?.querySelector("[data-final-decision-code]")).toBeNull();
}
function exactGuide() {
  expect(mainGuideReference()).not.toBeNull();
  expect(mainGuideReference()?.textContent).toContain("PSA 10");
  expect(metric("Tracked sales (provider count) — lifetime")).toBe("806");
  expect(metric("Average USD")).toBe("$774.24");
  expect(metric("Median USD")).toBe("$753.77");
  expect(metric("Range USD")).toBe("$420.00 – $1,080.30");
  expect(mainGuideReference()?.textContent).toContain(
    "not a rolling 365-day summary"
  );
  expect(mainGuideReference()?.textContent).toContain(
    "do not enter Tradebilia valuation"
  );
  expect(mainGuideReference()?.textContent).toContain("Business-plan-only");
  expect(mainGuideReference()?.textContent).toContain(
    "This does not mean zero sales"
  );
  expect(guide()?.textContent).not.toContain(
    "No guide-price fields were returned"
  );
  expect(guide()?.textContent).not.toContain("$258.42");
  expect(guide()?.textContent).not.toContain("$684.50");
}

describe("captured Charizard route → JSON → real reference normalization and main Guide Reference", () => {
  it.each(["left", "right"] as const)(
    "shows the actual PSA10 lifetime guide on %s without sales, financial or approval authority",
    async side => {
      const originalTarget = wire(TARGET),
        originalBroad = wire(broad),
        originalDetail = wire(exact);
      const result = await caller().getPokemonPriceTrackerData(TARGET),
        packet: Row = wire(result);
      expect(packet).toEqual(result);
      expect(packet.status).toBe("success");
      contextOnly(packet);
      expect(packet.detail.ebay).not.toHaveProperty("soldListings");
      expect(packet.raw.search).toEqual({ primary: BROAD, fallback: FALLBACK });
      expect(packet.raw.detail).toEqual(EXACT);
      expect(packet.population).toMatchObject({
        status: "unavailable_for_plan",
        data: null,
      });
      expect(packet.valuationWindow).toMatchObject({
        days: 365,
        returned: 0,
        recent: 0,
        historical: 0,
        status: "individual_listings_not_returned",
      });
      const fields = pokemonPriceTrackerReferenceFields(packet);
      expect(fields).toMatchObject({
        cardName: "Charizard V (Alternate Full Art)",
        cardNumber: "154/172",
        finish: "Holofoil",
      });
      expect(fields).not.toHaveProperty("variant");
      expect(fields).not.toHaveProperty("guideValue");
      await renderPacket(packet, side);
      exactGuide();
      zeroValuation();
      expect(
        container?.querySelector(
          `[aria-label="Item ${side === "left" ? "A" : "B"} evidence review"]`
        )
      ).not.toBeNull();
      expect(latestSummary().sources).toContainEqual(
        expect.objectContaining({
          id: "pokemon_price_tracker",
          kind: "reference",
          role: "reference_context",
          status: "success",
        })
      );
      expect(
        latestSummary().reviewFlags.filter(
          flag =>
            flag.kind === "material" &&
            flag.sourceId === "pokemon_price_tracker"
        )
      ).toEqual([]);
      expect(
        container?.querySelector('[aria-label="Source and technical audit"]')
          ?.textContent
      ).toContain("Pokémon Price Tracker");
      if (side === "left") {
        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 380));
        });
        expect(offline.mutate).toHaveBeenCalledTimes(1);
        const [input, callbacks] = offline.mutate.mock.calls[0];
        expect(input.sales).toEqual([]);
        expect(input.evidenceSummary.guideAnchors).toEqual([]);
        const requestsBefore = offline.fetch.mock.calls.length;
        const audit = wire(await caller().auditItemValuation(input));
        expect(offline.fetch).toHaveBeenCalledTimes(requestsBefore);
        expect(audit.snapshot.profile).toMatchObject({
          primaryValue: null,
          authoritativeSaleCount: 0,
          valuationBasis: "insufficient_evidence",
          comparables: [],
        });
        await act(async () => callbacks.onSuccess(audit));
        expect(container?.textContent).toContain(
          "Final Item A audit completed"
        );
        exactGuide();
        zeroValuation();
        expect(container?.textContent).not.toContain("Supported estimate:");
      }
      expect(TARGET).toEqual(originalTarget);
      expect(broad).toEqual(originalBroad);
      expect(exact).toEqual(originalDetail);
      expect(packet).toEqual(result);
      if (process.env.PPT_EXPORT_GUIDE)
        writeFileSync(
          `${process.env.PPT_EXPORT_GUIDE}-${side}.html`,
          `<!doctype html><html><head><meta charset="utf-8"><title>Controlled ${side} Charizard route guide</title></head><body>${container!.innerHTML}</body></html>\n`
        );
    }
  );

  it("suppresses stale, failed, pending, disabled, nonexact and unavailable-grade actual packets on both sides", async () => {
    const packet = await lookup();
    expect(packet.status).toBe("success");
    for (const side of ["left", "right"] as const) {
      const controls = [
        { packet, enabled: false },
        { packet, loading: true },
        {
          packet: sourceRequestDisplayData(
            packet,
            true,
            new Error("Controlled refresh failure")
          ),
        },
        { packet: { ...packet, status: "error" } },
        { packet: { ...packet, partial: true } },
        {
          packet,
          target: {
            ...TARGET,
            primaryPhotoUrl: PHOTO,
            category: "sports_cards",
          },
        },
        {
          packet: {
            ...packet,
            selected: { ...packet.selected, exactIdentity: false },
          },
        },
        {
          packet: {
            ...packet,
            gradeReference: {
              ...packet.gradeReference,
              status: "target_grade_unavailable",
            },
          },
        },
      ];
      for (const control of controls) {
        await renderPacket(packet, side);
        exactGuide();
        await renderPacket(control.packet, side, control);
        expect(mainGuideReference()).toBeNull();
        zeroValuation();
        expect(guide()?.textContent).not.toContain("$774.24");
        expect(guide()?.textContent).not.toContain("$753.77");
      }
    }
  });
});

describe("bounded public fallback and independently bound catalog/detail identity", () => {
  it.each([
    ["multiple pages", () => flight({ ...PUBLIC_PROPS, totalPages: 2 })],
    [
      "wrong query",
      () => flight({ ...PUBLIC_PROPS, searchName: "Pikachu 154" }),
    ],
    ["wrong language", () => flight({ ...PUBLIC_PROPS, language: "japanese" })],
    ["oversize body", () => flight() + " ".repeat(1_000_001)],
    [
      "malformed executable payload",
      () =>
        "<script>globalThis.__pptUnsafeScriptExecuted = true; self.__next_f.push([1, JSON.stringify({pokemonCards: []})])</script>",
    ],
    [
      "four-card population",
      () =>
        flight({
          ...PUBLIC_PROPS,
          pokemonCards: Array.from({ length: 4 }, (_, i) => ({
            ...PUBLIC_PROPS.pokemonCards[0],
            id: String(263873 + i),
          })),
        }),
    ],
  ] as const)(
    "holds %s rather than trusting incomplete or unbound public discovery",
    async (_name, body) => {
      publicHtml = body();
      const packet = await lookup();
      held(packet);
      expect(paths()).toEqual([
        "/api/v2/cards",
        "/api/v2/cards",
        "/pokemon-prices",
      ]);
      expect((globalThis as any).__pptUnsafeScriptExecuted).toBeUndefined();
    }
  );

  it.each([
    ["numeric set ID", { tcgPlayerNumericId: 3020 }],
    ["series", { series: "Scarlet & Violet" }],
    ["release year", { releaseDate: "2021-02-25T00:00:00.000Z" }],
    ["named release", { name: "SWSH09: Brilliant Stars Trainer Gallery" }],
  ] as const)(
    "does not resolve generic Sword & Shield through wrong independent metadata %s",
    async (_name, patch) => {
      releases.data[0] = { ...releases.data[0], ...patch };
      const packet = await lookup();
      held(packet);
      expect(paths()).toContain("/api/v2/sets");
      expect(paths()).not.toContain("/api/v2/cards/263873");
    }
  );

  it("does not overwrite an independently named conflicting expansion with a resolved Brilliant Stars release", async () => {
    const target = targetWith({ setName: "Astral Radiance" }),
      before = wire(target);
    // The legacy fallback must preserve the user's independently named set.
    fallback = wire(FALLBACK);
    offline.fetch.mockImplementationOnce(async () => json(broad));
    offline.fetch.mockImplementationOnce(
      async (input: string | URL | Request) => {
        const url = new URL(
          typeof input === "object" && "url" in input
            ? input.url
            : String(input)
        );
        expect(url.pathname).toBe("/api/v2/cards");
        expect(url.searchParams.get("set")).toBe("Astral Radiance");
        return json(fallback);
      }
    );
    const packet = await lookup(target);
    held(packet);
    expect(target).toEqual(before);
    expect(paths()).not.toContain("/api/v2/cards/263873");
  });

  it.each([
    [
      "decorated mechanic opposition",
      { cardName: "Charizard GX", cardType: "V" },
    ],
    ["independent artwork opposition", { finish: "Rainbow Rare" }],
  ] as const)(
    "retains %s instead of erasing target facts to match the display label",
    async (_name, patch) => {
      const target = targetWith(patch),
        before = wire(target);
      if (patch.cardName) {
        searchName = patch.cardName;
        publicQuery = `${searchName} 154`;
        publicHtml = flight({ ...PUBLIC_PROPS, searchName: publicQuery });
      }
      const packet = await lookup(target);
      held(packet);
      expect(paths()).not.toContain("/api/v2/cards/263873");
      expect(target).toEqual(before);
    }
  );

  it.each([
    ["changed provider ID", { tcgPlayerId: "263874" }],
    ["changed artwork", { name: "Charizard V (Full Art)" }],
    ["changed number namespace", { cardNumber: "TG154/172" }],
    [
      "changed expansion",
      { setId: 3020, setName: "SWSH09: Brilliant Stars Trainer Gallery" },
    ],
    ["malformed detail", null],
  ] as const)(
    "revalidates API detail and suppresses the captured grade on %s",
    async (_name, patch) => {
      exact.data = patch ? { ...exact.data, ...patch } : [];
      const packet = await lookup();
      held(packet);
      expect(paths()).toContain("/api/v2/cards/263873");
      expect(packet.raw.detail).toEqual(exact);
      for (const side of ["left", "right"] as const) {
        await renderPacket(packet, side);
        expect(mainGuideReference()).toBeNull();
        zeroValuation();
      }
    }
  );

  it.each([401, 429])(
    "does not hide explicit API HTTP %s behind public HTTP fallback",
    async status => {
      failure = status;
      const packet = await lookup();
      held(packet);
      expect(packet.status).toBe("error");
      expect(paths()).toEqual(["/api/v2/cards"]);
      expect(packet.messages.join(" ")).toContain("Controlled API failure");
      expect(packet.raw.search.error).toBe("Controlled API failure");
    }
  );
});

describe("actual comparison query cache wiring", () => {
  it("uses the shared v5 key in populated and empty branches on both sides without changing legacy input acceptance", async () => {
    expect(POKEMON_PRICE_TRACKER_QUERY_VERSION).toBe("ppt-first-character-discovery-v5");
    const text = readFileSync(
      new NodeURL("../client/src/pages/TestAI.tsx", import.meta.url),
      "utf8"
    );
    const ast = ts.createSourceFile(
      "TestAI.tsx",
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const queries = new Map<string, ts.CallExpression>();
    const visit = (node: ts.Node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        [
          "leftPokemonPriceTrackerQuery",
          "rightPokemonPriceTrackerQuery",
        ].includes(node.name.text)
      ) {
        expect(node.initializer && ts.isCallExpression(node.initializer)).toBe(
          true
        );
        queries.set(node.name.text, node.initializer as ts.CallExpression);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    expect(queries.size).toBe(2);
    const property = (object: ts.ObjectLiteralExpression, name: string) =>
      object.properties.find(
        member =>
          ts.isPropertyAssignment(member) && member.name.getText(ast) === name
      ) as ts.PropertyAssignment | undefined;
    for (const side of ["left", "right"] as const) {
      const query = queries.get(`${side}PokemonPriceTrackerQuery`)!;
      expect(query.expression.getText(ast)).toBe(
        "trpc.testAI.getPokemonPriceTrackerData.useQuery"
      );
      const input = query.arguments[0];
      expect(ts.isConditionalExpression(input)).toBe(true);
      if (!ts.isConditionalExpression(input))
        throw new Error("Expected populated/empty query branches");
      expect(input.condition.getText(ast)).toBe(`${side}Item`);
      for (const branch of [input.whenTrue, input.whenFalse]) {
        expect(ts.isObjectLiteralExpression(branch)).toBe(true);
        if (!ts.isObjectLiteralExpression(branch))
          throw new Error("Expected explicit query input");
        expect(
          property(branch, "lookupVersion")?.initializer.getText(ast)
        ).toBe("POKEMON_PRICE_TRACKER_QUERY_VERSION");
      }
      const populated = input.whenTrue as ts.ObjectLiteralExpression;
      expect(property(populated, "imageUrl")?.initializer.getText(ast)).toBe(
        `${side}Item.primaryPhotoUrl`
      );
      expect(query.arguments[1].getText(ast)).toContain(
        `${side}SourcesEnabled.has('pokemon_price_tracker')`
      );
    }
    // z.string cache-version input remains backward compatible; it is not an approval grant.
    for (const lookupVersion of [
      "ppt-dated-sales-v3",
      "ppt-catalog-identity-v2",
    ]) {
      const packet = await lookup({ ...TARGET, lookupVersion });
      expect(packet.status).toBe("success");
      contextOnly(packet);
    }
    // Japanese remains an optional explicit language query on the same bounded provider path.
    language = "japanese";
    for (const response of [broad, fallback, releases, exact])
      response.metadata.language = language;
    publicHtml = flight({
      ...PUBLIC_PROPS,
      language,
      pokemonCards: [{ ...PUBLIC_PROPS.pokemonCards[0], language }],
    });
    const packet = await lookup(targetWith({ language: "Japanese" }));
    expect(packet.status).toBe("success");
    contextOnly(packet);
  });
});
