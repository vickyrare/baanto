import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();
const getListingDoc = vi.fn();
const getReportsQuery = vi.fn();
const batchUpdate = vi.fn();
const batchSet = vi.fn();
const batchCommit = vi.fn();

const listingRef = { id: "listing-1" };
const auditRef = { id: "audit-log-1" };
const reportRef = { id: "report-1" };

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    batch: () => ({
      update: batchUpdate,
      set: batchSet,
      commit: batchCommit
    }),
    collection: (name: string) => {
      if (name === "users") {
        return {
          doc: (id: string) => ({
            id,
            get: () => getUserDoc(id)
          })
        };
      }

      if (name === "listings") {
        return {
          doc: (id: string) => ({
            ...listingRef,
            id,
            get: () => getListingDoc(id)
          })
        };
      }

      if (name === "listingReports") {
        const queryBuilder = {
          where: () => queryBuilder,
          get: getReportsQuery
        };

        return {
          where: () => queryBuilder
        };
      }

      if (name === "adminAuditLogs") {
        return {
          doc: () => auditRef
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

function moderationRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/admin/moderation", {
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

function docSnapshot(data: Record<string, unknown> | null) {
  return {
    exists: Boolean(data),
    data: () => data ?? undefined
  };
}

function reportsSnapshot(count = 1) {
  const docs = Array.from({ length: count }, (_, index) => ({
    id: `report-${index + 1}`,
    ref: index === 0 ? reportRef : { id: `report-${index + 1}` }
  }));

  return {
    size: docs.length,
    docs
  };
}

describe("/api/admin/moderation", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();
    getListingDoc.mockReset();
    getReportsQuery.mockReset();
    batchUpdate.mockReset();
    batchSet.mockReset();
    batchCommit.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "admin-1" });
    getUserDoc.mockResolvedValue(
      docSnapshot({
        displayName: "Admin User",
        email: "admin@example.com",
        isAdmin: true
      })
    );
    getListingDoc.mockResolvedValue(
      docSnapshot({
        title: "Gran Turismo 7",
        status: "active",
        moderationState: "clear"
      })
    );
    getReportsQuery.mockResolvedValue(reportsSnapshot(1));
    batchCommit.mockResolvedValue(undefined);
  });

  it("hides a listing, resolves open reports, and writes an audit log", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      moderationRequest({ action: "hide", listingId: "listing-1", resolutionNote: "Off-platform sale request" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, reportCount: 1 });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "listing-1" }),
      expect.objectContaining({
        status: "draft",
        moderationState: "hidden",
        moderationNote: "Off-platform sale request"
      })
    );
    expect(batchUpdate).toHaveBeenCalledWith(
      reportRef,
      expect.objectContaining({
        status: "reviewed",
        resolutionNote: "Off-platform sale request",
        moderationAction: "hidden",
        reviewedBy: "admin-1",
        reviewedByLabel: "Admin User"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "listing_hidden",
        targetCollection: "listings",
        targetId: "listing-1",
        targetTitle: "Gran Turismo 7",
        reportCount: 1,
        previousStatus: "active",
        previousModerationState: "clear"
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("clears reports and restores a listing to active", async () => {
    getListingDoc.mockResolvedValueOnce(
      docSnapshot({
        title: "Gran Turismo 7",
        status: "draft",
        moderationState: "hidden"
      })
    );
    getReportsQuery.mockResolvedValueOnce(reportsSnapshot(2));

    const { POST } = await import("./route");
    const response = await POST(
      moderationRequest({ action: "clear", listingId: "listing-1", resolutionNote: "Looks fine" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, reportCount: 2 });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "listing-1" }),
      expect.objectContaining({
        status: "active",
        moderationState: "clear",
        moderationNote: "",
        moderationAppealNote: ""
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "listing_reports_cleared",
        reportCount: 2,
        previousStatus: "draft",
        previousModerationState: "hidden"
      })
    );
  });

  it("keeps sold listings sold when moderation is cleared", async () => {
    getListingDoc.mockResolvedValueOnce(
      docSnapshot({
        title: "Sold Game",
        status: "sold",
        moderationState: "hidden"
      })
    );

    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "clear", listingId: "listing-1" }) as never);

    expect(response.status).toBe(200);
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "listing-1" }),
      expect.objectContaining({
        status: "sold",
        moderationState: "clear"
      })
    );
  });

  it("writes a restored audit action when clearing a listing with no open reports", async () => {
    getReportsQuery.mockResolvedValueOnce(reportsSnapshot(0));

    const { POST } = await import("./route");
    const response = await POST(
      moderationRequest({ action: "clear", listingId: "listing-1", resolutionNote: "Appeal accepted" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, reportCount: 0 });
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "listing_restored",
        note: "Appeal accepted",
        reportCount: 0
      })
    );
  });

  it("uses admin handle as the audit label when available", async () => {
    getUserDoc.mockResolvedValueOnce(
      docSnapshot({
        handle: "modboss",
        displayName: "Admin User",
        email: "admin@example.com",
        isAdmin: true
      })
    );

    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "hide", listingId: "listing-1" }) as never);

    expect(response.status).toBe(200);
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        adminLabel: "modboss"
      })
    );
    expect(batchUpdate).toHaveBeenCalledWith(
      reportRef,
      expect.objectContaining({
        reviewedByLabel: "modboss"
      })
    );
  });

  it("rejects malformed moderation requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "restore", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid moderation request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects non-string moderation identifiers without server errors", async () => {
    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "hide", listingId: 123 }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid moderation request.");
    expect(getListingDoc).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("ignores non-string resolution notes when hiding a listing", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      moderationRequest({ action: "hide", listingId: "listing-1", resolutionNote: ["Hidden after review."] }) as never
    );

    expect(response.status).toBe(200);
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "listing-1" }),
      expect.objectContaining({
        moderationState: "hidden",
        moderationNote: ""
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "listing_hidden",
        note: ""
      })
    );
  });

  it("blocks non-admin callers", async () => {
    getUserDoc.mockResolvedValueOnce(
      docSnapshot({
        displayName: "Regular User",
        isAdmin: false
      })
    );

    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "hide", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("returns not found when the listing is missing", async () => {
    getListingDoc.mockResolvedValueOnce(docSnapshot(null));

    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "hide", listingId: "missing-listing" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Listing could not be found.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects missing auth", async () => {
    const { POST } = await import("./route");
    const response = await POST(moderationRequest({ action: "hide", listingId: "listing-1" }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
