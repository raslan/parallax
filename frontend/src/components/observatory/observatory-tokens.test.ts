import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");

/** The text of the first `{ ... }` block that follows `selector`. */
function block(selector: string): string {
  const start = css.indexOf(selector);
  expect(start, `${selector} exists`).toBeGreaterThan(-1);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`${selector} is not closed`);
}

describe("Observatory shell tokens", () => {
  const shell = block("\n.ob-shell {");

  it.each([
    "--radius",
    "--ob-scrim",
    "--ob-glow",
    "--ob-radius-card",
    "--ob-radius-pill",
    "--ob-bar-h",
  ])("the shell defines %s", (token) => {
    expect(shell).toContain(`${token}:`);
  });

  it("uses no hex colour literal inside the shell block", () => {
    expect(shell).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe("Observatory cover glow utilities", () => {
  it.each(["ob-glow-cover", "ob-glow-cover-sm"])(
    "defines @utility %s from the element's own --ob-cover, falling back to the accent",
    (name) => {
      const body = block(`@utility ${name} {`);
      expect(body).toContain("box-shadow:");
      expect(body).toContain("var(--ob-cover, var(--px-accent))");
      expect(body).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    },
  );
});

describe("Observatory motion vocabulary", () => {
  const theme = block("@theme inline");

  it.each(["orbit", "rise", "ring"])("defines animate-ob-%s in @theme", (name) => {
    expect(theme).toContain(`--animate-ob-${name}:`);
    expect(theme).toContain(`@keyframes ob-${name}`);
  });

  it("animates transform and opacity only", () => {
    const keyframes = [...theme.matchAll(/@keyframes ob-[\w-]+/g)];
    expect(keyframes).toHaveLength(3);
    for (const m of keyframes) {
      const body = block(m[0]);
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((p) => p[1]);
      for (const p of props) expect(["transform", "opacity"]).toContain(p);
    }
  });

  it("lifts tiles with a transform-only transition, never an animation that replaces the enter", () => {
    expect(css).not.toContain("--animate-ob-lift");
    const lift = css.slice(css.indexOf("@utility ob-lift"));
    expect(lift.slice(0, lift.indexOf("\n}"))).toMatch(/transition:\s*transform\b/);
  });

  it("keeps the global reduced-motion rule after the animations", () => {
    const reduced = css.indexOf("prefers-reduced-motion: reduce");
    expect(reduced).toBeGreaterThan(css.lastIndexOf("--animate-ob-"));
    const media = block("prefers-reduced-motion: reduce");
    expect(media.trimStart()).toMatch(/^\*,/);
    const rule = media;
    expect(rule).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(rule).toMatch(/animation-iteration-count:\s*1\s*!important/);
  });
});
