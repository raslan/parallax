const openAddDialog = async (page) => {
  await page
    .getByRole("button", { name: /^add folder$/i })
    .first()
    .click();
  await page.getByText("Add it as").waitFor();
};

// Typing a folder counts what is inside it, which is what the dialog is for. Nothing is added.
const countFolder = async (page) => {
  await page.locator("#add-folder-path").fill("/field");
  await page.locator("#add-folder-path").blur(); // Tab would open the Browse tooltip
  await page
    .getByText(/3 files/)
    .first()
    .waitFor({ timeout: 15000 });
};

export default [
  {
    id: "getting-started/first-scan/add-library",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "The Add a folder dialog: a path field with a folder-browse button, and tick boxes to add the folder as videos, images and audio, each with the number of files found.",
    waitFor: [/Add folder/],
    setup: async (page) => {
      await openAddDialog(page);
      await countFolder(page);
    },
    crop: { selectors: ["[role=dialog]"], pad: 2 },
  },
  {
    id: "getting-started/first-scan/folder-picker",
    kind: "still",
    route: "/settings?tab=libraries",
    alt: "The folder picker: a search box above a tree of the folders mounted into the container under /media, with /media chosen.",
    waitFor: [/Add folder/],
    setup: async (page) => {
      await openAddDialog(page);
      await page.getByRole("button", { name: "Browse", exact: true }).click();
      await page.getByRole("treeitem", { name: "videos" }).waitFor();
    },
    crop: { selectors: ["[role=dialog]"], pad: 2 },
  },
  {
    id: "getting-started/concepts/jobs",
    kind: "still",
    route: "/jobs",
    alt: "The Jobs page listing finished jobs with their status, and a Logs toggle on each.",
    waitFor: [/Jobs/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 420 } },
  },
  {
    id: "getting-started/hardware/transcoder-tab",
    kind: "still",
    route: "/settings?tab=transcoder",
    alt: "Settings, Transcoder: the detected GPU is named in the concurrent-transcodes hint, with a slider for files per GPU.",
    waitFor: [/Concurrent video transcodes/],
    crop: { selectors: ["main .rounded-lg, main [class*='card']"], pad: 12 },
  },
];
