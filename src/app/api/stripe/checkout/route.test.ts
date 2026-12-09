import { beforeEach, describe, expect, it, vi } from "vitest";

const createStripeCheckoutSession = vi.fn();
const finalizeCheckoutOrder = vi.fn();
const verifyIdToken = vi.fn();
const setPendingCheckout = vi.fn();
const updatePendingCheckout = vi.fn();
const pendingCheckoutRef = { id: "pending-1", set: setPendingCheckout, update: updatePendingCheckout };

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name !== "pendingCheckouts") throw new Error(`Unexpected collection ${name}`);
      return { doc: () => pendingCheckoutRef };
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

vi.mock("@/lib/checkout/order-finalization", () => ({
  finalizeCheckoutOrder
}));

vi.mock("@/lib/stripe/checkout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stripe/checkout")>();

  return {
    ...actual,
    createStripeCheckoutSession
  };
});

function checkoutRequest(body: Record<string, unknown>, origin = "https://ecommerce.test", token = "token") {
  return new Request("http://localhost/api/stripe/checkout", {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": "application/json",
      ...(origin ? { Origin: origin } : {})
    },
    body: JSON.stringify(body)
  });
}

describe("/api/stripe/checkout", () => {
  beforeEach(() => {
    vi.resetModules();
    createStripeCheckoutSession.mockReset();
    finalizeCheckoutOrder.mockReset();
    verifyIdToken.mockReset();
    setPendingCheckout.mockReset();
    updatePendingCheckout.mockReset();
    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com" });
    createStripeCheckoutSession.mockResolvedValue({
      id: "cs_test_123",
      url: "https://checkout.stripe.test/session"
    });
    finalizeCheckoutOrder.mockResolvedValue({ ok: true, orderId: "order-1", total: 42 });
    setPendingCheckout.mockResolvedValue(undefined);
    updatePendingCheckout.mockResolvedValue(undefined);
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it("creates a Stripe checkout session with normalized cart items", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        items: [
          { listingId: "listing-1", quantity: 2.8, deliveryOption: "express" },
          { listingId: "listing-2", quantity: 0, deliveryOption: "not-real" },
          { listingId: "   ", quantity: 1, deliveryOption: "standard" },
          "invalid"
        ],
        shippingAddress: { city: "Karachi" }
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      id: "cs_test_123",
      url: "https://checkout.stripe.test/session"
    });
    expect(createStripeCheckoutSession).toHaveBeenCalledWith({
      origin: "https://ecommerce.test",
      userId: "buyer-1",
      couponCode: undefined,
      pendingCheckoutId: "pending-1",
      successUrl: undefined,
      cancelUrl: undefined,
      items: [
        { listingId: "listing-1", quantity: 2, deliveryOption: "express" },
        { listingId: "listing-2", quantity: 1, deliveryOption: "standard" }
      ]
    });
    expect(setPendingCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "buyer-1",
        userEmail: "buyer@example.com",
        stripeCheckoutSessionId: "",
        shippingAddress: { city: "Karachi" },
        status: "creating"
      })
    );
    expect(updatePendingCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeCheckoutSessionId: "cs_test_123",
        orderId: "order-1",
        expectedAmount: 4200,
        expectedCurrency: "aud",
        status: "awaiting_payment"
      })
    );
    expect(finalizeCheckoutOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        user: { uid: "buyer-1", email: "buyer@example.com" },
        body: expect.objectContaining({
          paymentProvider: "pay_later",
          paymentStatus: "pending"
        })
      })
    );
  });

  it("uses NEXT_PUBLIC_APP_URL when the request has no origin header", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://ecommerce.example";

    const { POST } = await import("./route");
    const response = await POST(checkoutRequest({ items: [{ listingId: "listing-1" }] }, ""));

    expect(response.status).toBe(200);
    expect(createStripeCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ origin: "https://ecommerce.example" })
    );
  });

  it("rejects checkout starts without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(checkoutRequest({ items: [{ listingId: "listing-1" }] }, "", ""));
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(createStripeCheckoutSession).not.toHaveBeenCalled();
  });

  it("surfaces checkout creation errors", async () => {
    createStripeCheckoutSession.mockRejectedValueOnce(new Error("Your cart is empty."));

    const { POST } = await import("./route");
    const response = await POST(checkoutRequest({ items: [] }));
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Your cart is empty.");
    expect(setPendingCheckout).toHaveBeenCalledWith(expect.objectContaining({ status: "creating" }));
    expect(updatePendingCheckout).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });
});
