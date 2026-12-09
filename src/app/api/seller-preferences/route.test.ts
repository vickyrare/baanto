import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getProfile = vi.fn();
const getPreferences = vi.fn();
const setPreferences = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({ verifyIdToken }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "users") {
        return { doc: () => ({ get: getProfile }) };
      }
      if (name === "sellerPreferences") {
        return { doc: () => ({ get: getPreferences, set: setPreferences }) };
      }
      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) }
}));

function request(method: "GET" | "PATCH", key?: string, body?: Record<string, unknown>, token = "seller-token") {
  const url = `http://localhost/api/seller-preferences${key ? `?key=${encodeURIComponent(key)}` : ""}`;
  return new Request(url, {
    method,
    headers: token ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

describe("/api/seller-preferences", () => {
  const originalSellerGate = process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE;

  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getProfile.mockReset();
    getPreferences.mockReset();
    setPreferences.mockReset();
    process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE = "true";
    verifyIdToken.mockResolvedValue({ uid: "seller-1", email: "seller@example.com" });
    getProfile.mockResolvedValue({ exists: true, data: () => ({ isSeller: true }) });
    getPreferences.mockResolvedValue({ exists: false, data: () => ({}) });
    setPreferences.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalSellerGate === undefined) delete process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE;
    else process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE = originalSellerGate;
  });

  it("requires an authenticated seller to read preferences", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("GET", "postage-preferences", undefined, "") as never);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "Please sign in to continue." });
    expect(getPreferences).not.toHaveBeenCalled();
  });

  it("returns schema defaults for a signed-in seller without saved preferences", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("GET", "postage-preferences") as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      values: {
        defaultDispatchTime: "Dispatches within 2 business days",
        defaultPostageType: "Seller-specified postage",
        offerLocalPickup: false
      }
    });
    expect(getProfile).toHaveBeenCalledTimes(1);
    expect(getPreferences).toHaveBeenCalledTimes(1);
  });

  it("denies preference access when seller role gating is enabled", async () => {
    getProfile.mockResolvedValueOnce({ exists: true, data: () => ({ isSeller: false }) });
    const { GET } = await import("./route");
    const response = await GET(request("GET", "feedback-automation") as never);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, error: "Seller access is required." });
    expect(getPreferences).not.toHaveBeenCalled();
  });

  it("reads only recognized saved values and falls back for invalid stored values", async () => {
    getPreferences.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        preferences: {
          "feedback-automation": {
            promptBuyersAfterCompletion: false,
            remindSellerFeedback: "yes",
            buyerFeedbackMessage: "  Thanks for your purchase.  "
          }
        }
      })
    });
    const { GET } = await import("./route");
    const response = await GET(request("GET", "feedback-automation") as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      values: {
        promptBuyersAfterCompletion: false,
        remindSellerFeedback: true,
        buyerFeedbackMessage: "Thanks for your purchase."
      }
    });
  });

  it("persists validated preferences only for the authenticated seller", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(request("PATCH", undefined, {
      key: "return-preferences",
      values: {
        returnPostageResponsibility: "Seller pays return postage",
        requireReturnTracking: false,
        defaultReturnPolicyNote: "  Return in original condition.  "
      }
    }) as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      values: {
        returnPostageResponsibility: "Seller pays return postage",
        requireReturnTracking: false,
        defaultReturnPolicyNote: "Return in original condition."
      }
    });
    expect(setPreferences).toHaveBeenCalledWith(
      expect.objectContaining({
        sellerId: "seller-1",
        "preferences.return-preferences": {
          returnPostageResponsibility: "Seller pays return postage",
          requireReturnTracking: false,
          defaultReturnPolicyNote: "Return in original condition."
        }
      }),
      { merge: true }
    );
  });

  it("rejects unsupported preference fields without writing", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(request("PATCH", undefined, {
      key: "postage-preferences",
      values: {
        defaultDispatchTime: "Dispatches within 2 business days",
        defaultPostageType: "Local pickup",
        offerLocalPickup: true,
        isAdmin: true
      }
    }) as never);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "Preference data contains an unsupported field." });
    expect(setPreferences).not.toHaveBeenCalled();
  });
});
