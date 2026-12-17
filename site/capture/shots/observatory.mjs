// Observatory: its Library, viewer, Audio page and player, search, favorites and header pills.
// The demo stack must be seeded first (site/capture/demo/seed.py), and re-run after the look
// changes: npm run capture -- --only observatory
export default [
  {
    id: "observatory/library/all",
    kind: "still",
    route: "/observatory",
    alt: "Observatory's Library page: every photo and video in the library in one wrapping grid, each tile with its file name underneath, below the Browse and Favorites switch and the View & Filter button.",
    waitFor: [/unsplash/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 560 } },
    settleMs: 1400,
    budgetKB: 320,
  },
  {
    id: "observatory/library/folders",
    kind: "still",
    route: "/observatory/folders",
    alt: "Observatory's Folders page: the Library folder's wide cover, and below it a wrapping grid of folder cards, each with its name, what it holds and its cover picture.",
    waitFor: [/videos/i, /images/i],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 760 } },
    settleMs: 1200,
    budgetKB: 240,
  },
  {
    id: "observatory/library/folder",
    themes: true,
    kind: "still",
    route: "/observatory/folders?path=images%2FPeople",
    alt: "The Weekend mix folder open on Observatory's Folders page: a wide cover photo, then a grid of photos, each with its file name underneath.",
    waitFor: [/Weekend mix/, /photo-/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 750 } },
    settleMs: 1100,
    budgetKB: 300,
  },
  {
    id: "observatory/library/viewer-photo",
    kind: "still",
    route:
      "/observatory/folders?path=images%2FTravel&open=images%2FTravel%2Fomar-elsharawy-Dh7IdyCHiwA-unsplash.jpg",
    alt: "A photo open in Observatory's viewer over a dark backdrop, with arrows to step between photos and a filmstrip of nearby pictures along the bottom.",
    waitFor: ['[role="dialog"]'],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 900 } },
    settleMs: 1600,
    budgetKB: 420,
  },
  {
    id: "observatory/library/viewer-video",
    kind: "still",
    route:
      "/observatory/folders?path=videos%2FMovies&open=videos%2FMovies%2FBig%20Buck%20Bunny%20(2008).mp4",
    alt: "A video open in Observatory's viewer over a dark backdrop, with its playback controls and a filmstrip of the folder's other videos below.",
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
    id: "observatory/audio/rows",
    kind: "still",
    route: "/observatory/audio?path=audio%2FKevin%20MacLeod",
    alt: "The Audio page in a folder: one row per recording with its play button, name, length and star, and no waveform in the list.",
    waitFor: [/Kevin MacLeod/, /Floating Cities\.mp3/],
    crop: { rect: { x: 0, y: 0, width: 1440, height: 520 } },
    settleMs: 900,
  },
  {
    id: "observatory/audio/dock",
    themes: true,
    kind: "still",
    route: "/observatory/audio?path=audio%2FKevin%20MacLeod",
    alt: "The Audio page with Floating Cities.mp3 playing: its row is highlighted, every row stays name and star only, and the dock along the bottom shows the waveform, transport and volume controls.",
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
    alt: "The search box over Observatory with the query tears: a folder chip and every matching video as a thumbnail with its name underneath, a Go to file link and the folder it lives in.",
    waitFor: ["[data-ob-entry]"],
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
    route: "/observatory/folders",
    alt: "Favorites in Observatory, grouped by folder: a tile for each folder that holds favorites, a small collage of its starred pictures, its name and how many it has.",
    waitFor: [/videos/i],
    setup: async (page) => {
      await page
        .getByRole("radiogroup", { name: "Browse or Favorites" })
        .getByRole("radio", { name: "Favorites" })
        .click();
      await page.getByText("Trips 2023", { exact: true }).first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(900);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 760 } },
    settleMs: 800,
    budgetKB: 280,
  },
  {
    id: "observatory/favorites/all",
    kind: "still",
    route: "/observatory/folders",
    alt: "Favorites in Observatory shown all together as one gallery of starred photos and videos, each with its name underneath and its star.",
    waitFor: [/videos/i],
    setup: async (page) => {
      await page
        .getByRole("radiogroup", { name: "Browse or Favorites" })
        .getByRole("radio", { name: "Favorites" })
        .click();
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await page
        .getByRole("radiogroup", { name: "Favorites layout" })
        .getByRole("radio", { name: "All", exact: true })
        .click();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15000 });
      await page.evaluate(() => document.activeElement?.blur());
      await page
        .locator('[data-ob-entry="images/Travel/IMG_0042.jpg"]')
        .waitFor({ timeout: 15000 });
      await page.waitForTimeout(900);
    },
    crop: { rect: { x: 0, y: 0, width: 1440, height: 800 } },
    settleMs: 800,
    budgetKB: 300,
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
    waitFor: ["[data-ob-entry]"],
    crop: { selectors: ['header a[aria-label="Parallax"]'], pad: 8 },
    settleMs: 800,
  },
  {
    id: "observatory/library/open-viewer",
    kind: "clip",
    route: "/observatory/folders?path=images%2FTravel",
    alt: "A photo thumbnail in Observatory is clicked and grows into the full-screen viewer over a dark backdrop; the next photo is shown, then the view returns.",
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
  {
    id: "observatory/libraries/switcher",
    kind: "still",
    route: "/observatory",
    alt: "Observatory's library switcher open in the top bar: a list of the libraries, each with its name and folder and the current one ticked, and Manage libraries at the end.",
    waitFor: ["[data-ob-entry]"],
    setup: async (page) => {
      await page.getByRole("button", { name: "Switch library" }).click();
      await page.getByRole("menu").waitFor({ timeout: 15000 });
    },
    crop: { rect: { x: 640, y: 0, width: 800, height: 260 } },
    settleMs: 500,
  },
  {
    id: "observatory/libraries/settings",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "Settings, Libraries: a card for each folder with its path, file counts and the Refresh, Rescan, What is computed, Edit and Remove buttons, then the Library check interval and the Observatory cache with its Clear cache button.",
    waitFor: [/Field recordings/, /Library check/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 820 } },
    settleMs: 900,
    budgetKB: 260,
  },
  {
    id: "observatory/libraries/add",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "The Add a folder window: a path box with a browse button, and tick boxes to add the folder as videos, images and audio.",
    waitFor: [/Library check|Audio/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Add folder" }).click();
      await page.getByText("Add it as").waitFor({ timeout: 15000 });
      await page.locator("#add-folder-path").fill("/field");
      await page.locator("#add-folder-path").blur(); // Tab would open the Browse tooltip
      await page
        .getByText(/3 files/)
        .first()
        .waitFor({ timeout: 15000 });
      await page.waitForTimeout(800);
    },
    crop: { selectors: ["[role=dialog]"], pad: 16 },
    settleMs: 400,
  },
  {
    id: "observatory/libraries/remove",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "The Remove window for a folder: it says your files are never touched, and offers to remove it and keep favorites and names, remove everything, or cancel.",
    waitFor: [/Library check|Audio/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Remove Field recordings" }).click();
      await page.getByText("Remove everything").waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
    },
    crop: { selectors: ["[role=dialog]"], pad: 16 },
    settleMs: 400,
  },
  {
    id: "observatory/library/tile-size",
    kind: "still",
    route: "/observatory/folders?path=images%2FPeople",
    alt: "Observatory's View & Filter panel on the Folders page: the All, Photos and Videos switch, tile size S, M, L and XL, a name box, sort, and filters.",
    waitFor: [/Weekend mix/, /photo-/],
    setup: async (page) => {
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await page.getByRole("dialog").waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
    },
    crop: { rect: { x: 1056, y: 0, width: 384, height: 520 } },
    settleMs: 900,
  },
];
