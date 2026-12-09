import { NextResponse, type NextRequest } from "next/server";
import { enforceAppCheck } from "@/lib/app-check";
import { adminDb } from "@/lib/firebase/admin";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

async function pendingCheckoutForSession(
  firestore: FirebaseFirestore.Firestore,
  sessionId: string,
) {
  const snapshot = await firestore
    .collection("pendingCheckouts")
    .where("stripeCheckoutSessionId", "==", sessionId)
    .limit(1)
    .get();
  return snapshot.docs[0] ?? null;
}

export async function GET(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:mobile-checkout-status", "checkout");
    if (limited) return limited;

    const decoded = await verifyApiUser(bearerToken(request));
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:mobile-checkout-status:user-device", decoded.uid, "checkout");
    if (mobileLimited) return mobileLimited;

    const sessionId = request.nextUrl.searchParams.get("session_id")?.trim() ?? "";
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "Checkout session is missing." }, { status: 400 });
    }

    const firestore = adminDb();
    const checkoutDoc = await pendingCheckoutForSession(firestore, sessionId);
    if (!checkoutDoc) {
      return NextResponse.json({ ok: true, status: "unknown", orderId: "" });
    }

    const checkout = checkoutDoc.data();
    if (stringValue(checkout.userId) !== decoded.uid) {
      return NextResponse.json({ ok: false, error: "Checkout session could not be found." }, { status: 404 });
    }

    const orderId = stringValue(checkout.orderId);
    if (orderId) {
      const orderSnapshot = await firestore.collection("orders").doc(orderId).get();
      const order = orderSnapshot.data();
      return NextResponse.json({
        ok: true,
        status: "finalized",
        orderId,
        paymentStatus: stringValue(order?.paymentStatus) || "paid",
        total: typeof order?.total === "number" ? order.total : 0,
        itemCount: Array.isArray(order?.items)
          ? order.items.reduce((total: number, item: FirebaseFirestore.DocumentData) =>
              total + (typeof item.quantity === "number" ? item.quantity : 1), 0)
          : 0,
      });
    }

    return NextResponse.json({
      ok: true,
      status: stringValue(checkout.status) || "pending",
      orderId: "",
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Checkout status could not be loaded." },
      { status: 400 },
    );
  }
}
