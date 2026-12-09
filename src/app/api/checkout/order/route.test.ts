import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUser = vi.fn();
const getListing = vi.fn();
const getCartQuery = vi.fn();
const batchDelete = vi.fn();
const batchCommit = vi.fn();
const transactionGet = vi.fn();
const transactionUpdate = vi.fn();
const transactionSet = vi.fn();
const runTransaction = vi.fn();
const getExistingOrderQuery = vi.fn();

const orderRef = { id: "order-1" };
const finalizationLockRef = { id: "cs_test_123" };
const sellerOrderRef = { id: "seller-order-1" };

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    batch: () => ({
      delete: batchDelete,
      commit: batchCommit
    }),
    runTransaction,
    collection: (name: string) => {
      if (name === "users") {
        return {
          doc: () => ({
            get: getUser
          })
        };
      }

      if (name === "listings") {
        return {
          doc: () => ({
            get: getListing
          })
        };
      }

      if (name === "orders") {
        const queryBuilder = {
          where: () => queryBuilder,
          limit: () => queryBuilder,
          get: getExistingOrderQuery
        };
        return {
          doc: (id?: string) => (id ? { id } : orderRef),
          where: () => queryBuilder
        };
      }

      if (name === "stripeCheckoutFinalizations") {
        return {
          doc: () => finalizationLockRef
        };
      }

      if (name === "sellerOrders") {
        return {
          doc: () => sellerOrderRef
        };
      }

      if (name === "cartItems") {
        const queryBuilder = {
          where: () => queryBuilder,
          get: getCartQuery
        };

        return {
          where: () => queryBuilder
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    increment: (value: number) => ({ __increment: value }),
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

const activeListing = {
  title: "Gran Turismo 7",
  slug: "gran-turismo-7",
  category: "Electronics",
  condition: "Like new",
  description: "Clean item",
  shipping: "Dispatches within 2 business days",
  location: "Melbourne, VIC",
  sellerId: "seller-1",
  sellerEmail: "seller@example.com",
  sellerName: "Club Retro Gamer",
  sellerHandle: "clubretro",
  sellerRating: 5,
  status: "active",
  moderationState: "clear",
  moderationNote: "",
  moderationAppealNote: "",
  price: 25.08,
  quantity: 3,
  itemSpecifics: ["Disc only"],
  colors: ["#111111", "#222222"],
  primaryImageUrl: "https://example.com/gt7.jpg",
  imageUrls: ["https://example.com/gt7.jpg"],
  imageRotations: [0],
  coverStyle: "electronics-gadgets"
};

function listingSnapshot(overrides: Record<string, unknown> = {}) {
  return {
    id: "listing-1",
    exists: true,
    ref: { id: "listing-1" },
    data: () => ({
      ...activeListing,
      ...overrides
    })
  };
}

function checkoutRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/checkout/order", {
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

describe("/api/checkout/order", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUser.mockReset();
    getListing.mockReset();
    getCartQuery.mockReset();
    batchDelete.mockReset();
    batchCommit.mockReset();
    transactionGet.mockReset();
    transactionUpdate.mockReset();
    transactionSet.mockReset();
    runTransaction.mockReset();
    getExistingOrderQuery.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com" });
    getUser.mockResolvedValue({
      data: () => ({
        displayName: "Waqqas Yahoo",
        email: "buyer-profile@example.com"
      })
    });
    getListing.mockResolvedValue(listingSnapshot());
    getCartQuery.mockResolvedValue({
      docs: [{ ref: { id: "cart-1" } }]
    });
    getExistingOrderQuery.mockResolvedValue({ docs: [] });
    batchCommit.mockResolvedValue(undefined);
    runTransaction.mockImplementation(async (callback) =>
      callback({
        get: transactionGet,
        update: transactionUpdate,
        set: transactionSet
      })
    );
    transactionGet.mockImplementation(async (ref: { id?: string }) => {
      if (ref?.id === "cs_test_123") return { exists: false, data: () => ({}) };
      return listingSnapshot();
    });
  });

  it("creates a paid Stripe order and seller order, decrements stock, and clears cart items", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "stripe",
        paymentStatus: "paid",
        stripeCheckoutSessionId: "cs_test_123",
        shippingAddress: {
          label: "Home",
          recipientName: "Waqqas Yahoo",
          street1: "1 Test Street",
          city: "Melbourne",
          state: "VIC",
          postalCode: "3000",
          country: "AU",
          phone: "0400000000"
        },
        items: [{ listingId: "listing-1", quantity: 2, deliveryOption: "standard" }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        ok: true,
        orderId: "order-1",
        buyerEmail: "buyer-profile@example.com",
        buyerName: "Waqqas Yahoo",
        subtotal: 50.16,
        shippingTotal: 7,
        total: 57.16
      })
    );
    expect(transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "listing-1" }),
      expect.objectContaining({
        quantity: 1,
        orderCount: { __increment: 2 },
        popularScore: { __increment: 10 },
        status: "active"
      })
    );
    expect(transactionSet).toHaveBeenCalledWith(
      orderRef,
      expect.objectContaining({
        userId: "buyer-1",
        paymentProvider: "stripe",
        paymentStatus: "paid",
        stripeCheckoutSessionId: "cs_test_123"
      })
    );
    expect(transactionSet).toHaveBeenCalledWith(
      sellerOrderRef,
      expect.objectContaining({
        orderId: "order-1",
        buyerId: "buyer-1",
        buyerEmail: "buyer-profile@example.com",
        buyerLabel: "Waqqas Yahoo",
        sellerId: "seller-1",
        paymentStatus: "paid"
      })
    );
    expect(transactionSet).toHaveBeenCalledWith(
      finalizationLockRef,
      expect.objectContaining({
        stripeCheckoutSessionId: "cs_test_123",
        orderId: "order-1",
        status: "finalized"
      })
    );
    expect(batchDelete).toHaveBeenCalledWith({ id: "cart-1" });
    expect(batchCommit).toHaveBeenCalled();
  });


  it("returns an existing Stripe order when the finalization lock already exists", async () => {
    transactionGet.mockImplementation(async (ref: { id?: string }) => {
      if (ref?.id === "cs_test_123") {
        return { exists: true, data: () => ({ orderId: "order-1" }) };
      }
      if (ref?.id === "order-1") {
        return {
          id: "order-1",
          exists: true,
          data: () => ({
            buyerEmail: "buyer-profile@example.com",
            buyerName: "Waqqas Yahoo",
            subtotal: 50.16,
            shippingTotal: 7,
            discountTotal: 0,
            total: 57.16,
            coupon: null
          })
        };
      }
      return listingSnapshot();
    });

    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "stripe",
        paymentStatus: "paid",
        stripeCheckoutSessionId: "cs_test_123",
        items: [{ listingId: "listing-1", quantity: 2, deliveryOption: "standard" }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(expect.objectContaining({ ok: true, orderId: "order-1", alreadyFinalized: true }));
    expect(transactionUpdate).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("creates pay-later orders with pending payment status", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        items: [{ listingId: "listing-1", quantity: 1, deliveryOption: "express" }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.paymentStatus).toBeUndefined();
    expect(payload.sellerOrders[0]).toEqual(
      expect.objectContaining({
        paymentStatus: "pending",
        total: 39.08
      })
    );
    expect(transactionSet).toHaveBeenCalledWith(
      orderRef,
      expect.objectContaining({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        subtotal: 25.08,
        shippingTotal: 14,
        total: 39.08
      })
    );
  });

  it("marks a listing sold when checkout buys the remaining stock", async () => {
    transactionGet.mockImplementationOnce(async () => listingSnapshot({ quantity: 2 }));

    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        items: [{ listingId: "listing-1", quantity: 2, deliveryOption: "standard" }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(expect.objectContaining({ ok: true }));
    expect(transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "listing-1" }),
      expect.objectContaining({
        quantity: 0,
        orderCount: { __increment: 2 },
        popularScore: { __increment: 10 },
        status: "sold"
      })
    );
  });

  it("aggregates duplicate cart lines before checking stock", async () => {
    transactionGet.mockImplementationOnce(async () => listingSnapshot({ quantity: 3 }));

    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        items: [
          { listingId: "listing-1", quantity: 2, deliveryOption: "standard" },
          { listingId: "listing-1", quantity: 2, deliveryOption: "express" }
        ]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe('"Gran Turismo 7" no longer has enough stock for checkout.');
    expect(transactionUpdate).not.toHaveBeenCalled();
    expect(transactionSet).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("normalizes invalid quantities and delivery options during checkout", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        items: [{ listingId: "listing-1", quantity: 0, deliveryOption: "overnight" }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        subtotal: 25.08,
        shippingTotal: 7,
        total: 32.08
      })
    );
    expect(transactionSet).toHaveBeenCalledWith(
      orderRef,
      expect.objectContaining({
        items: [
          expect.objectContaining({
            quantity: 1,
            deliveryOption: "standard",
            deliveryFee: 7
          })
        ]
      })
    );
  });

  it("rejects checkout for a buyer's own listing", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1", email: "seller@example.com" });

    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        items: [{ listingId: "listing-1", quantity: 1, deliveryOption: "standard" }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("You cannot buy your own listing.");
    expect(runTransaction).not.toHaveBeenCalled();
    expect(transactionSet).not.toHaveBeenCalled();
  });

  it("rejects Stripe order creation before payment is confirmed", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "stripe",
        paymentStatus: "pending",
        items: [{ listingId: "listing-1", quantity: 1 }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Stripe orders must be paid before order creation.");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects checkout when stock is no longer available inside the transaction", async () => {
    transactionGet.mockImplementationOnce(async () => listingSnapshot({ quantity: 0 }));

    const { POST } = await import("./route");
    const response = await POST(
      checkoutRequest({
        paymentProvider: "pay_later",
        paymentStatus: "pending",
        items: [{ listingId: "listing-1", quantity: 1 }]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe('"Gran Turismo 7" no longer has enough stock for checkout.');
    expect(transactionSet).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(checkoutRequest({ items: [{ listingId: "listing-1" }] }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
