import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();
const getTargetDoc = vi.fn();
const batchSet = vi.fn();
const batchCommit = vi.fn();

const noteRef = { id: "support-note-1" };
const auditRef = { id: "audit-log-1" };

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    batch: () => ({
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

      if (name === "sellerOrders" || name === "listings" || name === "conversations") {
        return {
          doc: (id: string) => ({
            id,
            get: () => getTargetDoc(name, id)
          })
        };
      }

      if (name === "adminSupportNotes") {
        return {
          doc: () => noteRef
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

function supportNoteRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/admin/support-notes", {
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

describe("/api/admin/support-notes", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();
    getTargetDoc.mockReset();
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
    getTargetDoc.mockImplementation((collection: string) => {
      if (collection === "sellerOrders") {
        return Promise.resolve(docSnapshot({ orderId: "EC-1001" }));
      }

      if (collection === "listings") {
        return Promise.resolve(docSnapshot({ title: "Gran Turismo 7" }));
      }

      return Promise.resolve(docSnapshot({ listingTitle: "Ultra Street Fighter IV" }));
    });
    batchCommit.mockResolvedValue(undefined);
  });

  it("adds an order support note and audit log", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({
        targetType: "order",
        targetId: "seller-order-1",
        note: "Buyer asked about dispatch timing."
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(getTargetDoc).toHaveBeenCalledWith("sellerOrders", "seller-order-1");
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetType: "order",
        targetOrderId: "seller-order-1",
        targetLabel: "EC-1001",
        adminId: "admin-1",
        adminLabel: "Admin User",
        category: "order_support_note",
        note: "Buyer asked about dispatch timing."
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "order_support_note_added",
        targetCollection: "sellerOrders",
        targetId: "seller-order-1",
        targetTitle: "EC-1001"
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("adds a listing support note using the listing title fallback", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({
        targetType: "listing",
        targetId: "listing-1",
        note: "Seller appeal reviewed."
      }) as never
    );

    expect(response.status).toBe(200);
    expect(getTargetDoc).toHaveBeenCalledWith("listings", "listing-1");
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetType: "listing",
        targetListingId: "listing-1",
        targetLabel: "Gran Turismo 7",
        category: "listing_support_note"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "listing_support_note_added",
        targetCollection: "listings"
      })
    );
  });

  it("adds a conversation support note using an explicit label", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({
        targetType: "conversation",
        targetId: "conversation-1",
        targetLabel: "Buyer and seller thread",
        note: "Conversation reviewed for contact sharing."
      }) as never
    );

    expect(response.status).toBe(200);
    expect(getTargetDoc).toHaveBeenCalledWith("conversations", "conversation-1");
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetType: "conversation",
        targetConversationId: "conversation-1",
        targetLabel: "Buyer and seller thread",
        category: "conversation_support_note"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "conversation_support_note_added",
        targetCollection: "conversations"
      })
    );
  });

  it("uses admin handle for support note and audit labels when available", async () => {
    getUserDoc.mockResolvedValueOnce(
      docSnapshot({
        handle: "support-admin",
        displayName: "Admin User",
        email: "admin@example.com",
        isAdmin: true
      })
    );

    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({
        targetType: "order",
        targetId: "seller-order-1",
        note: "Escalated payment issue."
      }) as never
    );

    expect(response.status).toBe(200);
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        adminLabel: "support-admin"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        adminLabel: "support-admin"
      })
    );
  });

  it("falls back to the target id when the target has no readable label", async () => {
    getTargetDoc.mockResolvedValueOnce(docSnapshot({}));

    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({
        targetType: "conversation",
        targetId: "conversation-1",
        note: "Reviewed sparse conversation record."
      }) as never
    );

    expect(response.status).toBe(200);
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetType: "conversation",
        targetConversationId: "conversation-1",
        targetLabel: "conversation-1"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        targetTitle: "conversation-1"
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
    const response = await POST(
      supportNoteRequest({ targetType: "order", targetId: "seller-order-1", note: "Support note." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("returns not found when the target is missing", async () => {
    getTargetDoc.mockResolvedValueOnce(docSnapshot(null));

    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({ targetType: "listing", targetId: "missing-listing", note: "Support note." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Support note target could not be found.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects invalid support note requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(supportNoteRequest({ targetType: "listing", targetId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid support note request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects non-string support note fields as invalid requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({ targetType: "listing", targetId: 123, note: ["Support note."] }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid support note request.");
    expect(getTargetDoc).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects missing auth", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      supportNoteRequest({ targetType: "order", targetId: "seller-order-1", note: "Support note." }, "") as never
    );
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
