// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryError } from "./QueryError";

afterEach(cleanup);

describe("QueryError", () => {
  it("shows the server's message without the status or JSON", () => {
    render(<QueryError error={new Error('500: {"detail":"Disk fault"}')} />);
    expect(screen.getByText("Disk fault")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).not.toMatch(/500|detail/);
  });
});
