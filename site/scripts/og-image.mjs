#!/usr/bin/env node
// Renders the link-preview image (public/og.png, 1200x630) and the iOS home-screen icon (app/apple-icon.png)
// from the site's own pieces: the Playfair headline, the default theme's colours and the hero screenshot.
// Re-run after the hero screenshot or the headline changes:  npm run og
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(join(SITE, "../package.json"))("playwright");

// The default theme, read from the generated list so the image follows the site.
const themes = readFileSync(join(SITE, "lib/themes.generated.ts"), "utf8");
const first = themes.match(/"background": "([^"]+)",\s*"card": "([^"]+)",\s*"accent": "([^"]+)"/);
if (!first) throw new Error("could not read the default theme from lib/themes.generated.ts");
const [, BG, , ACCENT] = first;

const fontDir = join(SITE, "node_modules/@fontsource-variable/playfair/files");
const font = (name) => pathToFileURL(join(fontDir, name)).href;
const shot = pathToFileURL(join(SITE, "public/media/landing/hero/files-grid.webp")).href;

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"PF";src:url("${font("playfair-latin-opsz-normal.woff2")}");font-weight:300 900;font-style:normal}
@font-face{font-family:"PF";src:url("${font("playfair-latin-opsz-italic.woff2")}");font-weight:300 900;font-style:italic}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:${BG};color:#f2f3f7;font-family:system-ui,sans-serif;position:relative}
.glow{position:absolute;inset:0;background:radial-gradient(60% 70% at 85% 80%, color-mix(in srgb, ${ACCENT} 22%, transparent), transparent 70%)}
.copy{position:absolute;left:72px;top:0;bottom:0;width:480px;display:flex;flex-direction:column;justify-content:center}
.brand{position:absolute;left:72px;top:56px;display:flex;align-items:center;gap:14px;font-size:26px;font-weight:600;letter-spacing:-.01em}
.brand b{color:${ACCENT};font-family:ui-monospace,monospace;font-size:30px}
h1{font-family:"PF",serif;font-weight:500;font-size:68px;line-height:1.04;letter-spacing:-.02em}
h1 em{color:${ACCENT};font-style:italic}
.tag{margin-top:28px;font-size:25px;color:#9aa0ae;line-height:1.4}
.shot{position:absolute;left:600px;top:150px;width:900px;border-radius:14px 0 0 0;border:1px solid rgba(255,255,255,.14);box-shadow:0 40px 90px -30px #000}
</style><div class="glow"></div>
<div class="brand"><b>P</b>Parallax</div>
<div class="copy"><h1>The Swiss Army knife for <em>your media library.</em></h1>
<p class="tag">Free and open source.</p></div>
<img class="shot" src="${shot}">`;

const tmp = mkdtempSync(join(tmpdir(), "px-og-"));
const page = await (await chromium.launch()).newPage({ viewport: { width: 1200, height: 630 } });
writeFileSync(join(tmp, "og.html"), html);
await page.goto(pathToFileURL(join(tmp, "og.html")).href);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({ path: join(SITE, "public/og.png"), type: "png" });

// The Observatory page's preview: pure black, the white mark (orbit frozen) and wordmark, the pitch line.
const mark = `<svg viewBox="-50 -50 100 100" style="width:1.9em;height:1.9em;margin:-.5em -.62em -.5em -.52em;overflow:visible;flex:none;color:#fff;filter:drop-shadow(0 0 18px #ffffff40)">
<text x="0" y="22" text-anchor="middle" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="62" font-weight="700" fill="currentColor">O</text>
<g transform="rotate(-25)"><ellipse rx="40" ry="15" fill="none" stroke="currentColor" stroke-width=".8" opacity=".5"/>
<circle cx="40" r="2.6" fill="currentColor"/><line x1="40" y1="-5.5" x2="40" y2="5.5" stroke="currentColor" opacity=".6"/>
<line x1="34.5" y1="0" x2="45.5" y2="0" stroke="currentColor" opacity=".6"/></g></svg>`;
writeFileSync(
  join(tmp, "og-observatory.html"),
  `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#000;color:#f2f2f6;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center}
.word{display:flex;align-items:center;font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:700;font-size:120px;letter-spacing:-.03em;line-height:1}
.sub{margin-top:44px;font-size:30px;line-height:1.45;color:#8b8b96;text-align:center}
</style><div class="word">${mark}<span>bservatory</span></div>
<p class="sub">Parallax is where you manage it.<br>Observatory is where you enjoy it.</p>`,
);
await page.goto(pathToFileURL(join(tmp, "og-observatory.html")).href);
await page.screenshot({ path: join(SITE, "public/og-observatory.png"), type: "png" });

// iOS home-screen icon: the favicon artwork, full bleed.
const svg = readFileSync(join(SITE, "app/icon.svg"), "utf8").replace(" rx='3'", "");
await page.setViewportSize({ width: 180, height: 180 });
writeFileSync(
  join(tmp, "icon.html"),
  `<body style="margin:0">${svg.replace("<svg ", "<svg width='180' height='180' ")}`,
);
await page.goto(pathToFileURL(join(tmp, "icon.html")).href);
await page.screenshot({ path: join(SITE, "app/apple-icon.png"), type: "png" });

await page.context().browser().close();
rmSync(tmp, { recursive: true, force: true });
console.log("og: wrote public/og.png, public/og-observatory.png and app/apple-icon.png");
