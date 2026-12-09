import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getSellerOrder = vi.fn();
const updateSellerOrder = vi.fn();
const getOrderCase = vi.fn();
const setOrderCase = vi.fn();
const updateOrderCase = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "sellerOrders") {
        return { doc: () => ({ get: getSellerOrder, update: updateSellerOrder }) };
      }
      if (name === "orderCases") {
        return {
          doc: () => ({ get: getOrderCase, set: setOrderCase, update: updateOrderCase }),
          where: () => ({ get: vi.fn().mockResolvedValue({ docs: [] }) })
        };
      }
      throw new Error(`Unexpected collection ${name}`);
    }
  }),
  adminAuth: () => ({ verifyIdToken })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) }
}));

function request(method: string, body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/order-cases", {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

function sellerOrder(overrides: Record<string, unknown> = {}) {
  return {
    orderId: "order-1",
    buyerId: "buyer-1",
    buyerLabel: "Buyer One",
    sellerId: "seller-1",
    sellerName: "Seller One",
    paymentStatus: "paid",
    status: "shipped",
    items: [{ title: "Jacket", quantity: 1 }],
    ...overrides
  };
}

describe("/api/order-cases", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getSellerOrder.mockReset();
    updateSellerOrder.mockReset();
    getOrderCase.mockReset();
    setOrderCase.mockReset();
    updateOrderCase.mockReset();
    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com" });
    getSellerOrder.mockResolvedValue({ exists: true, data: () => sellerOrder() });
    getOrderCase.mockResolvedValue({ exists: false, data: () => undefined });
    setOrderCase.mockResolvedValue(undefined);
    updateSellerOrder.mockResolvedValue(undefined);
    updateOrderCase.mockResolvedValue(undefined);
  });

  it("creates a buyer case and marks the seller order as open", async () => {
    const { POST } = await import("./route");
    const response = await POST(request("POST", {
      sellerOrderId: "seller-order-1",
      type: "damaged",
      details: "The item arrived with a cracked buckle."
    }) as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, caseId: "seller-order-1_buyer-1", status: "open" });
    expect(setOrderCase).toHaveBeenCalledWith(expect.objectContaining({
      buyerId: "buyer-1",
      sellerId: "seller-1",
      type: "damaged",
      status: "open"
    }));
    expect(updateSellerOrder).toHaveBeenCalledWith(expect.objectContaining({ caseStatus: "open", caseId: "seller-order-1_buyer-1" }));
  });

  it("does not let a buyer open a case for another buyer's order", async () => {
    getSellerOrder.mockResolvedValueOnce({ exists: true, data: () => sellerOrder({ buyerId: "buyer-2" }) });
    const { POST } = await import("./route");
    const response = await POST(request("POST", {
      sellerOrderId: "seller-order-1",
      type: "other",
      details: "Need help"
    }) as never);

    expect(response.status).toBe(403);
    expect(setOrderCase).not.toHaveBeenCalled();
  });

  it("allows only the owning seller to resolve an open case", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    getOrderCase.mockResolvedValueOnce({
      exists: true,
      data: () => ({ sellerId: "seller-1", sellerOrderId: "seller-order-1", status: "open" })
    });
    const { PATCH } = await import("./route");
    const response = await PATCH(request("PATCH", {
      caseId: "seller-order-1_buyer-1",
      action: "resolve",
      response: "A refund has been issued."
    }) as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "resolved", sellerResponse: "A refund has been issued." });
    expect(updateOrderCase).toHaveBeenCalledWith(expect.objectContaining({ status: "resolved", sellerResponse: "A refund has been issued." }));
    expect(updateSellerOrder).toHaveBeenCalledWith(expect.objectContaining({
      caseStatus: "resolved",
      caseSellerResponse: "A refund has been issued."
    }));
  });
});
