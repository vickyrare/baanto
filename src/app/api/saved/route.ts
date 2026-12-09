import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";

type SavedRequestBody = {
  action?: "save" | "unsave";
  listingId?: unknown;
  savedDocId?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:saved", "cartMutation");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json(
        { ok: false, error: "Please sign in to continue." },
        { status: 401 },
      );
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) {
      return appCheckLimited;
    }
    const mobileLimited = enforceMobileRateLimit(
      request,
      "api:saved:user-device",
      decoded.uid,
      "cartMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as SavedRequestBody;
    const action = body.action;
    const listingId = stringValue(body.listingId);
    const firestore = adminDb();

    if ((action !== "save" && action !== "unsave") || !listingId) {
      return NextResponse.json(
        { ok: false, error: "Invalid saved item request." },
        { status: 400 },
      );
    }

    if (action === "unsave") {
      const savedDocId = stringValue(body.savedDocId);
      const savedRef = savedDocId
        ? firestore.collection("savedListings").doc(savedDocId)
        : null;
      const savedSnapshot = savedRef ? await savedRef.get() : null;

      if (
        savedRef &&
        savedSnapshot?.exists &&
        savedSnapshot.data()?.userId === decoded.uid
      ) {
        await savedRef.delete();
        return NextResponse.json({ ok: true });
      }

      const existingItems = await firestore
        .collection("savedListings")
        .where("userId", "==", decoded.uid)
        .where("listingId", "==", listingId)
        .limit(10)
        .get();
      const batch = firestore.batch();
      existingItems.docs.forEach((savedDoc) => batch.delete(savedDoc.ref));
      await batch.commit();
      return NextResponse.json({ ok: true });
    }

    const listingSnapshot = await firestore
      .collection("listings")
      .doc(listingId)
      .get();
    const listing = listingSnapshot.data();

    if (!listingSnapshot.exists || listing?.status !== "active") {
      return NextResponse.json(
        { ok: false, error: "This item is not available to save." },
        { status: 400 },
      );
    }

    const existingItem = await firestore
      .collection("savedListings")
      .where("userId", "==", decoded.uid)
      .where("listingId", "==", listingId)
      .limit(1)
      .get();

    if (!existingItem.empty) {
      return NextResponse.json({
        ok: true,
        savedDocId: existingItem.docs[0].id,
      });
    }

    const savedRef = await firestore.collection("savedListings").add({
      userId: decoded.uid,
      listingId,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (appConfig.features.featuredProducts) {
      await listingSnapshot.ref.update({
        savedCount: FieldValue.increment(1),
        popularScore: FieldValue.increment(2),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json({ ok: true, savedDocId: savedRef.id });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not update saved items.",
      },
      { status: 500 },
    );
  }
}
