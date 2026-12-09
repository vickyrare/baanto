import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getListing = vi.fn();
const updateListing = vi.fn();
const deleteListing = vi.fn();
const addListing = vi.fn();
const getProfile = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "listings") {
        return {
          add: addListing,
          doc: () => ({
            get: getListing,
            update: updateListing,
            delete: deleteListing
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

function listingRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/listings", {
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

describe("/api/listings", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getListing.mockReset();
    updateListing.mockReset();
    deleteListing.mockReset();
    addListing.mockReset();
    getProfile.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "seller-1" });
    getListing.mockResolvedValue({
      exists: true,
      data: () => ({
        sellerId: "seller-1",
        quantity: 3,
        status: "active"
      })
    });
    getProfile.mockResolvedValue({
      data: () => ({
        isAdmin: false
      })
    });
    updateListing.mockResolvedValue(undefined);
    deleteListing.mockResolvedValue(undefined);
    addListing.mockResolvedValue({ id: "new-listing-1" });
  });

  it("marks a listing sold by setting status sold and quantity zero", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "listing-1", status: "sold" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, quantity: 0 });
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "sold",
        quantity: 0
      })
    );
  });


  it("creates listings through the backend API", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({
        action: "create",
        listing: {
          title: "Prayer mat",
          slug: "prayer-mat-mobile",
          category: "Home & Lifestyle",
          condition: "New",
          price: 10,
          quantity: 2,
          sellerEmail: "seller@example.com",
          sellerName: "Seller",
          sellerHandle: "seller",
          location: "Karachi",
          description: "Soft prayer mat",
          shipping: "Dispatches within 2 business days",
          postageCost: 0,
          localPickup: true,
          pickupInstructions: "Collection is by appointment.",
          status: "active",
          coverStyle: "home-goods",
          imageUrls: ["https://example.com/mat.jpg"],
          imageRotations: [90],
          variantOptions: [],
          variants: []
        }
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, listingId: "new-listing-1" });
    expect(addListing).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Prayer mat",
        sellerId: "seller-1",
        quantity: 2,
        status: "active",
        primaryImageUrl: "https://example.com/mat.jpg",
        localPickup: true,
        pickupInstructions: "Collection is by appointment."
      })
    );
  });

  it("requires a seller role when seller gating is enabled", async () => {
    const originalValue = process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE;
    process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE = "true";

    try {
      const { POST } = await import("./route");
      const response = await POST(
        listingRequest({
          action: "create",
          listing: {
            title: "Prayer mat",
            slug: "prayer-mat-gated",
            category: "Home & Lifestyle",
            condition: "New",
            price: 10,
            quantity: 1,
            location: "Karachi",
            description: "Soft prayer mat",
            shipping: "Dispatches within 2 business days",
            postageCost: 0,
            status: "active",
            coverStyle: "home-goods",
            imageUrls: [],
            imageRotations: [],
            variantOptions: [],
            variants: []
          }
        }) as never
      );
      const payload = await response.json();

      expect(response.status).toBe(403);
      expect(payload.error).toBe("Seller access is required.");
      expect(addListing).not.toHaveBeenCalled();
    } finally {
      if (originalValue === undefined) {
        delete process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE;
      } else {
        process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE = originalValue;
      }
    }
  });

  it("updates owned listings through the backend API", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({
        action: "update",
        listingId: "listing-1",
        listing: {
          title: "Updated mat",
          slug: "updated-mat",
          category: "Home & Lifestyle",
          condition: "Like New",
          price: 12,
          quantity: 1,
          sellerEmail: "seller@example.com",
          sellerName: "Seller",
          sellerHandle: "seller",
          location: "Karachi",
          description: "Updated description",
          shipping: "Dispatches within 2 business days",
          postageCost: 5,
          status: "active",
          coverStyle: "home-goods",
          imageUrls: [],
          imageRotations: [],
          variantOptions: [],
          variants: []
        }
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, listingId: "listing-1" });
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Updated mat",
        price: 12,
        quantity: 1,
        postageCost: 5
      })
    );
  });

  it("updates listing inventory through the backend API", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({
        action: "update_inventory",
        listingId: "listing-1",
        price: 9,
        quantity: 4,
        variants: []
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, quantity: 4, status: "active" });
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        price: 9,
        quantity: 4,
        variants: []
      })
    );
  });

  it("blocks reactivating a listing with no inventory", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        sellerId: "seller-1",
        quantity: 0
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "listing-1", status: "active" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Increase quantity before reactivating this listing.");
    expect(updateListing).not.toHaveBeenCalled();
  });

  it("blocks non-owners who are not admins", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "not-the-seller" });

    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "listing-1", status: "draft" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("You cannot update this listing.");
    expect(updateListing).not.toHaveBeenCalled();
  });

  it("allows admins to update another seller's listing", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "admin-1" });
    getProfile.mockResolvedValueOnce({
      data: () => ({
        isAdmin: true
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "listing-1", status: "draft" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, quantity: 3 });
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "draft",
        quantity: 3
      })
    );
  });

  it("deletes listings owned by the current seller", async () => {
    const { POST } = await import("./route");
    const response = await POST(listingRequest({ action: "delete", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(deleteListing).toHaveBeenCalled();
    expect(updateListing).not.toHaveBeenCalled();
  });

  it("rejects invalid listing statuses", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "listing-1", status: "archived" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid listing status.");
    expect(updateListing).not.toHaveBeenCalled();
  });

  it("rejects malformed listing requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(listingRequest({ action: "delete", listingId: "   " }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid listing request.");
    expect(deleteListing).not.toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "listing-1", status: "draft" }, "") as never
    );
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });

  it("returns not found when the listing does not exist", async () => {
    getListing.mockResolvedValueOnce({
      exists: false,
      data: () => undefined
    });

    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "set_status", listingId: "missing-listing", status: "draft" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Listing could not be found.");
    expect(updateListing).not.toHaveBeenCalled();
  });

  it("submits moderation appeals with fallback text", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      listingRequest({ action: "appeal", listingId: "listing-1", moderationAppealNote: "" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        moderationState: "appealed",
        moderationAppealNote: "Seller requested another review."
      })
    );
  });
});
