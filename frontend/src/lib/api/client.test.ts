import { afterEach, describe, expect, it, vi } from "vitest";
import {
  errorCode,
  getErrorMessage,
  httpStatus,
  isScanningConflict,
  req,
  setUnauthorizedHandler,
} from "./client";

afterEach(() => vi.unstubAllGlobals());

/** What `req()` actually throws for a failed response. */
async function thrownBy(status: number, body: string): Promise<unknown> {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status })),
  );
  try {
    await req("/x");
  } catch (e) {
    return e;
  }
  throw new Error("req did not throw");
}

describe("httpStatus", () => {
  it("reads the status off the error req() throws", async () => {
    expect(httpStatus(await thrownBy(409, '{"detail":"Folder is no longer empty"}'))).toBe(409);
    expect(httpStatus(await thrownBy(404, ""))).toBe(404);
    expect(httpStatus(await thrownBy(500, "boom"))).toBe(500);
  });

  it("is null for anything that is not an HTTP error", () => {
    expect(httpStatus(new Error("Failed to fetch"))).toBeNull();
    expect(httpStatus(new Error("the 409 in the middle"))).toBeNull();
    expect(httpStatus("409: as a string")).toBe(409);
    expect(httpStatus(undefined)).toBeNull();
    expect(httpStatus(null)).toBeNull();
  });
});

describe("getErrorMessage", () => {
  it("shows only the server's detail, not the status or the JSON around it", async () => {
    expect(getErrorMessage(await thrownBy(500, '{"detail":"Disk fault"}'))).toBe("Disk fault");
  });

  it("lists a 422's field messages", async () => {
    const body = JSON.stringify({
      detail: [
        { type: "missing", loc: ["body", "path"], msg: "Field required" },
        { type: "int_parsing", loc: ["query", "limit"], msg: "Input should be a valid integer" },
        { type: "value_error", loc: ["body"], msg: "Value error, pick one" },
      ],
    });
    expect(getErrorMessage(await thrownBy(422, body))).toBe(
      "path: Field required; limit: Input should be a valid integer; Value error, pick one",
    );
  });

  it.each([
    ["a proxy's HTML page", "<html><body><h1>502 Bad Gateway</h1></body></html>"],
    ["plain text", "Internal Server Error"],
    ["an empty body", ""],
    ["a null body", "null"],
    ["no detail", '{"error":"x"}'],
    ["an empty detail", '{"detail":""}'],
    ["an object detail", '{"detail":{"a":1}}'],
    ["an empty list", '{"detail":[]}'],
    ["a list without messages", '{"detail":[null,{"loc":["body"]}]}'],
  ])("uses the fallback for %s", async (_name, body) => {
    const e = await thrownBy(502, body);
    expect(getErrorMessage(e)).toBe("Something went wrong");
    expect(getErrorMessage(e, "Could not load")).toBe("Could not load");
  });

  it("keeps the message of anything that is not an HTTP error", () => {
    expect(getErrorMessage(new TypeError("Failed to fetch"))).toBe("Failed to fetch");
    expect(getErrorMessage("Pick a folder.")).toBe("Pick a folder.");
    expect(getErrorMessage(new Error(""), "Could not load")).toBe("Could not load");
    expect(getErrorMessage(undefined)).toBe("Something went wrong");
  });
});

describe("errorCode", () => {
  it("reads the code from the JSON body req() throws", async () => {
    const body = '{"detail":"Needs confirm","code":"needs_confirm"}';
    expect(errorCode(await thrownBy(409, body))).toBe("needs_confirm");
  });

  it("is null without a code, on a non-JSON body or for a non-HTTP error", async () => {
    expect(errorCode(await thrownBy(409, '{"detail":"x"}'))).toBeNull();
    expect(errorCode(await thrownBy(500, "boom"))).toBeNull();
    expect(errorCode(await thrownBy(409, '{"code":7}'))).toBeNull();
    expect(errorCode(new Error("Failed to fetch"))).toBeNull();
    expect(errorCode(undefined)).toBeNull();
  });
});

describe("401 handling", () => {
  afterEach(() => setUnauthorizedHandler(null));

  async function call(path: string, status: number) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status })),
    );
    await req(path).catch(() => {});
  }

  it("tells the app when any ordinary request is refused", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    await call("/files", 401);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("ignores a 401 from the sign-in routes, which only means a wrong password", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    await call("/auth/login", 401);
    await call("/auth/setup", 401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("treats a 401 from the other account routes as a lost session", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    await call("/auth/logout", 401);
    await call("/auth/logout-all", 401);
    await call("/auth/account", 401);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it("does not treat other failures as a lost session", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    await call("/auth/account", 403);
    await call("/files", 500);
    expect(handler).not.toHaveBeenCalled();
  });

  it("still throws the 401 to the caller", async () => {
    setUnauthorizedHandler(() => {});
    expect(httpStatus(await thrownBy(401, '{"detail":"Not authenticated"}'))).toBe(401);
  });
});

describe("isScanningConflict", () => {
  it("is true only for the 409 Organize answers while it is still mapping the folder", () => {
    expect(isScanningConflict(new Error('409: {"detail":"scanning"}'))).toBe(true);
    expect(isScanningConflict(new Error('409: {"detail":"Folder is no longer available"}'))).toBe(
      false,
    );
    expect(isScanningConflict(new Error('404: {"detail":"scanning"}'))).toBe(false);
    expect(isScanningConflict(new Error("network down"))).toBe(false);
  });
});
