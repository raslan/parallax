export default [
  {
    id: "features/content-review/label-filter",
    kind: "still",
    route: "/images",
    alt: "The Images page with a detection-label filter: matching images appear in a grid with their detection labels, thumbnails blurred.",
    waitFor: [/View & Filter/],
    setup: async (page) => {
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await page.getByRole("button", { name: /add filter/i }).click();
      // The label list is long and scrolls; narrow it by typing so the option is on screen.
      await page.keyboard.type("FEET_COVERED");
      await page.getByRole("option", { name: "FEET_COVERED" }).click();
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Close" })
        .first()
        .click()
        .catch(() => {});
      await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15000 });
      await page
        .getByText(/files · \d+/i)
        .first()
        .waitFor({ timeout: 60000 });
    },
    // Thumbnails are blurred as a rule for this page, whatever the demo images contain.
    blur: ["main img"],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 410 } },
  },
];
