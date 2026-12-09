import type { Firestore } from "firebase-admin/firestore";

export type CouponDiscountType = "percentage" | "fixed";
export type CouponStatus = "active" | "inactive";

export type CheckoutCouponItem = {
  sellerId: string;
  sellerName: string;
  price: number;
  quantity: number;
};

export type CouponDocument = {
  id: string;
  code: string;
  sellerId: string;
  sellerName: string;
  discountType: CouponDiscountType;
  discountValue: number;
  status: CouponStatus;
  startsAt: unknown;
  expiresAt: unknown;
};

export type AppliedCoupon = {
  code: string;
  discountTotal: number;
  applications: Array<{
    couponId: string;
    sellerId: string;
    sellerName: string;
    discountType: CouponDiscountType;
    discountValue: number;
    discountAmount: number;
  }>;
};

function roundMoney(value: number) {
  return Math.round(Math.max(0, value) * 100) / 100;
}

export function normalizeCouponCode(value: unknown) {
  return typeof value === "string"
    ? value.trim().toUpperCase().replace(/\s+/g, "")
    : "";
}

export function normalizeCouponDiscountType(value: unknown): CouponDiscountType {
  return value === "fixed" ? "fixed" : "percentage";
}

export function normalizeCouponDiscountValue(value: unknown, discountType: CouponDiscountType) {
  const amount = typeof value === "number" && Number.isFinite(value) ? value : Number(value);
  const normalized = Number.isFinite(amount) ? Math.max(0, amount) : 0;

  if (discountType === "percentage") {
    return Math.min(100, roundMoney(normalized));
  }

  return roundMoney(normalized);
}

export function couponDateMs(value: unknown) {
  if (!value) {
    return 0;
  }

  if (value instanceof Date) {
    return value.getTime();
  }

  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  if (typeof value === "object") {
    const maybeTimestamp = value as { seconds?: unknown; toDate?: unknown; toMillis?: unknown };
    if (typeof maybeTimestamp.toMillis === "function") {
      const millis = maybeTimestamp.toMillis();
      return typeof millis === "number" ? millis : 0;
    }

    if (typeof maybeTimestamp.toDate === "function") {
      const date = maybeTimestamp.toDate();
      return date instanceof Date ? date.getTime() : 0;
    }

    if (typeof maybeTimestamp.seconds === "number") {
      return maybeTimestamp.seconds * 1000;
    }
  }

  return 0;
}

export function couponDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function couponDateFromInput(value: unknown, endOfDay = false) {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return null;
  }

  return endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);
}

function couponFromSnapshot(snapshot: FirebaseFirestore.QueryDocumentSnapshot): CouponDocument {
  const data = snapshot.data();
  const discountType = normalizeCouponDiscountType(data.discountType);

  return {
    id: snapshot.id,
    code: normalizeCouponCode(data.code),
    sellerId: typeof data.sellerId === "string" ? data.sellerId : "",
    sellerName: typeof data.sellerName === "string" ? data.sellerName : "Seller",
    discountType,
    discountValue: normalizeCouponDiscountValue(data.discountValue, discountType),
    status: data.status === "inactive" ? "inactive" : "active",
    startsAt: data.startsAt,
    expiresAt: data.expiresAt
  };
}

function couponValidityError(coupon: CouponDocument, nowMs: number) {
  if (coupon.status !== "active") {
    return "Coupon is not active.";
  }

  const startsAt = couponDateMs(coupon.startsAt);
  const expiresAt = couponDateMs(coupon.expiresAt);

  if (startsAt && nowMs < startsAt) {
    return "Coupon is not valid yet.";
  }

  if (!expiresAt || nowMs > expiresAt) {
    return "Coupon has expired.";
  }

  return "";
}

function discountForSubtotal(coupon: CouponDocument, subtotal: number) {
  if (subtotal <= 0) {
    return 0;
  }

  if (coupon.discountType === "percentage") {
    return roundMoney(Math.min(subtotal, subtotal * (coupon.discountValue / 100)));
  }

  return roundMoney(Math.min(subtotal, coupon.discountValue));
}

export async function validateCouponForItems(params: {
  firestore: Firestore;
  code: string;
  items: CheckoutCouponItem[];
  now?: Date;
}): Promise<AppliedCoupon | null> {
  const code = normalizeCouponCode(params.code);
  if (!code) {
    return null;
  }

  const sellerSubtotals = new Map<string, { sellerName: string; subtotal: number }>();
  for (const item of params.items) {
    if (!item.sellerId) {
      continue;
    }

    const existing = sellerSubtotals.get(item.sellerId) ?? {
      sellerName: item.sellerName || "Seller",
      subtotal: 0
    };
    existing.subtotal += roundMoney(item.price * item.quantity);
    sellerSubtotals.set(item.sellerId, existing);
  }

  if (!sellerSubtotals.size) {
    throw new Error("Coupon does not apply to the items in your cart.");
  }

  const snapshot = await params.firestore.collection("coupons").where("code", "==", code).get();
  if (snapshot.empty) {
    throw new Error("Coupon was not found.");
  }

  const sellerIds = new Set(sellerSubtotals.keys());
  const matchingSellerCoupons = snapshot.docs
    .map(couponFromSnapshot)
    .filter((coupon) => sellerIds.has(coupon.sellerId));

  if (!matchingSellerCoupons.length) {
    throw new Error("Coupon does not apply to the items in your cart.");
  }

  const nowMs = params.now?.getTime() ?? Date.now();
  const applications = matchingSellerCoupons.flatMap((coupon) => {
    const validityError = couponValidityError(coupon, nowMs);
    if (validityError) {
      return [];
    }

    const sellerSubtotal = sellerSubtotals.get(coupon.sellerId)?.subtotal ?? 0;
    const discountAmount = discountForSubtotal(coupon, sellerSubtotal);
    if (discountAmount <= 0) {
      return [];
    }

    return [
      {
        couponId: coupon.id,
        sellerId: coupon.sellerId,
        sellerName: coupon.sellerName,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        discountAmount
      }
    ];
  });

  if (!applications.length) {
    throw new Error(couponValidityError(matchingSellerCoupons[0], nowMs) || "Coupon could not be applied.");
  }

  return {
    code,
    discountTotal: roundMoney(applications.reduce((sum, application) => sum + application.discountAmount, 0)),
    applications
  };
}
