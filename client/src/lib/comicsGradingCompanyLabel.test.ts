import { describe, expect, it } from "vitest";
import { getGradingCompanyByName, getGradingCompanyNamesForCategory, getValidGradesForCompany, isValidGradeForCompany } from "../../../shared/gradingCompanyConfig";
import { getGradingCompanyNamesForCategory as getLegacyCatalogNames } from "../../../shared/gradingCompanies";
import { ALL_FIELD_DEFINITIONS } from "./fieldDefinitionsComplete";
import { GRADING_COMPANIES_BY_CATEGORY } from "./formFieldDefinitions";

const gradingField = () => {
  const field = ALL_FIELD_DEFINITIONS.comics.single_comic.find(
    candidate => candidate.name === "gradingCompany",
  );
  expect(field).toBeDefined();
  return field!;
};

describe("Comics inventory CGC canonical company", () => {
  it("displays and stores CGC in the effective inventory dropdown", () => {
    const field = gradingField();
    const labels = field.dropdownOptions!.map(option => field.displayLabels?.[option] || option);
    expect(labels).toEqual(["CBCS", "CGC", "PGX Comics", "Other"]);
    expect(field.dropdownOptions).toEqual(["CBCS", "CGC", "PGX Comics", "Other"]);
  });

  it("retains blank initialization, conditional controls and the legacy grade scale", () => {
    const field = gradingField();
    expect(field.defaultValue).toBeUndefined();
    expect(field.supportsOther).toBe(true);
    expect(field.conditionalLogic).toBe("Is Graded = yes");
    expect(getValidGradesForCompany("CGC Comics")).toContain("9.6");
    expect(getValidGradesForCompany("CGC")).toEqual(getValidGradesForCompany("CGC Comics"));
    expect(isValidGradeForCompany("CGC", "9.6")).toBe(true);
    expect(isValidGradeForCompany("CGC", "11")).toBe(false);
  });

  it("aligns both Comics catalogs and the category options without listing the legacy name", () => {
    for (const names of [getGradingCompanyNamesForCategory("comics"), getLegacyCatalogNames("comics"), GRADING_COMPANIES_BY_CATEGORY.comics]) {
      expect(names).toContain("CGC");
      expect(names).not.toContain("CGC Comics");
    }
  });

  it("resolves only the exact legacy name to the same Comics configuration", () => {
    const canonical = getGradingCompanyByName("CGC");
    expect(canonical).toBeDefined();
    expect(canonical!.name).toBe("CGC");
    expect(canonical!.categories).toEqual(["comics"]);
    expect(getGradingCompanyByName("CGC Comics")).toBe(canonical);
    expect(getGradingCompanyByName("CGC Cards")!.categories).toEqual(["sports_cards", "pokemon"]);
    expect(getGradingCompanyByName("CGC Video Games")!.categories).toEqual(["video_games"]);
    expect(getGradingCompanyByName("CGC Home Video")!.categories).toEqual(["video_games", "movies"]);
    expect(getGradingCompanyByName("CGC Unknown")).toBeUndefined();
  });
});
