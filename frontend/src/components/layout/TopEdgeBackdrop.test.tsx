// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { TopEdgeBackdrop } from "./TopEdgeBackdrop";

afterEach(cleanup);

describe("TopEdgeBackdrop", () => {
  it("is the same element after moving between two shells", () => {
    const { container, getByText } = render(
      <MemoryRouter initialEntries={["/a"]}>
        <TopEdgeBackdrop />
        <Routes>
          <Route path="/a" element={<Link to="/b">to b</Link>} />
          <Route path="/b" element={<p>b</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const before = container.querySelector("[aria-hidden]");
    fireEvent.click(getByText("to b"));
    expect(getByText("b")).toBeDefined();
    expect(container.querySelector("[aria-hidden]")).toBe(before);
  });
});
