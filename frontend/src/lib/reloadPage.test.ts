// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reloadForMissingCode } from "./reloadPage";

const reload = vi.fn();
const fetchPage = vi.fn<() => Promise<Response>>();

const serves = (build: string) =>
  fetchPage.mockImplementation(() =>
    Promise.resolve(
      new Response(
        `<html><head><script>1</script><script type="module" src="/assets/${build}.js"></script>`,
      ),
    ),
  );

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("fetch", fetchPage);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  reload.mockReset();
  fetchPage.mockReset();
});

describe("reloadForMissingCode", () => {
  it("reloads once for a version, and again for a later one", async () => {
    serves("index-two");
    await reloadForMissingCode(reload);
    expect(reload).toHaveBeenCalledTimes(1);
    await reloadForMissingCode(reload);
    expect(reload).toHaveBeenCalledTimes(1);
    serves("index-three");
    await reloadForMissingCode(reload);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("reloads once when several pieces are missing together", async () => {
    serves("index-two");
    await Promise.all([reloadForMissingCode(reload), reloadForMissingCode(reload)]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("leaves the page alone while the server is down, and reloads once it is back", async () => {
    fetchPage.mockRejectedValue(new TypeError("Failed to fetch"));
    await reloadForMissingCode(reload);
    fetchPage.mockResolvedValue(new Response("Bad gateway", { status: 502 }));
    await reloadForMissingCode(reload);
    fetchPage.mockResolvedValue(new Response("<html>Starting</html>"));
    await reloadForMissingCode(reload);
    expect(reload).not.toHaveBeenCalled();
    serves("index-two");
    await reloadForMissingCode(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("never reloads when the attempt cannot be remembered", async () => {
    serves("index-two");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    await reloadForMissingCode(reload);
    expect(reload).not.toHaveBeenCalled();
  });
});
