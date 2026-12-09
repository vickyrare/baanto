import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";

type CartRequestBody = {
  action?: "add" | "remove" | "update";
  listingId?: unknown;
  variantId?: unknown;
  cartItemId?: unknown;
  quantity?: unknown;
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

function positiveInteger(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.floor(value))
    : 1;
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:cart", "cartMutation");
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
      "api:cart:user-device",
      decoded.uid,
      "cartMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as CartRequestBody;
    const action = body.action;
    const listingId = stringValue(body.listingId);
    const variantId = stringValue(body.variantId);
    const firestore = adminDb();

    if (
      (action !== "add" && action !== "remove" && action !== "update") ||
      !listingId
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid cart request." },
        { status: 400 },
      );
    }

    if (action === "remove") {
      const cartItemId = stringValue(body.cartItemId);
      const cartItemRef = cartItemId
        ? firestore.collection("cartItems").doc(cartItemId)
        : null;
      const cartItemSnapshot = cartItemRef ? await cartItemRef.get() : null;

      if (
        cartItemRef &&
        cartItemSnapshot?.exists &&
        cartItemSnapshot.data()?.userId === decoded.uid
      ) {
        await cartItemRef.delete();
        return NextResponse.json({ ok: true });
      }

      const existingItems = await firestore
        .collection("cartItems")
        .where("userId", "==", decoded.uid)
        .where("listingId", "==", listingId)
        .limit(10)
        .get();
      const batch = firestore.batch();
      existingItems.docs.forEach((cartItemDoc) =>
        batch.delete(cartItemDoc.ref),
      );
      await batch.commit();
      return NextResponse.json({ ok: true });
    }

    if (action === "update") {
      const cartItemId = stringValue(body.cartItemId);
      const cartItemRef = cartItemId
        ? firestore.collection("cartItems").doc(cartItemId)
        : null;
      const cartItemSnapshot = cartItemRef ? await cartItemRef.get() : null;

      if (
        !cartItemRef ||
        !cartItemSnapshot?.exists ||
        cartItemSnapshot.data()?.userId !== decoded.uid
      ) {
        return NextResponse.json(
          { ok: false, error: "Cart item could not be found." },
          { status: 404 },
        );
      }

      const listingSnapshot = await firestore
        .collection("listings")
        .doc(listingId)
        .get();
      const listing = listingSnapshot.data();
      const variants = Array.isArray(listing?.variants) ? listing.variants : [];
      const variant = variantId
        ? variants.find((item) => item?.id === variantId)
        : null;
      const listingQuantity =
        typeof listing?.quantity === "number" &&
        Number.isFinite(listing.quantity)
          ? Math.floor(listing.quantity)
          : 0;
      const availableStock =
        variant &&
        typeof variant.quantity === "number" &&
        Number.isFinite(variant.quantity)
          ? Math.floor(variant.quantity)
          : listingQuantity;

      if (
        !listingSnapshot.exists ||
        listing?.status !== "active" ||
        availableStock <= 0
      ) {
        return NextResponse.json(
          { ok: false, error: "This item is currently out of stock." },
          { status: 400 },
        );
      }

      const availableQuantity = Math.max(1, availableStock);
      const quantity = Math.min(
        positiveInteger(body.quantity),
        availableQuantity,
      );

      await cartItemRef.update({
        quantity,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({ ok: true, quantity });
    }

    const listingSnapshot = await firestore
      .collection("listings")
      .doc(listingId)
      .get();
    const listing = listingSnapshot.data();
    const variants = Array.isArray(listing?.variants) ? listing.variants : [];
    const variant = variantId
      ? variants.find((item) => item?.id === variantId)
      : null;
    const quantity =
      typeof listing?.quantity === "number" && Number.isFinite(listing.quantity)
        ? Math.floor(listing.quantity)
        : 0;
    const availableStock =
      variant &&
      typeof variant.quantity === "number" &&
      Number.isFinite(variant.quantity)
        ? Math.floor(variant.quantity)
        : quantity;

    if (variants.length > 0 && (!variantId || !variant)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Choose a product option before adding this item.",
        },
        { status: 400 },
      );
    }

    if (
      !listingSnapshot.exists ||
      listing?.status !== "active" ||
      availableStock <= 0
    ) {
      return NextResponse.json(
        { ok: false, error: "This item is currently out of stock." },
        { status: 400 },
      );
    }

    if (listing?.sellerId === decoded.uid) {
      return NextResponse.json(
        { ok: false, error: "You cannot add your own listing to the cart." },
        { status: 400 },
      );
    }

    let existingItemQuery = firestore
      .collection("cartItems")
      .where("userId", "==", decoded.uid)
      .where("listingId", "==", listingId);
    if (variantId) {
      existingItemQuery = existingItemQuery.where("variantId", "==", variantId);
    }
    const existingItem = await existingItemQuery.limit(1).get();

    if (!existingItem.empty) {
      return NextResponse.json({
        ok: true,
        cartDocId: existingItem.docs[0].id,
      });
    }

    const cartItemRef = await firestore.collection("cartItems").add({
      userId: decoded.uid,
      listingId,
      variantId: variantId || "",
      variantLabel: variant
        ? Object.entries((variant.optionValues ?? {}) as Record<string, string>)
            .map(([name, value]) => `${name}: ${value}`)
            .join(" · ")
        : "",
      quantity: 1,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (appConfig.features.featuredProducts) {
      await listingSnapshot.ref.update({
        cartAddCount: FieldValue.increment(1),
        popularScore: FieldValue.increment(3),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json({ ok: true, cartDocId: cartItemRef.id });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Could not update cart.",
      },
      { status: 500 },
    );
  }
}
