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
  cover: "Travel/Iceland/waterfall drone.mp4",
  coverPicked: false,
  color: "#3a7bd5",
  counts: { video: 2, image: 3, audio: 1, folders: 0 },
  inside: { video: 2, image: 3, audio: 1 },
  ...over,
});

const imgSrc = (container: HTMLElement) => {
  const img = container.querySelector("img");
  return img ? decodeURIComponent(img.getAttribute("src") ?? "") : "";
};

describe("FolderCard", () => {
  it("shows the folder's cover as its thumbnail", () => {
    const { container } = render(<FolderCard rootId={1} folder={folder()} onOpen={() => {}} />);
    expect(imgSrc(container)).toContain("Travel/Iceland/waterfall drone.mp4");
    expect(imgSrc(container)).toContain("thumbnail");
  });

  it("shows the picked cover just the same: the server already chose which one", () => {
    const { container } = render(
      <FolderCard
        rootId={1}
        folder={folder({ cover: "Travel/Iceland/beach.jpg", coverPicked: true })}
        onOpen={() => {}}
      />,
    );
    expect(imgSrc(container)).toContain("Travel/Iceland/beach.jpg");
  });

  it("falls back to the tint with no image at all", () => {
    const { container } = render(
      <FolderCard rootId={1} folder={folder({ cover: null })} onOpen={() => {}} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("button", { name: /Iceland/ })).toBeTruthy();
  });

  it("is wholly the thumbnail: no card colour, no separate label block", () => {
    const { container } = render(<FolderCard rootId={1} folder={folder()} onOpen={() => {}} />);
    const card = screen.getByRole("button", { name: /Iceland/ });
    expect(card.className).toContain("aspect-4/3");
    expect(card.style.getPropertyValue("--ob-cover")).toBe("");
    expect(card.className).not.toContain("ob-glow");
    const image = container.querySelector("img")!;
    const name = screen.getByTitle("Iceland");
    expect(card.contains(name)).toBe(true);
    expect(image.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // On the label itself, so the darkening reaches the top of the name at every card size.
    expect(name.parentElement!.style.backgroundImage).toContain("--ob-scrim");
  });

  it("keeps the tint behind a missing thumbnail", () => {
    render(<FolderCard rootId={1} folder={folder({ cover: null })} onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: /Iceland/ }).style.background).toContain("color-mix");
  });

  it("truncates a long name, keeping the full name as its title", () => {
    const long = "a very long folder name that keeps going and going and going";
    render(<FolderCard rootId={1} folder={folder({ alias: long })} onOpen={() => {}} />);
    const name = screen.getByTitle(long);
    expect(name.textContent).toBe(long);
    expect(name.className).toContain("truncate");
  });

  it("names the folder in non-ASCII exactly, and counts what is inside", () => {
    render(
      <FolderCard rootId={1} folder={folder({ alias: "日本 2023 — café" })} onOpen={() => {}} />,
    );
    expect(screen.getByTitle("日本 2023 — café").textContent).toBe("日本 2023 — café");
    expect(screen.getByText("3 photos, 2 videos, 1 recording")).toBeTruthy();
  });

  it("gives an audio-only folder a counts line so every card has the same label block", () => {
    render(
      <FolderCard
        rootId={1}
        folder={folder({
          counts: { video: 0, image: 0, audio: 3, folders: 0 },
          inside: { video: 0, image: 0, audio: 3 },
          cover: null,
        })}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByText("3 recordings")).toBeTruthy();
  });

  it("enters with a capped stagger and lifts by transition, so hover-off never replays the enter", () => {
    render(<FolderCard rootId={1} folder={folder()} index={9} onOpen={() => {}} />);
    const card = screen.getByRole("button", { name: /Iceland/ });
    expect(card.className).toContain("animate-ob-rise");
    expect(card.className).toContain("stagger");
    expect(card.className).toContain("ob-lift");
    expect(card.className).not.toContain("hover:animate");
    expect(card.style.getPropertyValue("--stagger")).toBe("4");
  });

  it("opens the folder when clicked", () => {
    const onOpen = vi.fn();
    render(<FolderCard rootId={1} folder={folder()} onOpen={onOpen} />);
    screen.getByRole("button", { name: /Iceland/ }).click();
    expect(onOpen).toHaveBeenCalledWith("Travel/Iceland");
  });
});
