import { NextResponse, type NextRequest } from "next/server";
import { ecommerceCategoryOptions } from "@/lib/categories";
import { adminDb } from "@/lib/firebase/admin";
import { encodePageCursor, decodePageCursor, pageSize } from "@/lib/page-cursor";
import { enforceRateLimit } from "@/lib/rate-limit";

const conditions = new Set(["Used", "Good", "Like New", "New"]);
const sorts = new Set(["best-match", "price-low", "price-high", "newly-listed"]);

function values(params: URLSearchParams, key: string, allowed: Set<string>) {
  return Array.from(new Set(params.getAll(key).flatMap((value) => value.split(",")).map((value) => value.trim()).filter((value) => allowed.has(value))));
}

function searchMatches(data: Record<string, unknown>, search: string) {
  if (!search) return true;
  const haystack = [data.title, data.category, data.condition, data.sellerName, data.sellerHandle, data.location, data.sellerLocation, data.description, ...(Array.isArray(data.itemSpecifics) ? data.itemSpecifics : [])]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  return search.toLowerCase().split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

function priceMatches(price: unknown, filters: string[]) {
  if (!filters.length) return true;
  if (typeof price !== "number") return false;
  return filters.some((filter) => filter === "under-34" ? price < 34 : filter === "34-60" ? price >= 34 && price <= 60 : price > 60);
}

function deliveryMatches(data: Record<string, unknown>, filters: string[]) {
  if (!filters.length) return true;
  const text = [data.shipping, data.description, ...(Array.isArray(data.itemSpecifics) ? data.itemSpecifics : [])]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  return filters.every((filter) => {
    if (filter === "free-postage") return data.postageCost === 0 || /free|included|no extra postage/.test(text);
    if (filter === "local-pickup") return data.localPickup === true;
    return /24 hours|same-day|same day|instant delivery/.test(text);
  });
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "api:browse", "standardRead");
  if (limited) return limited;

  const params = request.nextUrl.searchParams;
  const category = values(params, "category", new Set(ecommerceCategoryOptions));
  const condition = values(params, "condition", conditions);
  const price = values(params, "price", new Set(["under-34", "34-60", "over-60"]));
  const delivery = values(params, "delivery", new Set(["free-postage", "local-pickup", "dispatch-24"]));
  const sort = sorts.has(params.get("sort") ?? "") ? params.get("sort")! : "best-match";
  const search = (params.get("q") ?? "").trim().slice(0, 100);
  const limit = pageSize(params.get("limit"));
  const cursor = decodePageCursor(params.get("cursor"));
  if (params.get("cursor") && !cursor) return NextResponse.json({ ok: false, error: "Invalid page cursor." }, { status: 400 });
  const scope = JSON.stringify({ category, condition, price, delivery, sort, search });
  if (cursor && cursor.scope !== scope) {
    return NextResponse.json({ ok: false, error: "Page cursor does not match this search." }, { status: 400 });
  }

  const firestore = adminDb();
  let query: FirebaseFirestore.Query = firestore.collection("listings").where("status", "==", "active");
  if (sort === "price-low") query = query.orderBy("price", "asc");
  else if (sort === "price-high") query = query.orderBy("price", "desc");
  else if (sort === "newly-listed") query = query.orderBy("createdAt", "desc");
  else query = query.orderBy("title", "asc");
  query = query.orderBy("__name__", "asc");

  if (cursor) {
    const cursorSnapshot = await firestore.collection("listings").doc(cursor.id).get();
    if (!cursorSnapshot.exists) return NextResponse.json({ ok: false, error: "Page cursor has expired." }, { status: 400 });
    query = query.startAfter(cursorSnapshot);
  }

  // A bounded scan lets text and multi-select filters remain available until a search index is introduced.
  const snapshot = await query.limit(Math.min(100, limit * 4) + 1).get();
  const filtered = snapshot.docs.filter((doc) => {
    const data = doc.data();
    return (!category.length || category.includes(String(data.category ?? "")))
      && (!condition.length || condition.includes(String(data.condition ?? "")))
      && priceMatches(data.price, price)
      && deliveryMatches(data, delivery)
      && searchMatches(data, search);
  });
  const page = filtered.slice(0, limit);
  const scannedLast = snapshot.docs.at(-1);
  const hasMore = snapshot.docs.length > Math.min(100, limit * 4) || (page.length === limit && filtered.length > limit);
  return NextResponse.json({
    ok: true,
    items: page.map((doc) => ({ id: doc.id, ...doc.data() })),
    nextCursor: hasMore && scannedLast ? encodePageCursor({ id: scannedLast.id, scope }) : null,
    hasMore,
  });
}
