// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router";
import { Settings } from "./Settings";

vi.mock("@/components/settings/GeneralTab", () => ({
  GeneralTab: () => (
    <div id="account" tabIndex={-1}>
      general tab with the account card
    </div>
  ),
}));
vi.mock("@/components/settings/SubtitlesTab", () => ({
  SubtitlesTab: () => <div>subtitles tab</div>,
}));
vi.mock("@/components/settings/ModelsTab", () => ({ ModelsTab: () => <div>ai models</div> }));

const scrollIntoView = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  cleanup();
  scrollIntoView.mockClear();
});

const at = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Settings />
      <Link to="/settings?tab=ai">to AI</Link>
      <Link to="/settings#account">Account settings</Link>
    </MemoryRouter>,
  );

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("Settings", () => {
  it("opens the section named in the address, under its name", () => {
    at("/settings?tab=subtitles");
    expect(heading()).toBe("Subtitles");
    expect(screen.getByText("subtitles tab")).toBeTruthy();
  });

  it("shows General for no section, or an unknown one", () => {
    at("/settings?tab=nope");
    expect(heading()).toBe("General");
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
  });

  it("follows the address when it changes", () => {
    at("/settings");
    fireEvent.click(screen.getByRole("link", { name: "to AI" }));
    expect(heading()).toBe("AI Models");
    expect(screen.getByText("ai models")).toBeTruthy();
  });
});

describe("Settings and the #account link", () => {
  it("scrolls the Account card into view and focuses it", async () => {
    at("/settings#account");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(document.activeElement?.id).toBe("account");
  });

  it("shows General even when another section was asked for", async () => {
    at("/settings?tab=ai#account");
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
    expect(screen.queryByText("ai models")).toBeNull();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("does not scroll without the link", () => {
    at("/settings");
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("works again when the link is chosen a second time", async () => {
    at("/settings#account");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("link", { name: "to AI" }));
    fireEvent.click(screen.getByRole("link", { name: "Account settings" }));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(2));
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
  });
});
