import { FieldPath } from "firebase-admin/firestore";
import { NextResponse, type NextRequest } from "next/server";
import { enforceAppCheck } from "@/lib/app-check";
import { adminDb } from "@/lib/firebase/admin";
import { decodePageCursor, encodePageCursor, pageSize } from "@/lib/page-cursor";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { hasSellerAccess } from "@/lib/seller-access";
import { authErrorResponse, requireApiUser } from "@/lib/server-auth";

const feeds = new Set(["buyer-orders", "seller-orders", "seller-listings", "returns"]);
type Feed = "buyer-orders" | "seller-orders" | "seller-listings" | "returns";

function serializable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(serializable);
  if (value && typeof value === "object") {
    if ("toDate" in value && typeof value.toDate === "function") {
      const date = value.toDate() as Date;
      return { seconds: Math.floor(date.getTime() / 1000), nanoseconds: 0 };
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializable(item)]));
  }
  return value;
}

export async function GET(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:mobile-page", "standardRead");
    if (limited) return limited;

    const user = await requireApiUser(request);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:mobile-page:user-device", user.uid, "standardRead");
    if (mobileLimited) return mobileLimited;

    const feed = request.nextUrl.searchParams.get("feed") as Feed | null;
    if (!feed || !feeds.has(feed)) {
      return NextResponse.json({ ok: false, error: "A valid page feed is required." }, { status: 400 });
    }
    const limit = pageSize(request.nextUrl.searchParams.get("limit"), 10, 50);
    const cursor = decodePageCursor(request.nextUrl.searchParams.get("cursor"));
    if (request.nextUrl.searchParams.has("cursor") && !cursor) {
      return NextResponse.json({ ok: false, error: "Invalid page cursor." }, { status: 400 });
    }
    const scope = `${feed}:${user.uid}`;
    if (cursor && cursor.scope !== scope) {
      return NextResponse.json({ ok: false, error: "Page cursor does not match this feed." }, { status: 400 });
    }

    const firestore = adminDb();
    if (feed !== "buyer-orders") {
      const profile = (await firestore.collection("users").doc(user.uid).get()).data();
      if (!hasSellerAccess(profile)) {
        return NextResponse.json({ ok: false, error: "Seller access is required." }, { status: 403 });
      }
    }

    let query: FirebaseFirestore.Query;
    if (feed === "buyer-orders") {
      query = firestore.collection("orders").where("userId", "==", user.uid).orderBy("createdAt", "desc");
    } else if (feed === "seller-orders") {
      query = firestore.collection("sellerOrders").where("sellerId", "==", user.uid).orderBy("createdAt", "desc");
    } else if (feed === "seller-listings") {
      query = firestore.collection("listings").where("sellerId", "==", user.uid).orderBy("updatedAt", "desc");
    } else {
      query = firestore.collection("returnRequests").where("sellerId", "==", user.uid).orderBy("updatedAt", "desc");
    }
    query = query.orderBy(FieldPath.documentId(), "asc");

    if (cursor) {
      const collectionName = feed === "buyer-orders" ? "orders" : feed === "seller-orders" ? "sellerOrders" : feed === "seller-listings" ? "listings" : "returnRequests";
      const cursorSnapshot = await firestore.collection(collectionName).doc(cursor.id).get();
      if (!cursorSnapshot.exists) {
        return NextResponse.json({ ok: false, error: "Page cursor has expired." }, { status: 400 });
      }
      query = query.startAfter(cursorSnapshot);
    }

    const snapshot = await query.limit(limit + 1).get();
    const docs = snapshot.docs.slice(0, limit);
    const hasMore = snapshot.docs.length > limit;
    return NextResponse.json({
      ok: true,
      items: docs.map((doc) => ({ id: doc.id, ...(serializable(doc.data()) as Record<string, unknown>) })),
      nextCursor: hasMore && docs.length ? encodePageCursor({ id: docs.at(-1)!.id, scope }) : null,
      hasMore,
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Page could not be loaded." },
      { status: 400 },
    );
  }
}
