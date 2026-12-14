import { describe, expect, it } from "vitest";
import { findMaterialMetadataConflicts } from "../shared/testAiMetadataConflict";
import { buildVisualTargetMetadata } from "./testAiVisualSourceFilter";

describe("shared metadata conflict comparison", () => {
  it("treats UDA and Upper Deck as the same Autographs authentication company", () => {
    const autographTarget = buildVisualTargetMetadata({
      title: "Michael Jordan Autograph Signed Official Wilson Basketball UDA",
      category: "autographs",
      itemType: "signed_item",
      fullItemDetails: { signer: "Michael Jordan", signedItemType: "Basketball", authenticationIncluded: "Yes", authenticationCompany: "UDA" },
    });
    const conflicts = findMaterialMetadataConflicts(autographTarget, {
      title: "Michael Jordan Autograph Signed Official Wilson Basketball Upper Deck",
      itemDetails: JSON.stringify({ authenticationCompany: "Upper Deck" }),
    });
    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "authenticationCompany" }),
    ]));
  });

  it("still flags a genuinely different Autographs authentication company", () => {
    const autographTarget = buildVisualTargetMetadata({
      title: "Michael Jordan Autograph Signed Official Wilson Basketball UDA",
      category: "autographs",
      itemType: "signed_item",
      fullItemDetails: { signer: "Michael Jordan", signedItemType: "Basketball", authenticationIncluded: "Yes", authenticationCompany: "UDA" },
    });
    const conflicts = findMaterialMetadataConflicts(autographTarget, {
      title: "Michael Jordan Autograph Signed Official Wilson Basketball PSA",
      itemDetails: JSON.stringify({ authenticationCompany: "PSA" }),
    });
    expect(conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "authenticationCompany", targetValue: "UDA", candidateValue: "PSA" }),
    ]));
  });

  const target = buildVisualTargetMetadata({
    title: "1903-S Morgan Silver Dollar PCGS MS63",
    category: "coins",
    itemType: "single_coin",
    grade: "MS63",
    certificationCompany: "PCGS",
    fullItemDetails: {
      country: "United States",
      year: "1903",
      denomination: "1 Dollar",
      mintMark: "S",
      variety: "Morgan",
    },
  });

  it("does not conflict when structured country metadata matches even if the title omits the country", () => {
    const conflicts = findMaterialMetadataConflicts(target, {
      title: "1903-S Morgan Silver Dollar PCGS MS63",
      itemDetails: JSON.stringify({
        country: "United States",
        year: "1903",
        denomination: "1 Dollar",
        mintMark: "S",
        variety: "Morgan",
      }),
    });

    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "country" }),
    ]));
  });

  it("still flags a different explicitly structured country", () => {
    const conflicts = findMaterialMetadataConflicts(target, {
      title: "1903-S Morgan Silver Dollar PCGS MS63",
      itemDetails: JSON.stringify({ country: "Canada" }),
    });

    expect(conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "country", targetValue: "United States", candidateValue: "Canada" }),
    ]));
  });

  it("does not treat a marketplace title echoed into brand as explicit brand metadata", () => {
    const vintageToyTarget = buildVisualTargetMetadata({
      title: "1998 Donkey Kong Nintendo AFA 7.5",
      category: "vintage_toys",
      itemType: "plush_stuffed_toy",
      fullItemDetails: { brand: "Other", customBrand: "Nintendo", toyName: "Donkey Kong" },
    });
    const candidateTitle = 'Nintendo Collectibles Talking Plush Character Donkey Kong 15" 1998 Graded AFA';
    const conflicts = findMaterialMetadataConflicts(vintageToyTarget, {
      title: candidateTitle,
      brand: candidateTitle,
    });

    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "brand", candidateValue: candidateTitle }),
    ]));
  });

  it("still flags a genuinely different structured brand", () => {
    const vintageToyTarget = buildVisualTargetMetadata({
      title: "1998 Donkey Kong Nintendo AFA 7.5",
      category: "vintage_toys",
      itemType: "plush_stuffed_toy",
      fullItemDetails: { brand: "Other", customBrand: "Nintendo", toyName: "Donkey Kong" },
    });
    const conflicts = findMaterialMetadataConflicts(vintageToyTarget, {
      title: "Nintendo Collectibles Talking Plush Character Donkey Kong",
      brand: "Hasbro",
    });

    expect(conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "brand", candidateValue: "Hasbro" }),
    ]));
  });

  it("keeps Vintage Toys Vehicle Type out of the shared hard-conflict stream", () => {
    const vintageToyTarget = buildVisualTargetMetadata({
      title: "1989 Batman Batmobile",
      category: "vintage_toys",
      itemType: "action_figure",
      fullItemDetails: { vehicleType: "Car", toyName: "Batman" },
    });
    const conflicts = findMaterialMetadataConflicts(vintageToyTarget, {
      title: "1989 Batman Batmobile Action Figure",
      vehicleType: "Action Figure",
      toyName: "Batman",
    });

    expect(conflicts.some(conflict => /vehicle.?type/i.test(conflict.field))).toBe(false);
  });

  it("does not hard-exclude a LEGO candidate for a Piece Count mismatch", () => {
    const legoTarget = buildVisualTargetMetadata({
      title: "LEGO Spider-Man Spider-Man's Street Chase 4853",
      category: "vintage_toys",
      itemType: "lego",
      fullItemDetails: { setNumber: "4853", pieceCount: "79", releaseYear: "2004" },
    });
    const conflicts = findMaterialMetadataConflicts(legoTarget, {
      title: "LEGO Spider-Man 2 Spider-Man's Street Chase 4853 (2004)",
      itemDetails: JSON.stringify({ setNumber: "4853", pieceCount: "73", releaseYear: "2004" }),
    });
    expect(conflicts.some(conflict => /piece/i.test(conflict.field))).toBe(false);
    expect(conflicts.some(conflict => /setnumber/i.test(conflict.field))).toBe(false);
  });

  it("still hard-conflicts a genuine LEGO set-number mismatch independently of Piece Count", () => {
    const legoTarget = buildVisualTargetMetadata({
      title: "LEGO Spider-Man Spider-Man's Street Chase 4853",
      category: "vintage_toys",
      itemType: "lego",
      fullItemDetails: { setNumber: "4853", pieceCount: "79" },
    });
    const conflicts = findMaterialMetadataConflicts(legoTarget, {
      title: "LEGO Spider-Man Spider-Man's Street Chase 4854",
      itemDetails: JSON.stringify({ setNumber: "4854", pieceCount: "73" }),
    });
    expect(conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "setNumber", targetValue: "4853", candidateValue: "4854" }),
    ]));
    expect(conflicts.some(conflict => /piece/i.test(conflict.field))).toBe(false);
  });

  it("uses a candidate custom Brand when the provider stores Brand as Other", () => {
    const vintageToyTarget = buildVisualTargetMetadata({
      title: "Donkey Kong Nintendo plush",
      category: "vintage_toys",
      itemType: "plush_stuffed_toy",
      fullItemDetails: { brand: "Nintendo", toyName: "Donkey Kong" },
    });
    const conflicts = findMaterialMetadataConflicts(vintageToyTarget, {
      title: "Donkey Kong plush",
      brand: "Other",
      itemDetails: JSON.stringify({ brand: "Other", customBrand: "Nintendo", toyName: "Donkey Kong" }),
    });

    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "brand" }),
    ]));
  });

  it("applies the same candidate custom-field fallback to another category field", () => {
    const sportsCardTarget = buildVisualTargetMetadata({
      title: "1989 Example Player Pinnacle card",
      category: "sports_cards",
      itemType: "single_card",
      fullItemDetails: { manufacturer: "Pinnacle", player: "Example Player", year: "1989", cardNumber: "1" },
    });
    const conflicts = findMaterialMetadataConflicts(sportsCardTarget, {
      title: "1989 Example Player card",
      itemDetails: JSON.stringify({ manufacturer: "Other", customManufacturer: "Pinnacle", player: "Example Player", year: "1989", cardNumber: "1" }),
    });

    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "manufacturer" }),
    ]));
  });

  it("treats OPC and O-Pee-Chee as one Sports Card manufacturer and ignores a stale conflicting transport observation when the title confirms OPC", () => {
    const target = buildVisualTargetMetadata({
      title: "1987 Hockey unopened product", category: "sports_cards", itemType: "unopened_product",
      fullItemDetails: { year: "1987", sport: "Hockey", manufacturer: "O-Pee-Chee", productName: "Wax Box" },
    });
    const conflicts = findMaterialMetadataConflicts(target, {
      title: "1986-87 OPC HOCKEY WAX BOX BBCE AUTHENTICATED 48 PACKS",
      year: "1986",
      normalizedStructuredMetadata: { year: "1986", sport: "Ice Hockey", manufacturer: "Upper Deck are not" },
      itemDetails: JSON.stringify({ year: "1986", sport: "Ice Hockey", manufacturer: "OPC", productName: "Wax Box" }),
    });
    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "year" }),
      expect.objectContaining({ field: "manufacturer" }),
    ]));
  });

  it.each([
    ["Basketball", "1986-87 Fleer Basketball Michael Jordan card"],
    ["Hockey", "1986/87 O-Pee-Chee Hockey Patrick Roy card"],
    ["Hockey", "1986–87 O-Pee-Chee Hockey Patrick Roy card"],
  ])("allows a %s season range containing the target's single year to reach visual review", (sport, candidateTitle) => {
    const sportsCardTarget = buildVisualTargetMetadata({
      title: `1987 ${sport} card`,
      category: "sports_cards",
      itemType: "single_card",
      fullItemDetails: { year: "1987", sport, manufacturer: "O-Pee-Chee", cardNumber: "1" },
    });
    const conflicts = findMaterialMetadataConflicts(sportsCardTarget, {
      title: candidateTitle,
      itemDetails: JSON.stringify({ year: "1986", sport, manufacturer: "O-Pee-Chee", cardNumber: "1" }),
    });
    expect(conflicts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "year" }),
    ]));
  });

  it("keeps the season-year exception scoped to Basketball and Hockey and to the same adjacent season", () => {
    const targetFor = (sport: string, year = "1987") => buildVisualTargetMetadata({
      title: `${year} ${sport} card`, category: "sports_cards", itemType: "single_card",
      fullItemDetails: { year, sport, manufacturer: "O-Pee-Chee", cardNumber: "1" },
    });
    const candidate = (title: string, sport = "Baseball") => ({
      title,
      itemDetails: JSON.stringify({ year: "1986", sport, manufacturer: "O-Pee-Chee", cardNumber: "1" }),
    });
    expect(findMaterialMetadataConflicts(targetFor("Baseball"), candidate("1986-87 O-Pee-Chee Baseball card"))).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "year" }),
    ]));
    expect(findMaterialMetadataConflicts(targetFor("Hockey"), candidate("1986-88 O-Pee-Chee Hockey card", "Hockey"))).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "year" }),
    ]));
    expect(findMaterialMetadataConflicts(targetFor("Hockey"), candidate("1985-86 O-Pee-Chee Hockey card", "Hockey"))).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "year" }),
    ]));
  });
});
