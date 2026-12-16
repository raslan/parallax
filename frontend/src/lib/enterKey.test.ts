import { describe, expect, it } from "vitest";
import { isEnter } from "./enterKey";

describe("isEnter", () => {
  it("accepts a plain Enter, native or wrapped by React", () => {
    expect(isEnter({ key: "Enter", keyCode: 13 })).toBe(true);
    expect(isEnter({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: false } })).toBe(true);
  });

  it("ignores other keys", () => {
    expect(isEnter({ key: "a", keyCode: 65 })).toBe(false);
  });

  it("ignores the Enter that confirms an IME composition", () => {
    expect(isEnter({ key: "Enter", keyCode: 13, isComposing: true })).toBe(false);
    expect(isEnter({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: true } })).toBe(false);
  });

  it("ignores Safari's confirming Enter, which only says so in keyCode", () => {
    expect(isEnter({ key: "Enter", keyCode: 229, isComposing: false })).toBe(false);
  });
});
