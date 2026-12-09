import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { bearerToken, stringValue, userLabel } from "@/lib/admin-api";
import { emailShell } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/resend";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

function adminNotificationEmail() {
  return process.env.ADMIN_NOTIFICATION_EMAIL || process.env.SUPPORT_EMAIL || "";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:seller-applications", "sellerApplication");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Missing user token." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const firestore = adminDb();
    const userRef = firestore.collection("users").doc(decoded.uid);
    const userSnapshot = await userRef.get();
    const profile = userSnapshot.data();

    if (!userSnapshot.exists || !profile) {
      return NextResponse.json({ ok: false, error: "Profile could not be found." }, { status: 404 });
    }

    if (profile.isSeller === true || profile.isAdmin === true) {
      return NextResponse.json({ ok: false, error: "This account already has seller access." }, { status: 400 });
    }

    const existingSnapshot = await firestore
      .collection("sellerApplications")
      .where("userId", "==", decoded.uid)
      .where("status", "==", "pending")
      .limit(1)
      .get();

    if (!existingSnapshot.empty) {
      return NextResponse.json({ ok: true, applicationId: existingSnapshot.docs[0].id, alreadyPending: true });
    }

    const applicationRef = firestore.collection("sellerApplications").doc();
    const applicantName = userLabel(profile, decoded.uid);
    const applicantEmail = stringValue(profile.email) || decoded.email || "";
    const applicantLocation = stringValue(profile.location);
    const now = FieldValue.serverTimestamp();

    await applicationRef.set({
      userId: decoded.uid,
      displayName: applicantName,
      email: applicantEmail,
      location: applicantLocation,
      status: "pending",
      createdAt: now,
      updatedAt: now
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.headers.get("origin") || "";
    const adminUrl = appUrl ? `${appUrl}/admin/seller-applications` : "";
    const emailResult = await sendEmail({
      to: adminNotificationEmail(),
      subject: `New seller application on ${appConfig.name}`,
      text: [
        `${applicantName} applied for seller access.`,
        "",
        applicantEmail ? `Email: ${applicantEmail}` : "",
        applicantLocation ? `Location: ${applicantLocation}` : "",
        adminUrl ? `Review request: ${adminUrl}` : ""
      ].filter(Boolean).join("\n"),
      html: emailShell({
        preheader: `${applicantName} applied for seller access.`,
        eyebrow: "Seller application",
        title: "New seller request",
        intro: `${applicantName} wants to sell on ${appConfig.name}.`,
        details: [
          { label: "Applicant", value: applicantName },
          { label: "Email", value: applicantEmail || "Not supplied" },
          { label: "Location", value: applicantLocation || "Not supplied" }
        ],
        action: adminUrl ? { label: "Review request", href: adminUrl } : undefined
      })
    });

    return NextResponse.json({ ok: true, applicationId: applicationRef.id, emailResult });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Seller application could not be submitted." },
      { status: 500 }
    );
  }
}
