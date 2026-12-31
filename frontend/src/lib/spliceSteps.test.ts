import { expect, it } from "vitest";
import { spliceSteps } from "./spliceSteps";

const base = { count: 0, seconds: null, verdict: null, output: null };
const notes = (over: Partial<Parameters<typeof spliceSteps>[0]>) =>
  spliceSteps({ ...base, ...over }).map((s) => s.note);

it("says what each step holds so far", () => {
  expect(notes({})).toEqual([undefined, undefined, undefined]);
  expect(notes({ count: 1, seconds: 65 })).toEqual(["1 file, 1:05", undefined, undefined]);
  expect(notes({ count: 3 })).toEqual(["3 files", undefined, undefined]);
  expect(notes({ count: 3, seconds: 9, verdict: "copy", output: "trip.mp4" })).toEqual([
    "3 files, 0:09",
    "No re-encode",
    "trip.mp4",
  ]);
  expect(notes({ count: 3, verdict: "reencode" })[1]).toBe("Re-encode");
});
