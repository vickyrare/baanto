import type { FirebaseStorage } from "firebase/storage";
import { appConfig } from "@/lib/app-config";
import { dateFromFirestoreTimestamp, formatDateWithCompactTime } from "@/lib/date-time";
import { uploadMessageImages } from "@/lib/firebase/message-images";

export type ConversationSummary = {
  id: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  listingImageUrl: string;
  buyerId: string;
  buyerEmail: string;
  buyerName: string;
  buyerPhotoURL: string;
  sellerId: string;
  sellerEmail: string;
  sellerName: string;
  sellerPhotoURL: string;
  participantIds: string[];
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageHasImages: boolean;
  lastAttachmentPreviewUrls: string[];
  safetyReviewState: string;
  safetySignalCount: number;
  safetyLastSignalTypes: string[];
  updatedAtLabel: string;
  updatedAtValue: number;
};

export type ConversationMessage = {
  id: string;
  senderId: string;
  senderName: string;
  senderPhotoURL: string;
  body: string;
  attachmentUrls: string[];
  attachmentMediumUrls: string[];
  attachmentThumbnailUrls: string[];
  createdAtLabel: string;
  createdAtValue: number;
};

export function buildConversationId(listingId: string, buyerId: string) {
  return `${listingId}__${buyerId}`;
}

export function formatConversationDate(value: unknown) {
  const date = dateFromFirestoreTimestamp(value);
  if (date) {
    return formatDateWithCompactTime(date);
  }

  return "Just now";
}

export function conversationTimestampValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds?: unknown }).seconds === "number"
  ) {
    return (value as { seconds: number }).seconds;
  }

  return 0;
}

export function conversationReadTimestampValue(data: Record<string, unknown>, userId: string) {
  const readBy = data.readBy;
  if (!userId || typeof readBy !== "object" || readBy === null) {
    return 0;
  }

  return conversationTimestampValue((readBy as Record<string, unknown>)[userId]);
}

export function normalizeConversationSummary(id: string, data: Record<string, unknown>) {
  return {
    id,
    listingId: typeof data.listingId === "string" ? data.listingId : "",
    listingSlug: typeof data.listingSlug === "string" ? data.listingSlug : "",
    listingTitle: typeof data.listingTitle === "string" ? data.listingTitle : `${appConfig.name} listing`,
    listingImageUrl: typeof data.listingImageUrl === "string" ? data.listingImageUrl : "",
    buyerId: typeof data.buyerId === "string" ? data.buyerId : "",
    buyerEmail: typeof data.buyerEmail === "string" ? data.buyerEmail : "",
    buyerName: typeof data.buyerName === "string" ? data.buyerName : "Buyer",
    buyerPhotoURL: typeof data.buyerPhotoURL === "string" ? data.buyerPhotoURL : "",
    sellerId: typeof data.sellerId === "string" ? data.sellerId : "",
    sellerEmail: typeof data.sellerEmail === "string" ? data.sellerEmail : "",
    sellerName: typeof data.sellerName === "string" ? data.sellerName : "Seller",
    sellerPhotoURL: typeof data.sellerPhotoURL === "string" ? data.sellerPhotoURL : "",
    participantIds: Array.isArray(data.participantIds)
      ? data.participantIds.filter((value): value is string => typeof value === "string")
      : [],
    lastMessageText:
      typeof data.lastMessageText === "string" && data.lastMessageText.trim()
        ? data.lastMessageText
        : "Conversation started",
    lastMessageSenderId: typeof data.lastMessageSenderId === "string" ? data.lastMessageSenderId : "",
    lastMessageHasImages: data.lastMessageHasImages === true,
    lastAttachmentPreviewUrls: Array.isArray(data.lastAttachmentPreviewUrls)
      ? data.lastAttachmentPreviewUrls.filter((value): value is string => typeof value === "string")
      : [],
    safetyReviewState: typeof data.safetyReviewState === "string" ? data.safetyReviewState : "clear",
    safetySignalCount:
      typeof data.safetySignalCount === "number" && Number.isFinite(data.safetySignalCount)
        ? Math.max(0, Math.floor(data.safetySignalCount))
        : 0,
    safetyLastSignalTypes: Array.isArray(data.safetyLastSignalTypes)
      ? data.safetyLastSignalTypes.filter((value): value is string => typeof value === "string")
      : [],
    updatedAtLabel: formatConversationDate(data.updatedAt ?? data.lastMessageAt ?? data.createdAt),
    updatedAtValue: conversationTimestampValue(data.updatedAt ?? data.lastMessageAt ?? data.createdAt)
  } satisfies ConversationSummary;
}

export function normalizeConversationMessage(id: string, data: Record<string, unknown>) {
  return {
    id,
    senderId: typeof data.senderId === "string" ? data.senderId : "",
    senderName: typeof data.senderName === "string" ? data.senderName : `${appConfig.name} user`,
    senderPhotoURL: typeof data.senderPhotoURL === "string" ? data.senderPhotoURL : "",
    body: typeof data.body === "string" ? data.body : "",
    attachmentUrls: Array.isArray(data.attachmentUrls)
      ? data.attachmentUrls.filter((value): value is string => typeof value === "string")
      : [],
    attachmentMediumUrls: Array.isArray(data.attachmentMediumUrls)
      ? data.attachmentMediumUrls.filter((value): value is string => typeof value === "string")
      : [],
    attachmentThumbnailUrls: Array.isArray(data.attachmentThumbnailUrls)
      ? data.attachmentThumbnailUrls.filter((value): value is string => typeof value === "string")
      : [],
    createdAtLabel: formatConversationDate(data.createdAt),
    createdAtValue: conversationTimestampValue(data.createdAt)
  } satisfies ConversationMessage;
}

type SendConversationMessageInput = {
  storage: FirebaseStorage | null;
  conversation: {
    id: string;
    listingId: string;
    listingSlug: string;
    listingTitle: string;
    listingImageUrl: string;
    buyerId: string;
    buyerEmail?: string;
    buyerName: string;
    buyerPhotoURL: string;
    sellerId: string;
    sellerEmail?: string;
    sellerName: string;
    sellerPhotoURL: string;
  };
  sender: {
    id: string;
    name: string;
    photoURL: string;
  };
  body: string;
  files: File[];
};

type SendConversationMessageViaApiInput = SendConversationMessageInput & {
  token: string;
};

export async function sendConversationMessageViaApi({
  storage,
  conversation,
  sender,
  body,
  files,
  token
}: SendConversationMessageViaApiInput) {
  const trimmedBody = body.trim();
  if (!trimmedBody && files.length === 0) {
    throw new Error("Add a message or at least one image before sending.");
  }

  const uploadedImages =
    storage && files.length > 0
      ? await uploadMessageImages(storage, conversation.id, sender.id, files)
      : { attachmentUrls: [], attachmentMediumUrls: [], attachmentThumbnailUrls: [] };
  const { attachmentUrls, attachmentMediumUrls, attachmentThumbnailUrls } = uploadedImages;

  const response = await fetch("/api/messages", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      conversation,
      sender,
      body: trimmedBody,
      attachmentUrls,
      attachmentMediumUrls,
      attachmentThumbnailUrls
    })
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
  };

  if (!response.ok) {
    throw new Error(result.error || "Message could not be sent.");
  }

  return {
    id: conversation.id,
    attachmentUrls,
    attachmentMediumUrls,
    attachmentThumbnailUrls
  };
}
