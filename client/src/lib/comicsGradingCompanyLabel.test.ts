import { describe, expect, it } from "vitest";
import { getValidGradesForCompany } from "../../../shared/gradingCompanyConfig";
import { ALL_FIELD_DEFINITIONS } from "./fieldDefinitionsComplete";

const gradingField = () => {
  const field = ALL_FIELD_DEFINITIONS.comics.single_comic.find(
    candidate => candidate.name === "gradingCompany",
  );
  expect(field).toBeDefined();
  return field!;
};

describe("Comics inventory grading-company display label", () => {
  it("displays CGC rather than CGC Comics in the effective inventory dropdown", () => {
    const field = gradingField();
    const labels = field.dropdownOptions!.map(option => field.displayLabels?.[option] || option);
    expect(labels).toEqual(["CBCS", "CGC", "PGX Comics", "Other"]);
  });

  it("retains legacy option values, blank initialization and grading configuration", () => {
    const field = gradingField();
    expect(field.dropdownOptions).toEqual(["CBCS", "CGC Comics", "PGX Comics", "Other"]);
    expect(field.defaultValue).toBeUndefined();
    expect(field.supportsOther).toBe(true);
    expect(field.conditionalLogic).toBe("Is Graded = yes");
    expect(getValidGradesForCompany("CGC Comics")).toContain("9.6");
  });
});
