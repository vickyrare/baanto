import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type DocumentData } from "firebase-admin/firestore";
import { enforceAppCheck } from "@/lib/app-check";
import { ecommerceCategoryOptions } from "@/lib/categories";
import { adminDb } from "@/lib/firebase/admin";
import { getListingPalette } from "@/lib/listings";
import type { Listing, ProductVariant, ProductVariantOption } from "@/lib/mock-data";
import { normalizeProductTypeForCategory } from "@/lib/product-types";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { hasSellerAccess } from "@/lib/seller-access";

type ListingAction = "set_status" | "delete" | "appeal" | "create" | "update" | "update_inventory";

type ListingRequestBody = {
  action?: ListingAction;
  listingId?: unknown;
  listing?: unknown;
  status?: unknown;
  moderationAppealNote?: unknown;
  price?: unknown;
  quantity?: unknown;
  variants?: unknown;
};

type ListingPayload = {
  title: string;
  slug: string;
  category: string;
  condition: string;
  price: number;
  quantity: number;
  sellerEmail: string;
  sellerName: string;
  sellerHandle: string;
  sellerLocation: string;
  location: string;
  description: string;
  itemSpecifics: string[];
  shipping: string;
  postageCost: number;
  localPickup: boolean;
  pickupInstructions: string;
  status: Listing["status"];
  coverStyle: Listing["coverStyle"];
  colors: [string, string];
  primaryImageUrl: string;
  imageUrls: string[];
  mediumImageUrls: string[];
  thumbnailImageUrls: string[];
  imageRotations: number[];
  variantOptions: ProductVariantOption[];
  variants: ProductVariant[];
};

const validStatuses = new Set<Listing["status"]>(["active", "draft", "sold"]);
const validConditions = new Set(["Used", "Good", "Like New", "New"]);

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

function integerValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : Number.NaN;
}

function stringList(value: unknown, limit = 20) {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, limit)
    : [];
}

function normalizeImageRotations(imageUrls: string[], value: unknown) {
  const rotations = Array.isArray(value) ? value : [];
  return imageUrls.map((_, index) => {
    const rotation = rotations[index];
    return typeof rotation === "number" && Number.isFinite(rotation) ? ((Math.round(rotation) % 360) + 360) % 360 : 0;
  });
}

function normalizeVariantOptions(value: unknown): ProductVariantOption[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((option) => {
      if (!option || typeof option !== "object") return null;
      const data = option as Record<string, unknown>;
      const name = stringValue(data.name);
      const values = stringList(data.values, 50);
      return name && values.length ? { name, values: Array.from(new Set(values)) } : null;
    })
    .filter((option): option is ProductVariantOption => Boolean(option))
    .slice(0, 4);
}

function normalizeVariants(value: unknown): ProductVariant[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((variant): ProductVariant | null => {
      if (!variant || typeof variant !== "object") return null;
      const data = variant as Record<string, unknown>;
      const id = stringValue(data.id);
      const rawOptionValues = data.optionValues;
      if (!id || !rawOptionValues || typeof rawOptionValues !== "object") return null;

      const optionValues = Object.fromEntries(
        Object.entries(rawOptionValues as Record<string, unknown>)
          .map(([name, optionValue]) => [stringValue(name), stringValue(optionValue)] as const)
          .filter(([name, optionValue]) => name && optionValue),
      );
      const quantity = integerValue(data.quantity);
      const price = numberValue(data.price);
      if (!Object.keys(optionValues).length || !Number.isFinite(quantity) || !Number.isFinite(price) || price < 0) {
        return null;
      }
      const rawStatus = stringValue(data.status);
      const status: ProductVariant["status"] =
        rawStatus === "disabled" ? "disabled" : quantity > 0 ? "active" : "out_of_stock";

      return {
        id,
        optionValues,
        price,
        quantity,
        status,
        imageUrl: stringValue(data.imageUrl),
        ...(stringValue(data.sku) ? { sku: stringValue(data.sku) } : {}),
      };
    })
    .filter((variant): variant is ProductVariant => variant !== null)
    .slice(0, 100);
}

