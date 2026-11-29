// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DateBasisChoice } from "./DateBasisChoice";

afterEach(cleanup);

describe("DateBasisChoice", () => {
  it("offers the content date and the date modified, with the current one pressed", () => {
    render(<DateBasisChoice value="content" onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Content date" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "Date modified" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("reports the other date when it is picked", () => {
    const onChange = vi.fn();
    render(<DateBasisChoice value="content" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Date modified" }));
    expect(onChange).toHaveBeenCalledWith("modified");
  });
});
