export default [
  {
    id: "features/files/images",
    kind: "still",
    route: "/images",
    alt: "The Images page showing a library as a grid of photo thumbnails, with filters and search along the top.",
    waitFor: [/Browse, filter and tidy your images/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 560 } },
    budgetKB: 220,
  },
  {
    id: "features/files/audio",
    kind: "still",
    route: "/audio-files?lib={lib:Library}",
    alt: "The Audio Files page: a list of tracks with their format, duration, bitrate and size.",
    waitFor: [/Kevin MacLeod|\.mp3/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 420 } },
  },
  {
    id: "features/duplicates/images",
    kind: "still",
    route: "/image-duplicates",
    alt: "Image duplicates: groups of look-alike pictures with the copy to keep marked, an Extract button, and the panel with the criteria.",
    waitFor: [/Extract/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Extract", exact: true }).click();
      await page
        .getByText(/\d groups?/)
        .first()
        .waitFor({ timeout: 60000 });
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 600 } },
  },
  {
    id: "features/duplicates/audio",
    kind: "still",
    route: "/audio-duplicates?lib={lib:Library}",
    alt: "Audio duplicates: a panel with the criteria duration and shared audio, and a group of matching tracks with the one to keep listed first and marked.",
    waitFor: [/Duplicates/],
    setup: async (page) => {
      await page
        .getByRole("button", { name: /find duplicates/i })
        .first()
        .click();
      await page
        .getByText(/\d groups?/)
        .first()
        .waitFor({ timeout: 120000 });
      // An earlier run's groups show while the new scan runs: let the button finish too.
      const scanning = page.getByRole("button", { name: /scanning/i });
      await scanning.waitFor({ timeout: 5000 }).catch(() => {});
      await scanning.waitFor({ state: "detached", timeout: 120000 });
    },
    crop: { rect: { x: 240, y: 80, width: 1184, height: 640 } },
  },
  {
    id: "features/compress/audio",
    kind: "still",
    route: "/audio-compress?lib={lib:Library}",
    alt: "The audio Compress page with its options beside the files: output format, file type, a bitrate slider with a quality label, and the estimated size and saving.",
    waitFor: [/Compress/],
    setup: async (page) => {
      await page.getByText("Bitrate", { exact: true }).first().waitFor();
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 828 } },
  },
  {
    id: "features/image-upscale/options",
    kind: "still",
    route: "/image-upscale",
    alt: "The Upscale options: quality tiers Fast, Sharp and Natural, a resize method, a switch to use the processor only, and what happens to the originals.",
    waitFor: [/Upscale/],
    setup: async (page) => {
      await page
        .getByRole("button", { name: /^Originals/ })
        .last()
        .click();
      await page.getByText("Keep both", { exact: true }).first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(500);
    },
    crop: { selectors: ["aside[aria-label='Upscale options']"], pad: 0 },
  },
  {
    id: "features/image-compress/options",
    kind: "still",
    viewport: { width: 1440, height: 1040 },
    route: "/image-compress",
    alt: "The image Compress settings: Format, a Quality slider, Max resolution, a Strip metadata switch, and the estimated size and saving for the selected pictures.",
    waitFor: [/Make images smaller/, /omar-elsharawy/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Select", exact: true }).click();
      const cards = page.locator("main img");
      await cards.nth(0).click();
      await cards.nth(1).click();
      await cards.nth(2).click();
      await page
        .getByText(/3 selected/)
        .first()
        .waitFor({ timeout: 10000 });
      await page.getByText("Strip metadata").first().waitFor({ timeout: 10000 });
      await page
        .getByText(/Estimated from \d+ sample/)
        .first()
        .waitFor({ timeout: 30000 });
    },
    crop: { selectors: ["aside[aria-label='Compression options']"], pad: 0 },
  },
  {
    id: "features/image-compress/live-photos",
    kind: "still",
    route: "/image-compress",
    alt: "The Live Photos window on image Compress: a choice between keeping the clip beside the compressed photo and skipping Live Photos, with Cancel and Compress buttons.",
    waitFor: [/Make images smaller/, /live/i],
    setup: async (page) => {
      await page.getByRole("button", { name: "Select", exact: true }).click();
      await page
        .locator("main")
        .getByText(/^live\.HEIC$/i)
        .first()
        .click();
      await page
        .getByText(/1 selected/)
        .first()
        .waitFor({ timeout: 10000 });
      await page
        .getByRole("button", { name: /^Compress/ })
        .last()
        .click();
      await page.getByText(/What happens to their motion clips/).waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
    },
    crop: { selectors: ["div.fixed.inset-0.z-50 > div.relative"], pad: 24 },
  },
  {
    id: "features/image-compress/page",
    kind: "still",
    route: "/image-compress",
    alt: "The image Compress page with three pictures picked: the row above them with the estimated size, the expected saving on each picture, and the options beside them.",
    waitFor: [/Make images smaller/, /omar-elsharawy/],
    setup: async (page) => {
      await page.getByRole("button", { name: "Select", exact: true }).click();
      const cards = page.locator("main img");
      await cards.nth(0).click();
      await cards.nth(1).click();
      await cards.nth(2).click();
      await page
        .getByText(/3 selected/)
        .first()
        .waitFor({ timeout: 10000 });
      await page.getByTestId("estimate-spinner").waitFor({ state: "detached", timeout: 30000 });
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 828 } },
    budgetKB: 260,
  },
];
