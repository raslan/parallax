// Features pages: the image and audio versions of shared pages.
export default [
  {
    id: "features/files/images",
    kind: "still",
    route: "/images",
    alt: "The Images page showing a library as a grid of photo thumbnails, with filters and search along the top.",
    waitFor: [/Browse and manage images/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 560 } },
    budgetKB: 220,
  },
  {
    id: "features/files/audio",
    kind: "still",
    route: "/audio-files",
    alt: "The Audio Files page: a list of tracks with their format, duration, bitrate and size.",
    waitFor: [/Kevin MacLeod|\.mp3/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 420 } },
  },
  {
    id: "features/duplicates/images",
    kind: "still",
    route: "/image-duplicates",
    alt: "Image duplicates: a similarity slider, a Find Duplicates button, and groups of look-alike pictures.",
    waitFor: [/Min similarity/],
    setup: async (page) => {
      await page
        .getByRole("button", { name: /find duplicates/i })
        .first()
        .click();
      await page
        .getByText(/similar|duplicate group|group/i)
        .first()
        .waitFor({ timeout: 60000 })
        .catch(() => {});
    },
    crop: { rect: { x: 240, y: 80, width: 1184, height: 560 } },
  },
  {
    id: "features/duplicates/audio",
    kind: "still",
    route: "/audio-duplicates",
    alt: "Audio duplicates: criteria chips for duration and shared audio, and a group of matching tracks with the one to keep listed first and marked.",
    waitFor: [/Duplicates/],
    setup: async (page) => {
      await page
        .getByRole("button", { name: /find duplicates/i })
        .first()
        .click();
      await page
        .getByText(/duplicate groups? found/)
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
    route: "/audio-compress",
    alt: "Audio compression settings: output format, a bitrate slider with a quality label, and the estimated size and saving.",
    waitFor: [/Compress/],
    setup: async (page) => {
      await page
        .getByText(/Encoding settings|settings/i)
        .first()
        .click();
      await page.getByText("Bitrate", { exact: true }).first().waitFor();
    },
    crop: { rect: { x: 832, y: 0, width: 608, height: 560 } },
  },
  {
    id: "features/originals/quarantined",
    kind: "still",
    route: "/image-quarantined",
    alt: "The Quarantined page listing images set aside, each with restore and permanent-delete buttons.",
    waitFor: [/Quarantined/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 360 } },
  },
  {
    id: "features/image-upscale/options",
    kind: "still",
    route: "/image-upscale",
    alt: "The Upscale options: quality tiers Fast, Sharp and Natural, a resize method, and a switch to use the processor only.",
    waitFor: [/Upscale/],
    setup: async (page) => {
      await page
        .getByRole("button", { name: /fast|upscale settings|·/i })
        .first()
        .click()
        .catch(() => {});
      await page.getByText("Resize method").first().waitFor({ timeout: 10000 });
    },
    crop: { rect: { x: 832, y: 0, width: 608, height: 490 } },
  },
  {
    id: "features/image-compress/options",
    kind: "still",
    route: "/image-compress",
    alt: "The image Compress settings: Format, a Quality slider, Max resolution, a Strip metadata switch, and the estimated size and saving for the selected pictures.",
    waitFor: [/Make images smaller/, /\d+ images/],
    setup: async (page) => {
      await page.getByRole("button", { name: "All", exact: true }).click();
      await page
        .getByRole("button", { name: /same format/i })
        .first()
        .click();
      await page.getByText("Strip metadata").first().waitFor({ timeout: 10000 });
      await page
        .getByText(/Estimated from \d+ sample/)
        .first()
        .waitFor({ timeout: 30000 });
    },
    crop: { rect: { x: 832, y: 0, width: 608, height: 810 } },
  },
  {
    id: "features/image-compress/page",
    kind: "still",
    route: "/image-compress",
    alt: "The image Compress page with three pictures selected, and the bar at the bottom showing the estimated size, the saving and the Compress button.",
    waitFor: [/Make images smaller/, /\d+ images/],
    setup: async (page) => {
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
    crop: { rect: { x: 240, y: 80, width: 1184, height: 800 } },
    budgetKB: 220,
  },
];
