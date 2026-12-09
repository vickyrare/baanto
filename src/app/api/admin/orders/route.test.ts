import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserDoc = vi.fn();
const getOrderDoc = vi.fn();
const batchUpdate = vi.fn();
const batchSet = vi.fn();
const batchCommit = vi.fn();

const orderRef = { id: "seller-order-1" };
const noteRef = { id: "support-note-1" };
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

      if (name === "sellerOrders") {
        return {
          doc: (id: string) => ({
            ...orderRef,
            id,
            get: () => getOrderDoc(id)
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

function orderRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/admin/orders", {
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

function sellerOrder(overrides: Record<string, unknown> = {}) {
  return {
    orderId: "EC-1001",
    status: "placed",
    trackingNumber: "",
    items: [{ title: "Gran Turismo 7" }],
    ...overrides
  };
}

describe("/api/admin/orders", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserDoc.mockReset();
    getOrderDoc.mockReset();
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
    getOrderDoc.mockResolvedValue(docSnapshot(sellerOrder()));
    batchCommit.mockResolvedValue(undefined);
  });

  it("updates an order status and writes support/audit records", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "packed", note: "Seller confirmed packing." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "seller-order-1" }),
      expect.objectContaining({
        status: "packed"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        targetType: "order",
        targetOrderId: "seller-order-1",
        targetLabel: "EC-1001",
        adminId: "admin-1",
        adminLabel: "Admin User",
        category: "order_status",
        note: "Seller confirmed packing.",
        previousStatus: "placed",
        nextStatus: "packed"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "order_status_updated_by_admin",
        targetCollection: "sellerOrders",
        targetId: "seller-order-1",
        targetTitle: "EC-1001",
        previousStatus: "placed",
        nextStatus: "packed"
      })
    );
    expect(batchCommit).toHaveBeenCalled();
  });

  it("marks cancelled orders with the admin who cancelled them", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "cancelled", note: "Buyer requested cancellation." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "seller-order-1" }),
      expect.objectContaining({
        status: "cancelled",
        cancelledBy: "admin-1"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "order_cancelled_by_admin"
      })
    );
  });

  it("allows shipped orders to be completed", async () => {
    getOrderDoc.mockResolvedValueOnce(docSnapshot(sellerOrder({ status: "shipped", trackingNumber: "TRACK123" })));

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "completed", note: "Delivered successfully." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "seller-order-1" }),
      expect.objectContaining({
        status: "completed"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        action: "order_status_updated_by_admin",
        previousStatus: "shipped",
        nextStatus: "completed"
      })
    );
  });

  it("uses admin handle for support and audit labels when available", async () => {
    getUserDoc.mockResolvedValueOnce(
      docSnapshot({
        handle: "ops-admin",
        displayName: "Admin User",
        email: "admin@example.com",
        isAdmin: true
      })
    );

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "packed", note: "Packed by seller." }) as never
    );

    expect(response.status).toBe(200);
    expect(batchSet).toHaveBeenCalledWith(
      noteRef,
      expect.objectContaining({
        adminLabel: "ops-admin"
      })
    );
    expect(batchSet).toHaveBeenCalledWith(
      auditRef,
      expect.objectContaining({
        adminLabel: "ops-admin"
      })
    );
  });

  it("requires an internal note before changing status", async () => {
    const { POST } = await import("./route");
    const response = await POST(orderRequest({ sellerOrderId: "seller-order-1", status: "packed" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Add an internal note before changing an order status.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects no-op status changes", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "placed", note: "No change needed." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Order already has that status.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects malformed admin order requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "refunded", note: "Invalid status." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid admin order request.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects non-string admin order fields as invalid requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: 123, status: "packed", note: ["Support note."] }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid admin order request.");
    expect(getOrderDoc).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("blocks invalid status transitions after shipment tracking exists", async () => {
    getOrderDoc.mockResolvedValueOnce(docSnapshot(sellerOrder({ trackingNumber: "TRACK123" })));

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "cancelled", note: "Trying to cancel after shipment." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("That order status change is not allowed for the current fulfilment state.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("blocks changes once an order is completed", async () => {
    getOrderDoc.mockResolvedValueOnce(docSnapshot(sellerOrder({ status: "completed" })));

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "cancelled", note: "Late cancellation." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("That order status change is not allowed for the current fulfilment state.");
    expect(batchCommit).not.toHaveBeenCalled();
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
      orderRequest({ sellerOrderId: "seller-order-1", status: "packed", note: "Support note." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Admin access required.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("returns not found when the seller order is missing", async () => {
    getOrderDoc.mockResolvedValueOnce(docSnapshot(null));

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "missing-order", status: "packed", note: "Support note." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Seller order could not be found.");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects missing auth", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ sellerOrderId: "seller-order-1", status: "packed", note: "Support note." }, "") as never
    );
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Missing admin token.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
