import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminLabel, bearerToken, stringValue, userLabel } from "@/lib/admin-api";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type SellerRoleRequestBody = {
  userId?: unknown;
  isSeller?: unknown;
  note?: unknown;
};

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:seller-role", "adminMutation");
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

    const body = (await request.json()) as SellerRoleRequestBody;
    const userId = stringValue(body.userId);
    const nextIsSeller = body.isSeller;
    const note = stringValue(body.note);

    if (!userId || typeof nextIsSeller !== "boolean") {
      return NextResponse.json({ ok: false, error: "Invalid seller role request." }, { status: 400 });
    }

    const userRef = firestore.collection("users").doc(userId);
    const userSnapshot = await userRef.get();
    const userProfile = userSnapshot.data();

    if (!userSnapshot.exists || !userProfile) {
      return NextResponse.json({ ok: false, error: "User could not be found." }, { status: 404 });
    }

    const previousIsSeller = userProfile.isSeller === true;
    if (previousIsSeller === nextIsSeller) {
      return NextResponse.json({ ok: false, error: "User already has that seller role." }, { status: 400 });
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const targetLabel = userLabel(userProfile, userId);
    const batch = firestore.batch();

    batch.update(userRef, {
      isSeller: nextIsSeller,
      sellerRoleUpdatedAt: now,
      sellerRoleUpdatedBy: decoded.uid,
      sellerRoleUpdatedByLabel: label,
      sellerActivatedAt: nextIsSeller ? now : userProfile.sellerActivatedAt ?? null,
      sellerActivatedBy: nextIsSeller ? decoded.uid : userProfile.sellerActivatedBy ?? "",
      updatedAt: now
    });

    let hiddenListingCount = 0;
    if (!nextIsSeller) {
      const listingsSnapshot = await firestore
        .collection("listings")
        .where("sellerId", "==", userId)
        .where("status", "==", "active")
        .limit(450)
        .get();

      listingsSnapshot.docs.forEach((listingDoc) => {
        hiddenListingCount += 1;
        batch.update(listingDoc.ref, {
          status: "draft",
          hiddenBecauseSellerRoleRemoved: true,
          hiddenAt: now,
          updatedAt: now
        });
      });
    }

    const supportNoteRef = firestore.collection("adminSupportNotes").doc();
    batch.set(supportNoteRef, {
      targetUserId: userId,
      targetUserLabel: targetLabel,
      adminId: decoded.uid,
      adminLabel: label,
      category: "seller_role",
      note: note || (nextIsSeller ? "Seller access granted." : "Seller access removed."),
      previousIsSeller,
      nextIsSeller,
      hiddenListingCount,
      createdAt: now
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: nextIsSeller ? "seller_role_granted" : "seller_role_removed",
      targetCollection: "users",
      targetId: userId,
      targetTitle: targetLabel,
      note: note || (nextIsSeller ? "Seller access granted." : "Seller access removed."),
      previousIsSeller,
      nextIsSeller,
      hiddenListingCount,
      createdAt: now
    });

    await batch.commit();

    return NextResponse.json({ ok: true, hiddenListingCount });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Seller role update failed."
      },
      { status: 500 }
    );
  }
}
