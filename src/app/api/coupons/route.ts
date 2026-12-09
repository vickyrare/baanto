import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  couponDateFromInput,
  couponDateMs,
  normalizeCouponCode,
  normalizeCouponDiscountType,
  normalizeCouponDiscountValue,
  validateCouponForItems,
  type CheckoutCouponItem
} from "@/lib/coupons";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { hasSellerAccess } from "@/lib/seller-access";

type CouponRequestBody = {
  action?: unknown;
  code?: unknown;
  discountType?: unknown;
  discountValue?: unknown;
  startsAt?: unknown;
  expiresAt?: unknown;
  couponId?: unknown;
  items?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function serializeCoupon(id: string, data: FirebaseFirestore.DocumentData) {
  const discountType = normalizeCouponDiscountType(data.discountType);

  return {
    id,
    code: normalizeCouponCode(data.code),
    sellerId: stringValue(data.sellerId),
    sellerName: stringValue(data.sellerName) || "Seller",
    discountType,
    discountValue: normalizeCouponDiscountValue(data.discountValue, discountType),
    status: data.status === "inactive" ? "inactive" : "active",
    startsAt: couponDateMs(data.startsAt) ? new Date(couponDateMs(data.startsAt)).toISOString() : "",
    expiresAt: couponDateMs(data.expiresAt) ? new Date(couponDateMs(data.expiresAt)).toISOString() : "",
    createdAt: couponDateMs(data.createdAt) ? new Date(couponDateMs(data.createdAt)).toISOString() : ""
  };
}

function normalizeValidationItems(value: unknown): CheckoutCouponItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null) {
      return [];
    }

    const data = item as Partial<CheckoutCouponItem>;
    const sellerId = stringValue(data.sellerId);
    const sellerName = stringValue(data.sellerName) || "Seller";
    const price = typeof data.price === "number" && Number.isFinite(data.price) ? data.price : 0;
    const quantity = typeof data.quantity === "number" && Number.isFinite(data.quantity)
      ? Math.max(1, Math.floor(data.quantity))
      : 1;

    if (!sellerId || price <= 0) {
      return [];
    }

    return [{ sellerId, sellerName, price, quantity }];
  });
}

async function sellerCouponSnapshot(
  firestore: FirebaseFirestore.Firestore,
  couponId: string,
  sellerId: string
) {
  const couponSnapshot = couponId ? await firestore.collection("coupons").doc(couponId).get() : null;

  if (!couponSnapshot?.exists || couponSnapshot.data()?.sellerId !== sellerId) {
    return null;
  }

  return couponSnapshot;
}

async function hasDuplicateActiveCoupon(params: {
  firestore: FirebaseFirestore.Firestore;
  code: string;
  sellerId: string;
  excludeCouponId?: string;
}) {
  const duplicateSnapshot = await params.firestore.collection("coupons").where("code", "==", params.code).get();

  return duplicateSnapshot.docs.some(
    (doc) =>
      doc.id !== params.excludeCouponId &&
      doc.data().sellerId === params.sellerId &&
      doc.data().status === "active"
  );
}

function validatedCouponFields(body: CouponRequestBody) {
  const code = normalizeCouponCode(body.code);
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
    throw new Error("Use a coupon code from 3 to 32 letters, numbers, underscores, or hyphens.");
  }

  const discountType = normalizeCouponDiscountType(body.discountType);
  const discountValue = normalizeCouponDiscountValue(body.discountValue, discountType);
  if (discountValue <= 0) {
    throw new Error("Coupon discount must be greater than zero.");
  }

  const startsAt = couponDateFromInput(body.startsAt) ?? new Date();
  const expiresAt = couponDateFromInput(body.expiresAt, true);
  if (!expiresAt || expiresAt.getTime() <= startsAt.getTime()) {
    throw new Error("Choose an expiry date after the start date.");
  }

  return {
    code,
    discountType,
    discountValue,
    startsAt,
    expiresAt
  };
}

async function requireUser(request: NextRequest) {
  const token = bearerToken(request);
  if (!token) {
    throw new Error("Please sign in to continue.");
  }

  return verifyApiUser(token);
}

