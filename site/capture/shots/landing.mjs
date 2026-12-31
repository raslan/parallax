// Landing page captures (RAS-78). Hero still: the Files grid, the first screen Parallax ever had.
// Re-run after the app's look changes: npm run capture -- --only landing
export default [
  {
    id: "landing/hero/files-grid",
    themes: true,
    kind: "still",
    route: "/files",
    alt: "The Parallax Files page: the top bar with the section tabs, the sidebar, and a grid of video thumbnails with codec, size and duration under each.",
    waitFor: [/Big Buck Bunny/],
    // Whole window width so it reads as the app. Ends just under the second row of cards (the third has a lone
    // card); the page fades the bottom edge out so it can run off the bottom of the first screen.
    crop: { rect: { x: 0, y: 0, width: 1440, height: 690 } },
    variants: [720, 1080],
    budgetKB: 520,
    settleMs: 1200,
  },
  {
    // Beat: filters. Recorded at 2x with a virtual camera (zoom to the filter panel, then to the results).
    id: "landing/beats/cleanup",
    themes: true,
    kind: "clip",
    hires: true,
    route: "/files",
    alt: "On the Files page, View & Filter opens, a duration filter is added, then a filename filter joined to it with AND. The AND/OR switch is flipped to OR and back, and the list of files narrows to the matches.",
    waitFor: [/Big Buck Bunny/],
    crop: { rect: { x: 240, y: 80, width: 1200, height: 700 } },
    steps: async (page, { sleep, focus }) => {
      const SHEET = { x: 1056, y: 0, width: 384, height: 380 };
      const LIST = { x: 256, y: 200, width: 780, height: 560 };
      const addFilter = page.getByRole("button", { name: /add filter/i });

      await sleep(800);
      await page.getByRole("button", { name: /^View & Filter/ }).click();
      await sleep(700);
      await focus(SHEET);
      await sleep(500);
      await addFilter.click();
      await sleep(600);
      await page.getByRole("option", { name: "Duration" }).click();
      await sleep(1100);

      await addFilter.click();
      await sleep(600);
      await page.getByRole("option", { name: "Filename" }).click();
      await sleep(500);
      await page.getByPlaceholder(/type to match/i).fill("Tears");
      await page.keyboard.press("Enter");
      await sleep(1000);
      await page.getByRole("radio", { name: "OR" }).first().click();
      await sleep(1100);
      await page.getByRole("radio", { name: "AND" }).first().click();
      await sleep(900);

      await focus(LIST);
      await sleep(1900);
    },
    budgetKB: 1100,
    tailMs: 1300,
  },
  {
    // Beat: Organize. Common names found in a messy folder, one click to filter, one click to select a kind.
    id: "landing/beats/organize",
    themes: true,
    kind: "clip",
    hires: true,
    route: "/organize?path=%2Fwork%2Forganize-sandbox%2FInbox",
    alt: "In Organize, a messy folder shows common names found in its file names. Clicking one filters the folder to those files, then one click selects all the images, and the action bar for moving, renaming and deleting appears.",
    waitFor: [/common names/i, /Holiday 2023/],
    settleMs: 2500,
    crop: { rect: { x: 240, y: 420, width: 1184, height: 480 } },
    steps: async (page, { sleep, focus }) => {
      // The chip comes before the grid, whose tick boxes carry the same name.
      const chip = page.getByRole("button", { name: /Holiday 2023/ }).first();
      await sleep(700);
      await focus(chip, { pad: { x: 320, y: 40 } });
      await sleep(900);
      await chip.click();
      await sleep(1500);
      await focus(page.getByRole("button", { name: /Select all that are images/ }), {
        pad: { x: 380, y: 30 },
      });
      await sleep(700);
      await page.getByRole("button", { name: /Select all that are images/ }).click();
      await sleep(900);
      await focus({ x: 240, y: 800, width: 1184, height: 100 }, { pad: { x: 0, y: 0 } });
      await sleep(2000);
    },
    budgetKB: 1100,
    tailMs: 1200,
  },
  {
    id: "landing/beats/identify",
    themes: true,
    kind: "clip",
    hires: true,
    route: "/identify",
    alt: "In Identify, a folder of badly named episodes is matched to a TV show: the show is picked from the search results, every file drops into its episode slot, and the preview lists each old name next to its new, properly formatted name.",
    waitFor: [/Identify & Rename/],
    setup: async (page) => {
      // Picking the folder opens the show search with a guess already filled in; this part is not filmed.
      await page
        .getByRole("button", { name: /browse/i })
        .first()
        .click();
      await page
        .getByPlaceholder("Search folders or paste a path")
        .fill("/work/identify-incoming/Pioneer.One.S01.720p.HDTV.x264-DEMO");
      await page.keyboard.press("Enter");
      await page
        .getByText("/work/identify-incoming/Pioneer.One.S01.720p.HDTV.x264-DEMO", { exact: true })
        .first()
        .waitFor();
      await page.getByRole("button", { name: /^Select/ }).click();
      await page.getByText("Pioneer One", { exact: true }).first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(1200);
    },
    crop: { rect: { x: 240, y: 0, width: 1200, height: 900 } },
    steps: async (page, { sleep, focus }) => {
      await sleep(600);
      await focus({ x: 385, y: 243, width: 671, height: 415 }, { pad: { x: 20, y: 20 } });
      await sleep(1200);
      await page.getByText("Pioneer One", { exact: true }).first().click();
      await page
        .getByText(/6\/6 matched/)
        .first()
        .waitFor({ timeout: 30000 });
      await sleep(500);
      await focus({ x: 256, y: 321, width: 816, height: 520 }, { pad: { x: 0, y: 0 } });
      await sleep(2000);
      await page.getByRole("button", { name: /preview renames/i }).click();
      await page
        .getByText(/Files \(\d+\)/)
        .first()
        .waitFor({ timeout: 20000 });
      await sleep(600);
      await focus({ x: 864, y: 0, width: 576, height: 490 }, { pad: { x: 0, y: 0 } });
      await sleep(2300);
    },
    budgetKB: 1200,
    tailMs: 1200,
  },
  {
    // Beat: Duplicates. Take criteria away and the groups reshape; open one to tune it.
    id: "landing/beats/duplicates",
    themes: true,
    kind: "clip",
    hires: true,
    route: "/duplicates",
    alt: "On the Duplicates page, the criteria are edited. Removing Exact size and Duration makes a second group of look-alike videos appear, and the Visual match opens to show its similarity setting.",
    waitFor: [/Duplicates/],
    setup: async (page) => {
      // Prepare the comparison data once with only the Visual criterion on, so removing criteria on
      // camera never shows the "results may be incomplete" banner. Then put the first two back.
      const remove = (name) => page.getByRole("button", { name: `Remove ${name}` });
      await page.waitForTimeout(1500);
      for (const name of ["Exact size", "Duration"]) {
        await remove(name).click();
        await page.waitForTimeout(300);
      }
      await page.getByRole("button", { name: /^extract$/i }).click();
      const extracting = page.getByText(/Extracting/).first();
      await extracting.waitFor({ timeout: 15000 }).catch(() => {});
      await extracting.waitFor({ state: "detached", timeout: 240000 }).catch(() => {});
      await page.waitForTimeout(1200);
      for (const name of ["Exact size", "Duration"]) {
        await page.getByRole("button", { name: "Add criterion" }).click();
        await page
          .getByRole("button", { name: new RegExp(`^${name}`) })
          .last()
          .click();
        await page.waitForTimeout(500);
      }
      // A criterion with settings opens when it is added.
      const duration = page.getByRole("button", { name: /^Duration/, expanded: true });
      if (await duration.count()) await duration.click();
      await page.evaluate(() => document.activeElement?.blur());
      await page.mouse.move(5, 5);
      await page.waitForTimeout(800);
    },
    crop: { rect: { x: 240, y: 72, width: 1184, height: 800 } },
    steps: async (page, { sleep, focus }) => {
      const CRITERIA = { x: 1008, y: 88, width: 400, height: 270 };
      const remove = (name) => page.getByRole("button", { name: `Remove ${name}` });
      await sleep(700);
      await focus(CRITERIA, { pad: { x: 0, y: 0 } });
      await sleep(900);
      await remove("Exact size").click();
      await sleep(1100);
      await remove("Duration").click(); // a second group of look-alikes appears
      await sleep(900);
      await focus({ x: 256, y: 250, width: 740, height: 500 }, { pad: { x: 0, y: 0 } });
      await sleep(2200);
      await focus(CRITERIA, { pad: { x: 0, y: 0 } });
      await sleep(600);
      await page.getByRole("button", { name: /^Visual/ }).click();
      await sleep(2400);
    },
    budgetKB: 1200,
    tailMs: 1000,
  },
  {
    // Beat: Compress. Open the settings, slide the quality, watch the estimate move.
    id: "landing/beats/compress",
    themes: true,
    kind: "clip",
    hires: true,
    route: "/compress",
    alt: "On the Compress page, the quality slider in the encoding options is moved. The estimated output size and savings change as it moves, and so does the saving on each video.",
    waitFor: [/Encoding options/, /Big Buck Bunny/],
    settleMs: 1500,
    crop: { rect: { x: 240, y: 0, width: 1200, height: 900 } },
    steps: async (page, { sleep, focus }) => {
      const panel = page.getByRole("complementary", { name: "Encoding options" });
      await sleep(1000);
      await focus({ x: 1008, y: 300, width: 400, height: 560 }, { pad: { x: 0, y: 0 } });
      await sleep(700);
      await panel.getByRole("slider").first().focus();
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("ArrowRight");
        await sleep(170);
      }
      await sleep(900);
      await focus({ x: 256, y: 72, width: 1152, height: 800 }, { pad: { x: 0, y: 0 } });
      await sleep(700);
      for (let i = 0; i < 18; i++) {
        await page.keyboard.press("ArrowLeft");
        await sleep(150);
      }
      await sleep(1600);
    },
    budgetKB: 1400,
    tailMs: 1200,
  },
  {
    // The same page at phone size, so phones see the app's own mobile layout, readable, instead of a shrunken desktop.
    id: "landing/hero/files-grid-mobile",
    themes: true,
    kind: "still",
    route: "/files",
    alt: "The Parallax Files page on a phone.",
    waitFor: [/Big Buck Bunny/],
    viewport: { width: 430, height: 900 },
    crop: { rect: { x: 0, y: 0, width: 430, height: 900 } },
    budgetKB: 260,
    settleMs: 1200,
  },
];
