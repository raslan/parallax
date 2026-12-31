import { expect, it } from "vitest";
import { fileCardGrid } from "@/lib/fileCard";

it("makes a wide card shorter by its picture alone", () => {
  const tall = fileCardGrid(320, "4:3", 8);
  const wide = fileCardGrid(320, "16:9", 8);
  expect(tall.itemHeight - tall.itemChromeHeight).toBe(240);
  expect(wide.itemHeight - wide.itemChromeHeight).toBe(180);
  expect(wide.itemChromeHeight).toBe(tall.itemChromeHeight);
});
