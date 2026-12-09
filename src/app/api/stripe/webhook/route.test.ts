import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const finalizeCheckoutOrder = vi.fn();
const getPendingCheckout = vi.fn();
const updatePendingCheckout = vi.fn();

vi.mock("@/lib/checkout/order-finalization", () => ({
  finalizeCheckoutOrder
}));

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({
    collection: (name: string) => {
      if (name !== "pendingCheckouts") throw new Error(`Unexpected collection ${name}`);
      const queryBuilder = {
        where: () => queryBuilder,
        limit: () => queryBuilder,
        get: vi.fn().mockResolvedValue({ docs: [] })
      };
      return {
        doc: () => ({
          get: getPendingCheckout,
          update: updatePendingCheckout
        }),
        where: () => queryBuilder
      };
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function signedRequest(payload: Record<string, unknown>, secret = "whsec_test") {
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return new Request("http://localhost/api/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": `t=${timestamp},v1=${signature}` },
    body
  });
}

describe("/api/stripe/webhook", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    process.env.NEXT_PUBLIC_APP_URL = "https://ecommerce.example";
    finalizeCheckoutOrder.mockReset();
    getPendingCheckout.mockReset();
    updatePendingCheckout.mockReset();
    getPendingCheckout.mockResolvedValue({
      exists: true,
      data: () => ({
        userId: "buyer-1",
        userEmail: "buyer@example.com",
        couponCode: "SAVE-10",
        shippingAddress: { city: "Karachi" },
        items: [{ listingId: "listing-1", quantity: 1, deliveryOption: "standard" }],
        status: "pending"
      })
    });
    finalizeCheckoutOrder.mockResolvedValue({ ok: true, orderId: "order-1" });
    updatePendingCheckout.mockResolvedValue(undefined);
  });

  it("finalizes paid checkout sessions from a pending checkout", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      signedRequest({
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_test_123",
            payment_status: "paid",
            metadata: { pendingCheckoutId: "pending-1" }
          }
        }
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, orderId: "order-1", alreadyFinalized: false });
    expect(finalizeCheckoutOrder).toHaveBeenCalledWith({
      user: { uid: "buyer-1", email: "buyer@example.com" },
      body: {
        paymentProvider: "stripe",
        paymentStatus: "paid",
        stripeCheckoutSessionId: "cs_test_123",
        couponCode: "SAVE-10",
        shippingAddress: { city: "Karachi" },
        items: [{ listingId: "listing-1", quantity: 1, deliveryOption: "standard" }]
      },
      origin: "https://ecommerce.example",
      cleanupCart: true
    });
    expect(updatePendingCheckout).toHaveBeenCalledWith(expect.objectContaining({ status: "finalized", orderId: "order-1" }));
  });

  it("rejects invalid signatures", async () => {
    const { POST } = await import("./route");
    const response = await POST(signedRequest({ type: "checkout.session.completed" }, "wrong-secret"));
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Stripe signature is invalid.");
    expect(finalizeCheckoutOrder).not.toHaveBeenCalled();
  });
});
