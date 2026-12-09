import { beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@/lib/app-config";

const verifyIdToken = vi.fn();
const addModerationEvent = vi.fn();
const setConversation = vi.fn();
const getConversation = vi.fn();
const updateConversation = vi.fn();
const addMessage = vi.fn();
const getListing = vi.fn();
const getUser = vi.fn();
const getSellerOrder = vi.fn();
const notifyMessageReceived = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name === "messageModerationEvents") {
        return {
          add: addModerationEvent
        };
      }

      if (name === "conversations") {
        return {
          doc: () => ({
            get: getConversation,
            set: setConversation,
            update: updateConversation,
            collection: () => ({
              add: addMessage
            })
          })
        };
      }

      if (name === "listings") {
        return {
          doc: (id: string) => ({
            get: () => getListing(id)
          })
        };
      }

      if (name === "users") {
        return {
          doc: (id: string) => ({
            get: () => getUser(id)
          })
        };
      }

      if (name === "sellerOrders") {
        return {
          doc: (id: string) => ({
            get: () => getSellerOrder(id)
          })
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    }
  })
}));

vi.mock("@/lib/notifications", () => ({
  notifyMessageReceived
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    increment: (value: number) => ({ __increment: value }),
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function messageRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/messages", {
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

function baseBody(body: string) {
  return {
    conversation: {
      id: "listing-1__buyer-1",
      listingId: "listing-1",
      listingSlug: "gran-turismo-7",
      listingTitle: "Gran Turismo 7",
      listingImageUrl: "",
      buyerId: "buyer-1",
      buyerEmail: "buyer@example.com",
      buyerName: "Buyer",
      buyerPhotoURL: "",
      sellerId: "seller-1",
      sellerEmail: "seller@example.com",
      sellerName: "Seller",
      sellerPhotoURL: ""
    },
    sender: {
      id: "buyer-1",
      name: "Buyer",
      photoURL: ""
    },
    body,
    attachmentUrls: []
  };
}

describe("/api/messages", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    addModerationEvent.mockReset();
    setConversation.mockReset();
    getConversation.mockReset();
    updateConversation.mockReset();
    addMessage.mockReset();
    getListing.mockReset();
    getUser.mockReset();
    getSellerOrder.mockReset();
    notifyMessageReceived.mockReset();

    verifyIdToken.mockResolvedValue({ uid: "buyer-1" });
    getConversation.mockResolvedValue({
      exists: false,
      data: () => undefined
    });
    setConversation.mockResolvedValue(undefined);
    updateConversation.mockResolvedValue(undefined);
    addModerationEvent.mockResolvedValue({ id: "event-1" });
    addMessage.mockResolvedValue({ id: "message-1" });
    getListing.mockResolvedValue({
      exists: true,
      data: () => ({
        sellerId: "seller-1",
        title: "Trusted listing title",
        slug: "trusted-listing",
        primaryImageUrl: "https://example.com/trusted.jpg"
      })
    });
    getUser.mockImplementation((id: string) => Promise.resolve({
      exists: true,
      data: () => id === "buyer-1"
        ? { email: "buyer@example.com", displayName: "Trusted Buyer", photoURL: "/buyer.jpg" }
        : { email: "seller@example.com", displayName: "Trusted Seller", photoURL: "/seller.jpg" }
    }));
    getSellerOrder.mockResolvedValue({ exists: false, data: () => undefined });
    notifyMessageReceived.mockResolvedValue({ event: "message_received", results: [] });
  });

  it("returns a clear rejection and does not save risky off-platform messages", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      messageRequest(baseBody("Text me on 0433 961 794 and pay cash instead.")) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(422);
    expect(payload.error).toContain(`keep payment and contact on ${appConfig.name}`);
    expect(payload.safetySignals).toEqual(expect.arrayContaining(["Phone number", "Off-platform payment"]));
    expect(addModerationEvent).toHaveBeenCalledOnce();
    expect(setConversation).toHaveBeenCalledOnce();
    expect(addMessage).not.toHaveBeenCalled();
  });

  it("saves normal marketplace messages", async () => {
    const { POST } = await import("./route");
    const response = await POST(messageRequest(baseBody("Hi, is the manual included?")) as never);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      ok: true,
      conversationId: "listing-1__buyer-1",
      messageId: "message-1"
    });
    expect(addModerationEvent).not.toHaveBeenCalled();
    expect(setConversation).toHaveBeenCalledOnce();
    expect(addMessage).toHaveBeenCalledOnce();
    expect(setConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        listingTitle: "Trusted listing title",
        listingImageUrl: "https://example.com/trusted.jpg",
        buyerName: "Trusted Buyer",
        sellerName: "Trusted Seller"
      }),
      { merge: true }
    );
    expect(notifyMessageReceived).toHaveBeenCalledWith({
      recipientId: "seller-1",
      recipientEmail: "seller@example.com",
      recipientName: "Trusted Seller",
      senderName: "Trusted Buyer",
      listingTitle: "Trusted listing title",
      messagePreview: "Hi, is the manual included?",
      conversationId: "listing-1__buyer-1"
    });
  });

  it("saves image-only messages with a generated last message summary", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      messageRequest({
        ...baseBody(""),
        attachmentUrls: [
          "https://example.com/one.jpg",
          "https://example.com/two.jpg",
          "https://example.com/three.jpg",
          "https://example.com/four.jpg",
          "https://example.com/five.jpg"
        ]
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      ok: true,
      conversationId: "listing-1__buyer-1",
      messageId: "message-1"
    });
    expect(setConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        lastMessageText: "Trusted Buyer sent 4 images.",
        lastMessageHasImages: true,
        lastAttachmentPreviewUrls: [
          "https://example.com/one.jpg",
          "https://example.com/two.jpg",
          "https://example.com/three.jpg"
        ]
      }),
      { merge: true }
    );
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "",
        attachmentUrls: [
          "https://example.com/one.jpg",
          "https://example.com/two.jpg",
          "https://example.com/three.jpg",
          "https://example.com/four.jpg"
        ]
      })
    );
  });

  it("marks a conversation seen for participants", async () => {
    getConversation.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        participantIds: ["buyer-1", "seller-1"]
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      messageRequest({ action: "mark_seen", conversationId: "listing-1__buyer-1" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(updateConversation).toHaveBeenCalledWith({
      "readBy.buyer-1": { __serverTimestamp: true }
    });
  });

  it("blocks mark-seen requests for non-participants", async () => {
    getConversation.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        participantIds: ["seller-1"]
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      messageRequest({ action: "mark_seen", conversationId: "listing-1__buyer-1" }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("You are not part of this conversation.");
    expect(updateConversation).not.toHaveBeenCalled();
  });

  it("blocks sending into an existing conversation with mismatched participants", async () => {
    getConversation.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        buyerId: "buyer-1",
        sellerId: "different-seller"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(messageRequest(baseBody("Is this still available?")) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Conversation participants do not match.");
    expect(setConversation).not.toHaveBeenCalled();
    expect(addMessage).not.toHaveBeenCalled();
  });

  it("rejects a new buyer conversation when the listing belongs to another seller", async () => {
    getListing.mockResolvedValueOnce({
      exists: true,
      data: () => ({ sellerId: "different-seller" })
    });

    const { POST } = await import("./route");
    const response = await POST(messageRequest(baseBody("Is this still available?")) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("This conversation does not match the listing.");
    expect(setConversation).not.toHaveBeenCalled();
    expect(addMessage).not.toHaveBeenCalled();
    expect(notifyMessageReceived).not.toHaveBeenCalled();
  });

  it("requires a matching seller order before a seller starts a conversation", async () => {
    verifyIdToken.mockResolvedValueOnce({ uid: "seller-1" });
    const requestBody = baseBody("Your order is ready to ship.");
    requestBody.sender = { id: "seller-1", name: "Spoofed Seller", photoURL: "" };
    (requestBody.conversation as Record<string, unknown>).sellerOrderId = "seller-order-1";

    const { POST } = await import("./route");
    const response = await POST(messageRequest(requestBody) as never);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("This conversation does not match the seller order.");
    expect(setConversation).not.toHaveBeenCalled();
    expect(notifyMessageReceived).not.toHaveBeenCalled();
  });

  it("rejects mismatched existing conversations before writing safety moderation state", async () => {
    getConversation.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        buyerId: "buyer-1",
        sellerId: "different-seller"
      })
    });

    const { POST } = await import("./route");
    const response = await POST(
      messageRequest(baseBody("Text me on 0433 961 794 and pay cash instead.")) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("Conversation participants do not match.");
    expect(addModerationEvent).not.toHaveBeenCalled();
    expect(setConversation).not.toHaveBeenCalled();
    expect(addMessage).not.toHaveBeenCalled();
  });

  it("rejects requests without an auth token", async () => {
    const { POST } = await import("./route");
    const response = await POST(messageRequest(baseBody("Hello"), "") as never);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Please sign in to continue.");
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
