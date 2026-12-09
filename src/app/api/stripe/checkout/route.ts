import { FieldValue } from "firebase-admin/firestore";
import { NextResponse, type NextRequest } from "next/server";
import { enforceAppCheck } from "@/lib/app-check";
import { finalizeCheckoutOrder } from "@/lib/checkout/order-finalization";
import { adminDb } from "@/lib/firebase/admin";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import {
  createStripeCheckoutSession,
  normalizeCheckoutItems
} from "@/lib/stripe/checkout";

type CheckoutRequestBody = {
  items?: unknown;
  couponCode?: unknown;
  successUrl?: unknown;
  cancelUrl?: unknown;
  shippingAddress?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:stripe-checkout", "checkout");
    if (limited) return limited;

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:stripe-checkout:user-device", decoded.uid, "checkout");
    if (mobileLimited) return mobileLimited;

    const body = (await request.json()) as CheckoutRequestBody;
    const items = normalizeCheckoutItems(body.items);
    const couponCode = typeof body.couponCode === "string" ? body.couponCode.trim() : "";
    const origin = request.headers.get("origin") || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const firestore = adminDb();
    const pendingRef = firestore.collection("pendingCheckouts").doc();

    await pendingRef.set({
      userId: decoded.uid,
      userEmail: decoded.email ?? "",
      stripeCheckoutSessionId: "",
      couponCode,
      items,
      shippingAddress: body.shippingAddress ?? null,
      status: "creating",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    try {
      const session = await createStripeCheckoutSession({
        items,
        origin,
        userId: decoded.uid,
        couponCode: couponCode || undefined,
        pendingCheckoutId: pendingRef.id,
        successUrl: typeof body.successUrl === "string" ? body.successUrl : undefined,
        cancelUrl: typeof body.cancelUrl === "string" ? body.cancelUrl : undefined
      });

      // Reserve stock by creating the order before exposing Stripe's payment URL.
      // The webhook only settles this immutable pending order; it never rebuilds it
      // from a later catalog or coupon state.
      const order = await finalizeCheckoutOrder({
        user: { uid: decoded.uid, email: decoded.email },
        body: {
          paymentProvider: "pay_later",
          paymentStatus: "pending",
          couponCode: couponCode || undefined,
          shippingAddress: body.shippingAddress ?? null,
          items,
        },
        origin,
        cleanupCart: true,
      });
      const expectedAmount = Math.round(order.total * 100);

      await pendingRef.update({
        stripeCheckoutSessionId: session.id,
        orderId: order.orderId,
        expectedAmount,
        expectedCurrency: (process.env.STRIPE_CURRENCY || "aud").toLowerCase(),
        status: "awaiting_payment",
        updatedAt: FieldValue.serverTimestamp()
      });

      return NextResponse.json({ ok: true, id: session.id, url: session.url });
    } catch (error) {
      await pendingRef
        .update({
          status: "failed",
          failureReason: error instanceof Error ? error.message : "Stripe checkout session could not be created.",
          updatedAt: FieldValue.serverTimestamp()
        })
        .catch(() => undefined);
      throw error;
    }
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Checkout could not be started." },
      { status: 400 }
    );
  }
}
