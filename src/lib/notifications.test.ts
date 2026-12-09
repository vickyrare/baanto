import { beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@/lib/app-config";

const sendEmail = vi.fn();
const getNotificationTokens = vi.fn();

vi.mock("@/lib/email/resend", () => ({
  isValidEmail: (value: unknown) =>
    typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()),
  sendEmail
}));

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({
    collection: (name: string) => {
      if (name !== "notificationTokens") {
        throw new Error(`Unexpected collection ${name}`);
      }

      return {
        where: () => ({ get: getNotificationTokens }),
        doc: () => ({ delete: vi.fn() })
      };
    }
  }),
  adminMessaging: () => ({ send: vi.fn() })
}));

describe("notification hooks", () => {
  beforeEach(() => {
    vi.resetModules();
    sendEmail.mockReset();
    getNotificationTokens.mockReset();
    sendEmail.mockResolvedValue({ sent: true, id: "email-1" });
    getNotificationTokens.mockResolvedValue({ docs: [] });
    process.env.NEXT_PUBLIC_APP_URL = "https://ecommerce.example";
  });

  it("sends a trusted message notification with a conversation link", async () => {
    const { notifyMessageReceived } = await import("./notifications");
    const result = await notifyMessageReceived({
      recipientId: "seller-1",
      recipientEmail: "seller@example.com",
      recipientName: "Trusted Seller",
      senderName: "Trusted Buyer",
      listingTitle: "Trusted listing title",
      messagePreview: "Is this still available?",
      conversationId: "listing-1__buyer-1"
    });

    expect(result).toEqual({
      event: "message_received",
      results: [
        { channel: "email", recipient: "seller-1", sent: true },
        {
          channel: "push",
          recipient: "seller-1",
          sent: false,
          skippedReason: "No push token registered."
        }
      ]
    });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "seller@example.com",
        subject: `New ${appConfig.name} message about Trusted listing title`,
        text: expect.stringContaining("Is this still available?"),
        html: expect.stringContaining(
          "https://ecommerce.example/account/messages?conversation=listing-1__buyer-1"
        )
      })
    );
  });

  it("uses an attachment preview and skips an invalid recipient email", async () => {
    const { notifyMessageReceived } = await import("./notifications");
    const result = await notifyMessageReceived({
      recipientId: "seller-1",
      recipientEmail: "not-an-email",
      recipientName: "Trusted Seller",
      senderName: "Trusted Buyer",
      listingTitle: "Trusted listing title",
      messagePreview: "   ",
      conversationId: "listing-1__buyer-1"
    });

    expect(result.results[0]).toEqual({
      channel: "email",
      recipient: "seller-1",
      sent: false,
      skippedReason: "Email is missing or invalid."
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
