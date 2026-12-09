import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { scanMessageForMarketplaceSafety } from "@/lib/message-safety";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { notifyMessageReceived } from "@/lib/notifications";

type MessageRequestBody = {
  action?: "send" | "mark_seen";
  conversationId?: unknown;
  conversation?: Partial<{
    id: unknown;
    listingId: unknown;
    listingSlug: unknown;
    listingTitle: unknown;
    listingImageUrl: unknown;
    buyerId: unknown;
    buyerEmail: unknown;
    buyerName: unknown;
    buyerPhotoURL: unknown;
    sellerId: unknown;
    sellerEmail: unknown;
    sellerName: unknown;
    sellerPhotoURL: unknown;
    sellerOrderId: unknown;
  }>;
  sender?: Partial<{
    id: unknown;
    name: unknown;
    photoURL: unknown;
  }>;
  body?: unknown;
  attachmentUrls?: unknown;
  attachmentMediumUrls?: unknown;
  attachmentThumbnailUrls?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function stringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is string =>
          typeof entry === "string" && entry.trim().length > 0,
      )
    : [];
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(
      request,
      "api:messages",
      "messageMutation",
    );
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json(
        { ok: false, error: "Please sign in to continue." },
        { status: 401 },
      );
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) {
      return appCheckLimited;
    }
    const mobileLimited = enforceMobileRateLimit(
      request,
      "api:messages:user-device",
      decoded.uid,
      "messageMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as MessageRequestBody;
    const action = body.action ?? "send";
    const firestore = adminDb();

    if (action === "mark_seen") {
      const conversationId = stringValue(body.conversationId);

      if (!conversationId) {
        return NextResponse.json(
          { ok: false, error: "Invalid conversation request." },
          { status: 400 },
        );
      }

      const conversationRef = firestore
        .collection("conversations")
        .doc(conversationId);
      const conversationSnapshot = await conversationRef.get();
      const conversationData = conversationSnapshot.data();
      const participantIds = Array.isArray(conversationData?.participantIds)
        ? conversationData.participantIds.filter(
            (participantId): participantId is string =>
              typeof participantId === "string",
          )
        : [];

      if (
        !conversationSnapshot.exists ||
        !participantIds.includes(decoded.uid)
      ) {
        return NextResponse.json(
          { ok: false, error: "You are not part of this conversation." },
          { status: 403 },
        );
      }

      await conversationRef.update({
        [`readBy.${decoded.uid}`]: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({ ok: true });
    }

    const conversation = body.conversation ?? {};
    const sender = body.sender ?? {};
    const conversationId = stringValue(conversation.id);
    const buyerId = stringValue(conversation.buyerId);
    const sellerId = stringValue(conversation.sellerId);
    const senderId = stringValue(sender.id);
    const messageBody = stringValue(body.body);
    const attachmentUrls = stringList(body.attachmentUrls).slice(0, 4);
    const attachmentMediumUrls = stringList(body.attachmentMediumUrls).slice(0, attachmentUrls.length);
    const attachmentThumbnailUrls = stringList(body.attachmentThumbnailUrls).slice(0, attachmentUrls.length);

    if (!conversationId || !buyerId || !sellerId || !senderId) {
      return NextResponse.json(
        { ok: false, error: "Invalid conversation request." },
        { status: 400 },
      );
    }

    if (
      senderId !== decoded.uid ||
      (decoded.uid !== buyerId && decoded.uid !== sellerId)
    ) {
      return NextResponse.json(
        { ok: false, error: "You are not part of this conversation." },
        { status: 403 },
      );
    }

    if (!messageBody && attachmentUrls.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "Add a message or at least one image before sending.",
        },
        { status: 400 },
      );
    }

    const conversationRef = firestore
      .collection("conversations")
      .doc(conversationId);
    const existingConversation = await conversationRef.get();
    const existing = existingConversation.data();
    let trustedListing: Record<string, unknown> | undefined;
    let trustedOrderItem: Record<string, unknown> | undefined;
    let trustedSellerOrder: Record<string, unknown> | undefined;

    if (existingConversation.exists) {
      if (existing?.buyerId !== buyerId || existing?.sellerId !== sellerId) {
        return NextResponse.json(
          { ok: false, error: "Conversation participants do not match." },
          { status: 403 },
        );
      }
    } else if (decoded.uid === buyerId) {
      const listingId = stringValue(conversation.listingId);
      const listingSnapshot = listingId
        ? await firestore.collection("listings").doc(listingId).get()
        : null;
      const listing = listingSnapshot?.data();

      if (
        !listingSnapshot?.exists ||
        stringValue(listing?.sellerId) !== sellerId ||
        conversationId !== `${listingId}__${buyerId}`
      ) {
        return NextResponse.json(
          { ok: false, error: "This conversation does not match the listing." },
          { status: 403 },
        );
      }
      trustedListing = listing;
    } else {
      const sellerOrderId = stringValue(conversation.sellerOrderId);
      const sellerOrderSnapshot = sellerOrderId
        ? await firestore.collection("sellerOrders").doc(sellerOrderId).get()
        : null;
      const sellerOrder = sellerOrderSnapshot?.data();
      const orderItems = Array.isArray(sellerOrder?.items)
        ? sellerOrder.items.filter(
            (item: unknown): item is Record<string, unknown> =>
              typeof item === "object" && item !== null,
          )
        : [];
      const orderListingIds = orderItems.map((item) =>
        stringValue(item.listingId),
      );
      const listingId = stringValue(conversation.listingId);

      if (
        !sellerOrderSnapshot?.exists ||
        stringValue(sellerOrder?.sellerId) !== decoded.uid ||
        stringValue(sellerOrder?.buyerId) !== buyerId ||
        (listingId && !orderListingIds.includes(listingId)) ||
        conversationId !== `${listingId || sellerOrderId}__${buyerId}`
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: "This conversation does not match the seller order.",
          },
          { status: 403 },
        );
      }
      trustedSellerOrder = sellerOrder;
      trustedOrderItem =
        orderItems.find((item) => stringValue(item.listingId) === listingId) ??
        orderItems[0];
    }

    const [buyerProfileSnapshot, sellerProfileSnapshot] = await Promise.all([
      firestore.collection("users").doc(buyerId).get(),
      firestore.collection("users").doc(sellerId).get(),
    ]);
    const buyerProfile = buyerProfileSnapshot.data();
    const sellerProfile = sellerProfileSnapshot.data();
    const buyerEmail =
      stringValue(buyerProfile?.email) ||
      stringValue(existing?.buyerEmail) ||
      stringValue(trustedSellerOrder?.buyerEmail);
    const buyerName =
      stringValue(buyerProfile?.displayName) ||
      stringValue(existing?.buyerName) ||
      stringValue(trustedSellerOrder?.buyerName) ||
      stringValue(trustedSellerOrder?.buyerLabel) ||
      "Buyer";
    const buyerPhotoURL =
      stringValue(buyerProfile?.photoURL) ||
      stringValue(existing?.buyerPhotoURL);
    const sellerEmail =
      stringValue(sellerProfile?.email) ||
      stringValue(existing?.sellerEmail) ||
      stringValue(trustedListing?.sellerEmail) ||
      stringValue(trustedSellerOrder?.sellerEmail);
    const sellerName =
      stringValue(sellerProfile?.displayName) ||
      stringValue(existing?.sellerName) ||
      stringValue(trustedListing?.sellerName) ||
      stringValue(trustedSellerOrder?.sellerName) ||
      "Seller";
    const sellerPhotoURL =
      stringValue(sellerProfile?.photoURL) ||
      stringValue(existing?.sellerPhotoURL);
    const listingId =
      stringValue(existing?.listingId) ||
      stringValue(conversation.listingId) ||
      stringValue(trustedOrderItem?.listingId);
    const listingSlug =
      stringValue(existing?.listingSlug) ||
      stringValue(trustedListing?.slug) ||
      stringValue(trustedOrderItem?.slug) ||
      stringValue(conversation.listingSlug);
    const listingTitle =
      stringValue(existing?.listingTitle) ||
      stringValue(trustedListing?.title) ||
      stringValue(trustedOrderItem?.title) ||
      `${appConfig.name} listing`;
    const listingImageUrl =
      stringValue(existing?.listingImageUrl) ||
      stringValue(trustedListing?.primaryImageUrl) ||
      stringValue(trustedOrderItem?.imageUrl) ||
      stringValue(conversation.listingImageUrl);

    const safetyResult = scanMessageForMarketplaceSafety(messageBody);
    if (safetyResult.blocked) {
      await firestore.collection("messageModerationEvents").add({
        conversationId,
        listingId,
        listingSlug,
        listingTitle,
        buyerId,
        sellerId,
        senderId,
        senderName: decoded.uid === buyerId ? buyerName : sellerName,
        signals: safetyResult.signals,
        messagePreview: messageBody.slice(0, 500),
        status: "blocked",
        createdAt: FieldValue.serverTimestamp(),
      });

      if (conversationId) {
        await conversationRef.set(
          {
            safetyReviewState: "blocked",
            safetySignalCount: FieldValue.increment(
              safetyResult.signals.length,
            ),
            safetyLastSignalTypes: safetyResult.signals.map(
              (signal) => signal.type,
            ),
            safetyLastFlaggedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }

      return NextResponse.json(
        {
          ok: false,
          error: safetyResult.userMessage,
          safetySignals: safetyResult.signals.map((signal) => signal.label),
        },
        { status: 422 },
      );
    }

    const senderName = decoded.uid === buyerId ? buyerName : sellerName;
    const senderPhotoURL =
      decoded.uid === buyerId ? buyerPhotoURL : sellerPhotoURL;
    const lastMessageText =
      messageBody ||
      `${senderName} sent ${attachmentUrls.length} image${attachmentUrls.length === 1 ? "" : "s"}.`;
    const now = FieldValue.serverTimestamp();

    await conversationRef.set(
      {
        listingId,
        listingSlug,
        listingTitle,
        listingImageUrl,
        buyerId,
        buyerEmail,
        buyerName,
        buyerPhotoURL,
        sellerId,
        sellerEmail,
        sellerName,
        sellerPhotoURL,
        participantIds: [buyerId, sellerId],
        lastMessageText,
        lastMessageSenderId: senderId,
        lastMessageHasImages: attachmentUrls.length > 0,
        lastAttachmentPreviewUrls: (attachmentThumbnailUrls.length ? attachmentThumbnailUrls : attachmentUrls).slice(0, 3),
        [`readBy.${senderId}`]: now,
        lastMessageAt: now,
        updatedAt: now,
        createdAt: existingConversation.exists
          ? (existingConversation.data()?.createdAt ?? now)
          : now,
      },
      { merge: true },
    );

    const messageRef = await conversationRef.collection("messages").add({
      senderId,
      senderName,
      senderPhotoURL,
      body: messageBody,
      attachmentUrls,
      attachmentMediumUrls,
      attachmentThumbnailUrls,
      createdAt: now,
    });

    const recipientId = decoded.uid === buyerId ? sellerId : buyerId;
    const notification = await notifyMessageReceived({
      recipientId,
      recipientEmail: decoded.uid === buyerId ? sellerEmail : buyerEmail,
      recipientName: decoded.uid === buyerId ? sellerName : buyerName,
      senderName,
      listingTitle,
      messagePreview: messageBody,
      conversationId,
    }).catch(() => null);

    return NextResponse.json({
      ok: true,
      conversationId,
      messageId: messageRef.id,
      notification,
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Message could not be sent.",
      },
      { status: 500 },
    );
  }
}
