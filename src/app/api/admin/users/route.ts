import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type UserAdminAction = "set_status" | "add_note";
type UserAccountStatus = "active" | "restricted" | "suspended";

type UserAdminRequestBody = {
  action?: unknown;
  userId?: unknown;
  status?: unknown;
  note?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isUserAdminAction(value: unknown): value is UserAdminAction {
  return value === "set_status" || value === "add_note";
}

function adminLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.handle === "string" && profile.handle)
    || (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

function userLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

function isValidStatus(value: unknown): value is UserAccountStatus {
  return value === "active" || value === "restricted" || value === "suspended";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:users", "adminMutation");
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

    const body = (await request.json()) as UserAdminRequestBody;
    const action = body.action;
    const userId = stringValue(body.userId);
    const note = stringValue(body.note);

    if (!isUserAdminAction(action) || !userId) {
      return NextResponse.json({ ok: false, error: "Invalid admin user request." }, { status: 400 });
    }

    if (userId === decoded.uid && action === "set_status" && body.status !== "active") {
      return NextResponse.json({ ok: false, error: "Admins cannot restrict their own account." }, { status: 400 });
    }

    if (action === "add_note" && !note) {
      return NextResponse.json({ ok: false, error: "Support note is required." }, { status: 400 });
    }

    if (action === "set_status" && !isValidStatus(body.status)) {
      return NextResponse.json({ ok: false, error: "Invalid account status." }, { status: 400 });
    }

    const userRef = firestore.collection("users").doc(userId);
    const userSnapshot = await userRef.get();
    const userProfile = userSnapshot.data();

    if (!userSnapshot.exists || !userProfile) {
      return NextResponse.json({ ok: false, error: "User could not be found." }, { status: 404 });
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const targetLabel = userLabel(userProfile, userId);
    const batch = firestore.batch();

    if (action === "set_status") {
      const previousStatus = typeof userProfile.accountStatus === "string" ? userProfile.accountStatus : "active";
      const nextStatus = body.status;
      const restrictionPatch =
        nextStatus === "active"
          ? {
              accountStatus: "active",
              restrictionReason: "",
              restrictedAt: FieldValue.delete(),
              restrictedBy: FieldValue.delete(),
              restrictedByLabel: FieldValue.delete(),
              updatedAt: now
            }
          : {
              accountStatus: nextStatus,
              restrictionReason: note,
              restrictedAt: now,
              restrictedBy: decoded.uid,
              restrictedByLabel: label,
              updatedAt: now
            };

      batch.update(userRef, restrictionPatch);

      const noteRef = firestore.collection("adminSupportNotes").doc();
      batch.set(noteRef, {
        targetUserId: userId,
        targetUserLabel: targetLabel,
        adminId: decoded.uid,
        adminLabel: label,
        category: "user_status",
        note: note || `Account status changed to ${nextStatus}.`,
        previousStatus,
        nextStatus,
        createdAt: now
      });

      const auditRef = firestore.collection("adminAuditLogs").doc();
      batch.set(auditRef, {
        adminId: decoded.uid,
        adminLabel: label,
        action: "user_status_updated",
        targetCollection: "users",
        targetId: userId,
        targetTitle: targetLabel,
        note: note || `Account status changed from ${previousStatus} to ${nextStatus}.`,
        previousStatus,
        nextStatus,
        createdAt: now
      });
    } else {
      const noteRef = firestore.collection("adminSupportNotes").doc();
      batch.set(noteRef, {
        targetUserId: userId,
        targetUserLabel: targetLabel,
        adminId: decoded.uid,
        adminLabel: label,
        category: "support_note",
        note,
        createdAt: now
      });

      const auditRef = firestore.collection("adminAuditLogs").doc();
      batch.set(auditRef, {
        adminId: decoded.uid,
        adminLabel: label,
        action: "user_support_note_added",
        targetCollection: "users",
        targetId: userId,
        targetTitle: targetLabel,
        note,
        createdAt: now
      });
    }

    await batch.commit();

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Admin user action failed."
      },
      { status: 500 }
    );
  }
}
