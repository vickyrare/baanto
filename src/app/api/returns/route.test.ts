import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getSellerOrder = vi.fn();
const updateSellerOrder = vi.fn();
const getReturnRequest = vi.fn();
const setReturnRequest = vi.fn();
const updateReturnRequest = vi.fn();
const getSellerReturnRequests = vi.fn();
const getSellerPreferences = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "sellerOrders") {
        return {
          doc: () => ({
            get: getSellerOrder,
            update: updateSellerOrder
          })
        };
      }

      if (name === "returnRequests") {
        return {
          where: () => ({
            get: getSellerReturnRequests
          }),
          doc: () => ({
            get: getReturnRequest,
            set: setReturnRequest,
            update: updateReturnRequest
          })
        };
      }

      if (name === "sellerPreferences") {
        return {
          doc: () => ({ get: getSellerPreferences })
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

function returnRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/returns", {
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

function returnActionRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/returns", {
    method: "PATCH",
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

function sellerOrder(overrides: Record<string, unknown> = {}) {
  return {
    exists: true,
    data: () => ({
      orderId: "order-1",
      buyerId: "buyer-1",
      buyerLabel: "Buyer One",
      sellerId: "seller-1",
      sellerName: "Seller One",
      status: "completed",
      paymentStatus: "paid",
      items: [{ title: "T-shirt", quantity: 1 }],
      ...overrides
    })
  };
}

function existingReturnRequest(overrides: Record<string, unknown> = {}) {
  return {
    exists: true,
    data: () => ({
      sellerOrderId: "seller-order-1",
      buyerId: "buyer-1",
      sellerId: "seller-1",
      status: "requested",
      ...overrides
    })
  };
}

describe("/api/returns", () => {
  beforeEach(() => {
    verifyIdToken.mockReset();
    getSellerOrder.mockReset();
    updateSellerOrder.mockReset();
    getReturnRequest.mockReset();
    setReturnRequest.mockReset();
    updateReturnRequest.mockReset();
    getSellerReturnRequests.mockReset();
    getSellerPreferences.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com" });
    getSellerOrder.mockResolvedValue(sellerOrder());
    getReturnRequest.mockResolvedValue({ exists: false });
    setReturnRequest.mockResolvedValue(undefined);
    updateReturnRequest.mockResolvedValue(undefined);
    getSellerReturnRequests.mockResolvedValue({ docs: [] });
    getSellerPreferences.mockResolvedValue({ exists: false, data: () => ({}) });
    updateSellerOrder.mockResolvedValue(undefined);
  });

  it("lists return requests for the signed-in seller", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getSellerReturnRequests.mockResolvedValueOnce({
      docs: [
        {
          id: "return-1",
          data: () => ({
            sellerOrderId: "seller-order-1",
            orderId: "order-1",
            buyerLabel: "Buyer One",
            reason: "Item not as described",
            status: "requested",
            items: [{ title: "T-shirt" }]
          })
        }
      ]
    });

    const { GET } = await import("./route");
    const response = await GET(returnRequest({}, "seller-token") as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      requests: [
        expect.objectContaining({
          id: "return-1",
          sellerOrderId: "seller-order-1",
          status: "requested"
        })
      ]
    });
  });

  it("creates a buyer return request for an eligible order", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      returnRequest({ sellerOrderId: "seller-order-1", reason: "Item not as described", details: "Wrong size." }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      returnRequestId: "seller-order-1_buyer-1",
      policy: {
        requireReturnTracking: true,
        returnPostageResponsibility: "Decide per return"
      }
    });
    expect(setReturnRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        sellerOrderId: "seller-order-1",
        buyerId: "buyer-1",
        sellerId: "seller-1",
        reason: "Item not as described",
        details: "Wrong size.",
        status: "requested",
        requireReturnTracking: true,
        returnPostageResponsibility: "Decide per return"
      })
    );
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        returnRequestStatus: "requested"
      })
    );
  });

  it("shows a buyer the return policy for their order", async () => {
    getSellerOrder.mockResolvedValueOnce(sellerOrder());
    getSellerPreferences.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        preferences: {
          "return-preferences": {
            requireReturnTracking: false,
            returnPostageResponsibility: "Seller pays return postage"
          }
        }
      })
    });

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/returns?sellerOrderId=seller-order-1", {
      headers: { Authorization: "Bearer token" }
    }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      policy: {
        requireReturnTracking: false,
        returnPostageResponsibility: "Seller pays return postage"
      }
    });
  });

  it("rejects return requests from users who do not own the order", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "other-buyer" });

    const { POST } = await import("./route");
    const response = await POST(
      returnRequest({ sellerOrderId: "seller-order-1", reason: "Changed my mind" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("You cannot request a return for this order.");
    expect(setReturnRequest).not.toHaveBeenCalled();
  });

  it("rejects duplicate return requests", async () => {
    getReturnRequest.mockResolvedValueOnce({ exists: true });

    const { POST } = await import("./route");
    const response = await POST(
      returnRequest({ sellerOrderId: "seller-order-1", reason: "Changed my mind" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toBe("A return request already exists for this item.");
    expect(setReturnRequest).not.toHaveBeenCalled();
  });

  it("rejects pending or unshipped orders", async () => {
    getSellerOrder.mockResolvedValueOnce(sellerOrder({ status: "placed", paymentStatus: "pending" }));

    const { POST } = await import("./route");
    const response = await POST(
      returnRequest({ sellerOrderId: "seller-order-1", reason: "Changed my mind" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Returns can be requested after the order has shipped.");
    expect(setReturnRequest).not.toHaveBeenCalled();
  });

  it("lets sellers approve return requests", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest());

    const { PATCH } = await import("./route");
    const response = await PATCH(
      returnActionRequest({
        returnRequestId: "return-1",
        action: "approve",
        returnInstructions: "Post it back with the order number."
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      status: "approved",
      returnInstructions: "Post it back with the order number."
    });
    expect(updateReturnRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "approved"
      })
    );
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        returnRequestStatus: "approved",
        returnInstructions: "Post it back with the order number."
      })
    );
  });

  it("lets sellers decline return requests", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest());

    const { PATCH } = await import("./route");
    const response = await PATCH(returnActionRequest({ returnRequestId: "return-1", action: "decline" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "declined", returnInstructions: "" });
    expect(updateReturnRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "declined"
      })
    );
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        returnRequestStatus: "declined"
      })
    );
  });

  it("rejects return actions from non-sellers", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "buyer-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest());

    const { PATCH } = await import("./route");
    const response = await PATCH(returnActionRequest({ returnRequestId: "return-1", action: "approve" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("You cannot update this return request.");
    expect(updateReturnRequest).not.toHaveBeenCalled();
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("rejects already handled return requests", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest({ status: "approved" }));

    const { PATCH } = await import("./route");
    const response = await PATCH(returnActionRequest({ returnRequestId: "return-1", action: "decline" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toBe("This return request has already been handled.");
    expect(updateReturnRequest).not.toHaveBeenCalled();
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("lets buyers add return tracking after approval", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "buyer-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest({ status: "approved" }));

    const { PATCH } = await import("./route");
    const response = await PATCH(
      returnActionRequest({
        sellerOrderId: "seller-order-1",
        action: "add_tracking",
        returnTrackingNumber: "RET123"
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "in_transit", returnTrackingNumber: "RET123" });
    expect(updateReturnRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "in_transit",
        returnTrackingNumber: "RET123"
      })
    );
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        returnRequestStatus: "in_transit",
        returnTrackingNumber: "RET123"
      })
    );
  });

  it("lets sellers mark returned items received", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest({ status: "in_transit" }));

    const { PATCH } = await import("./route");
    const response = await PATCH(returnActionRequest({ returnRequestId: "return-1", action: "mark_received" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "received" });
    expect(updateReturnRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "received"
      })
    );
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        returnRequestStatus: "received"
      })
    );
  });

  it("requires buyer tracking before a seller can receive an approved return by default", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest({ status: "approved" }));

    const { PATCH } = await import("./route");
    const response = await PATCH(returnActionRequest({ returnRequestId: "return-1", action: "mark_received" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toBe("Buyer return tracking is required before the item can be received.");
    expect(updateReturnRequest).not.toHaveBeenCalled();
  });

  it("allows a seller to receive an approved return when tracking is disabled", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest({ status: "approved" }));
    getSellerPreferences.mockResolvedValueOnce({
      exists: true,
      data: () => ({ preferences: { "return-preferences": { requireReturnTracking: false } } })
    });

    const { PATCH } = await import("./route");
    const response = await PATCH(returnActionRequest({ returnRequestId: "return-1", action: "mark_received" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "received" });
  });

  it("lets sellers record a refund and close the return", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getReturnRequest.mockResolvedValueOnce(existingReturnRequest({ status: "received" }));

    const { PATCH } = await import("./route");
    const response = await PATCH(
      returnActionRequest({
        returnRequestId: "return-1",
        action: "issue_refund",
        refundReference: "Refunded through Stripe"
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "closed", refundReference: "Refunded through Stripe" });
    expect(updateReturnRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "closed",
        refundReference: "Refunded through Stripe"
      })
    );
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        returnRequestStatus: "closed",
        returnRefundReference: "Refunded through Stripe"
      })
    );
  });
});
