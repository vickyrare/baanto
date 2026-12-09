import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getSellerOrder = vi.fn();
const updateSellerOrder = vi.fn();
const getSellerPreferences = vi.fn();
const retrieveStripeCheckoutSession = vi.fn();
const notifyOrderUpdated = vi.fn();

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

      if (name === "sellerPreferences") {
        return {
          doc: () => ({ get: getSellerPreferences })
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

vi.mock("@/lib/notifications", () => ({
  notifyOrderUpdated
}));

vi.mock("@/lib/stripe/checkout", () => ({
  retrieveStripeCheckoutSession
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function orderRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/orders", {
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

function sellerOrder(overrides: Record<string, unknown> = {}) {
  return {
    sellerId: "seller-1",
    buyerId: "buyer-1",
    status: "placed",
    paymentStatus: "paid",
    paymentProvider: "stripe",
    trackingNumber: "",
    stripeCheckoutSessionId: "",
    total: 32.08,
    ...overrides
  };
}

describe("/api/orders", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getSellerOrder.mockReset();
    updateSellerOrder.mockReset();
    getSellerPreferences.mockReset();
    retrieveStripeCheckoutSession.mockReset();
    notifyOrderUpdated.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "seller-1" });
    getSellerOrder.mockResolvedValue({
      exists: true,
      data: () => sellerOrder()
    });
    updateSellerOrder.mockResolvedValue(undefined);
    getSellerPreferences.mockResolvedValue({
      data: () => ({})
    });
    notifyOrderUpdated.mockResolvedValue({ event: "order_updated", results: [] });
  });

  it("allows cancelling before an order is shipped", async () => {
    const { POST } = await import("./route");
    const response = await POST(orderRequest({ action: "cancel", sellerOrderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "cancelled",
        cancelledBy: "seller-1"
      })
    );
  });

  it("blocks cancelling after tracking has been added", async () => {
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ trackingNumber: "TRACK123" })
    });

    const { POST } = await import("./route");
    const response = await POST(orderRequest({ action: "cancel", sellerOrderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Orders can only be cancelled before they are shipped.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("blocks fulfilment updates before payment is received", async () => {
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ paymentStatus: "pending" })
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "tracking", sellerOrderId: "order-1", trackingNumber: "TRACK123" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Tracking and dispatch notes are only available after payment is received.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("blocks fulfilment status changes before payment is received", async () => {
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ paymentStatus: "pending" })
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "update_status", sellerOrderId: "order-1", status: "packed" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Tracking and dispatch notes are only available after payment is received.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("allows sellers to add tracking after payment is received", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "tracking", sellerOrderId: "order-1", trackingNumber: "TRACK123" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        trackingNumber: "TRACK123"
      })
    );
  });

  it("blocks buyers from confirming pay-later orders without a Stripe session", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "buyer-1" });
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ paymentStatus: "pending" })
    });

    const { POST } = await import("./route");
    const response = await POST(orderRequest({ action: "mark_paid", sellerOrderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Payment confirmation is missing.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("allows buyers to confirm pay-later orders with a matching paid Stripe session", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "buyer-1" });
    getSellerOrder
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder({ paymentStatus: "pending" })
      })
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder({ paymentStatus: "pending" })
      });
    retrieveStripeCheckoutSession.mockResolvedValueOnce({
      id: "cs_test_paid",
      payment_status: "paid",
      amount_total: 3208,
      metadata: {
        userId: "buyer-1",
        paymentPurpose: "pay_later_order",
        sellerOrderIds: "order-1"
      }
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({
        action: "mark_paid",
        sellerOrderId: "order-1",
        stripeCheckoutSessionId: "cs_test_paid"
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentStatus: "paid",
        paymentProvider: "stripe",
        stripeCheckoutSessionId: "cs_test_paid"
      })
    );
  });

  it("blocks buyers from confirming payment with a mismatched Stripe amount", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "buyer-1" });
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ paymentStatus: "pending" })
    });
    retrieveStripeCheckoutSession.mockResolvedValueOnce({
      id: "cs_test_underpaid",
      payment_status: "paid",
      amount_total: 3000,
      metadata: {
        userId: "buyer-1",
        paymentPurpose: "pay_later_order",
        sellerOrderIds: "order-1"
      }
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({
        action: "mark_paid",
        sellerOrderId: "order-1",
        stripeCheckoutSessionId: "cs_test_underpaid"
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Payment has not been confirmed for this order.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("allows sellers to mark pay-later orders paid manually", async () => {
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ paymentStatus: "pending", paymentProvider: "pay_later" })
    });

    const { POST } = await import("./route");
    const response = await POST(orderRequest({ action: "mark_paid", sellerOrderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(updateSellerOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentStatus: "paid",
        paymentProvider: "pay_later",
        stripeCheckoutSessionId: ""
      })
    );
  });

  it("blocks buyers from updating fulfilment status", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "buyer-1" });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "update_status", sellerOrderId: "order-1", status: "packed" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Only the seller can update fulfilment for this order.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("rejects backwards fulfilment status changes", async () => {
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => sellerOrder({ status: "shipped" })
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "update_status", sellerOrderId: "order-1", status: "packed" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("That status change is not allowed.");
    expect(updateSellerOrder).not.toHaveBeenCalled();
  });

  it("uses seller feedback preferences when an order is completed", async () => {
    getSellerOrder
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder()
      })
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder({ status: "completed" })
      });
    getSellerPreferences.mockResolvedValueOnce({
      data: () => ({
        preferences: {
          "feedback-automation": {
            promptBuyersAfterCompletion: true,
            remindSellerFeedback: true,
            buyerFeedbackMessage: "Thanks for shopping with us. Please leave feedback."
          }
        }
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "update_status", sellerOrderId: "order-1", status: "completed" }) as never
    );

    expect(response.status).toBe(200);
    expect(notifyOrderUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "completed",
        feedbackPrompt: "Thanks for shopping with us. Please leave feedback.",
        remindSellerFeedback: true
      })
    );
  });

  it("respects disabled seller feedback automation", async () => {
    getSellerOrder
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder()
      })
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder({ status: "completed" })
      });
    getSellerPreferences.mockResolvedValueOnce({
      data: () => ({
        preferences: {
          "feedback-automation": {
            promptBuyersAfterCompletion: false,
            remindSellerFeedback: false
          }
        }
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "update_status", sellerOrderId: "order-1", status: "completed" }) as never
    );

    expect(response.status).toBe(200);
    expect(notifyOrderUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        feedbackPrompt: "",
        remindSellerFeedback: false
      })
    );
  });

  it("does not fail a completed order when feedback preferences cannot be loaded", async () => {
    getSellerOrder
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder()
      })
      .mockResolvedValueOnce({
        exists: true,
        data: () => sellerOrder({ status: "completed" })
      });
    getSellerPreferences.mockRejectedValueOnce(new Error("Firestore unavailable"));

    const { POST } = await import("./route");
    const response = await POST(
      orderRequest({ action: "update_status", sellerOrderId: "order-1", status: "completed" }) as never
    );

    expect(response.status).toBe(200);
    expect(notifyOrderUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        feedbackPrompt: "",
        remindSellerFeedback: false
      })
    );
  });
});
