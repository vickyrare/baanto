import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type ModerationAction = "clear" | "hide";

type ModerationRequestBody = {
  action?: unknown;
  listingId?: unknown;
  resolutionNote?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isModerationAction(value: unknown): value is ModerationAction {
  return value === "clear" || value === "hide";
}

function adminLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.handle === "string" && profile.handle)
    || (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:moderation", "adminMutation");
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

    const body = (await request.json()) as ModerationRequestBody;
    const action = body.action;
    const listingId = stringValue(body.listingId);
    const resolutionNote = stringValue(body.resolutionNote);

    if (!isModerationAction(action) || !listingId) {
      return NextResponse.json({ ok: false, error: "Invalid moderation request." }, { status: 400 });
    }

    const listingRef = firestore.collection("listings").doc(listingId);
    const listingSnapshot = await listingRef.get();
    const listing = listingSnapshot.data();

    if (!listingSnapshot.exists || !listing) {
      return NextResponse.json({ ok: false, error: "Listing could not be found." }, { status: 404 });
    }

    const openReportsSnapshot = await firestore
      .collection("listingReports")
      .where("listingId", "==", listingId)
      .where("status", "==", "open")
      .get();

    const batch = firestore.batch();
    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);

    if (action === "clear") {
      batch.update(listingRef, {
        status: listing.status === "sold" ? "sold" : "active",
        moderationState: "clear",
        moderationNote: "",
        moderationAppealNote: "",
        updatedAt: now
      });
    } else {
      batch.update(listingRef, {
        status: "draft",
        moderationState: "hidden",
        moderationNote: resolutionNote,
        updatedAt: now
      });
    }

    openReportsSnapshot.docs.forEach((reportDoc) => {
      batch.update(reportDoc.ref, {
        status: "reviewed",
        reviewedAt: now,
        updatedAt: now,
        resolutionNote,
        moderationAction: action === "hide" ? "hidden" : "reviewed",
        reviewedBy: decoded.uid,
        reviewedByLabel: label
      });
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: action === "hide"
        ? "listing_hidden"
        : openReportsSnapshot.size > 0
          ? "listing_reports_cleared"
          : "listing_restored",
      targetCollection: "listings",
      targetId: listingId,
      targetTitle: typeof listing.title === "string" ? listing.title : "Listing",
      note: resolutionNote,
      reportCount: openReportsSnapshot.size,
      previousStatus: listing.status ?? "",
      previousModerationState: listing.moderationState ?? "",
      createdAt: now
    });

    await batch.commit();

    return NextResponse.json({
      ok: true,
      reportCount: openReportsSnapshot.size
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Moderation action failed."
      },
      { status: 500 }
    );
  }
}
