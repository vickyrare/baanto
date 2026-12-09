import type { DocumentData } from "firebase/firestore";
import { sampleListings, type Listing, type ProductVariant, type ProductVariantOption } from "@/lib/mock-data";

const defaultStyle = "general-merchandise" satisfies Listing["coverStyle"];

const stylePalettes: Record<Listing["coverStyle"], [string, string]> = {
  activewear: ["#0f766e", "#22c55e"],
  "artisan-collectibles": ["#5f0f40", "#9a031e"],
  "auto-accessories": ["#c23b22", "#f18f01"],
  "auto-electronics": ["#1f2d56", "#0e7c86"],
  "auto-parts": ["#701f57", "#ff6b6b"],
  "beauty-wellness": ["#1f2235", "#7c1224"],
  "books-media-learning": ["#5b4b8a", "#8b5cf6"],
  "business-office": ["#2d3142", "#4f5d75"],
  "collectibles-premium": ["#5f0f40", "#9a031e"],
  "computers-office-tech": ["#2d3142", "#4f5d75"],
  "digital-product": ["#4d7c0f", "#84cc16"],
  "electronics-gadgets": ["#1f2d56", "#0e7c86"],
  "fashion-accessories": ["#0081a7", "#00afb9"],
  "garden-outdoor-living": ["#24634c", "#d88b32"],
  "general-merchandise": ["#c23b22", "#f18f01"],
  "handmade-goods": ["#c23b22", "#f18f01"],
  "home-goods": ["#c23b22", "#f18f01"],
  "kitchen-dining": ["#5b4b8a", "#8b5cf6"],
  "office-electronics": ["#1f2d56", "#0e7c86"],
  "office-supplies": ["#701f57", "#ff6b6b"],
  "outdoor-electronics": ["#1f2d56", "#0e7c86"],
  "outdoor-travel": ["#24634c", "#d88b32"],
  "parts-accessories": ["#701f57", "#ff6b6b"],
  "parts-tools": ["#701f57", "#ff6b6b"],
  "personal-care": ["#c23b22", "#f18f01"],
  "premium-goods": ["#5f0f40", "#9a031e"],
  "software-license": ["#2d3142", "#4f5d75"],
  "sports-fitness": ["#0f766e", "#22c55e"],
  "template-learning-resource": ["#5b4b8a", "#8b5cf6"],
  "toys-games": ["#c23b22", "#f18f01"]
};

const legacyStyleMap: Record<string, Listing["coverStyle"]> = {
  action: "general-merchandise",
  adventure: "outdoor-travel",
  arcade: "general-merchandise",
  fighting: "parts-tools",
  horror: "beauty-wellness",
  platformer: "fashion-accessories",
  quest: "outdoor-travel",
  racing: "electronics-gadgets",
  roleplaying: "collectibles-premium",
  shooter: "business-office",
  simulation: "digital-product",
  space: "business-office",
  sports: "sports-fitness",
  strategy: "books-media-learning"
};

const placeholderItemSpecifics = new Set(["brand", "size", "material", "warranty", "compatibility"]);

export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildListingSlug(title: string) {
  const root = slugify(title) || "ecommerce-item";
  return `${root}-${Date.now().toString(36).slice(-5)}`;
}

export function getListingPalette(coverStyle: Listing["coverStyle"]) {
  return stylePalettes[coverStyle] ?? stylePalettes[defaultStyle];
}

function normalizeRotation(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? ((Math.round(value) % 360) + 360) % 360
    : 0;
}

export function getOrderedListingImages(listing: Pick<Listing, "primaryImageUrl" | "imageUrls">) {
  const primary = listing.primaryImageUrl.trim();
  const gallery = listing.imageUrls.filter((url) => url.trim().length > 0);

  if (!primary) {
    return gallery;
  }

  return [primary, ...gallery.filter((url) => url !== primary)];
}

export function getOrderedListingImageEntries(
  listing: Pick<Listing, "primaryImageUrl" | "imageUrls" | "imageRotations" | "mediumImageUrls" | "thumbnailImageUrls">
) {
  const orderedImages = getOrderedListingImages(listing);
  const galleryRotations = listing.imageRotations;

  return orderedImages.map((url) => {
    const originalIndex = listing.imageUrls.indexOf(url);
    return {
      url,
      mediumUrl: originalIndex >= 0 ? listing.mediumImageUrls?.[originalIndex] || url : url,
      thumbnailUrl: originalIndex >= 0 ? listing.thumbnailImageUrls?.[originalIndex] || url : url,
      rotationDegrees: normalizeRotation(originalIndex >= 0 ? galleryRotations[originalIndex] : 0)
    };
  });
}

