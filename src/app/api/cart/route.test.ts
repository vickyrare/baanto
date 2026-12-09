import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const addCartItem = vi.fn();
const updateCartItem = vi.fn();
const deleteCartItem = vi.fn();
const getListing = vi.fn();
const updateListing = vi.fn();
const getCartItem = vi.fn();
const getCartQuery = vi.fn();
const batchDelete = vi.fn();
const batchCommit = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    batch: () => ({
      delete: batchDelete,
      commit: batchCommit
    }),
    collection: (name: string) => {
      if (name === "listings") {
        return {
          doc: () => ({
            get: getListing,
            update: updateListing
          })
        };
      }

      if (name === "cartItems") {
        const queryBuilder = {
          where: () => queryBuilder,
          limit: () => queryBuilder,
          get: getCartQuery
        };

        return {
          add: addCartItem,
          doc: () => ({
            get: getCartItem,
            update: updateCartItem,
            delete: deleteCartItem
          }),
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

function cartRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/cart", {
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

describe("/api/cart", () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env.NEXT_PUBLIC_FEATURED_PRODUCTS_ENABLED;
    verifyIdToken.mockReset();
    addCartItem.mockReset();
    updateCartItem.mockReset();
    deleteCartItem.mockReset();
    getListing.mockReset();
    updateListing.mockReset();
    getCartItem.mockReset();
    getCartQuery.mockReset();
    batchDelete.mockReset();
    batchCommit.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1" });
    getListing.mockResolvedValue({
      exists: true,
      ref: {
        update: updateListing
      },
      data: () => ({
        status: "active",
        quantity: 3,
        sellerId: "seller-1"
      })
    });
    getCartItem.mockResolvedValue({
      exists: true,
      data: () => ({
        userId: "buyer-1"
      })
    });
    getCartQuery.mockResolvedValue({
      empty: true,
      docs: []
    });
    addCartItem.mockResolvedValue({ id: "cart-1" });
    updateCartItem.mockResolvedValue(undefined);
    deleteCartItem.mockResolvedValue(undefined);
    batchCommit.mockResolvedValue(undefined);
  });

  it("adds an active in-stock listing to the current user's cart", async () => {
    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, cartDocId: "cart-1" });
    expect(addCartItem).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "buyer-1",
        listingId: "listing-1",
        quantity: 1
      })
    );
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        cartAddCount: { __increment: 1 },
        popularScore: { __increment: 3 }
      })
    );
  });

  it("does not update popularity metrics when featured products are disabled", async () => {
    process.env.NEXT_PUBLIC_FEATURED_PRODUCTS_ENABLED = "false";
    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, cartDocId: "cart-1" });
    expect(addCartItem).toHaveBeenCalled();
    expect(updateListing).not.toHaveBeenCalled();
  });

  it("adds a selected variant to the current user's cart", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      ref: {
        update: updateListing
      },
      data: () => ({
        status: "active",
        quantity: 3,
        variants: [
          {
            id: "color-black",
            optionValues: { Color: "Black" },
            quantity: 2,
            status: "active"
          }
        ]
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "add", listingId: "listing-1", variantId: "color-black" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, cartDocId: "cart-1" });
    expect(addCartItem).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "buyer-1",
        listingId: "listing-1",
        variantId: "color-black",
        variantLabel: "Color: Black",
        quantity: 1
      })
    );
  });

  it("does not create a duplicate cart item", async () => {
    getCartQuery.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: "existing-cart-1" }]
    });

    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, cartDocId: "existing-cart-1" });
    expect(addCartItem).not.toHaveBeenCalled();
  });

  it("rejects out-of-stock listings", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "active",
        quantity: 0
      })
    });

    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("This item is currently out of stock.");
    expect(addCartItem).not.toHaveBeenCalled();
  });

  it("rejects adding the current user's own listing to the cart", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });

    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("You cannot add your own listing to the cart.");
    expect(addCartItem).not.toHaveBeenCalled();
  });

  it("caps cart quantity at available inventory", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "update", listingId: "listing-1", cartItemId: "cart-1", quantity: 99 }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, quantity: 3 });
    expect(updateCartItem).toHaveBeenCalledWith(
      expect.objectContaining({
        quantity: 3
      })
    );
  });

  it("rejects cart quantity updates when the listing is no longer available", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "sold",
        quantity: 3
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "update", listingId: "listing-1", cartItemId: "cart-1", quantity: 2 }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("This item is currently out of stock.");
    expect(updateCartItem).not.toHaveBeenCalled();
  });

  it("normalizes updated cart quantities to at least one", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "update", listingId: "listing-1", cartItemId: "cart-1", quantity: 0 }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, quantity: 1 });
    expect(updateCartItem).toHaveBeenCalledWith(
      expect.objectContaining({
        quantity: 1
      })
    );
  });

  it("blocks updates to cart documents owned by another user", async () => {
    getCartItem.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        userId: "another-user"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "update", listingId: "listing-1", cartItemId: "cart-1", quantity: 2 }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Cart item could not be found.");
    expect(updateCartItem).not.toHaveBeenCalled();
  });

  it("deletes the current user's cart document when removing by id", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "remove", listingId: "listing-1", cartItemId: "cart-1" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(deleteCartItem).toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("falls back to deleting matching cart records owned by the current user", async () => {
    getCartItem.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        userId: "another-user"
      })
    });
    const cartRef = { id: "cart-ref-1" };
    getCartQuery.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: "cart-1", ref: cartRef }]
    });

    const { POST } = await import("./route");
    const response = await POST(
      cartRequest({ action: "remove", listingId: "listing-1", cartItemId: "cart-1" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(deleteCartItem).not.toHaveBeenCalled();
    expect(batchDelete).toHaveBeenCalledWith(cartRef);
    expect(batchCommit).toHaveBeenCalled();
  });

  it("rejects malformed cart requests", async () => {
    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "   " }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("Invalid cart request.");
    expect(addCartItem).not.toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(cartRequest({ action: "add", listingId: "listing-1" }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
