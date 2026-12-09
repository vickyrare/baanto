import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { reportReasons } from "@/lib/moderation";
import { enforceRateLimit } from "@/lib/rate-limit";

type ReportRequestBody = {
  listingId?: unknown;
  reason?: unknown;
  note?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:reports", "reportMutation");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const body = (await request.json()) as ReportRequestBody;
    const listingId = stringValue(body.listingId);
    const reason = stringValue(body.reason);
    const note = stringValue(body.note);

    if (!listingId || !reportReasons.includes(reason as (typeof reportReasons)[number])) {
      return NextResponse.json({ ok: false, error: "Select a valid report reason." }, { status: 400 });
    }

    const firestore = adminDb();
    const listingSnapshot = await firestore.collection("listings").doc(listingId).get();
    const listing = listingSnapshot.data();

    if (!listingSnapshot.exists || !listing) {
      return NextResponse.json({ ok: false, error: "Listing could not be found." }, { status: 404 });
    }

    if (stringValue(listing.sellerId) === decoded.uid) {
      return NextResponse.json({ ok: false, error: "You cannot report your own listing." }, { status: 400 });
    }

    await firestore.collection("listingReports").add({
      listingId,
      listingSlug: stringValue(listing.slug),
      listingTitle: stringValue(listing.title) || `${appConfig.name} listing`,
      sellerId: stringValue(listing.sellerId),
      reporterId: decoded.uid,
      reason,
      note,
      status: "open",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Could not submit report."
      },
      { status: 500 }
    );
  }
}