export async function GET(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:coupons:list", "standardMutation");
    if (limited) {
      return limited;
    }

    const decoded = await requireUser(request);
    const firestore = adminDb();
    const profileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
    const profile = profileSnapshot.data();

    if (!hasSellerAccess(profile)) {
      return NextResponse.json({ ok: false, error: "Seller access is required." }, { status: 403 });
    }

    const snapshot = await firestore.collection("coupons").where("sellerId", "==", decoded.uid).get();
    const coupons = snapshot.docs
      .map((doc) => serializeCoupon(doc.id, doc.data()))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

    return NextResponse.json({ ok: true, coupons });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Coupons could not be loaded." },
      { status: 400 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:coupons", "standardMutation");
    if (limited) {
      return limited;
    }

    const decoded = await requireUser(request);
    const body = (await request.json()) as CouponRequestBody;
    const action = stringValue(body.action) || "validate";
    const firestore = adminDb();

    if (action === "validate") {
      const appliedCoupon = await validateCouponForItems({
        firestore,
        code: stringValue(body.code),
        items: normalizeValidationItems(body.items)
      });

      return NextResponse.json({ ok: true, coupon: appliedCoupon });
    }

    const profileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
    const profile = profileSnapshot.data();

    if (!hasSellerAccess(profile)) {
      return NextResponse.json({ ok: false, error: "Seller access is required." }, { status: 403 });
    }

    if (action === "deactivate") {
      const couponId = stringValue(body.couponId);
      const couponSnapshot = await sellerCouponSnapshot(firestore, couponId, decoded.uid);

      if (!couponSnapshot) {
        return NextResponse.json({ ok: false, error: "Coupon was not found." }, { status: 404 });
      }

      await couponSnapshot.ref.update({
        status: "inactive",
        updatedAt: FieldValue.serverTimestamp()
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "delete") {
      const couponId = stringValue(body.couponId);
      const couponSnapshot = await sellerCouponSnapshot(firestore, couponId, decoded.uid);

      if (!couponSnapshot) {
        return NextResponse.json({ ok: false, error: "Coupon was not found." }, { status: 404 });
      }

      await couponSnapshot.ref.delete();

      return NextResponse.json({ ok: true });
    }

    if (action !== "create" && action !== "update") {
      return NextResponse.json({ ok: false, error: "Invalid coupon action." }, { status: 400 });
    }

    const couponFields = validatedCouponFields(body);
    const couponId = stringValue(body.couponId);
    const hasDuplicate = await hasDuplicateActiveCoupon({
      firestore,
      code: couponFields.code,
      sellerId: decoded.uid,
      excludeCouponId: action === "update" ? couponId : undefined
    });
    if (hasDuplicate) {
      return NextResponse.json({ ok: false, error: "You already have an active coupon with this code." }, { status: 400 });
    }

    if (action === "update") {
      const couponSnapshot = await sellerCouponSnapshot(firestore, couponId, decoded.uid);

      if (!couponSnapshot) {
        return NextResponse.json({ ok: false, error: "Coupon was not found." }, { status: 404 });
      }

      await couponSnapshot.ref.update({
        code: couponFields.code,
        discountType: couponFields.discountType,
        discountValue: couponFields.discountValue,
        status: "active",
        startsAt: Timestamp.fromDate(couponFields.startsAt),
        expiresAt: Timestamp.fromDate(couponFields.expiresAt),
        updatedAt: FieldValue.serverTimestamp()
      });

      const updatedSnapshot = await couponSnapshot.ref.get();

      return NextResponse.json({ ok: true, coupon: serializeCoupon(couponSnapshot.id, updatedSnapshot.data() ?? {}) });
    }

    const sellerName = stringValue(profile?.displayName) || stringValue(profile?.email) || decoded.email || "Seller";
    const couponRef = await firestore.collection("coupons").add({
      code: couponFields.code,
      sellerId: decoded.uid,
      sellerName,
      discountType: couponFields.discountType,
      discountValue: couponFields.discountValue,
      status: "active",
      startsAt: Timestamp.fromDate(couponFields.startsAt),
      expiresAt: Timestamp.fromDate(couponFields.expiresAt),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    const couponSnapshot = await couponRef.get();

    return NextResponse.json({ ok: true, coupon: serializeCoupon(couponRef.id, couponSnapshot.data() ?? {}) });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Coupon could not be saved." },
      { status: 400 }
    );
  }
}
