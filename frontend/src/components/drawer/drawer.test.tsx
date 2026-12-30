// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const screenIs = vi.hoisted(() => ({ desktop: true, wide: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) =>
    q.includes("1200px") ? screenIs.wide : q.includes("768px") ? screenIs.desktop : false,
}));

import { useDrawer } from "@/hooks/useDrawer";
import { AddList } from "./AddList";
import { DrawerPage } from "./DrawerPage";
import { SettingsSection } from "./SettingsSection";

function Page({ pageKey = "compress" }: { pageKey?: string }) {
  const drawer = useDrawer(pageKey, ["codec"]);
  return (
    <DrawerPage
      drawer={drawer}
      title="Encoding settings"
      description="Codec and quality"
      settings={
        <>
          <SettingsSection id="codec" title="Codec" value="HEVC" drawer={drawer}>
            <p>codec controls</p>
          </SettingsSection>
          <SettingsSection id="crf" title="Quality" value="CRF 28" drawer={drawer}>
            <p>quality controls</p>
          </SettingsSection>
        </>
      }
      footer={<p>totals</p>}
    >
      <button onClick={() => drawer.setOpen(true)}>Open settings</button>
    </DrawerPage>
  );
}
const settings = () => screen.queryByText("Codec");

beforeEach(() => {
  localStorage.clear();
  Object.assign(screenIs, { desktop: true, wide: true });
});
afterEach(cleanup);

describe("a page's settings drawer", () => {
  it("starts open beside the files, and remembers that it was closed", () => {
    const first = render(<Page />);
    expect(screen.getByRole("complementary", { name: "Encoding settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    expect(settings()).toBeNull();
    first.unmount();

    const again = render(<Page />);
    expect(settings()).toBeNull();
    again.unmount();
    render(<Page pageKey="toolbox" />);
    expect(settings()).toBeTruthy();
  });

  it("starts closed where it would cover the files, whatever was remembered", () => {
    screenIs.wide = false;
    render(<Page />);
    expect(settings()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
    expect(within(screen.getByRole("dialog")).getByText("Codec")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(settings()).toBeNull();
    // Closing it here says nothing about the drawer beside the files.
    cleanup();
    screenIs.wide = true;
    render(<Page />);
    expect(settings()).toBeTruthy();
  });

  it("on a phone a swipe down on its header closes it, and a short one does not", () => {
    Object.assign(screenIs, { desktop: false, wide: false });
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
    const swipe = (to: number) => {
      const header = screen.getByText("Encoding settings").parentElement!;
      fireEvent.touchStart(header, { touches: [{ clientY: 100 }] });
      fireEvent.touchMove(header, { changedTouches: [{ clientY: to }] });
      fireEvent.touchEnd(header, { changedTouches: [{ clientY: to }] });
    };
    swipe(130);
    expect(settings()).toBeTruthy();
    swipe(220);
    expect(settings()).toBeNull();
  });

  it("remembers its width and which settings are open", () => {
    const first = render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Wider" }));
    fireEvent.click(screen.getByRole("button", { name: /Quality/ }));
    expect(screen.getByText("codec controls")).toBeTruthy();
    expect(screen.getByText("quality controls")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Codec/ }));
    first.unmount();
    render(<Page />);
    expect(screen.getByRole("button", { name: "Narrower" })).toBeTruthy();
    expect(screen.queryByText("codec controls")).toBeNull();
    expect(screen.getByText("quality controls")).toBeTruthy();
  });

  it("works with broken storage", () => {
    localStorage.setItem("parallax-drawer:compress", '{"sections":7');
    render(<Page />);
    expect(screen.getByText("codec controls")).toBeTruthy();
  });
});

describe("SettingsSection", () => {
  const drawer = { sections: { isOpen: () => false, setOpen: () => {} } };

  it("shows its value while closed", () => {
    render(
      <SettingsSection id="crf" title="Quality" value="CRF 28" drawer={drawer}>
        controls
      </SettingsSection>,
    );
    expect(screen.getByRole("button", { name: /^Quality\s*CRF 28$/ })).toBeTruthy();
    expect(screen.queryByText("controls")).toBeNull();
  });

  it("is a plain row when there is nothing to set, and can be taken out", () => {
    const onRemove = vi.fn();
    render(
      <SettingsSection id="n" title="Normalize" value="On" drawer={drawer} onRemove={onRemove} />,
    );
    expect(screen.queryByRole("button", { name: /Normalize On/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove Normalize" }));
    expect(onRemove).toHaveBeenCalled();
  });
});

describe("AddList", () => {
  const items = [
    { key: "trim", label: "Trim", description: "Cut the start or end", group: "Length" },
    { key: "rotate", label: "Rotate", description: "Turn the picture", group: "Picture" },
  ];

  it("finds an item by its description and adds it", () => {
    const onAdd = vi.fn();
    render(<AddList noun="fix" items={items} onAdd={onAdd} onBack={() => {}} />);
    expect(screen.getByText("Length")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "picture" } });
    expect(screen.queryByText("Trim")).toBeNull();
    expect(screen.queryByText("Length")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Rotate/ }));
    expect(onAdd).toHaveBeenCalledWith("rotate");
  });

  it("says when nothing matches", () => {
    render(<AddList noun="fix" items={items} onAdd={() => {}} onBack={() => {}} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "zzz" } });
    expect(screen.getByText('No fix matches "zzz".')).toBeTruthy();
  });
});