function normalizeListingPayload(value: unknown): ListingPayload | string {
  if (!value || typeof value !== "object") return "Invalid listing details.";
  const data = value as Record<string, unknown>;
  const title = stringValue(data.title);
  const description = stringValue(data.description);
  const shipping = stringValue(data.shipping);
  const location = stringValue(data.location || data.sellerLocation);
  const slug = stringValue(data.slug);
  const category = stringValue(data.category);
  const condition = stringValue(data.condition);
  const price = numberValue(data.price);
  const quantity = integerValue(data.quantity);
  const postageCost = numberValue(data.postageCost);
  const localPickup = data.localPickup === true;
  const pickupInstructions = stringValue(data.pickupInstructions).slice(0, 1000);
  const status = stringValue(data.status) as Listing["status"];
  const imageUrls = stringList(data.imageUrls, 10);
  const mediumImageUrls = stringList(data.mediumImageUrls, 10).slice(0, imageUrls.length);
  const thumbnailImageUrls = stringList(data.thumbnailImageUrls, 10).slice(0, imageUrls.length);
  const variants = normalizeVariants(data.variants);
  const listingQuantity = variants.length ? variants.reduce((total, variant) => total + variant.quantity, 0) : quantity;
  const listingPrice = variants.length ? Math.min(...variants.map((variant) => variant.price ?? price)) : price;

  if (!title || !description || !shipping || !location || !slug) return "Fill in title, description, shipping, and location.";
  if (!ecommerceCategoryOptions.some((option) => option === category)) return "Choose a valid category.";
  if (!validConditions.has(condition)) return "Choose a valid condition.";
  if (!Number.isFinite(listingPrice) || listingPrice < 0) return "Enter a valid price.";
  if (!Number.isFinite(listingQuantity) || listingQuantity < 0) return "Enter a valid quantity.";
  if (!Number.isFinite(postageCost) || postageCost < 0) return "Enter a valid postage cost.";
  if (!validStatuses.has(status)) return "Invalid listing status.";
  if (status === "active" && listingQuantity < 1) return "Active listings need at least 1 item available.";

  const coverStyle = normalizeProductTypeForCategory(category, stringValue(data.coverStyle) as Listing["coverStyle"]);

  return {
    title,
    slug,
    category,
    condition,
    price: listingPrice,
    quantity: listingQuantity,
    sellerEmail: stringValue(data.sellerEmail),
    sellerName: stringValue(data.sellerName),
    sellerHandle: stringValue(data.sellerHandle),
    sellerLocation: location,
    location,
    description,
    itemSpecifics: stringList(data.itemSpecifics, 20),
    shipping,
    postageCost,
    localPickup,
    pickupInstructions,
    status: listingQuantity > 0 ? status : status === "draft" ? "draft" : "sold",
    coverStyle,
    colors: getListingPalette(coverStyle),
    primaryImageUrl: stringValue(data.primaryImageUrl) || imageUrls[0] || "",
    imageUrls,
    mediumImageUrls: imageUrls.map((url, index) => mediumImageUrls[index] || url),
    thumbnailImageUrls: imageUrls.map((url, index) => thumbnailImageUrls[index] || mediumImageUrls[index] || url),
    imageRotations: normalizeImageRotations(imageUrls, data.imageRotations),
    variantOptions: normalizeVariantOptions(data.variantOptions),
    variants,
  };
}

function profileField(profile: DocumentData | undefined, key: string) {
  return stringValue(profile?.[key]);
}

function sellerIdentity(
  decoded: { email?: unknown; name?: unknown },
  profile: DocumentData | undefined,
) {
  const email = profileField(profile, "email") || stringValue(decoded.email);
  const name =
    profileField(profile, "displayName") ||
    stringValue(decoded.name) ||
    (email ? email.split("@")[0] : "Seller");
  const handle = profileField(profile, "handle") || (email ? email.split("@")[0] : "seller");
  return { email, name, handle };
}

