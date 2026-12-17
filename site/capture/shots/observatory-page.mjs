// Footage for the public Observatory page, always in the OLED look (pinTheme).
// The demo stack must be seeded first (site/capture/demo/seed.py): npm run capture -- --only observatory-page
const PHONE = { width: 390, height: 844 };

// The element alone proves nothing: wait until the playing clip has decoded a frame.
const decoded = (page) =>
  page.waitForFunction(
    () =>
      [...document.querySelectorAll("video")].some(
        (v) => v.readyState >= 2 && v.videoWidth > 0 && v.currentTime > 0.3,
      ),
    null,
    { timeout: 30000 },
  );

const openFeed = async (page) => {
  await page.getByRole("button", { name: "Feed" }).first().click();
  await page.locator("video").first().waitFor({ timeout: 20000 });
  await decoded(page);
  await page.waitForTimeout(800);
};

export default [
  {
    id: "observatory-page/library",
    pinTheme: "oled",
    kind: "still",
    route: "/observatory/folders?path=videos%2FMovies",
    alt: "Observatory's library on a black page: a wide grid of video thumbnails, each tile with its file name underneath.",
    waitFor: [/Big Buck Bunny/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 760 } },
    settleMs: 1400,
    budgetKB: 420,
  },
  {
    id: "observatory-page/library-phone",
    pinTheme: "oled",
    kind: "still",
    route: "/observatory/folders?path=videos%2FMovies",
    alt: "Observatory's library on a phone: a grid of video thumbnails on a black page, each tile with its file name underneath.",
    viewport: PHONE,
    waitFor: [/Big Buck Bunny/],
    crop: { rect: { x: 0, y: 0, ...PHONE } },
    settleMs: 1400,
    budgetKB: 420,
  },
  {
    id: "observatory-page/teaser",
    pinTheme: "oled",
    kind: "still",
    route: "/observatory/folders?path=videos%2FMovies",
    alt: "A close view of Observatory's library: a grid of video thumbnails on a black page.",
    waitFor: [/Big Buck Bunny/],
    crop: { rect: { x: 0, y: 0, width: 1296, height: 810 } },
    settleMs: 1400,
    budgetKB: 420,
  },
  {
    id: "observatory-page/feed-now",
    pinTheme: "oled",
    kind: "still",
    route: "/observatory/folders?path=videos%2FVertical",
    alt: "Observatory's Feed on a phone: one video fills the screen, with its name and folder at the top and the star, Live and Feed buttons down the right edge.",
    viewport: PHONE,
    waitFor: [/Sintel - Vertical Cut/],
    setup: openFeed,
    crop: { rect: { x: 0, y: 0, ...PHONE } },
    settleMs: 600,
    budgetKB: 420,
  },
  {
    id: "observatory-page/feed-next",
    pinTheme: "oled",
    kind: "still",
    route: "/observatory/folders?path=videos%2FVertical",
    alt: "Observatory's Feed on a phone after one step down: the next video fills the screen in the same layout.",
    viewport: PHONE,
    waitFor: [/Sintel - Vertical Cut/],
    setup: async (page) => {
      await openFeed(page);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(1200);
      await decoded(page);
      await page.waitForTimeout(800);
    },
    crop: { rect: { x: 0, y: 0, ...PHONE } },
    settleMs: 600,
    budgetKB: 420,
  },
  {
    id: "observatory-page/audio",
    pinTheme: "oled",
    kind: "still",
    route: "/observatory/audio?path=audio%2FKevin%20MacLeod",
    alt: "Observatory's full-screen audio player: the recording's name, the whole waveform, the transport, and the speed, repeat, volume and boost controls.",
    waitFor: [/Kevin MacLeod/, /Floating Cities\.mp3/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Play Floating Cities.mp3" }).click();
      await page.getByRole("button", { name: "Open full-screen player" }).click();
      await page.getByRole("dialog").waitFor({ timeout: 15000 });
      await page.waitForTimeout(1200);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    settleMs: 700,
    budgetKB: 420,
  },
];
