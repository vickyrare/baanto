import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type SupportNoteTargetType = "order" | "listing" | "conversation";

type SupportNoteRequestBody = {
  targetType?: SupportNoteTargetType;
  targetId?: string;
  targetLabel?: string;
  note?: string;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function adminLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.handle === "string" && profile.handle)
    || (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

function targetCollection(targetType: SupportNoteTargetType) {
  if (targetType === "order") {
    return "sellerOrders";
  }

  return targetType === "listing" ? "listings" : "conversations";
}

function targetIdField(targetType: SupportNoteTargetType) {
  if (targetType === "order") {
    return "targetOrderId";
  }

  return targetType === "listing" ? "targetListingId" : "targetConversationId";
}

function auditAction(targetType: SupportNoteTargetType) {
  if (targetType === "order") {
    return "order_support_note_added";
  }

  return targetType === "listing" ? "listing_support_note_added" : "conversation_support_note_added";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:support-notes", "adminMutation");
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

    const body = (await request.json()) as SupportNoteRequestBody;
    const targetType = body.targetType;
    const targetId = stringValue(body.targetId);
    const targetLabel = stringValue(body.targetLabel);
    const note = stringValue(body.note);

    if ((targetType !== "order" && targetType !== "listing" && targetType !== "conversation") || !targetId || !note) {
      return NextResponse.json({ ok: false, error: "Invalid support note request." }, { status: 400 });
    }

    const targetRef = firestore.collection(targetCollection(targetType)).doc(targetId);
    const targetSnapshot = await targetRef.get();
    if (!targetSnapshot.exists) {
      return NextResponse.json({ ok: false, error: "Support note target could not be found." }, { status: 404 });
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const resolvedTargetLabel =
      targetLabel
      || (typeof targetSnapshot.data()?.title === "string" ? targetSnapshot.data()?.title : "")
      || (typeof targetSnapshot.data()?.orderId === "string" ? targetSnapshot.data()?.orderId : "")
      || (typeof targetSnapshot.data()?.listingTitle === "string" ? targetSnapshot.data()?.listingTitle : "")
      || targetId;
    const idField = targetIdField(targetType);
    const batch = firestore.batch();

    const noteRef = firestore.collection("adminSupportNotes").doc();
    batch.set(noteRef, {
      targetType,
      [idField]: targetId,
      targetLabel: resolvedTargetLabel,
      adminId: decoded.uid,
      adminLabel: label,
      category: `${targetType}_support_note`,
      note,
      createdAt: now
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: auditAction(targetType),
      targetCollection: targetCollection(targetType),
      targetId,
      targetTitle: resolvedTargetLabel,
      note,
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
        error: error instanceof Error ? error.message : "Support note could not be saved."
      },
      { status: 500 }
    );
  }
}
