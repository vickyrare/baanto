import type { Listing } from "@/lib/mock-data";
import { dateFromFirestoreTimestamp, formatDateWithCompactTime } from "@/lib/date-time";

export type DeliveryOption = "standard" | "express" | "pickup" | "digital";

export type CartDeliveryChoice = {
  option: DeliveryOption;
  label: string;
  fee: number;
  detail: string;
};

export type BuyerOrderItem = {
  listingId: string;
  title: string;
  sellerId: string;
  sellerEmail?: string;
  sellerName: string;
  quantity: number;
  price: number;
  deliveryOption: DeliveryOption;
  deliveryLabel: string;
  deliveryFee: number;
};

export type OrderShippingAddress = {
  label: string;
  recipientName: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
};

export type SellerOrderStatus = "placed" | "packed" | "shipped" | "completed" | "cancelled";
export type OrderPaymentStatus = "paid" | "pending";
export type OrderPaymentProvider = "stripe" | "pay_later";

export type BuyerOrder = {
  id: string;
  createdAtLabel: string;
  createdAtValue: number;
  status: SellerOrderStatus;
  paymentProvider?: OrderPaymentProvider | string;
  paymentStatus?: OrderPaymentStatus | string;
  shippingAddress?: OrderShippingAddress;
  subtotal: number;
  shippingTotal: number;
  discountTotal?: number;
  total: number;
  items: BuyerOrderItem[];
  sellerOrders: SellerOrder[];
};

export type SellerOrderItem = {
  listingId: string;
  title: string;
  sellerId?: string;
  sellerEmail?: string;
  sellerName?: string;
  quantity: number;
  price: number;
  deliveryLabel: string;
  deliveryFee: number;
  deliveryOption?: DeliveryOption;
};

export type SellerOrder = {
  id: string;
  orderId: string;
  buyerId: string;
  buyerEmail?: string;
  buyerLabel: string;
  sellerId: string;
  sellerEmail?: string;
  sellerName: string;
  dispatchNote: string;
  trackingNumber: string;
  createdAtLabel: string;
  createdAtValue: number;
  updatedAtLabel: string;
  updatedAtValue: number;
  statusUpdatedAtLabel: string;
  statusUpdatedAtValue: number;
  status: SellerOrderStatus;
  paymentProvider?: OrderPaymentProvider | string;
  paymentStatus?: OrderPaymentStatus | string;
  stripeCheckoutSessionId?: string;
  buyerShippingAddress?: OrderShippingAddress;
  returnRequestStatus?: "requested" | "approved" | "in_transit" | "received" | "declined" | "closed" | string;
  returnInstructions?: string;
  returnTrackingNumber?: string;
  returnRefundReference?: string;
  caseStatus?: "open" | "awaiting_buyer" | "escalated" | "resolved" | "closed" | string;
  caseId?: string;
  caseSellerResponse?: string;
  subtotal: number;
  shippingTotal: number;
  discountTotal?: number;
  total: number;
  items: SellerOrderItem[];
};

export const sellerOrderStatuses: SellerOrderStatus[] = [
  "placed",
  "packed",
  "shipped",
  "completed",
  "cancelled"
];

export function orderStatusClassName(status: SellerOrderStatus) {
  return `status-pill status-pill--${status}`;
}

export function isPaymentPending(paymentStatus?: string) {
  return paymentStatus === "pending";
}

export function paymentStatusLabel(paymentStatus?: string) {
  if (paymentStatus === "paid") {
    return "Paid";
  }

  if (paymentStatus === "pending") {
    return "Payment pending";
  }

  return "Payment unknown";
}

export function paymentStatusClassName(paymentStatus?: string) {
  if (paymentStatus === "paid") {
    return "status-pill status-pill--payment-paid";
  }

  if (paymentStatus === "pending") {
    return "status-pill status-pill--payment-pending";
  }

  return "status-pill";
}

export function getDeliveryChoices(listing: Listing): CartDeliveryChoice[] {
  const choices: CartDeliveryChoice[] = [];
  const deliveryText = `${listing.category} ${listing.shipping} ${listing.itemSpecifics.join(" ")}`.toLowerCase();
  const standardPostage =
    typeof listing.postageCost === "number" && Number.isFinite(listing.postageCost) && listing.postageCost >= 0
      ? listing.postageCost
      : 7;

  if (deliveryText.includes("digital")) {
    choices.push({
      option: "digital",
      label: "Digital delivery",
      fee: 0,
      detail: "Code sent after checkout"
    });
    return choices;
  }

  choices.push({
    option: "standard",
    label: standardPostage > 0 ? "Standard postage" : "Free postage",
    fee: standardPostage,
    detail: listing.shipping
  });

  choices.push({
    option: "express",
    label: "Express postage",
    fee: 14,
    detail: "Priority dispatch with tracking"
  });

  if (listing.localPickup === true) {
    choices.push({
      option: "pickup",
      label: "Local pickup",
      fee: 0,
      detail: listing.pickupInstructions || `Arrange collection in ${listing.location}`
    });
  }

  return choices;
}

export function formatOrderDate(value: unknown) {
  const date = dateFromFirestoreTimestamp(value);
  if (date) {
    return formatDateWithCompactTime(date);
  }

  return "Just now";
}

export function orderTimestampValue(value: unknown) {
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

export function summarizeBuyerOrderStatus(statuses: SellerOrderStatus[]): SellerOrderStatus {
  if (!statuses.length) {
    return "placed";
  }

  if (statuses.every((status) => status === "completed")) {
    return "completed";
  }

  if (statuses.every((status) => status === "cancelled")) {
    return "cancelled";
  }

  if (statuses.some((status) => status === "shipped" || status === "completed")) {
    return "shipped";
  }

  if (statuses.some((status) => status === "packed")) {
    return "packed";
  }

  return "placed";
}
