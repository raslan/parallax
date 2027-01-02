export default [
  {
    id: "features/libraries/overview",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "Settings, Libraries: a card for the Library folder with its path, the file count and last scan of its videos, images and audio, and the Refresh, Rescan, What is computed, Edit and Remove buttons.",
    waitFor: [/scanned/],
    crop: { rect: { x: 240, y: 200, width: 1184, height: 330 } },
  },
  {
    id: "features/libraries/computed",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "What is computed for a library: for videos the Exact-match hash, Visual fingerprint and Thumbnails, for images the Visual fingerprint, Content detection and Thumbnails, each with how many files have it and Compute and Delete buttons.",
    waitFor: [/scanned/],
    setup: async (page) => {
      await page
        .getByRole("button", { name: /^What is computed in/ })
        .first()
        .click();
      await page.getByText("Thumbnails").first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
    },
    viewport: { width: 1440, height: 1150 },
    crop: { rect: { x: 240, y: 80, width: 1184, height: 900 } },
  },
  {
    id: "features/files/view-filter",
    kind: "still",
    route: "/files",
    alt: "The View & Filter panel on the Files page: layout and sort at the top, a name box, and Add filter below.",
    waitFor: [/Big Buck Bunny/],
    setup: async (page) => {
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await page.getByRole("dialog").waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
    },
    crop: { rect: { x: 1056, y: 0, width: 384, height: 346 } },
  },
  {
    id: "features/files/list",
    kind: "still",
    route: "/files",
    alt: "The Files page in list view, with filename, codec, duration, bitrate, dates and size in columns.",
    waitFor: [/Big Buck Bunny/],
    setup: async (page) => {
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await page.getByTitle("List view").click();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15000 });
      await page.getByText("Filename").first().waitFor();
    },
    crop: { rect: { x: 240, y: 80, width: 1184, height: 455 } },
  },
  {
    id: "features/duplicates/results",
    kind: "still",
    route: "/duplicates",
    alt: "The Duplicates page: how many groups were found, a group with its copies side by side and the one to keep marked, and beside it the panel with the criteria that have to match.",
    waitFor: [/Duplicates/],
    setup: async (page) => {
      await page.getByRole("button", { name: /^extract$/i }).click();
      await page
        .getByText(/\d groups?/)
        .first()
        .waitFor({ timeout: 120000 });
      await page.getByRole("button", { name: /^extract$/i }).waitFor({ timeout: 120000 });
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 600 } },
  },
  {
    id: "features/compress/select",
    kind: "still",
    route: "/compress",
    alt: "The Compress page with several videos picked: the row with All, None, Invert, Smart and Skip, the estimated saving on each card, and the encoding options beside the files.",
    waitFor: [/Big Buck Bunny/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Select", exact: true }).click();
      await page
        .getByRole("group", { name: "Selection", exact: true })
        .getByRole("button", { name: "All", exact: true })
        .click();
      await page.mouse.move(5, 5);
      await page.waitForTimeout(600);
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 700 } },
    budgetKB: 220,
  },
  {
    id: "features/compress/settings",
    kind: "still",
    route: "/compress",
    alt: "The encoding options: video format, encoding speed, quality slider, maximum resolution, audio handling, and the estimated size and saving.",
    viewport: { width: 1440, height: 1300 }, // tall enough for every option and the estimates
    waitFor: [/Encoding options/],
    setup: async (page) => {
      const panel = page.getByRole("complementary", { name: "Encoding options" });
      for (const name of [/^Encoding speed/, /^Max resolution/, /^Audio/])
        await panel.getByRole("button", { name }).click();
      await page.waitForTimeout(600);
    },
    crop: { selectors: ["aside[aria-label='Encoding options']"], pad: 0 },
  },
  {
    id: "features/toolbox/fixes",
    kind: "still",
    route: "/toolbox",
    alt: "The Toolbox page with two fixes added, Trim and Rotate: each video shows its length before and after, and its picture turned.",
    waitFor: [/Add fix/, /Big Buck Bunny/],
    setup: async (page) => {
      for (const name of ["Trim", "Rotate"]) {
        await page.getByRole("button", { name: "Add fix" }).click();
        await page
          .getByRole("button", { name: new RegExp(`^${name}`) })
          .last()
          .click();
        await page.waitForTimeout(300);
      }
      await page.locator("input[type=number]").nth(1).fill("5");
      await page.evaluate(() => document.activeElement?.blur());
      await page.mouse.move(5, 5);
      await page.waitForTimeout(600);
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 560 } },
  },
  {
    id: "features/splice/merge",
    kind: "still",
    route: "/splice",
    alt: "Splice's Arrange step: the trail of steps, a box to find a file, three videos in order with a number to type and arrows to move them, and a notice that they can be joined without re-encoding.",
    waitFor: [/Join videos into one new file/i, /Tears of Steel/],
    setup: async (page) => {
      await page.getByPlaceholder("Filter by name…").fill("Part");
      const cards = page.locator("main img");
      await cards.nth(2).waitFor();
      for (const i of [0, 1, 2]) await cards.nth(i).click();
      await page.getByRole("button", { name: "Next: Arrange" }).click();
      await page
        .getByText(/Stream copy/)
        .first()
        .waitFor({ timeout: 15000 });
      await page.mouse.move(5, 5);
      await page.waitForTimeout(600);
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 620 } },
  },
  {
    id: "features/originals/list",
    kind: "still",
    route: "/originals",
    alt: "The Originals page: a summary of backups and space that can be recovered, and a backed-up file with its original and current size and restore and delete buttons.",
    waitFor: [/Backups/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 380 } },
  },
];
