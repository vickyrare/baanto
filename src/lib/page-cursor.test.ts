import { describe, expect, it } from "vitest";
import { decodePageCursor, encodePageCursor, pageSize } from "@/lib/page-cursor";

describe("page cursor", () => {
  it("round-trips an opaque cursor with its query scope", () => {
    const cursor = encodePageCursor({ id: "listing-2", scope: "browse:active" });
    expect(cursor).not.toContain("listing-2");
    expect(decodePageCursor(cursor)).toEqual({ id: "listing-2", scope: "browse:active" });
  });

  it("rejects malformed and legacy cursors", () => {
    expect(decodePageCursor("not-a-cursor")).toBeNull();
    expect(decodePageCursor(Buffer.from(JSON.stringify({ id: "listing-1" })).toString("base64url"))).toBeNull();
  });

  it("bounds page sizes", () => {
    expect(pageSize(null)).toBe(25);
    expect(pageSize("10")).toBe(10);
    expect(pageSize("0")).toBe(1);
    expect(pageSize("1000")).toBe(100);
    expect(pageSize("1.5")).toBe(25);
  });
});
