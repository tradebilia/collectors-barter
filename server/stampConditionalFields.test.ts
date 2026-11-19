import { describe, expect, it } from "vitest";
import { ALL_FIELD_DEFINITIONS } from "../client/src/lib/fieldDefinitionsComplete";
import { stampsSinglestampLayout } from "../client/src/lib/layoutConfigs/layouts/stamps_single_stamp";

describe("Stamp single-stamp conditional grading fields", () => {
  it("labels the usage-state field as Stamp Status while keeping the stable mintOrUsed key", () => {
    const singleStampFields = ALL_FIELD_DEFINITIONS.stamps.single_stamp;
    const stampStatus = singleStampFields.find((field) => field.name === "mintOrUsed");

    expect(stampStatus).toMatchObject({
      label: "Stamp Status",
    });
    expect(stampStatus?.notes).toBeUndefined();
    expect(stampStatus?.name).toBe("mintOrUsed");
  });

  it("does not offer Mint as a selectable Stamp Status for singles or sets", () => {
    const singleStampStatus = ALL_FIELD_DEFINITIONS.stamps.single_stamp.find(
      (field) => field.name === "mintOrUsed",
    );
    const stampSetStatus = ALL_FIELD_DEFINITIONS.stamps.stamp_set.find(
      (field) => field.name === "mintOrUsed",
    );

    expect(singleStampStatus?.dropdownOptions).not.toContain("Mint");
    expect(stampSetStatus?.dropdownOptions).not.toContain("Mint");
  });

  it("only requires the philatelic Grade field when Is Graded is Yes", () => {
    const fields = ALL_FIELD_DEFINITIONS.stamps.single_stamp;
    const stampGrade = fields.find((field) => field.name === "stampGrade");

    expect(stampGrade).toMatchObject({
      label: "Grade",
      requirement: "required",
      conditionalLogic: "Is Graded = yes",
    });
  });

  it("places the conditional Grade immediately after Is Graded", () => {
    const layout = stampsSinglestampLayout.sections.required.fieldLayout;

    expect(layout.isGraded?.position).toBe(8);
    expect(layout.stampGrade?.position).toBe(9);
    expect(layout.stampGrade?.position).toBe(layout.isGraded!.position + 1);
  });
});
