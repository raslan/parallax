// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { OptionsPanel } from "./OptionsPanel";
import { downloadOptionsSchema, type DownloadOptions } from "@/lib/schemas/download";

afterEach(cleanup);

function Harness() {
  const form = useForm<DownloadOptions>({
    defaultValues: downloadOptionsSchema.parse({
      audioOnly: false,
      quality: "best",
      codec: "auto",
      downloadSubs: false,
      subLangs: "en",
    }),
  });
  return <OptionsPanel form={form} impersonateTargets={["chrome"]} />;
}

const ORDER = [
  "Mode",
  "Quality",
  "Codec",
  "Parallel fragments",
  "Trim",
  "Output directory",
  "Download subtitles",
  "Group by uploader",
  "Embed metadata",
  "Embed chapters",
  "Fix disguised segments",
  "Advanced",
  "Impersonate browser",
  "Anti-throttle",
];

describe("OptionsPanel", () => {
  it("keeps its controls in their original order", () => {
    render(<Harness />);
    const nodes = ORDER.map((label) => screen.getAllByText(label)[0]!);
    for (let i = 1; i < nodes.length; i++) {
      const follows = nodes[i - 1]!.compareDocumentPosition(nodes[i]!);
      expect(follows & Node.DOCUMENT_POSITION_FOLLOWING, `${ORDER[i]} after ${ORDER[i - 1]}`).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it("keeps Impersonate inside the collapsed Advanced section", () => {
    render(<Harness />);
    const impersonate = screen.getByText("Impersonate browser");
    expect(impersonate.closest(".hidden")).not.toBeNull();
    expect(screen.getByText("Download subtitles").closest(".hidden")).toBeNull();
  });
});
