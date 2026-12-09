import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminLabel, bearerToken, stringValue, userLabel } from "@/lib/admin-api";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type AdminRoleRequestBody = {
  userId?: unknown;
  isAdmin?: unknown;
  note?: unknown;
};

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:roles", "adminMutation");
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

    const body = (await request.json()) as AdminRoleRequestBody;
    const userId = stringValue(body.userId);
    const nextIsAdmin = body.isAdmin;
    const note = stringValue(body.note);

    if (!userId || typeof nextIsAdmin !== "boolean") {
      return NextResponse.json({ ok: false, error: "Invalid role management request." }, { status: 400 });
    }

    if (userId === decoded.uid && nextIsAdmin === false) {
      return NextResponse.json({ ok: false, error: "Admins cannot remove their own admin access." }, { status: 400 });
    }

    const userRef = firestore.collection("users").doc(userId);
    const userSnapshot = await userRef.get();
    const userProfile = userSnapshot.data();

    if (!userSnapshot.exists || !userProfile) {
      return NextResponse.json({ ok: false, error: "User could not be found." }, { status: 404 });
    }

    const previousIsAdmin = userProfile.isAdmin === true;
    if (previousIsAdmin === nextIsAdmin) {
      return NextResponse.json({ ok: false, error: "User already has that role." }, { status: 400 });
    }

    if (!nextIsAdmin) {
      const adminsSnapshot = await firestore.collection("users").where("isAdmin", "==", true).limit(2).get();
      if (adminsSnapshot.size <= 1) {
        return NextResponse.json({ ok: false, error: "Cannot remove the last admin." }, { status: 400 });
      }
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const targetLabel = userLabel(userProfile, userId);
    const batch = firestore.batch();

    batch.update(userRef, {
      isAdmin: nextIsAdmin,
      adminRoleUpdatedAt: now,
      adminRoleUpdatedBy: decoded.uid,
      adminRoleUpdatedByLabel: label,
      updatedAt: now
    });

    const noteRef = firestore.collection("adminSupportNotes").doc();
    batch.set(noteRef, {
      targetUserId: userId,
      targetUserLabel: targetLabel,
      adminId: decoded.uid,
      adminLabel: label,
      category: "admin_role",
      note: note || (nextIsAdmin ? "Admin access granted." : "Admin access removed."),
      previousIsAdmin,
      nextIsAdmin,
      createdAt: now
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: nextIsAdmin ? "admin_role_granted" : "admin_role_removed",
      targetCollection: "users",
      targetId: userId,
      targetTitle: targetLabel,
      note: note || (nextIsAdmin ? "Admin access granted." : "Admin access removed."),
      previousIsAdmin,
      nextIsAdmin,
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
        error: error instanceof Error ? error.message : "Admin role update failed."
      },
      { status: 500 }
    );
  }
}
