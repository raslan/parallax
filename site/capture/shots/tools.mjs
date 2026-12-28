// The folders these shots use are in /work, outside the picker's starting folder, so the path is typed.
const pickFolder = async (page, ...path) => {
  await page
    .getByRole("button", { name: /browse/i })
    .first()
    .click();
  await page.getByPlaceholder("Search folders or paste a path").fill(`/work/${path.join("/")}`);
  await page.keyboard.press("Enter");
  await page
    .getByText(`/work/${path.join("/")}`, { exact: true })
    .first()
    .waitFor();
  await page.getByRole("button", { name: /^Select/ }).click();
};

const matchTv = async (page) => {
  await pickFolder(page, "identify-incoming", "Pioneer.One.S01.720p.HDTV.x264-DEMO");
  await page.getByText("Pioneer One", { exact: true }).first().click();
  await page
    .getByText(/6\/6 matched/)
    .first()
    .waitFor({ timeout: 20000 });
};

const pickAllTracks = async (page) => {
  await page.getByRole("button", { name: /in this folder/ }).click();
};

export default [
  {
    id: "tools/audio-controls/page",
    kind: "still",
    route: "/audio-controls",
    alt: "Audio Controls showing a folder of videos, each card listing its audio tracks by language with the default one starred.",
    waitFor: [/Part 1\.mkv/, /Multi-track/i],
    viewport: { width: 1440, height: 1200 }, // tall enough for the track chips under each card
    setup: pickAllTracks,
    crop: { rect: { x: 240, y: 80, width: 1184, height: 1100 } },
    budgetKB: 220,
  },
  {
    id: "tools/audio-controls/edit-tracks",
    kind: "still",
    route: "/audio-controls",
    alt: "The Edit tracks drawer: rules for all selected files at the top, then one group with Keep, Remove, Combine, Listen and language controls for each track.",
    waitFor: [/Part 1\.mkv/],
    setup: async (page) => {
      await pickAllTracks(page);
      await page.getByRole("button", { name: "Edit tracks" }).click();
      const drawer = page.getByRole("dialog");
      await drawer.getByRole("combobox").first().click();
      await page.getByRole("option", { name: "English" }).click();
      await page.waitForTimeout(600);
    },
    settleMs: 800,
    crop: { rect: { x: 960, y: 0, width: 480, height: 900 } },
  },
  {
    id: "tools/identify/tv-match",
    kind: "still",
    route: "/identify",
    alt: "Identify with a TV show matched: each episode from the online database is listed with its number and title and the file placed in it, with an unassigned list on the right.",
    waitFor: [/Identify & Rename/],
    setup: matchTv,
    crop: { rect: { x: 240, y: 80, width: 1184, height: 760 } },
    budgetKB: 220,
  },
  {
    id: "tools/identify/preview",
    kind: "still",
    route: "/identify",
    alt: "The preview drawer listing the folder and file names before and after renaming, with an Apply renames button.",
    waitFor: [/Identify & Rename/],
    setup: async (page) => {
      await matchTv(page);
      await page.getByRole("button", { name: /preview renames/i }).click();
      await page
        .getByText(/Files \(\d+\)/)
        .first()
        .waitFor({ timeout: 20000 });
    },
    crop: { rect: { x: 864, y: 0, width: 576, height: 490 } },
  },
  {
    id: "tools/identify/custom",
    kind: "still",
    route: "/identify",
    alt: "Identify in Custom mode with folders treated as seasons: each season heading has a drag handle and a number box, one set to Season 02, above its episodes ordered with cleaned-up titles.",
    waitFor: [/Identify & Rename/],
    setup: async (page) => {
      // Pick the mode first: in TV mode a search dialog opens as soon as a folder is chosen.
      await page.getByRole("radio", { name: "Custom", exact: true }).click();
      await pickFolder(page, "identify-incoming", "Backyard Astronomy, Seasoned", "Observing");
      await page
        .getByText(/Generic titles/)
        .first()
        .waitFor({ timeout: 20000 });
      await page.getByRole("checkbox", { name: /Folders are seasons/ }).click();
      await page
        .getByText(/Drag a season heading/)
        .first()
        .waitFor({ timeout: 20000 });
      await page.waitForTimeout(1000);
    },
    crop: { rect: { x: 240, y: 80, width: 1184, height: 760 } },
    budgetKB: 220,
  },
  {
    id: "tools/subtitles/scan",
    kind: "still",
    route: "/subtitles",
    alt: "The Subtitles page with a folder open: the Folder, Wanted and Sources rows, a summary of titles and files, and a card for each title with a coverage bar per wanted language.",
    waitFor: [/Subtitles/],
    setup: async (page) => {
      await page.getByPlaceholder("/media/Shows").fill("/media/videos");
      await page.keyboard.press("Enter");
      await page
        .getByText(/Generated · translated/)
        .first()
        .waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
    },
    crop: { rect: { x: 240, y: 80, width: 1184, height: 640 } },
  },
  {
    id: "tools/organize/folders",
    kind: "still",
    route: "/organize?path=%2Fwork%2Forganize-sandbox",
    alt: "Organize showing a folder as cards, each with its file count and size, with the name box and the View & Filter button above.",
    waitFor: [/Organizing/],
    crop: { rect: { x: 240, y: 80, width: 1184, height: 560 } },
  },
  {
    id: "tools/downloads/options",
    kind: "still",
    route: "/downloads",
    alt: "The download options panel: video or audio only, quality from Best to 360p, codec, parallel connections, trim start and end, output folder, subtitles and group by uploader.",
    waitFor: [/Options/],
    setup: async (page) => {
      // The app's hint text names a site; keep the still generic.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("span")) {
          if (el.textContent?.includes("(YouTube)"))
            el.textContent = el.textContent.replace(/\s*\(YouTube\)/, "");
        }
      });
    },
    crop: { rect: { x: 1116, y: 88, width: 292, height: 698 } },
  },
  {
    id: "tools/galleries/options",
    kind: "still",
    route: "/galleries",
    alt: "The gallery options panel: base folder, parallel URLs, content type, maximum file size, retries, timeout, stop after existing files, and the skip already downloaded switch.",
    waitFor: [/Options/],
    crop: { rect: { x: 1116, y: 88, width: 292, height: 657 } },
  },
];
