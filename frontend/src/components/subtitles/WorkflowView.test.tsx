// @vitest-environment jsdom
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { SubtitleWorkflow } from "@/hooks/useSubtitleWorkflow";
import { WorkflowView } from "./WorkflowView";

afterEach(cleanup);

const none = () => {};
// Only what the bar reads: with the stars unknown the run itself must not be drawn.
const w = { wf: { stage: "run" }, close: none, toTitles: none } as unknown as SubtitleWorkflow;

function renderView(error: { error: unknown; retry: () => void } | null) {
  return render(
    <MemoryRouter>
      <WorkflowView
        w={w}
        stars={{ favorites: undefined, error }}
        hasTmdbKey={false}
        settingsEngine="alass"
        packs={null}
        models={null}
        blocked={{ translate: null, generate: null }}
        titleOf={() => ({ key: "", name: "" })}
        queuePosition={null}
        cancelling={false}
        cancellingSearch={new Set()}
        onCancel={none}
        onCompareRow={none}
        onCompareItem={none}
        comparingItem={null}
      />
    </MemoryRouter>,
  );
}

describe("WorkflowView favorites", () => {
  it("holds the video rows back while the stars are unknown", () => {
    renderView(null);
    expect(screen.getByRole("status").getAttribute("aria-busy")).toBe("true");
  });

  it("shows the failure with a retry", () => {
    const retry = vi.fn();
    renderView({ error: new Error("no stars"), retry });
    expect(screen.getByText("no stars")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Retry/ })).toBeTruthy();
  });
});
