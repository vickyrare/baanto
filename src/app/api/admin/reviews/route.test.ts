import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();
const getReviewDoc = vi.fn();
const batchUpdate = vi.fn();
const batchSet = vi.fn();
const batchCommit = vi.fn();

const reviewRef = { id: "review-1" };
const auditRef = { id: "audit-log-1" };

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

      if (name === "orderReviews") {
        return {
          doc: (id: string) => ({
            ...reviewRef,
            id,
            get: () => getReviewDoc(id)
          })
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

function reviewRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/admin/reviews", {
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

describe("/api/admin/reviews", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();
    getReviewDoc.mockReset();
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
    getReviewDoc.mockResolvedValue(
      docSnapshot({
        contextLabel: "Gran Turismo 7",
        targetLabel: "Club Retro Gamer",
        moderationState: "visible"
      })
    );
    batchCommit.mockResolvedValue(undefined);
  });

  it("hides a review and writes an audit log", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      reviewRequest({ action: "hide", reviewId: "review-1", note: "Contains personal contact details" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "review-1" }),
      expect.objectContaining({
        moderationState: "hidden",
        moderationNote: "Contains personal contact details",
        moderatedBy: "admin-1",
        moderatedByLabel: "Admin User"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        adminId: "admin-1",
        adminLabel: "Admin User",
        action: "review_hidden",
        targetCollection: "orderReviews",
        targetId: "review-1",
        targetTitle: "Gran Turismo 7 - Club Retro Gamer",
        previousModerationState: "visible",
        nextModerationState: "hidden"
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("restores a hidden review", async () => {
    getReviewDoc.mockResolvedValueOnce(
      docSnapshot({
        contextLabel: "Gran Turismo 7",
        targetLabel: "Club Retro Gamer",
        moderationState: "hidden"
      })
    );

    const { POST } = await import("./route");
    const response = await POST(
      reviewRequest({ action: "restore", reviewId: "review-1", note: "Appeal accepted" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "review-1" }),
      expect.objectContaining({
        moderationState: "visible",
        moderationNote: "Appeal accepted"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "review_restored",
        previousModerationState: "hidden",
        nextModerationState: "visible"
      })
    );
  });

  it("uses admin handle and falls back to review id for sparse review titles", async () => {
    getUserDoc.mockResolvedValueOnce(
      docSnapshot({
        handle: "review-admin",
        displayName: "Admin User",
        email: "admin@example.com",
        isAdmin: true
      })
    );
    getReviewDoc.mockResolvedValueOnce(
      docSnapshot({
        moderationState: "visible"
      })
    );

    const { POST } = await import("./route");
    const response = await POST(reviewRequest({ action: "hide", reviewId: "review-1", note: "" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "review-1" }),
      expect.objectContaining({
        moderatedByLabel: "review-admin",
        moderationNote: ""
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        adminLabel: "review-admin",
        targetTitle: "review-1",
        note: ""
      })
    );
  });

  it("defaults missing previous moderation state to visible", async () => {
    getReviewDoc.mockResolvedValueOnce(
      docSnapshot({
        contextLabel: "Gran Turismo 7",
        targetLabel: "Club Retro Gamer"
      })
    );

    const { POST } = await import("./route");
    const response = await POST(reviewRequest({ action: "hide", reviewId: "review-1", note: "Needs review" }) as never);

    expect(response.status).toBe(200);
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        previousModerationState: "visible",
        nextModerationState: "hidden"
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
    const response = await POST(reviewRequest({ action: "hide", reviewId: "review-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("returns not found when the review is missing", async () => {
    getReviewDoc.mockResolvedValueOnce(docSnapshot(null));

    const { POST } = await import("./route");
    const response = await POST(reviewRequest({ action: "hide", reviewId: "missing-review" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Review could not be found.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects invalid review moderation requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(reviewRequest({ action: "delete", reviewId: "review-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid review moderation request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects missing auth", async () => {
    const { POST } = await import("./route");
    const response = await POST(reviewRequest({ action: "hide", reviewId: "review-1" }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
