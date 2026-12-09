import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { finalizeCheckoutOrder, type CheckoutOrderRequest } from "@/lib/checkout/order-finalization";
import { adminDb } from "@/lib/firebase/admin";

type StripeCheckoutSession = {
  id?: string;
  payment_status?: string;
  amount_total?: number | null;
  currency?: string | null;
  metadata?: Record<string, string> | null;
};

type StripeWebhookEvent = {
  id?: string;
  type?: string;
  data?: {
    object?: StripeCheckoutSession;
  };
};

function webhookSecret() {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not configured.");
  return secret;
}

function stripeHeaderParts(header: string) {
  return Object.fromEntries(
    header
      .split(",")
      .map((part) => part.split("=", 2))
      .filter(([key, value]) => key && value),
  );
}

async function verifyStripeSignature(payload: string, signatureHeader: string) {
  const { createHmac, timingSafeEqual } = await import("node:crypto");
  const parts = stripeHeaderParts(signatureHeader);
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) throw new Error("Stripe signature is missing.");
  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
    throw new Error("Stripe signature timestamp is outside the allowed tolerance.");
  }

  const expected = createHmac("sha256", webhookSecret())
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const signatureBuffer = Buffer.from(signature, "hex");
  if (expectedBuffer.length !== signatureBuffer.length || !timingSafeEqual(expectedBuffer, signatureBuffer)) {
    throw new Error("Stripe signature is invalid.");
  }
}

async function pendingCheckout(session: StripeCheckoutSession) {
  const firestore = adminDb();
  const pendingCheckoutId = session.metadata?.pendingCheckoutId?.trim();
  if (pendingCheckoutId) {
    const ref = firestore.collection("pendingCheckouts").doc(pendingCheckoutId);
    const snapshot = await ref.get();
    if (snapshot.exists) return { ref, data: snapshot.data() ?? {} };
  }

  if (!session.id) return null;
  const snapshot = await firestore
    .collection("pendingCheckouts")
    .where("stripeCheckoutSessionId", "==", session.id)
    .limit(1)
    .get();
  const doc = snapshot.docs[0];
  return doc ? { ref: doc.ref, data: doc.data() ?? {} } : null;
}

export async function POST(request: Request) {
  const payload = await request.text();

  try {
    await verifyStripeSignature(payload, request.headers.get("stripe-signature") ?? "");
    const event = JSON.parse(payload) as StripeWebhookEvent;
    if (event.type !== "checkout.session.completed") {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const session = event.data?.object ?? {};
    if (!session.id || session.payment_status !== "paid") {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const firestore = adminDb();
    const pending = await pendingCheckout(session);
    if (!pending) {
      return NextResponse.json({ ok: false, error: "Pending checkout could not be found." }, { status: 404 });
    }
    if (pending.data.status === "finalized" && pending.data.orderId) {
      return NextResponse.json({ ok: true, orderId: pending.data.orderId, alreadyFinalized: true });
    }

    const reservedOrderId = typeof pending.data.orderId === "string" ? pending.data.orderId : "";
    if (reservedOrderId) {
      const expectedAmount = pending.data.expectedAmount;
      const expectedCurrency = typeof pending.data.expectedCurrency === "string"
        ? pending.data.expectedCurrency.toLowerCase()
        : "";
      if (
        typeof expectedAmount !== "number" ||
        session.amount_total !== expectedAmount ||
        !session.currency ||
        session.currency.toLowerCase() !== expectedCurrency
      ) {
        await pending.ref.update({
          status: "payment_mismatch",
          paymentMismatchAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        throw new Error("Stripe payment amount or currency does not match the reserved order.");
      }

      const orderRef = firestore.collection("orders").doc(reservedOrderId);
      const orderSnapshot = await orderRef.get();
      if (!orderSnapshot.exists) {
        throw new Error("Reserved order could not be found.");
      }
      await orderRef.update({
        paymentProvider: "stripe",
        paymentStatus: "paid",
        stripeCheckoutSessionId: session.id,
        updatedAt: FieldValue.serverTimestamp(),
      });
      const sellerOrders = await firestore.collection("sellerOrders").where("orderId", "==", reservedOrderId).get();
      const batch = firestore.batch();
      sellerOrders.docs.forEach((sellerOrder) => {
        batch.update(sellerOrder.ref, {
          paymentProvider: "stripe",
          paymentStatus: "paid",
          stripeCheckoutSessionId: session.id,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
      await batch.commit();
      await pending.ref.update({
        status: "finalized",
        orderId: reservedOrderId,
        finalizedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ ok: true, orderId: reservedOrderId, alreadyFinalized: false });
    }

    // Legacy pending checkouts created before reservations were introduced.
    const body: CheckoutOrderRequest = {
      paymentProvider: "stripe",
      paymentStatus: "paid",
      stripeCheckoutSessionId: session.id,
      couponCode: pending.data.couponCode,
      shippingAddress: pending.data.shippingAddress ?? null,
      items: pending.data.items,
    };
    const userId = typeof pending.data.userId === "string" ? pending.data.userId : "";
    if (!userId) throw new Error("Pending checkout is missing a buyer.");

    const result = await finalizeCheckoutOrder({
      user: {
        uid: userId,
        email: typeof pending.data.userEmail === "string" ? pending.data.userEmail : "",
      },
      body,
      origin: process.env.NEXT_PUBLIC_APP_URL || "",
      cleanupCart: true,
    });

    await pending.ref.update({
      status: "finalized",
      orderId: result.orderId,
      finalizedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ ok: true, orderId: result.orderId, alreadyFinalized: result.alreadyFinalized === true });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Stripe webhook could not be processed." },
      { status: 400 },
    );
  }
}