function normalizeInventoryPayload(body: ListingRequestBody) {
  const variants = normalizeVariants(body.variants);
  const totalQuantity = variants.length ? variants.reduce((total, variant) => total + variant.quantity, 0) : integerValue(body.quantity);
  const lowestPrice = variants.length ? Math.min(...variants.map((variant) => variant.price ?? 0)) : numberValue(body.price);

  if (!Number.isFinite(lowestPrice) || lowestPrice < 0) return "Enter a valid price.";
  if (!Number.isFinite(totalQuantity) || totalQuantity < 0) return "Enter a valid quantity.";

  return { variants, totalQuantity, lowestPrice };
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:listings", "listingMutation");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) {
      return appCheckLimited;
    }
    const mobileLimited = enforceMobileRateLimit(request, "api:listings:user-device", decoded.uid, "listingMutation");
    if (mobileLimited) {
      return mobileLimited;
    }

    const body = (await request.json()) as ListingRequestBody;
    const action = body.action;
    const listingId = stringValue(body.listingId);

    const firestore = adminDb();
    const profileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
    const profile = profileSnapshot.data();
    const isAdmin = profile?.isAdmin === true;
    const seller = sellerIdentity(decoded, profile);
    if (!hasSellerAccess(profile)) {
      return NextResponse.json({ ok: false, error: "Seller access is required." }, { status: 403 });
    }

    if (action === "create") {
      const listingPayload = normalizeListingPayload(body.listing);
      if (typeof listingPayload === "string") {
        return NextResponse.json({ ok: false, error: listingPayload }, { status: 400 });
      }

      const listingRef = await firestore.collection("listings").add({
        ...listingPayload,
        sellerId: decoded.uid,
        sellerEmail: seller.email,
        sellerName: seller.name,
        sellerHandle: seller.handle,
        moderationState: "clear",
        moderationNote: "",
        moderationAppealNote: "",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ ok: true, listingId: listingRef.id });
    }

    if (!listingId) {
      return NextResponse.json({ ok: false, error: "Invalid listing request." }, { status: 400 });
    }

    const listingRef = firestore.collection("listings").doc(listingId);
    const listingSnapshot = await listingRef.get();
    const listing = listingSnapshot.data();

    if (!listingSnapshot.exists || !listing) {
      return NextResponse.json({ ok: false, error: "Listing could not be found." }, { status: 404 });
    }

    if (listing.sellerId !== decoded.uid && !isAdmin) {
      return NextResponse.json({ ok: false, error: "You cannot update this listing." }, { status: 403 });
    }

    if (action === "delete") {
      await listingRef.delete();
      return NextResponse.json({ ok: true });
    }

    if (action === "appeal") {
      const appealNote = stringValue(body.moderationAppealNote) || "Seller requested another review.";
      await listingRef.update({
        moderationState: "appealed",
        moderationAppealNote: appealNote,
        updatedAt: FieldValue.serverTimestamp()
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "update") {
      const listingPayload = normalizeListingPayload(body.listing);
      if (typeof listingPayload === "string") {
        return NextResponse.json({ ok: false, error: listingPayload }, { status: 400 });
      }

      await listingRef.update({
        ...listingPayload,
        sellerId: listing.sellerId,
        sellerEmail: seller.email || stringValue(listing.sellerEmail),
        sellerName: seller.name || stringValue(listing.sellerName),
        sellerHandle: seller.handle || stringValue(listing.sellerHandle),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ ok: true, listingId });
    }

    if (action === "update_inventory") {
      const inventoryPayload = normalizeInventoryPayload(body);
      if (typeof inventoryPayload === "string") {
        return NextResponse.json({ ok: false, error: inventoryPayload }, { status: 400 });
      }
      const status = inventoryPayload.totalQuantity > 0 ? (listing.status === "sold" ? "active" : listing.status) : "sold";
      await listingRef.update({
        price: inventoryPayload.lowestPrice,
        quantity: inventoryPayload.totalQuantity,
        variants: inventoryPayload.variants,
        status,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ ok: true, quantity: inventoryPayload.totalQuantity, status });
    }

    if (action !== "set_status") {
      return NextResponse.json({ ok: false, error: "Invalid listing request." }, { status: 400 });
    }

    const nextStatus = stringValue(body.status);
    if (nextStatus !== "active" && nextStatus !== "draft" && nextStatus !== "sold") {
      return NextResponse.json({ ok: false, error: "Invalid listing status." }, { status: 400 });
    }

    const quantity =
      typeof listing.quantity === "number" && Number.isFinite(listing.quantity)
        ? Math.max(0, Math.floor(listing.quantity))
        : 0;
    if (nextStatus === "active" && quantity <= 0) {
      return NextResponse.json({ ok: false, error: "Increase quantity before reactivating this listing." }, { status: 400 });
    }

    await listingRef.update({
      status: nextStatus,
      quantity: nextStatus === "sold" ? 0 : quantity,
      updatedAt: FieldValue.serverTimestamp()
    });

    return NextResponse.json({ ok: true, quantity: nextStatus === "sold" ? 0 : quantity });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Listing could not be updated."
      },
      { status: 500 }
    );
  }
}
