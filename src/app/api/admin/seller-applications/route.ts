import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { adminLabel, bearerToken, stringValue, userLabel } from "@/lib/admin-api";
import { emailShell } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/resend";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type SellerApplicationAdminBody = {
  applicationId?: unknown;
  note?: unknown;
};

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:seller-applications", "adminMutation");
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

    const body = (await request.json()) as SellerApplicationAdminBody;
    const applicationId = stringValue(body.applicationId);
    const note = stringValue(body.note);

    if (!applicationId) {
      return NextResponse.json({ ok: false, error: "Invalid seller application request." }, { status: 400 });
    }

    const applicationRef = firestore.collection("sellerApplications").doc(applicationId);
    const applicationSnapshot = await applicationRef.get();
    const application = applicationSnapshot.data();

    if (!applicationSnapshot.exists || !application) {
      return NextResponse.json({ ok: false, error: "Seller application could not be found." }, { status: 404 });
    }

    if (application.status !== "pending") {
      return NextResponse.json({ ok: false, error: "Seller application has already been reviewed." }, { status: 400 });
    }

    const userId = stringValue(application.userId);
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Seller application is missing a user." }, { status: 400 });
    }

    const userRef = firestore.collection("users").doc(userId);
    const userSnapshot = await userRef.get();
    const userProfile = userSnapshot.data();

    if (!userSnapshot.exists || !userProfile) {
      return NextResponse.json({ ok: false, error: "Applicant profile could not be found." }, { status: 404 });
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const targetLabel = userLabel(userProfile, userId);
    const batch = firestore.batch();

    batch.update(userRef, {
      isSeller: true,
      sellerRoleUpdatedAt: now,
      sellerRoleUpdatedBy: decoded.uid,
      sellerRoleUpdatedByLabel: label,
      sellerActivatedAt: now,
      sellerActivatedBy: decoded.uid,
      updatedAt: now
    });

    batch.update(applicationRef, {
      status: "approved",
      reviewedAt: now,
      reviewedBy: decoded.uid,
      reviewedByLabel: label,
      note,
      updatedAt: now
    });

    const supportNoteRef = firestore.collection("adminSupportNotes").doc();
    batch.set(supportNoteRef, {
      targetUserId: userId,
      targetUserLabel: targetLabel,
      adminId: decoded.uid,
      adminLabel: label,
      category: "seller_application",
      note: note || "Seller application approved.",
      previousIsSeller: userProfile.isSeller === true,
      nextIsSeller: true,
      sellerApplicationId: applicationId,
      createdAt: now
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: "seller_application_approved",
      targetCollection: "sellerApplications",
      targetId: applicationId,
      targetTitle: targetLabel,
      note: note || "Seller application approved.",
      userId,
      createdAt: now
    });

    await batch.commit();

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.headers.get("origin") || "";
    const sellUrl = appUrl ? `${appUrl}/sell` : "";
    const sellerEmail = stringValue(userProfile.email) || stringValue(application.email);
    const emailResult = await sendEmail({
      to: sellerEmail,
      subject: `Your ${appConfig.name} seller account is ready`,
      text: [
        `Hi ${targetLabel},`,
        "",
        `Your seller application was approved. You can now create listings on ${appConfig.name}.`,
        sellUrl ? `Start selling: ${sellUrl}` : ""
      ].filter(Boolean).join("\n"),
      html: emailShell({
        preheader: `Your ${appConfig.name} seller account was approved.`,
        eyebrow: "Seller approved",
        title: "Your seller account is ready",
        intro: `Hi ${targetLabel}, your seller application was approved. You can now create listings on ${appConfig.name}.`,
        action: sellUrl ? { label: "Create a listing", href: sellUrl } : undefined
      })
    });

    return NextResponse.json({ ok: true, emailResult });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Seller application action failed." },
      { status: 500 }
    );
  }
}
