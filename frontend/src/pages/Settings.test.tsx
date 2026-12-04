// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router";
import { Settings } from "./Settings";

// The tabs fetch their own data; this test is only about which one shows and what scrolls.
vi.mock("@/components/settings/GeneralTab", () => ({
  GeneralTab: () => (
    <div id="account" tabIndex={-1}>
      general tab with the account card
    </div>
  ),
}));
vi.mock("@/components/settings/TranscodingTab", () => ({
  TranscodingTab: () => <div>transcoder</div>,
}));
vi.mock("@/components/settings/CredentialsTab", () => ({ CredentialsTab: () => <div>keys</div> }));
vi.mock("@/components/settings/SubtitlesTab", () => ({
  SubtitlesTab: () => <div>subtitles tab</div>,
}));
vi.mock("@/components/settings/HardwareTab", () => ({
  HardwareTab: () => <div>hardware tab</div>,
}));
vi.mock("@/components/settings/ModelsTab", () => ({ ModelsTab: () => <div>ai models</div> }));
vi.mock("@/components/settings/DownloadsTab", () => ({ DownloadsTab: () => <div>downloads</div> }));
vi.mock("@/components/settings/CreditsTab", () => ({ CreditsTab: () => <div>credits</div> }));

const device = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => device.desktop }));

const scrollIntoView = vi.fn();

beforeEach(() => {
  device.desktop = true;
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
    </MemoryRouter>,
  );

describe("Settings and the #account link", () => {
  it("scrolls the Account card into view", async () => {
    at("/settings#account");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
  });

  it("shows General even when another tab was asked for", async () => {
    at("/settings?tab=ai#account");
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
    expect(screen.queryByText("ai models")).toBeNull();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("does not scroll without the link", () => {
    at("/settings");
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("still opens the tab named in the address", () => {
    at("/settings?tab=ai");
    expect(screen.getByText("ai models")).toBeTruthy();
  });

  it("scrolls the tab strip so the open tab is in view", () => {
    // jsdom lays nothing out: 120px tabs in a 300px strip.
    const size = (name: string, get: (el: HTMLElement) => number) =>
      Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get() {
          return get(this as HTMLElement);
        },
      });
    size("offsetLeft", (el) => 120 * [...el.parentElement!.children].indexOf(el));
    size("offsetWidth", () => 120);
    size("clientWidth", () => 300);
    const scrolled = vi.spyOn(Element.prototype, "scrollLeft", "set");

    at("/settings?tab=credits"); // the eighth tab: starts at 840
    expect(scrolled).toHaveBeenLastCalledWith(750);
    fireEvent.click(screen.getByRole("button", { name: "AI Models" }));
    expect(scrolled).toHaveBeenLastCalledWith(390);

    scrolled.mockRestore();
    for (const name of ["offsetLeft", "offsetWidth", "clientWidth"]) {
      Reflect.deleteProperty(HTMLElement.prototype, name);
    }
  });

  it("has a Subtitles tab right after Transcoder", () => {
    at("/settings?tab=subtitles");
    expect(screen.getByText("subtitles tab")).toBeTruthy();
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels.indexOf("Subtitles")).toBe(labels.indexOf("Transcoder") + 1);
  });

  it("has a Hardware tab right after AI Models", () => {
    at("/settings?tab=hardware");
    expect(screen.getByText("hardware tab")).toBeTruthy();
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels.indexOf("Hardware")).toBe(labels.indexOf("AI Models") + 1);
  });

  it("moves keyboard focus to the Account card, not just the scroll", async () => {
    at("/settings#account");
    await waitFor(() => expect(document.activeElement?.id).toBe("account"));
  });

  it("works again when the link is chosen a second time on the same address", async () => {
    render(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <Settings />
        <AccountLink />
      </MemoryRouter>,
    );
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "AI Models" })); // wander off to another tab
    expect(screen.getByText("ai models")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Account settings" })); // same #account again
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(2));
    expect(screen.getByText("general tab with the account card")).toBeTruthy();
  });
});

describe("Settings on a phone", () => {
  beforeEach(() => {
    device.desktop = false;
  });

  const picker = () => screen.getByRole("combobox", { name: "Settings section" });

  it("picks the tab from a dropdown that holds every tab, with no tab strip", () => {
    at("/settings");
    expect(screen.queryByRole("button", { name: "AI Models" })).toBeNull();
    fireEvent.keyDown(picker(), { key: "ArrowDown" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "General",
      "Transcoder",
      "Subtitles",
      "Keys & Accounts",
      "AI Models",
      "Hardware",
      "Downloads",
      "Credits",
    ]);
    fireEvent.keyDown(screen.getByRole("option", { name: "Hardware" }), { key: "Enter" });
    expect(screen.getByText("hardware tab")).toBeTruthy();
  });

  it("still opens the tab named in the address", () => {
    at("/settings?tab=downloads");
    expect(picker().textContent).toContain("Downloads");
    expect(screen.getByText("downloads")).toBeTruthy();
  });
});

/** What the header menu's "Account settings" item is: a link to /settings#account. */
function AccountLink() {
  return <Link to="/settings#account">Account settings</Link>;
}
