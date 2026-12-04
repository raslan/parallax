// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsSheetTrigger } from "./SettingsSheetTrigger";

afterEach(cleanup);

describe("SettingsSheetTrigger", () => {
  it("joins each dot to what is before it, so no line can start with one", () => {
    render(
      <SettingsSheetTrigger
        action="Encoding settings"
        value="H.265"
        details={["CRF 28", false, "audio copy"]}
      />,
    );
    expect(screen.getByRole("button").textContent).toBe(
      "H.265 · CRF 28 · audio copyEncoding settings",
    );
  });
});
