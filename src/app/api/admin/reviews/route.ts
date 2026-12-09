import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type ReviewModerationAction = "hide" | "restore";

type ReviewModerationRequestBody = {
  action?: ReviewModerationAction;
  reviewId?: string;
  note?: string;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function adminLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.handle === "string" && profile.handle)
    || (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

function reviewTitle(review: FirebaseFirestore.DocumentData | undefined, reviewId: string) {
  const context = typeof review?.contextLabel === "string" ? review.contextLabel : "";
  const target = typeof review?.targetLabel === "string" ? review.targetLabel : "";
  return [context, target].filter(Boolean).join(" - ") || reviewId;
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:reviews", "adminMutation");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Missing admin token." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const firestore = adminDb();
    const adminProfileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
    const adminProfile = adminProfileSnapshot.data();

    if (adminProfile?.isAdmin !== true) {
      return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
    }

    const body = (await request.json()) as ReviewModerationRequestBody;
    const action = body.action;
    const reviewId = body.reviewId?.trim() ?? "";
    const note = body.note?.trim() ?? "";

    if ((action !== "hide" && action !== "restore") || !reviewId) {
      return NextResponse.json({ ok: false, error: "Invalid review moderation request." }, { status: 400 });
    }

    const reviewRef = firestore.collection("orderReviews").doc(reviewId);
    const reviewSnapshot = await reviewRef.get();
    const review = reviewSnapshot.data();

    if (!reviewSnapshot.exists || !review) {
      return NextResponse.json({ ok: false, error: "Review could not be found." }, { status: 404 });
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const previousState = typeof review.moderationState === "string" ? review.moderationState : "visible";
    const nextState = action === "hide" ? "hidden" : "visible";

    const batch = firestore.batch();
    batch.update(reviewRef, {
      moderationState: nextState,
      moderationNote: note,
      moderatedAt: now,
      moderatedBy: decoded.uid,
      moderatedByLabel: label,
      updatedAt: now
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: action === "hide" ? "review_hidden" : "review_restored",
      targetCollection: "orderReviews",
      targetId: reviewId,
      targetTitle: reviewTitle(review, reviewId),
      note,
      previousModerationState: previousState,
      nextModerationState: nextState,
      createdAt: now
    });

    await batch.commit();

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Review moderation failed."
      },
      { status: 500 }
    );
  }
}
