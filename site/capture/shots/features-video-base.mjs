export default [
  {
    id: "features/files/grid",
    kind: "still",
    route: "/files",
    alt: "The Files page showing a library as a grid of video thumbnails with codec, size and bitrate under each.",
    waitFor: [/Big Buck Bunny/],
    // Height stops after row 2; 590 let a sliver of the third row's top edge show.
    crop: { rect: { x: 240, y: 80, width: 1184, height: 580 } },
    budgetKB: 220,
  },
  {
    id: "features/cleanup/duration-filter",
    kind: "clip",
    route: "/files",
    alt: "On the Files page, View & Filter opens and a duration filter is added, narrowing the list of videos down to the short ones.",
    waitFor: [/Big Buck Bunny/],
    crop: { rect: { x: 240, y: 80, width: 1200, height: 700 } },
    steps: async (page, { sleep }) => {
      await sleep(600);
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await sleep(700);
      await page.getByRole("button", { name: /add filter/i }).click();
      await sleep(700);
      await page.getByRole("option", { name: "Duration" }).click(); // defaults to "is under 30 seconds"
      await sleep(1600);
      const input = page.locator('input[type="number"]').first();
      await input.click({ clickCount: 3 });
      await page.keyboard.type("12", { delay: 180 });
      await sleep(1400);
    },
    tailMs: 900,
  },
];
