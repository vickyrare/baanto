import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import {
  createStripeOrderPaymentSession,
  type StripeOrderPaymentItem,
} from "@/lib/stripe/checkout";

type OrderPaymentRequestBody = {
  orderId?: unknown;
  successUrl?: unknown;
  cancelUrl?: unknown;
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

function normalizePaymentItem(value: unknown): StripeOrderPaymentItem | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const item = value as Partial<StripeOrderPaymentItem>;
  if (
    typeof item.title !== "string" ||
    typeof item.quantity !== "number" ||
    typeof item.price !== "number" ||
    typeof item.deliveryLabel !== "string" ||
    typeof item.deliveryFee !== "number"
  ) {
    return null;
  }

  return {
    title: item.title,
    quantity: Math.max(1, Math.floor(item.quantity)),
    price: Math.max(0, item.price),
    deliveryLabel: item.deliveryLabel,
    deliveryFee: Math.max(0, item.deliveryFee),
  };
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(
      request,
      "api:stripe-order-payment",
      "checkout",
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
      "api:stripe-order-payment:user-device",
      decoded.uid,
      "checkout",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as OrderPaymentRequestBody;
    const orderId = stringValue(body.orderId);

    if (!orderId) {
      return NextResponse.json(
        { ok: false, error: "Order is missing." },
        { status: 400 },
      );
    }

    const firestore = adminDb();
    const snapshot = await firestore
      .collection("sellerOrders")
      .where("orderId", "==", orderId)
      .where("buyerId", "==", decoded.uid)
      .get();

    const sellerOrders = snapshot.docs
      .map((orderDoc) => ({ id: orderDoc.id, data: orderDoc.data() }))
      .filter(
        ({ data }) =>
          data.paymentStatus === "pending" && data.status !== "cancelled",
      );

    if (!sellerOrders.length) {
      return NextResponse.json(
        { ok: false, error: "This order is not pending payment." },
        { status: 400 },
      );
    }

    const items = sellerOrders.flatMap(({ data }) =>
      Array.isArray(data.items)
        ? data.items
            .map(normalizePaymentItem)
            .filter((item): item is StripeOrderPaymentItem => Boolean(item))
        : [],
    );

    const origin =
      request.headers.get("origin") ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "http://localhost:3000";
    const session = await createStripeOrderPaymentSession({
      orderId,
      sellerOrderIds: sellerOrders.map(({ id }) => id),
      items,
      origin,
      userId: decoded.uid,
      successUrl: stringValue(body.successUrl) || undefined,
      cancelUrl: stringValue(body.cancelUrl) || undefined,
    });

    return NextResponse.json({ ok: true, id: session.id, url: session.url });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Checkout could not be started.",
      },
      { status: 400 },
    );
  }
}
