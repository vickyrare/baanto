import { beforeEach, describe, expect, it, vi } from "vitest";

const retrieveStripeCheckoutSession = vi.fn();

vi.mock("@/lib/stripe/checkout", () => ({
  retrieveStripeCheckoutSession
}));

describe("/api/stripe/checkout/session", () => {
  beforeEach(() => {
    vi.resetModules();
    retrieveStripeCheckoutSession.mockReset();
    retrieveStripeCheckoutSession.mockResolvedValue({
      id: "cs_test_123",
      amount_total: 3208,
      payment_status: "paid",
      status: "complete"
    });
  });

  it("returns normalized Stripe checkout session details", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/stripe/checkout/session?session_id=cs_test_123"));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      id: "cs_test_123",
      amountTotal: 3208,
      paymentStatus: "paid",
      status: "complete"
    });
    expect(retrieveStripeCheckoutSession).toHaveBeenCalledWith("cs_test_123");
  });

  it("rejects requests without a session id", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/stripe/checkout/session"));
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Checkout session is missing.");
    expect(retrieveStripeCheckoutSession).not.toHaveBeenCalled();
  });

  it("surfaces Stripe lookup errors", async () => {
    retrieveStripeCheckoutSession.mockRejectedValueOnce(new Error("Stripe checkout session could not be loaded."));

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/stripe/checkout/session?session_id=cs_missing"));
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Stripe checkout session could not be loaded.");
  });
});