function fallbackListing(index: number) {
  return sampleListings[index % sampleListings.length];
}

function normalizeItemSpecifics(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .filter((item) => !placeholderItemSpecifics.has(item.toLowerCase()));
}

function normalizeMetric(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

export function normalizeListing(
  id: string,
  data: DocumentData | Partial<Listing>,
  index = 0
): Listing {
  const fallback = fallbackListing(index);
  const rawCoverStyle = typeof data.coverStyle === "string" ? data.coverStyle : "";
  const title = typeof data.title === "string" && data.title.trim() ? data.title : fallback.title;
  const coverStyle =
    rawCoverStyle in stylePalettes
      ? (rawCoverStyle as Listing["coverStyle"])
      : legacyStyleMap[rawCoverStyle] ?? fallback.coverStyle;
  const colors: [string, string] =
    Array.isArray(data.colors) &&
    data.colors.length === 2 &&
    typeof data.colors[0] === "string" &&
    typeof data.colors[1] === "string"
      ? [data.colors[0], data.colors[1]]
      : fallback.colors;
  const imageUrls = Array.isArray(data.imageUrls)
    ? data.imageUrls.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : fallback.imageUrls;
  const mediumImageUrls = Array.isArray((data as Record<string, unknown>).mediumImageUrls)
    ? ((data as Record<string, unknown>).mediumImageUrls as unknown[]).map((item, index) =>
        typeof item === "string" && item.trim().length > 0 ? item : imageUrls[index] ?? ""
      )
    : imageUrls;
  const thumbnailImageUrls = Array.isArray((data as Record<string, unknown>).thumbnailImageUrls)
    ? ((data as Record<string, unknown>).thumbnailImageUrls as unknown[]).map((item, index) =>
        typeof item === "string" && item.trim().length > 0 ? item : mediumImageUrls[index] ?? imageUrls[index] ?? ""
      )
    : mediumImageUrls;
  const imageRotations = Array.isArray(data.imageRotations)
    ? imageUrls.map((_, index) => normalizeRotation(data.imageRotations?.[index]))
    : imageUrls.map((_, index) => normalizeRotation(fallback.imageRotations[index]));
  const variantOptions = Array.isArray(data.variantOptions)
    ? data.variantOptions
        .map((option) => {
          if (
            !option ||
            typeof option !== "object" ||
            typeof (option as Record<string, unknown>).name !== "string" ||
            !Array.isArray((option as Record<string, unknown>).values)
          ) {
            return null;
          }

          return {
            name: ((option as Record<string, unknown>).name as string).trim(),
            values: ((option as Record<string, unknown>).values as unknown[])
              .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
              .map((value) => value.trim())
          };
        })
        .filter((option): option is ProductVariantOption => Boolean(option?.name && option.values.length))
    : [];
  const variants = Array.isArray(data.variants)
    ? data.variants
        .map((variant) => {
          if (
            !variant ||
            typeof variant !== "object" ||
            typeof (variant as Record<string, unknown>).id !== "string" ||
            typeof (variant as Record<string, unknown>).optionValues !== "object" ||
            (variant as Record<string, unknown>).optionValues === null
          ) {
            return null;
          }

          const optionValues = Object.fromEntries(
            Object.entries((variant as Record<string, unknown>).optionValues as Record<string, unknown>)
              .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim().length > 0)
              .map(([name, value]) => [name, value.trim()])
          );
          const quantityValue = (variant as Record<string, unknown>).quantity;
          const priceValue = (variant as Record<string, unknown>).price;
          const statusValue = (variant as Record<string, unknown>).status;

          return {
            id: ((variant as Record<string, unknown>).id as string).trim(),
            optionValues,
            quantity:
              typeof quantityValue === "number" && Number.isFinite(quantityValue)
                ? Math.max(0, Math.floor(quantityValue))
                : 0,
            status:
              statusValue === "disabled" || statusValue === "out_of_stock" || statusValue === "active"
                ? statusValue
                : "active",
            ...(typeof (variant as Record<string, unknown>).sku === "string"
              ? { sku: (variant as Record<string, unknown>).sku as string }
              : {}),
            ...(typeof priceValue === "number" && Number.isFinite(priceValue) ? { price: priceValue } : {}),
            ...(typeof (variant as Record<string, unknown>).compareAtPrice === "number"
              ? { compareAtPrice: (variant as Record<string, unknown>).compareAtPrice as number }
              : {}),
            ...(typeof (variant as Record<string, unknown>).imageUrl === "string"
              ? { imageUrl: (variant as Record<string, unknown>).imageUrl as string }
              : {})
          };
        })
        .filter((variant): variant is ProductVariant => Boolean(variant?.id && Object.keys(variant.optionValues).length))
    : [];
  const primaryImageUrl =
    typeof data.primaryImageUrl === "string" && data.primaryImageUrl.trim().length > 0
      ? data.primaryImageUrl
      : imageUrls[0] ?? fallback.primaryImageUrl;
  const sellerLocation =
    typeof (data as Record<string, unknown>).sellerLocation === "string"
      ? ((data as Record<string, unknown>).sellerLocation as string)
      : "";
  const savedCount = normalizeMetric((data as Record<string, unknown>).savedCount);
  const cartAddCount = normalizeMetric((data as Record<string, unknown>).cartAddCount);
  const orderCount = normalizeMetric((data as Record<string, unknown>).orderCount);
  const calculatedPopularScore = savedCount * 2 + cartAddCount * 3 + orderCount * 5;
  const popularScore = normalizeMetric((data as Record<string, unknown>).popularScore) || calculatedPopularScore;

  return {
    id,
    sellerId: typeof data.sellerId === "string" && data.sellerId.trim() ? data.sellerId : fallback.sellerId,
    sellerEmail: typeof data.sellerEmail === "string" && data.sellerEmail.trim() ? data.sellerEmail : fallback.sellerEmail,
    slug: typeof data.slug === "string" && data.slug.trim() ? data.slug : slugify(title),
    title,
    category: typeof data.category === "string" && data.category.trim() ? data.category : fallback.category,
    condition:
      typeof data.condition === "string" && data.condition.trim() ? data.condition : fallback.condition,
    price: typeof data.price === "number" ? data.price : fallback.price,
    quantity:
      typeof data.quantity === "number" && Number.isFinite(data.quantity)
        ? Math.max(0, Math.floor(data.quantity))
        : fallback.quantity,
    sellerName:
      typeof data.sellerName === "string" && data.sellerName.trim() ? data.sellerName : fallback.sellerName,
    sellerHandle:
      typeof data.sellerHandle === "string" && data.sellerHandle.trim()
        ? data.sellerHandle
        : fallback.sellerHandle,
    sellerRating: typeof data.sellerRating === "number" ? data.sellerRating : fallback.sellerRating,
    location:
      sellerLocation.trim()
        ? sellerLocation
        : typeof data.location === "string" && data.location.trim()
          ? data.location
          : fallback.location,
    description:
      typeof data.description === "string" && data.description.trim()
        ? data.description
        : fallback.description,
    itemSpecifics: normalizeItemSpecifics(data.itemSpecifics, fallback.itemSpecifics),
    shipping: typeof data.shipping === "string" && data.shipping.trim() ? data.shipping : fallback.shipping,
    postageCost:
      typeof data.postageCost === "number" && Number.isFinite(data.postageCost) && data.postageCost >= 0
        ? Math.round(data.postageCost * 100) / 100
        : fallback.postageCost,
    localPickup: data.localPickup === true,
    pickupInstructions:
      typeof data.pickupInstructions === "string" ? data.pickupInstructions.trim().slice(0, 1000) : "",
    status: data.status === "draft" || data.status === "sold" || data.status === "active"
      ? data.status
      : fallback.status,
    moderationState:
      data.moderationState === "hidden" ||
      data.moderationState === "appealed" ||
      data.moderationState === "clear"
        ? data.moderationState
        : fallback.moderationState,
    moderationNote:
      typeof data.moderationNote === "string" ? data.moderationNote : fallback.moderationNote,
    moderationAppealNote:
      typeof data.moderationAppealNote === "string"
        ? data.moderationAppealNote
        : fallback.moderationAppealNote,
    coverStyle,
    colors,
    primaryImageUrl,
    imageUrls,
    mediumImageUrls,
    thumbnailImageUrls,
    imageRotations,
    savedCount,
    cartAddCount,
    orderCount,
    popularScore,
    variantOptions,
    variants
  };
}
