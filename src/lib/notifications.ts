import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { emailShell } from "@/lib/email/templates";
import { isValidEmail, sendEmail, type EmailSendResult } from "@/lib/email/resend";
import { adminDb, adminMessaging } from "@/lib/firebase/admin";
import { money } from "@/lib/format";

type NotificationChannelResult = {
  channel: "email" | "push";
  recipient: string;
  sent: boolean;
  skippedReason?: string;
  error?: string;
};

export type NotificationHookResult = {
  event: string;
  results: NotificationChannelResult[];
};

type OrderNotificationItem = {
  title: string;
  quantity: number;
  price?: number;
};

type SellerOrderNotification = {
  sellerId: string;
  sellerEmail: string;
  sellerName: string;
  paymentStatus: "pending" | "paid" | string;
  total: number;
  items: OrderNotificationItem[];
};

type OrderPlacedNotificationInput = {
  orderId: string;
  buyerId: string;
  buyerEmail: string;
  buyerName: string;
  paymentStatus: "pending" | "paid" | string;
  total: number;
  sellerOrders: SellerOrderNotification[];
  appUrl?: string;
};

type OrderUpdatedNotificationInput = {
  buyerId: string;
  buyerEmail: string;
  buyerName: string;
  sellerId: string;
  sellerEmail?: string;
  sellerName: string;
  orderId: string;
  status: string;
  updateKind: "status" | "tracking" | "dispatch-note" | "payment" | "cancelled";
  trackingNumber?: string;
  dispatchNote?: string;
  items?: Array<{ title: string; quantity: number }>;
  appUrl?: string;
  notifySeller?: boolean;
  feedbackPrompt?: string;
  remindSellerFeedback?: boolean;
};

type MessageReceivedNotificationInput = {
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  senderName: string;
  listingTitle: string;
  messagePreview: string;
  conversationId: string;
};

function appUrl(fallback = "") {
  return process.env.NEXT_PUBLIC_APP_URL || fallback;
}

function itemLines(items: OrderNotificationItem[]) {
  return items.map((item) => `${item.quantity} x ${item.title}${typeof item.price === "number" ? ` (${money(item.price)} each)` : ""}`).join("\n");
}

function orderUpdateHeadline(input: OrderUpdatedNotificationInput) {
  if (input.updateKind === "tracking") return "Tracking was added to your order.";
  if (input.updateKind === "dispatch-note") return "The seller added a dispatch note to your order.";
  if (input.updateKind === "payment") return "Payment was recorded for your order.";
  if (input.status === "cancelled" || input.updateKind === "cancelled") return "Your order was cancelled.";
  return `Your order status is now ${input.status}.`;
}

async function safeEmail(params: Parameters<typeof sendEmail>[0] & { recipient: string }): Promise<NotificationChannelResult> {
  if (!isValidEmail(params.to)) {
    return { channel: "email", recipient: params.recipient, sent: false, skippedReason: "Email is missing or invalid." };
  }

  try {
    const result: EmailSendResult = await sendEmail(params);
    return {
      channel: "email",
      recipient: params.recipient,
      sent: result.sent,
      skippedReason: result.skippedReason
    };
  } catch (error) {
    return {
      channel: "email",
      recipient: params.recipient,
      sent: false,
      error: error instanceof Error ? error.message : "Email could not be sent."
    };
  }
}

async function notificationTokensForUser(userId: string) {
  if (!userId) return [];
  const snapshot = await adminDb().collection("notificationTokens").where("userId", "==", userId).get();
  return snapshot.docs.map((doc) => ({ id: doc.id, token: String(doc.data().token || "") })).filter((item) => item.token);
}

