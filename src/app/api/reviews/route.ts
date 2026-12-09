import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type ReviewRole = "buyer" | "seller";

type ReviewRequestBody = {
  sellerOrderId?: unknown;
  orderId?: unknown;
  reviewerRole?: unknown;
  targetId?: unknown;
  targetLabel?: unknown;
  contextLabel?: unknown;
  rating?: unknown;
  comment?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function ratingValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(5, Math.max(1, Math.floor(value)))
    : 5;
}

function isReviewRole(value: unknown): value is ReviewRole {
  return value === "buyer" || value === "seller";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:reviews", "standardMutation");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const body = (await request.json()) as ReviewRequestBody;
    const sellerOrderId = stringValue(body.sellerOrderId);
    const orderId = stringValue(body.orderId);
    const reviewerRole = body.reviewerRole;
    const targetId = stringValue(body.targetId);
    const targetLabel = stringValue(body.targetLabel);
    const contextLabel = stringValue(body.contextLabel);
    const rating = ratingValue(body.rating);
    const comment = stringValue(body.comment).slice(0, 1000);

    if (!sellerOrderId || !orderId || !isReviewRole(reviewerRole) || !targetId || !targetLabel || !contextLabel) {
      return NextResponse.json({ ok: false, error: "Review request is missing required details." }, { status: 400 });
    }

    const firestore = adminDb();
    const sellerOrderSnapshot = await firestore.collection("sellerOrders").doc(sellerOrderId).get();
    const sellerOrder = sellerOrderSnapshot.data();

    if (!sellerOrderSnapshot.exists || !sellerOrder) {
      return NextResponse.json({ ok: false, error: "Order could not be found." }, { status: 404 });
    }

    if (sellerOrder.status !== "completed") {
      return NextResponse.json({ ok: false, error: "Reviews unlock once this sale is completed." }, { status: 400 });
    }

    if (stringValue(sellerOrder.orderId) && stringValue(sellerOrder.orderId) !== orderId) {
      return NextResponse.json({ ok: false, error: "Review order details do not match this sale." }, { status: 400 });
    }

    const buyerId = stringValue(sellerOrder.buyerId);
    const sellerId = stringValue(sellerOrder.sellerId);
    const validBuyerReview = reviewerRole === "buyer" && decoded.uid === buyerId && targetId === sellerId;
    const validSellerReview = reviewerRole === "seller" && decoded.uid === sellerId && targetId === buyerId;

    if (!validBuyerReview && !validSellerReview) {
      return NextResponse.json({ ok: false, error: "You cannot review this order." }, { status: 403 });
    }

    const reviewId = `${sellerOrderId}_${reviewerRole}`;
    const reviewRef = firestore.collection("orderReviews").doc(reviewId);
    const existingReview = await reviewRef.get();

    if (existingReview.exists) {
      return NextResponse.json({ ok: false, error: "Review has already been submitted." }, { status: 409 });
    }

    const profileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
    const profile = profileSnapshot.data();
    const reviewerLabel =
      stringValue(profile?.displayName) ||
      stringValue(profile?.email) ||
      decoded.email ||
      `${appConfig.name} user`;

    await reviewRef.set({
      sellerOrderId,
      orderId,
      reviewerId: decoded.uid,
      reviewerRole,
      reviewerLabel,
      targetId,
      targetLabel,
      contextLabel,
      rating,
      comment,
      moderationState: "visible",
      moderationNote: "",
      createdAt: FieldValue.serverTimestamp()
    });

    return NextResponse.json({ ok: true, reviewerLabel });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Could not submit review."
      },
      { status: 500 }
    );
  }
}
