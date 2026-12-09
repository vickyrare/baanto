import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const addSavedItem = vi.fn();
const getListing = vi.fn();
const updateListing = vi.fn();
const getSavedItem = vi.fn();
const deleteSavedItem = vi.fn();
const getSavedQuery = vi.fn();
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

      if (name === "savedListings") {
        const queryBuilder = {
          where: () => queryBuilder,
          limit: () => queryBuilder,
          get: getSavedQuery
        };

        return {
          add: addSavedItem,
          doc: () => ({
            get: getSavedItem,
            delete: deleteSavedItem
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

function savedRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/saved", {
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

describe("/api/saved", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    addSavedItem.mockReset();
    getListing.mockReset();
    updateListing.mockReset();
    getSavedItem.mockReset();
    deleteSavedItem.mockReset();
    getSavedQuery.mockReset();
    batchDelete.mockReset();
    batchCommit.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1" });
    getListing.mockResolvedValue({
      exists: true,
      ref: {
        update: updateListing
      },
      data: () => ({
        status: "active"
      })
    });
    getSavedItem.mockResolvedValue({
      exists: true,
      data: () => ({
        userId: "buyer-1"
      })
    });
    getSavedQuery.mockResolvedValue({
      empty: true,
      docs: []
    });
    addSavedItem.mockResolvedValue({ id: "saved-1" });
    deleteSavedItem.mockResolvedValue(undefined);
    batchCommit.mockResolvedValue(undefined);
  });

  it("saves an active listing for the current user", async () => {
    const { POST } = await import("./route");
    const response = await POST(savedRequest({ action: "save", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, savedDocId: "saved-1" });
    expect(addSavedItem).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "buyer-1",
        listingId: "listing-1"
      })
    );
    expect(updateListing).toHaveBeenCalledWith(
      expect.objectContaining({
        savedCount: { __increment: 1 },
        popularScore: { __increment: 2 }
      })
    );
  });

  it("does not create a duplicate saved item", async () => {
    getSavedQuery.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: "existing-saved-1" }]
    });

    const { POST } = await import("./route");
    const response = await POST(savedRequest({ action: "save", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, savedDocId: "existing-saved-1" });
    expect(addSavedItem).not.toHaveBeenCalled();
  });

  it("rejects unavailable listings", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "sold"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(savedRequest({ action: "save", listingId: "listing-1" }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe("This item is not available to save.");
    expect(addSavedItem).not.toHaveBeenCalled();
  });

  it("deletes the current user's saved document when unsaving by id", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      savedRequest({ action: "unsave", listingId: "listing-1", savedDocId: "saved-1" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(deleteSavedItem).toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it("falls back to deleting matching saved records owned by the current user", async () => {
    getSavedItem.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        userId: "another-user"
      })
    });
    const savedRef = { id: "saved-ref-1" };
    getSavedQuery.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: "saved-1", ref: savedRef }]
    });

    const { POST } = await import("./route");
    const response = await POST(
      savedRequest({ action: "unsave", listingId: "listing-1", savedDocId: "saved-1" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(deleteSavedItem).not.toHaveBeenCalled();
    expect(batchDelete).toHaveBeenCalledWith(savedRef);
    expect(batchCommit).toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(savedRequest({ action: "save", listingId: "listing-1" }, "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
