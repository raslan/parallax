import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const publicDir = resolve(root, "public");
const html = readFileSync(resolve(root, "index.html"), "utf8");

interface Manifest {
  name: string;
  short_name: string;
  start_url: string;
  display: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}

const manifest = (): Manifest =>
  JSON.parse(readFileSync(resolve(publicDir, "manifest.webmanifest"), "utf8")) as Manifest;

/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string): string {
  const png = readFileSync(path);
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

describe("web app manifest", () => {
  it("installs as Parallax, opening the app root full screen", () => {
    expect(manifest()).toMatchObject({
      name: "Parallax",
      short_name: "Parallax",
      start_url: "/",
      display: "standalone",
    });
  });

  it("names only root-relative icons that ship with the app, at the sizes it claims", () => {
    const { icons } = manifest();
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) {
      expect(icon.src).toMatch(/^\/(?!\/)/);
      expect(icon.src).not.toContain("://");
      const file = resolve(publicDir, `.${icon.src}`);
      expect(existsSync(file), icon.src).toBe(true);
      if (icon.type === "image/png") expect(pngSize(file), icon.src).toBe(icon.sizes);
    }
  });
});

describe("index.html", () => {
  const doc = html.replace(/\s+/g, " ");

  it("links the manifest and a 180px home screen icon", () => {
    expect(doc).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest"/);
    expect(doc).toMatch(/<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
    expect(pngSize(resolve(publicDir, "icons/apple-touch-icon.png"))).toBe("180x180");
  });

  it("covers the whole screen, below a standard status bar", () => {
    expect(doc).toContain("viewport-fit=cover");
    expect(doc).toContain('name="apple-mobile-web-app-status-bar-style" content="default"');
    // black-translucent puts iOS's top blur over the header and cannot be undone in CSS
    expect(doc).not.toContain("black-translucent");
  });
});
