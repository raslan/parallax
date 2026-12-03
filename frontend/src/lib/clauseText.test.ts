import { describe, expect, it } from "vitest";
import { audioFields, libraryFields } from "@/lib/observatoryFields";
import { clauseText } from "./clauseText";

const field = (key: string) => libraryFields.find((f) => f.key === key)!;

describe("clauseText", () => {
  it("reads as the field, the operator's sign and the value", () => {
    expect(
      clauseText(
        audioFields.find((f) => f.key === "size")!,
        "gt",
        50,
      ),
    ).toEqual({
      operator: ">",
      value: "50",
    });
  });

  it("quotes text and names a fixed choice by its label", () => {
    expect(clauseText(field("filename"), "contains", { text: "rain" }).value).toBe('"rain"');
    expect(clauseText(field("kind"), "eq", "image")).toEqual({ operator: "=", value: "Image" });
  });
});
