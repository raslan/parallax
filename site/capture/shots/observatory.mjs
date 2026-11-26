// Observatory: its Library, viewer, Audio dock and player, search, favorites and header pills.
// The demo stack must be seeded first (site/capture/demo/seed.py), and re-run after the look
// changes: npm run capture -- --only observatory
export default [
  {
    id: "observatory/library/folders",
    kind: "still",
    route: "/observatory",
    alt: "Observatory's Library page: the Library folder with the number of folders it holds, and a card for each folder with what is inside.",
    waitFor: [/organize-sandbox/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 500 } },
    settleMs: 900,
  },
  {
    id: "observatory/library/folder",
    themes: true,
    kind: "still",
    route: "/observatory?path=images%2FTravel",
    alt: "A folder open in Observatory: a wide cover photo with its name and photo count, and rows of photo thumbnails beneath.",
    waitFor: [/Trips 2023/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 760 } },
    settleMs: 1000,
    budgetKB: 340,
  },
  {
    id: "observatory/library/hero-glow",
    kind: "still",
    route: "/observatory?path=images%2FTravel",
    alt: "A folder's cover photo filling its wide hero, with a soft glow in the photo's own colour around it.",
    waitFor: [/Trips 2023/],
    crop: { rect: { x: 40, y: 60, width: 1360, height: 280 } },
    settleMs: 1000,
  },
  {
    id: "observatory/library/viewer-photo",
    kind: "still",
    route:
      "/observatory?path=images%2FTravel&open=images%2FTravel%2Fomar-elsharawy-Dh7IdyCHiwA-unsplash.jpg",
    alt: "A photo open in the full-screen viewer, with arrows to step between photos and a filmstrip of nearby pictures along the bottom.",
    waitFor: ['[role="dialog"]'],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    settleMs: 1400,
    budgetKB: 420,
  },
  {
    id: "observatory/library/viewer-video",
    kind: "still",
    route:
      "/observatory?path=videos%2FMovies&open=videos%2FMovies%2FBig%20Buck%20Bunny%20(2008).mp4",
    alt: "A video open in the viewer with its playback controls, and a filmstrip of the folder's other videos below.",
    waitFor: ['[role="dialog"]'],
    setup: async (page) => {
      await page.locator("video").first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(1800);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    settleMs: 800,
    budgetKB: 320,
  },
  {
    id: "observatory/audio/dock",
    themes: true,
    kind: "still",
    route: "/observatory/audio?path=audio%2FKevin%20MacLeod",
    alt: "The Audio page with a recording playing: its row is highlighted and the dock along the bottom shows the waveform, the transport and the sound controls.",
    waitFor: [/Kevin MacLeod/, /Floating Cities\.mp3/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Play Floating Cities.mp3" }).click();
      await page.locator('section[aria-label="Audio player"]').waitFor({ timeout: 15000 });
      await page.waitForTimeout(1400);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    settleMs: 900,
    budgetKB: 280,
  },
  {
    id: "observatory/audio/player",
    themes: true,
    kind: "still",
    route: "/observatory/audio?path=audio%2FKevin%20MacLeod",
    alt: "The audio player at full size: the recording's name, a large waveform, the transport, and the speed, repeat, volume and boost controls.",
    waitFor: [/Kevin MacLeod/, /Floating Cities\.mp3/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Play Floating Cities.mp3" }).click();
      await page.getByRole("button", { name: "Open full-screen player" }).click();
      await page.getByRole("dialog").waitFor({ timeout: 15000 });
      await page.waitForTimeout(1200);
    },
    crop: { rect: { x: 300, y: 200, width: 840, height: 500 } },
    settleMs: 700,
    budgetKB: 180,
  },
  {
    id: "observatory/search/results",
    kind: "still",
    route: "/observatory",
    alt: "The search box over Observatory with the query tears: a folder chip and every matching video as a large thumbnail with its name, a Go to file link and where it lives.",
    waitFor: [/organize-sandbox/],
    setup: async (page) => {
      await page.keyboard.press("/");
      const input = page.getByLabel("Search photos, videos and audio");
      await input.waitFor({ timeout: 10000 });
      await input.fill("tears");
      await page.getByText("Videos", { exact: true }).first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(1200);
    },
    crop: { selectors: ['[role="dialog"] > div'], pad: 0 },
    settleMs: 600,
    budgetKB: 280,
  },
  {
    id: "observatory/favorites/folders",
    themes: true,
    kind: "still",
    route: "/observatory",
    alt: "Favorites in Observatory, grouped by folder: a tile for each folder that holds favorites, a small collage of its starred pictures, its name and how many it has.",
    waitFor: [/organize-sandbox/],
    setup: async (page) => {
      await page
        .getByRole("radiogroup", { name: "Browse or Favorites" })
        .getByRole("radio", { name: "Favorites" })
        .click();
      await page.getByText("Trips 2023", { exact: true }).first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(900);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 690 } },
    settleMs: 800,
    budgetKB: 280,
  },
  {
    id: "observatory/favorites/all",
    kind: "still",
    route: "/observatory",
    alt: "Favorites in Observatory shown all together as one gallery of starred photos and videos, each with its star.",
    waitFor: [/organize-sandbox/],
    setup: async (page) => {
      await page
        .getByRole("radiogroup", { name: "Browse or Favorites" })
        .getByRole("radio", { name: "Favorites" })
        .click();
      await page
        .getByRole("radiogroup", { name: "Favorites layout" })
        .getByRole("radio", { name: "All", exact: true })
        .click();
      await page
        .locator('[data-ob-entry="images/Travel/IMG_0042.jpg"]')
        .waitFor({ timeout: 15000 });
      await page.waitForTimeout(900);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 790 } },
    settleMs: 800,
    budgetKB: 280,
  },
  {
    id: "observatory/header/observatory-pill",
    kind: "still",
    route: "/files",
    alt: "The Observatory pill in Parallax's header: the O lettermark with a star in orbit, and the word Observatory.",
    waitFor: [/Big Buck Bunny/],
    crop: { selectors: ['header a[aria-label="Observatory"]'], pad: 8 },
    settleMs: 800,
  },
  {
    id: "observatory/header/parallax-pill",
    kind: "still",
    route: "/observatory",
    alt: "The Parallax pill in Observatory's header: the P lettermark with its own star in orbit, and the word Parallax.",
    waitFor: [/organize-sandbox/],
    crop: { selectors: ['header a[aria-label="Parallax"]'], pad: 8 },
    settleMs: 800,
  },
  {
    id: "observatory/library/open-viewer",
    kind: "clip",
    route: "/observatory?path=images%2FTravel",
    alt: "A photo thumbnail in Observatory is clicked and grows into the full-screen viewer; the next photo is shown, then the view returns.",
    waitFor: [/Trips 2023/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    steps: async (page, { sleep }) => {
      await sleep(700);
      await page
        .locator('[data-ob-entry="images/Travel/omar-elsharawy-Dh7IdyCHiwA-unsplash.jpg"]')
        .click();
      await page.getByRole("dialog").waitFor({ timeout: 15000 });
      await sleep(1500);
      await page.keyboard.press("ArrowRight");
      await sleep(1400);
      await page.keyboard.press("Escape");
      await sleep(600);
    },
    budgetKB: 900,
    tailMs: 700,
  },
  {
    id: "observatory/audio/expand",
    kind: "clip",
    route: "/observatory/audio?path=audio%2FKevin%20MacLeod",
    alt: "A recording is playing in the dock; the expand button turns the dock into the full-screen player, which grows out of the waveform.",
    waitFor: [/Kevin MacLeod/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Play Floating Cities.mp3" }).click();
      await page.locator('section[aria-label="Audio player"]').waitFor({ timeout: 15000 });
      await page.waitForTimeout(900);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    steps: async (page, { sleep }) => {
      await sleep(700);
      await page.getByRole("button", { name: "Open full-screen player" }).click();
      await page.getByRole("dialog").waitFor({ timeout: 15000 });
      await sleep(2000);
    },
    budgetKB: 900,
    tailMs: 800,
  },
  {
    id: "observatory/header/orbit",
    kind: "clip",
    hires: true,
    route: "/files",
    alt: "The two header buttons in turn: Parallax's Observatory pill with its star in orbit, then Observatory's Parallax pill with its own star in orbit.",
    waitFor: [/Big Buck Bunny/],
    crop: { rect: { x: 1060, y: 0, width: 380, height: 56 } },
    steps: async (page, { sleep }) => {
      await sleep(1000);
      await page.getByRole("link", { name: "Observatory" }).click();
      await page.getByRole("link", { name: "Parallax" }).waitFor({ timeout: 15000 });
      await sleep(2600);
    },
    budgetKB: 320,
    tailMs: 700,
  },
];
