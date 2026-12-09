import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getPendingCheckoutQuery = vi.fn();
const getOrder = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken,
    getUser: vi.fn().mockResolvedValue({ disabled: false })
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "pendingCheckouts") {
        const query = { where: () => query, limit: () => query, get: getPendingCheckoutQuery };
        return query;
      }
      if (name === "orders") {
        return { doc: () => ({ get: getOrder }) };
      }
      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

function statusRequest(sessionId = "cs_test_123", token = "token") {
  const url = `http://localhost/api/mobile/checkout-status?session_id=${sessionId}`;
  const request = new Request(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return Object.assign(request, { nextUrl: new URL(url) });
}

describe("/api/mobile/checkout-status", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getPendingCheckoutQuery.mockReset();
    getOrder.mockReset();
    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com" });
    getPendingCheckoutQuery.mockResolvedValue({ docs: [] });
    getOrder.mockResolvedValue({
      data: () => ({
        paymentStatus: "paid",
        total: 42,
        items: [{ quantity: 2 }]
      })
    });
  });

  it("returns finalized checkout details for the session owner", async () => {
    getPendingCheckoutQuery.mockResolvedValueOnce({
      docs: [{ data: () => ({ userId: "buyer-1", status: "finalized", orderId: "order-1" }) }]
    });

    const { GET } = await import("./route");
    const response = await GET(statusRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "finalized", orderId: "order-1", paymentStatus: "paid", total: 42, itemCount: 2 });
  });

  it("returns pending while the webhook has not finalized the checkout", async () => {
    getPendingCheckoutQuery.mockResolvedValueOnce({
      docs: [{ data: () => ({ userId: "buyer-1", status: "pending" }) }]
    });

    const { GET } = await import("./route");
    const response = await GET(statusRequest() as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, status: "pending", orderId: "" });
  });

  it("does not expose another buyer's session", async () => {
    getPendingCheckoutQuery.mockResolvedValueOnce({
      docs: [{ data: () => ({ userId: "other-buyer", status: "finalized", orderId: "order-1" }) }]
    });

    const { GET } = await import("./route");
    const response = await GET(statusRequest() as never);

    expect(response.status).toBe(404);
  });
});
