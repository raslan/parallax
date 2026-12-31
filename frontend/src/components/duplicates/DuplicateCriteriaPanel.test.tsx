// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DuplicateCriteriaPanel } from "./DuplicateCriteriaPanel";
import { AudioDuplicateCriteriaPanel } from "@/components/audio-duplicates/AudioDuplicateCriteriaPanel";
import { defaultCriteria } from "@/lib/duplicateCriteria";
import { DEFAULT_AUDIO_CRITERIA } from "@/types/audioDuplicate";

afterEach(cleanup);

const drawer = { sections: { isOpen: () => false, setOpen: () => {} } };

describe("the date chip names the date being compared", () => {
  it("video: Content date or Date modified, with the window beside it", () => {
    const on = { ...defaultCriteria(), use_content_date: true };
    const { rerender } = render(
      <DuplicateCriteriaPanel criteria={on} drawer={drawer} onChange={() => {}} />,
    );
    expect(screen.getByRole("button", { name: /^Content date/ })).toBeTruthy();
    rerender(
      <DuplicateCriteriaPanel
        criteria={{ ...on, date_basis: "modified" }}
        drawer={drawer}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /^Date modified/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Content date/ })).toBeNull();
  });

  it("audio: the same", () => {
    const on = { ...DEFAULT_AUDIO_CRITERIA, use_content_date: true };
    const { rerender } = render(
      <AudioDuplicateCriteriaPanel criteria={on} drawer={drawer} onChange={() => {}} />,
    );
    expect(screen.getByRole("button", { name: /^Content date/ })).toBeTruthy();
    rerender(
      <AudioDuplicateCriteriaPanel
        criteria={{ ...on, date_basis: "modified" }}
        drawer={drawer}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /^Date modified/ })).toBeTruthy();
  });
});
