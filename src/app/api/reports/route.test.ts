import { beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@/lib/app-config";
import { reportReasons } from "@/lib/moderation";

const verifyIdToken = vi.fn();
const getListing = vi.fn();
const addReport = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "listings") {
        return {
          doc: () => ({
            get: getListing
          })
        };
      }

      if (name === "listingReports") {
        return {
          add: addReport
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function reportRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/reports", {
    method: "POST",
    headers: token
      ? {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        }
      : {
          "Content-Type": "application/json"
        },
    body: JSON.stringify(body)
  });
}

describe("/api/reports", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getListing.mockReset();
    addReport.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1" });
    getListing.mockResolvedValue({
      exists: true,
      data: () => ({
        slug: "gran-turismo-7",
        title: "Gran Turismo 7",
        sellerId: "seller-1"
      })
    });
    addReport.mockResolvedValue({ id: "report-1" });
  });

  it("creates an open listing report for a signed-in user", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      reportRequest({
        listingId: "listing-1",
        reason: reportReasons[2],
        note: "Seller asked me to pay outside Ecommerce."
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(addReport).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: "listing-1",
        listingSlug: "gran-turismo-7",
        listingTitle: "Gran Turismo 7",
        sellerId: "seller-1",
        reporterId: "buyer-1",
        reason: reportReasons[2],
        note: "Seller asked me to pay outside Ecommerce.",
        status: "open"
      })
    );
  });

  it("falls back to a generic listing title when listing title is missing", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        slug: "unknown-listing",
        sellerId: "seller-1"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      reportRequest({
        listingId: "listing-1",
        reason: reportReasons[0],
        note: ""
      }) as never
    );

    expect(response.status).toBe(200);
    expect(addReport).toHaveBeenCalledWith(
      expect.objectContaining({
        listingTitle: `${appConfig.name} listing`,
        note: ""
      })
    );
  });

  it("rejects invalid report reasons", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      reportRequest({
        listingId: "listing-1",
        reason: "Not a real reason"
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Select a valid report reason.");
    expect(addReport).not.toHaveBeenCalled();
  });

  it("returns not found when the listing is missing", async () => {
    getListing.mockResolvedValueOnce({
      exists: false,
      data: () => undefined
    });

    const { POST } = await import("./route");
    const response = await POST(
      reportRequest({
        listingId: "missing-listing",
        reason: reportReasons[1]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Listing could not be found.");
    expect(addReport).not.toHaveBeenCalled();
  });

  it("rejects reports against the user's own listing", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });

    const { POST } = await import("./route");
    const response = await POST(
      reportRequest({
        listingId: "listing-1",
        reason: reportReasons[2],
        note: "Testing my listing."
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("You cannot report your own listing.");
    expect(addReport).not.toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      reportRequest(
        {
          listingId: "listing-1",
          reason: reportReasons[1]
        },
        ""
      ) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect(addReport).not.toHaveBeenCalled();
  });
});
