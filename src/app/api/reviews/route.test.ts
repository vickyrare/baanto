import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getSellerOrder = vi.fn();
const getReview = vi.fn();
const setReview = vi.fn();
const getProfile = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "sellerOrders") {
        return {
          doc: () => ({
            get: getSellerOrder
          })
        };
      }

      if (name === "orderReviews") {
        return {
          doc: () => ({
            get: getReview,
            set: setReview
          })
        };
      }

      if (name === "users") {
        return {
          doc: () => ({
            get: getProfile
          })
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

function reviewRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/reviews", {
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

function baseBody(overrides: Record<string, unknown> = {}) {
  return {
    sellerOrderId: "seller-order-1",
    orderId: "order-1",
    reviewerRole: "buyer",
    targetId: "seller-1",
    targetLabel: "Club Retro Gamer",
    contextLabel: "Gran Turismo 7",
    rating: 5,
    comment: "Great seller.",
    ...overrides
  };
}

describe("/api/reviews", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getSellerOrder.mockReset();
    getReview.mockReset();
    setReview.mockReset();
    getProfile.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com" });
    getSellerOrder.mockResolvedValue({
      exists: true,
      data: () => ({
        orderId: "order-1",
        status: "completed",
        buyerId: "buyer-1",
        sellerId: "seller-1"
      })
    });
    getReview.mockResolvedValue({ exists: false });
    getProfile.mockResolvedValue({
      data: () => ({
        displayName: "Buyer One",
        email: "buyer@example.com"
      })
    });
    setReview.mockResolvedValue(undefined);
  });

  it("allows buyers to review sellers after completion", async () => {
    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody()) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, reviewerLabel: "Buyer One" });
    expect(setReview).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewerId: "buyer-1",
        reviewerRole: "buyer",
        targetId: "seller-1",
        rating: 5,
        comment: "Great seller.",
        moderationState: "visible"
      })
    );
  });

  it("allows sellers to review buyers after completion", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1", email: "seller@example.com" });
    getProfile.mockResolvedValueOnce({
      data: () => ({
        displayName: "Club Retro Gamer",
        email: "seller@example.com"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      reviewRequest(
        baseBody({
          reviewerRole: "seller",
          targetId: "buyer-1",
          targetLabel: "Buyer One",
          rating: 4,
          comment: "Fast payment."
        })
      ) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, reviewerLabel: "Club Retro Gamer" });
    expect(setReview).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewerId: "seller-1",
        reviewerRole: "seller",
        reviewerLabel: "Club Retro Gamer",
        targetId: "buyer-1",
        rating: 4,
        comment: "Fast payment."
      })
    );
  });

  it("clamps ratings and trims long comments before saving", async () => {
    const longComment = "A".repeat(1200);

    const { POST } = await import("./route");
    const response = await POST(
      reviewRequest(
        baseBody({
          rating: 9,
          comment: longComment
        })
      ) as never
    );

    expect(response.status).toBe(200);
    expect(setReview).toHaveBeenCalledWith(
      expect.objectContaining({
        rating: 5,
        comment: "A".repeat(1000)
      })
    );
  });

  it("falls back to the auth email when the reviewer profile has no display label", async () => {
    getProfile.mockResolvedValueOnce({
      data: () => ({})
    });

    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody()) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, reviewerLabel: "buyer@example.com" });
    expect(setReview).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewerLabel: "buyer@example.com"
      })
    );
  });

  it("rejects review requests missing required context", async () => {
    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody({ contextLabel: "" })) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Review request is missing required details.");
    expect(setReview).not.toHaveBeenCalled();
  });

  it("blocks reviews before the order is completed", async () => {
    getSellerOrder.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        orderId: "order-1",
        status: "shipped",
        buyerId: "buyer-1",
        sellerId: "seller-1"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody()) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Reviews unlock once this sale is completed.");
    expect(setReview).not.toHaveBeenCalled();
  });

  it("blocks reviews when the submitted order id does not match the seller order", async () => {
    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody({ orderId: "different-order" })) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Review order details do not match this sale.");
    expect(setReview).not.toHaveBeenCalled();
  });

  it("blocks duplicate reviews", async () => {
    getReview.mockResolvedValueOnce({ exists: true });

    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody()) as never);
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toBe("Review has already been submitted.");
    expect(setReview).not.toHaveBeenCalled();
  });

  it("blocks users who are not the buyer or seller", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "someone-else" });

    const { POST } = await import("./route");
    const response = await POST(reviewRequest(baseBody()) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("You cannot review this order.");
    expect(setReview).not.toHaveBeenCalled();
  });
});