async function safePush({ userId, title, body, data = {} }: { userId: string; title: string; body: string; data?: Record<string, string> }): Promise<NotificationChannelResult[]> {
  let tokens: Array<{ id: string; token: string }> = [];
  try {
    tokens = await notificationTokensForUser(userId);
  } catch (error) {
    return [{
      channel: "push",
      recipient: userId,
      sent: false,
      error: error instanceof Error ? error.message : "Push tokens could not be loaded."
    }];
  }

  if (!tokens.length) {
    return [{ channel: "push", recipient: userId, sent: false, skippedReason: "No push token registered." }];
  }

  const responses = await Promise.all(
    tokens.map(async ({ id, token }) => {
      try {
        await adminMessaging().send({
          token,
          notification: { title, body },
          data: {
            app: appConfig.name,
            ...data
          }
        });
        return { channel: "push" as const, recipient: userId, sent: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Push notification could not be sent.";
        if (message.includes("registration-token-not-registered") || message.includes("invalid-registration-token")) {
          await adminDb().collection("notificationTokens").doc(id).delete().catch(() => undefined);
        }
        return { channel: "push" as const, recipient: userId, sent: false, error: message };
      }
    })
  );
  return responses;
}

export async function notifyMessageReceived(
  input: MessageReceivedNotificationInput,
): Promise<NotificationHookResult> {
  const url = appUrl();
  const messagesUrl = url
    ? `${url}/account/messages?conversation=${encodeURIComponent(input.conversationId)}`
    : "";
  const preview = input.messagePreview.trim().slice(0, 220) || "They sent an image attachment.";
  const results: NotificationChannelResult[] = [];

  results.push(await safeEmail({
    recipient: input.recipientId,
    to: input.recipientEmail,
    subject: `New ${appConfig.name} message about ${input.listingTitle}`,
    text: [
      `Hi ${input.recipientName || "there"},`,
      "",
      `${input.senderName} sent you a message about ${input.listingTitle}:`,
      "",
      preview,
      "",
      messagesUrl ? `Reply in ${appConfig.name} Messages: ${messagesUrl}` : "",
      "",
      appConfig.name,
    ].filter(Boolean).join("\n"),
    html: emailShell({
      preheader: `${input.senderName} sent you a message about ${input.listingTitle}.`,
      eyebrow: "New message",
      title: `You have a new ${appConfig.name} message`,
      intro: `${input.senderName} sent you a message about ${input.listingTitle}.`,
      sections: [{ title: "Message preview", body: preview }],
      details: [
        { label: "Listing", value: input.listingTitle },
        { label: "From", value: input.senderName },
      ],
      action: messagesUrl ? { label: "Reply in Messages", href: messagesUrl } : undefined,
    }),
  }));
  results.push(...await safePush({
    userId: input.recipientId,
    title: "New message",
    body: `${input.senderName}: ${preview}`,
    data: { type: "message", conversationId: input.conversationId },
  }));

  return { event: "message_received", results };
}

export async function notifyOrderPlaced(input: OrderPlacedNotificationInput): Promise<NotificationHookResult> {
  const url = appUrl(input.appUrl);
  const paymentStatus = input.paymentStatus === "pending" ? "pending" : "paid";
  const paymentLabel = paymentStatus === "pending" ? "Payment pending" : "Payment received";
  const results: NotificationChannelResult[] = [];

  results.push(await safeEmail({
    recipient: input.buyerId,
    to: input.buyerEmail,
    subject: `${appConfig.name} order received: ${input.orderId}`,
    text: [
      `Hi ${input.buyerName},`,
      "",
      paymentStatus === "pending"
        ? `Thanks for your ${appConfig.name} order. Payment is pending for ${money(input.total)}.`
        : `Thanks for your ${appConfig.name} order. Your payment was received for ${money(input.total)}.`,
      `Order: ${input.orderId}`,
      url ? `View your orders: ${url}/account/orders` : "",
      "",
      appConfig.name
    ].filter(Boolean).join("\n"),
    html: emailShell({
      preheader: paymentStatus === "pending"
        ? `Your ${appConfig.name} order was placed with payment pending for ${money(input.total)}.`
        : `Your ${appConfig.name} payment was received for ${money(input.total)}.`,
      eyebrow: "Order received",
      title: `Thanks for your ${appConfig.name} order`,
      intro: paymentStatus === "pending"
        ? `Hi ${input.buyerName}, your order is now in your ${appConfig.name} account with payment pending.`
        : `Hi ${input.buyerName}, your payment was received and your order is now in your ${appConfig.name} account.`,
      details: [
        { label: "Order", value: input.orderId },
        { label: "Payment", value: paymentLabel },
        { label: "Total", value: money(input.total) }
      ],
      action: url ? { label: "View your orders", href: `${url}/account/orders` } : undefined
    })
  }));
  results.push(...await safePush({
    userId: input.buyerId,
    title: "Order received",
    body: paymentStatus === "pending" ? `Payment pending for ${money(input.total)}.` : `Payment received for ${money(input.total)}.`,
    data: { type: "order_placed", orderId: input.orderId }
  }));

  for (const sellerOrder of input.sellerOrders) {
    const sellerPaymentStatus = sellerOrder.paymentStatus === "pending" ? "pending" : "paid";
    const sellerPaymentLabel = sellerPaymentStatus === "pending" ? "Payment pending" : "Payment received";
    const items = itemLines(sellerOrder.items);
    results.push(await safeEmail({
      recipient: sellerOrder.sellerId,
      to: sellerOrder.sellerEmail,
      subject: `New ${appConfig.name} sale: ${input.orderId}`,
      text: [
        `Hi ${sellerOrder.sellerName},`,
        "",
        sellerPaymentStatus === "pending"
          ? `You have a new ${appConfig.name} order for ${money(sellerOrder.total)} with payment pending.`
          : `You have a new paid ${appConfig.name} order for ${money(sellerOrder.total)}.`,
        "",
        items,
        "",
        url ? `Manage seller orders: ${url}/account/seller-orders` : "",
        "",
        appConfig.name
      ].filter(Boolean).join("\n"),
      html: emailShell({
        preheader: sellerPaymentStatus === "pending"
          ? `You have a new ${appConfig.name} order with payment pending for ${money(sellerOrder.total)}.`
          : `You have a new ${appConfig.name} sale for ${money(sellerOrder.total)}.`,
        eyebrow: "New sale",
        title: `You sold an item on ${appConfig.name}`,
        intro: sellerPaymentStatus === "pending"
          ? `Hi ${sellerOrder.sellerName}, you have a new ${appConfig.name} order ready to manage. Payment is pending.`
          : `Hi ${sellerOrder.sellerName}, you have a new paid ${appConfig.name} order ready to manage.`,
        sections: items ? [{ title: "Items sold", body: items }] : [],
        details: [
          { label: "Order", value: input.orderId },
          { label: "Payment", value: sellerPaymentLabel },
          { label: "Total", value: money(sellerOrder.total) }
        ],
        action: url ? { label: "Manage seller orders", href: `${url}/account/seller-orders` } : undefined
      })
    }));
    results.push(...await safePush({
      userId: sellerOrder.sellerId,
      title: "New sale",
      body: sellerPaymentStatus === "pending" ? `Payment pending for ${money(sellerOrder.total)}.` : `Sale total ${money(sellerOrder.total)}.`,
      data: { type: "new_sale", orderId: input.orderId }
    }));
  }

  return { event: "order_placed", results };
}

export async function notifyOrderUpdated(input: OrderUpdatedNotificationInput): Promise<NotificationHookResult> {
  const url = appUrl(input.appUrl);
  const headline = orderUpdateHeadline(input);
  const items = itemLines((input.items ?? []).map((item) => ({ ...item, price: undefined })));
  const results: NotificationChannelResult[] = [];

  results.push(await safeEmail({
    recipient: input.buyerId,
    to: input.buyerEmail,
    subject: `${appConfig.name} order update: ${input.orderId}`,
    text: [
      `Hi ${input.buyerName},`,
      "",
      headline,
      `Order: ${input.orderId}`,
      `Seller: ${input.sellerName}`,
      items ? `Items:\n${items}` : "",
      input.trackingNumber ? `Tracking: ${input.trackingNumber}` : "",
      input.dispatchNote ? `Seller note: ${input.dispatchNote}` : "",
      input.feedbackPrompt ? `Feedback: ${input.feedbackPrompt}` : "",
      url ? `View your order: ${url}/account/orders` : "",
      "",
      appConfig.name
    ].filter(Boolean).join("\n"),
    html: emailShell({
      preheader: headline,
      eyebrow: "Order update",
      title: `Your ${appConfig.name} order was updated`,
      intro: `Hi ${input.buyerName}, ${headline}`,
      sections: [
        items ? { title: "Items", body: items } : null,
        input.trackingNumber ? { title: "Tracking", body: input.trackingNumber } : null,
        input.dispatchNote ? { title: "Seller note", body: input.dispatchNote } : null,
        input.feedbackPrompt ? { title: "Feedback", body: input.feedbackPrompt } : null,
      ].filter((section): section is { title: string; body: string } => Boolean(section)),
      details: [
        { label: "Order", value: input.orderId },
        { label: "Seller", value: input.sellerName },
        { label: "Status", value: input.status }
      ],
      action: url ? { label: "View your order", href: `${url}/account/orders` } : undefined
    })
  }));
  results.push(...await safePush({
    userId: input.buyerId,
    title: "Order update",
    body: input.feedbackPrompt || headline,
    data: { type: "order_updated", orderId: input.orderId, status: input.status }
  }));

  if ((input.notifySeller || input.remindSellerFeedback) && input.sellerId) {
    results.push(await safeEmail({
      recipient: input.sellerId,
      to: input.sellerEmail || "",
      subject: `${appConfig.name} order update: ${input.orderId}`,
      text: [
        `Hi ${input.sellerName},`,
        "",
        input.remindSellerFeedback
          ? `Order ${input.orderId} is complete. Remember to leave feedback for the buyer.`
          : `Order ${input.orderId} was updated: ${input.status}.`,
        url ? `Manage seller orders: ${url}/account/seller-orders` : "",
        "",
        appConfig.name
      ].filter(Boolean).join("\n")
    }));
    results.push(...await safePush({
      userId: input.sellerId,
      title: "Order update",
      body: input.remindSellerFeedback
        ? `Order ${input.orderId} is complete. Leave buyer feedback when you are ready.`
        : `Order ${input.orderId} is now ${input.status}.`,
      data: { type: "seller_order_updated", orderId: input.orderId, status: input.status }
    }));
  }

  return { event: "order_updated", results };
}

export async function registerNotificationToken({ userId, token, platform }: { userId: string; token: string; platform: string }) {
  const cleanToken = token.trim();
  if (!userId || !cleanToken) {
    throw new Error("Notification token is required.");
  }

  const crypto = await import("node:crypto");
  const tokenHash = crypto.createHash("sha256").update(cleanToken).digest("hex");
  await adminDb().collection("notificationTokens").doc(tokenHash).set({
    userId,
    token: cleanToken,
    platform: platform || "unknown",
    updatedAt: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return { tokenId: tokenHash };
}

export async function unregisterNotificationToken({ userId, token }: { userId: string; token: string }) {
  const cleanToken = token.trim();
  if (!userId || !cleanToken) return;
  const crypto = await import("node:crypto");
  const tokenHash = crypto.createHash("sha256").update(cleanToken).digest("hex");
  const ref = adminDb().collection("notificationTokens").doc(tokenHash);
  const snapshot = await ref.get();
  if (snapshot.exists && snapshot.data()?.userId === userId) {
    await ref.delete();
  }
}
