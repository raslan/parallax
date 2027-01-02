// Custom Shows. The shows are built by demo/seed_shows.py from generated videos; a link lookup needs
// the network, so the Add source shot answers it from the page instead.
const PROBE = {
  kind: "channel",
  id: "demo-channel",
  title: "Night Sky Notes",
  supports_sections: true,
  playlists: [
    { id: "p1", title: "Observing Nights", url: "https://videos.example.test/playlist/1" },
    { id: "p2", title: "Telescope Care", url: "https://videos.example.test/playlist/2" },
    { id: "p3", title: "Astrophotography", url: "https://videos.example.test/playlist/3" },
  ],
};

const OTHER_DRIVE = {
  old_folder: "/media/shows/Garden Tour",
  new_folder: "/archive/shows/Garden Tour",
  refusal: null,
  started: false,
  files: 64,
  size: 38_400_000_000,
  untracked_files: 2,
  untracked: ["Season 01/theme.mp3", "notes.txt"],
  same_drive: false,
  free: 912_000_000_000,
  episodes: 0,
  found: 0,
  missing: [],
};

const openShow = async (page, name) => {
  await page.getByText(name, { exact: true }).first().click();
  await page.getByText("SOURCES", { exact: false }).first().waitFor();
  await page.waitForTimeout(800);
};

export default [
  {
    id: "tools/custom-shows/list",
    kind: "still",
    route: "/custom-shows",
    alt: "The Custom Shows page: the base folder, then each show as a poster card with its seasons and episodes, and badges for held and missing videos.",
    waitFor: [/Base folder/i, /Workshop Diaries/],
    settleMs: 1200,
    crop: { rect: { x: 240, y: 80, width: 1184, height: 600 } },
  },
  {
    id: "tools/custom-shows/show",
    kind: "still",
    route: "/custom-shows",
    alt: "A show's page: a summary of the last sync with one failed video and its reason, counts for episodes, seasons and held videos, a banner for videos waiting for review, the sources feeding the show, and the episodes grouped by season.",
    waitFor: [/Workshop Diaries/],
    setup: (page) => openShow(page, "Workshop Diaries"),
    settleMs: 1200,
    crop: { rect: { x: 240, y: 80, width: 1184, height: 820 } },
  },
  {
    id: "tools/custom-shows/add-source",
    kind: "still",
    route: "/custom-shows",
    alt: "The Add source dialog after looking up a channel: its playlists are listed with a season number for each, followed by the season, first sync and new videos choices.",
    waitFor: [/Backyard Astronomy/],
    setup: async (page) => {
      await page.route("**/api/shows/probe", (r) =>
        r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PROBE) }),
      );
      await openShow(page, "Backyard Astronomy");
      await page
        .getByRole("button", { name: /add source/i })
        .first()
        .click();
      await page.getByPlaceholder("youtube.com/@name").fill("youtube.com/@nightskynotes");
      await page.getByRole("button", { name: "Look up" }).click();
      await page.getByText("Observing Nights").first().waitFor();
      await page.getByRole("checkbox").first().check();
      await page.getByRole("checkbox").nth(1).check();
      await page.waitForTimeout(600);
    },
    crop: { selectors: ['[role="dialog"]'], pad: 8 },
    budgetKB: 200,
  },
  {
    id: "tools/custom-shows/selection",
    kind: "still",
    route: "/custom-shows",
    alt: "Two episodes ticked in a season, with the bar floating below them offering Delete, Move to new season and Move to season.",
    waitFor: [/Backyard Astronomy/],
    setup: async (page) => {
      await openShow(page, "Backyard Astronomy");
      await page.getByRole("checkbox", { name: /select all in season 1/i }).waitFor();
      await page.getByText("Finding the North Star").first().scrollIntoViewIfNeeded();
      const boxes = page.getByRole("checkbox");
      await boxes.nth(2).check();
      await boxes.nth(3).check();
      await page.waitForTimeout(700);
    },
    crop: { rect: { x: 224, y: 480, width: 1216, height: 420 } },
  },
  {
    id: "tools/custom-shows/reorder",
    kind: "still",
    route: "/custom-shows",
    alt: "Reorder mode: each season lists its episodes with a grip to drag them, and a bar at the bottom with Done and Save order.",
    waitFor: [/Backyard Astronomy/],
    setup: async (page) => {
      await openShow(page, "Backyard Astronomy");
      await page.getByRole("button", { name: "Reorder" }).click();
      await page.getByRole("button", { name: /save order/i }).waitFor();
      await page.waitForTimeout(800);
    },
    crop: { rect: { x: 224, y: 56, width: 1216, height: 844 } },
  },
  {
    id: "tools/custom-shows/edit-source",
    kind: "still",
    route: "/custom-shows",
    alt: "The Edit source dialog for a playlist: its season number, the option to also move the videos already in the season with a preview of what will be renamed, and the review choice.",
    waitFor: [/Backyard Astronomy/],
    setup: async (page) => {
      await openShow(page, "Backyard Astronomy");
      await page.getByRole("button", { name: /^Edit Observing Nights/ }).click();
      await page.getByText("Also move the videos already in this season").waitFor();
      await page.getByText("Also move the videos already in this season").click();
      await page.getByRole("spinbutton").first().fill("3");
      await page.waitForTimeout(1200);
    },
    crop: { selectors: ['[role="dialog"]'], pad: 8 },
    budgetKB: 200,
  },
  {
    id: "tools/custom-shows/change-folder",
    kind: "still",
    route: "/custom-shows",
    alt: "The Change the show's folder dialog: the folder now and the new one, the choice between moving the files and pointing at files already there, and how much will be copied to the other drive.",
    waitFor: [/Garden Tour/],
    setup: async (page) => {
      // The demo has one drive, so the answer for a second one comes from the page.
      await page.route("**/api/shows/*/folder", (r) =>
        r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(OTHER_DRIVE),
        }),
      );
      await openShow(page, "Garden Tour");
      await page.getByRole("button", { name: "Settings" }).click();
      await page.getByRole("button", { name: "Change folder" }).click();
      await page.getByRole("button", { name: /^Select/ }).click();
      await page.getByText("They move too:").waitFor();
      await page.waitForTimeout(600);
    },
    crop: { selectors: ['[role="dialog"]:has-text("Change the show")'], pad: 8 },
  },
  {
    id: "tools/custom-shows/delete-show",
    kind: "still",
    route: "/custom-shows",
    alt: "The delete show confirmation with Delete the files too chosen: it counts the videos and files that would be removed and says whether the show's folder goes too.",
    waitFor: [/Garden Tour/],
    setup: async (page) => {
      await openShow(page, "Garden Tour");
      await page.getByRole("button", { name: "Settings" }).click();
      await page.getByRole("button", { name: /Delete show/ }).click();
      await page.getByText("Delete the files too").click();
      await page.getByText(/This deletes/).waitFor();
      await page.waitForTimeout(600);
    },
    crop: { selectors: ['[role="alertdialog"]'], pad: 8 },
  },
  {
    id: "app/settings/custom-shows-downloads",
    kind: "still",
    route: "/settings?tab=downloads",
    alt: "Settings, Downloads: the Custom Shows downloads card with how many videos at once, the wait between videos and a random extra wait.",
    waitFor: [/Custom Shows downloads/],
    setup: async (page) => {
      await page
        .getByText("Custom Shows downloads")
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.evaluate(() => window.scrollBy(0, -40));
      await page.waitForTimeout(500);
    },
    crop: { rect: { x: 224, y: 56, width: 1216, height: 520 } },
  },
];
