// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ObsFolder } from "@/types/observatory";
import { FolderCard } from "./FolderCard";

afterEach(cleanup);

const folder = (over: Partial<ObsFolder> = {}): ObsFolder => ({
  relPath: "Travel/Iceland",
  name: "Iceland",
  alias: null,
  cover: "Travel/Iceland/beach.jpg",
  coverPicked: false,
  latest: "Travel/Iceland/waterfall drone.mp4",
  color: "#3a7bd5",
  counts: { video: 2, image: 3, audio: 1, folders: 0 },
  ...over,
});

const imgSrc = (container: HTMLElement) => {
  const img = container.querySelector("img");
  return img ? decodeURIComponent(img.getAttribute("src") ?? "") : "";
};

describe("FolderCard", () => {
  it("shows the folder's latest file as its thumbnail", () => {
    const { container } = render(<FolderCard folder={folder()} onOpen={() => {}} />);
    expect(imgSrc(container)).toContain("Travel/Iceland/waterfall drone.mp4");
    expect(imgSrc(container)).toContain("thumbnail");
  });

  it("keeps the user's picked cover over the latest file", () => {
    const { container } = render(
      <FolderCard folder={folder({ coverPicked: true })} onOpen={() => {}} />,
    );
    expect(imgSrc(container)).toContain("Travel/Iceland/beach.jpg");
  });

  it("falls back to the tint with no image at all", () => {
    const { container } = render(
      <FolderCard folder={folder({ cover: null, latest: null })} onOpen={() => {}} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("button", { name: /Iceland/ })).toBeTruthy();
  });

  it("keeps the tint behind the thumbnail, never under the name", () => {
    const { container } = render(
      <FolderCard folder={folder({ cover: null, latest: null })} onOpen={() => {}} />,
    );
    const card = screen.getByRole("button", { name: /Iceland/ });
    expect(card.style.background).toBe("");
    expect(container.querySelector("span")!.style.background).toContain("color-mix");
  });

  it("puts the name under the thumbnail, truncated, with the full name as its title", () => {
    const long = "a very long folder name that keeps going and going and going";
    render(<FolderCard folder={folder({ alias: long })} onOpen={() => {}} />);
    const name = screen.getByTitle(long);
    expect(name.textContent).toBe(long);
    expect(name.className).toContain("truncate");
    // The name sits after the image, not over it.
    const image = document.querySelector("img")!;
    expect(image.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names the folder in non-ASCII exactly, and counts what is inside", () => {
    render(<FolderCard folder={folder({ alias: "日本 2023 — café" })} onOpen={() => {}} />);
    expect(screen.getByTitle("日本 2023 — café").textContent).toBe("日本 2023 — café");
    expect(screen.getByText("3 photos, 2 videos, 1 recording")).toBeTruthy();
  });

  it("gives an audio-only folder a counts line so every card has the same label block", () => {
    render(
      <FolderCard
        folder={folder({
          counts: { video: 0, image: 0, audio: 3, folders: 0 },
          cover: null,
          latest: null,
        })}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByText("3 recordings")).toBeTruthy();
  });

  it("enters with a capped stagger and lifts and glows only on hover or focus", () => {
    const { container } = render(<FolderCard folder={folder()} index={9} onOpen={() => {}} />);
    const card = screen.getByRole("button", { name: /Iceland/ });
    expect(card.className).toContain("animate-ob-rise");
    expect(card.className).toContain("stagger");
    expect(card.className).toContain("hover:animate-ob-lift");
    expect(card.style.getPropertyValue("--stagger")).toBe("4");
    const image = container.querySelector("span")!;
    expect(image.className).toContain("group-hover:ob-glow-cover-inset");
    expect(image.className).toContain("group-focus-visible:ob-glow-cover-inset");
  });

  it("carries the cover colour as data through the style prop, not a literal", () => {
    render(<FolderCard folder={folder()} onOpen={() => {}} />);
    const card = screen.getByRole("button", { name: /Iceland/ });
    expect(card.style.getPropertyValue("--ob-cover")).toBe("#3a7bd5");
  });

  it("opens the folder when clicked", () => {
    const onOpen = vi.fn();
    render(<FolderCard folder={folder()} onOpen={onOpen} />);
    screen.getByRole("button", { name: /Iceland/ }).click();
    expect(onOpen).toHaveBeenCalledWith("Travel/Iceland");
  });
});
