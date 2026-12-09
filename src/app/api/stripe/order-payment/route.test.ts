import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getSellerOrders = vi.fn();
const createStripeOrderPaymentSession = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name !== "sellerOrders") {
        throw new Error(`Unexpected collection ${name}`);
      }

      const queryBuilder = {
        where: () => queryBuilder,
        get: getSellerOrders
      };

      return {
        where: () => queryBuilder
      };
    }
  })
}));

vi.mock("@/lib/stripe/checkout", () => ({
  createStripeOrderPaymentSession,
  type: {}
}));

function sellerOrderDoc(id: string, data: Record<string, unknown>) {
  return {
    id,
    data: () => data
  };
}

function orderPaymentRequest(body: Record<string, unknown>, token = "token", origin = "https://ecommerce.test") {
  return new Request("http://localhost/api/stripe/order-payment", {
    method: "POST",
    headers: token
      ? {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Origin: origin
        }
      : {
          "Content-Type": "application/json",
          Origin: origin
        },
    body: JSON.stringify(body)
  });
}

describe("/api/stripe/order-payment", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getSellerOrders.mockReset();
    createStripeOrderPaymentSession.mockReset();
    delete process.env.NEXT_PUBLIC_APP_URL;

    verifyIdToken.mockResolvedValue({ uid: "buyer-1" });
    getSellerOrders.mockResolvedValue({
      docs: [
        sellerOrderDoc("seller-order-1", {
          paymentStatus: "pending",
          status: "placed",
          items: [
            {
              title: "Gran Turismo 7",
              quantity: 2.8,
              price: 25.08,
              deliveryLabel: "Standard postage",
              deliveryFee: 7
            }
          ]
        })
      ]
    });
    createStripeOrderPaymentSession.mockResolvedValue({
      id: "cs_test_123",
      url: "https://checkout.stripe.test/session"
    });
  });

  it("creates a Stripe session for the current buyer's pending order", async () => {
    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      id: "cs_test_123",
      url: "https://checkout.stripe.test/session"
    });
    expect(verifyIdToken).toHaveBeenCalledWith("token", true);
    expect(createStripeOrderPaymentSession).toHaveBeenCalledWith({
      orderId: "order-1",
      sellerOrderIds: ["seller-order-1"],
      origin: "https://ecommerce.test",
      userId: "buyer-1",
      items: [
        {
          title: "Gran Turismo 7",
          quantity: 2,
          price: 25.08,
          deliveryLabel: "Standard postage",
          deliveryFee: 7
        }
      ]
    });
  });

  it("filters out paid and cancelled seller orders before creating a payment session", async () => {
    getSellerOrders.mockResolvedValueOnce({
      docs: [
        sellerOrderDoc("paid-order", {
          paymentStatus: "paid",
          status: "placed",
          items: [
            {
              title: "Paid Game",
              quantity: 1,
              price: 10,
              deliveryLabel: "Standard postage",
              deliveryFee: 7
            }
          ]
        }),
        sellerOrderDoc("cancelled-order", {
          paymentStatus: "pending",
          status: "cancelled",
          items: [
            {
              title: "Cancelled Game",
              quantity: 1,
              price: 10,
              deliveryLabel: "Standard postage",
              deliveryFee: 7
            }
          ]
        }),
        sellerOrderDoc("payable-order", {
          paymentStatus: "pending",
          status: "placed",
          items: [
            {
              title: "Payable Game",
              quantity: 1,
              price: 12,
              deliveryLabel: "Express postage",
              deliveryFee: 14
            }
          ]
        })
      ]
    });

    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: "order-1" }) as never);

    expect(response.status).toBe(200);
    expect(createStripeOrderPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sellerOrderIds: ["payable-order"],
        items: [
          {
            title: "Payable Game",
            quantity: 1,
            price: 12,
            deliveryLabel: "Express postage",
            deliveryFee: 14
          }
        ]
      })
    );
  });

  it("rejects orders that are not pending payment", async () => {
    getSellerOrders.mockResolvedValueOnce({
      docs: [
        sellerOrderDoc("seller-order-1", {
          paymentStatus: "paid",
          status: "placed",
          items: []
        })
      ]
    });

    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("This order is not pending payment.");
    expect(createStripeOrderPaymentSession).not.toHaveBeenCalled();
  });

  it("rejects pending orders without payable line items", async () => {
    getSellerOrders.mockResolvedValueOnce({
      docs: [
        sellerOrderDoc("seller-order-1", {
          paymentStatus: "pending",
          status: "placed",
          items: [
            {
              title: "Missing price",
              quantity: 1,
              deliveryLabel: "Standard postage",
              deliveryFee: 7
            }
          ]
        })
      ]
    });
    createStripeOrderPaymentSession.mockRejectedValueOnce(new Error("Order has no payable items."));

    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: "order-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Order has no payable items.");
    expect(createStripeOrderPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sellerOrderIds: ["seller-order-1"],
        items: []
      })
    );
  });

  it("uses NEXT_PUBLIC_APP_URL when the request has no origin header", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://ecommerce.example";

    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: "order-1" }, "token", "") as never);

    expect(response.status).toBe(200);
    expect(createStripeOrderPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: "https://ecommerce.example"
      })
    );
  });

  it("rejects missing order ids", async () => {
    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: " " }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Order is missing.");
    expect(createStripeOrderPaymentSession).not.toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(orderPaymentRequest({ orderId: "order-1" }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect(createStripeOrderPaymentSession).not.toHaveBeenCalled();
  });
});
