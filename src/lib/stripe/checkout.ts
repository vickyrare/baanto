import { doc, getDoc } from "firebase/firestore/lite";
import { appConfig } from "@/lib/app-config";
import { validateCouponForItems, type AppliedCoupon } from "@/lib/coupons";
import { adminDb } from "@/lib/firebase/admin";
import { getServerFirestore } from "@/lib/firebase/server-client";
import { normalizeListing } from "@/lib/listings";
import type { Listing } from "@/lib/mock-data";
import { getDeliveryChoices, type DeliveryOption } from "@/lib/orders";
import { selectedVariant } from "@/lib/variants";

export type StripeCheckoutItem = {
  listingId: string;
  variantId?: string;
  quantity: number;
  deliveryOption: DeliveryOption;
};

type StripeSessionResponse = {
  id: string;
  url?: string | null;
  amount_total?: number | null;
  payment_status?: string;
  status?: string;
  metadata?: Record<string, string> | null;
};

export type StripeOrderPaymentItem = {
  title: string;
  quantity: number;
  price: number;
  deliveryLabel: string;
  deliveryFee: number;
};

function stripeSecretKey() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is not configured.");
  }

  return key;
}

function stripeCurrency() {
  return (process.env.STRIPE_CURRENCY || "aud").toLowerCase();
}

function stripeUnitAmount(value: number) {
  return Math.max(0, Math.round(value * 100));
}

function cents(value: number) {
  return Math.max(0, Math.round(value * 100));
}

function normalizeCheckoutItem(value: unknown): StripeCheckoutItem | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const item = value as Partial<StripeCheckoutItem>;
  if (typeof item.listingId !== "string" || !item.listingId.trim()) {
    return null;
  }

  const quantity =
    typeof item.quantity === "number" && Number.isFinite(item.quantity)
      ? Math.max(1, Math.floor(item.quantity))
      : 1;
  const deliveryOption =
    item.deliveryOption === "express" ||
    item.deliveryOption === "pickup" ||
    item.deliveryOption === "digital"
      ? item.deliveryOption
      : "standard";

  const variantId = typeof item.variantId === "string" ? item.variantId.trim() : "";
  return {
    listingId: item.listingId,
    ...(variantId ? { variantId } : {}),
    quantity,
    deliveryOption
  };
}

export function normalizeCheckoutItems(value: unknown) {
  return Array.isArray(value)
    ? value.map(normalizeCheckoutItem).filter((item): item is StripeCheckoutItem => Boolean(item))
    : [];
}

async function getActiveListing(listingId: string, index: number) {
  const snapshot = await getDoc(doc(getServerFirestore(), "listings", listingId));
  if (!snapshot.exists()) {
    throw new Error("One of the items in your cart is no longer available.");
  }

  const listing = normalizeListing(snapshot.id, snapshot.data(), index);
  if (listing.status !== "active" || listing.quantity <= 0) {
    throw new Error(`"${listing.title}" is no longer available.`);
  }

  return listing;
}

function checkoutLineItems(
  items: Array<{ listing: Listing; variantId?: string; quantity: number; deliveryOption: DeliveryOption }>,
  appliedCoupon: AppliedCoupon | null
) {
  const productLines = items.map(({ listing, variantId, quantity, deliveryOption }) => {
    const variantSelection = selectedVariant(listing, variantId);
    const delivery =
      getDeliveryChoices(listing).find((choice) => choice.option === deliveryOption) ??
      getDeliveryChoices(listing)[0];

    return {
      listing,
      quantity,
      variantLabel: variantSelection.label,
      delivery,
      itemTotalCents: cents(variantSelection.price * quantity)
    };
  });

  const discountAllocations = new Map<number, number>();
  for (const application of appliedCoupon?.applications ?? []) {
    const indexes = productLines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => line.listing.sellerId === application.sellerId && line.itemTotalCents > 0);
    const subtotalCents = indexes.reduce((sum, { line }) => sum + line.itemTotalCents, 0);
    let remainingDiscountCents = Math.min(cents(application.discountAmount), subtotalCents);

    indexes.forEach(({ line, index }, lineIndex) => {
      const allocation = lineIndex === indexes.length - 1
        ? remainingDiscountCents
        : Math.min(
            remainingDiscountCents,
            Math.floor((cents(application.discountAmount) * line.itemTotalCents) / Math.max(subtotalCents, 1))
          );
      discountAllocations.set(index, allocation);
      remainingDiscountCents -= allocation;
    });
  }

  return productLines.flatMap(({ listing, quantity, variantLabel, delivery, itemTotalCents }, index) => {
    const adjustedItemTotalCents = Math.max(0, itemTotalCents - (discountAllocations.get(index) ?? 0));
    const lineItems = adjustedItemTotalCents > 0
      ? [
          {
            quantity: 1,
            price_data: {
              currency: stripeCurrency(),
              unit_amount: adjustedItemTotalCents,
              product_data: {
                name: `${variantLabel ? `${listing.title} (${variantLabel})` : listing.title}${quantity > 1 ? ` x ${quantity}` : ""}`,
                description: `${listing.category} · ${listing.condition}`,
                images: listing.primaryImageUrl ? [listing.primaryImageUrl] : undefined
              }
            }
          }
        ]
      : [];

    if (delivery?.fee) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: stripeCurrency(),
          unit_amount: stripeUnitAmount(delivery.fee),
          product_data: {
            name: `${delivery.label} for ${listing.title}`,
            description: delivery.detail,
            images: undefined
          }
        }
      });
    }

    return lineItems;
  });
}

function orderPaymentLineItems(items: StripeOrderPaymentItem[]) {
  return items.flatMap((item) => {
    const lineItems = [
      {
        quantity: item.quantity,
        price_data: {
          currency: stripeCurrency(),
          unit_amount: stripeUnitAmount(item.price),
          product_data: {
            name: item.title,
            description: `${appConfig.name} pay-later order balance`
          }
        }
      }
    ];

    if (item.deliveryFee) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: stripeCurrency(),
          unit_amount: stripeUnitAmount(item.deliveryFee),
          product_data: {
            name: `${item.deliveryLabel} for ${item.title}`,
            description: "Postage"
          }
        }
      });
    }

    return lineItems;
  });
}

export async function createStripeCheckoutSession(params: {
  items: StripeCheckoutItem[];
  origin: string;
  userId?: string;
  couponCode?: string;
  pendingCheckoutId?: string;
  successUrl?: string;
  cancelUrl?: string;
}) {
  if (!params.items.length) {
    throw new Error("Your cart is empty.");
  }

  const listings = await Promise.all(
    params.items.map(async (item, index) => ({
      item,
      listing: await getActiveListing(item.listingId, index)
    }))
  );

  for (const { item, listing } of listings) {
    const variantSelection = selectedVariant(listing, item.variantId);
    if ((listing.variants ?? []).length > 0 && (!item.variantId || !variantSelection.variant)) {
      throw new Error(`Choose an option for "${listing.title}" before checkout.`);
    }

    if (variantSelection.quantity < item.quantity) {
      throw new Error(`"${listing.title}" does not have enough stock for checkout.`);
    }

    if (!getDeliveryChoices(listing).some((choice) => choice.option === item.deliveryOption)) {
      throw new Error(`"${listing.title}" does not offer the selected delivery method.`);
    }
  }

  const appliedCoupon = params.couponCode
    ? await validateCouponForItems({
        firestore: adminDb(),
        code: params.couponCode,
        items: listings.map(({ item, listing }) => {
          const variantSelection = selectedVariant(listing, item.variantId);
          return {
            sellerId: listing.sellerId,
            sellerName: listing.sellerName,
            price: variantSelection.price,
            quantity: item.quantity
          };
        })
      })
    : null;

  const lineItems = checkoutLineItems(
    listings.map(({ item, listing }) => ({
      listing,
      variantId: item.variantId,
      quantity: item.quantity,
      deliveryOption: item.deliveryOption
    })),
    appliedCoupon
  );

  if (!lineItems.length) {
    throw new Error("This coupon covers the full order. Place the order with pay later instead.");
  }

  const body = {
    mode: "payment",
    line_items: lineItems,
    metadata: {
      userId: params.userId ?? "",
      listingIds: params.items.map((item) => item.listingId).join(","),
      couponCode: appliedCoupon?.code ?? "",
      pendingCheckoutId: params.pendingCheckoutId ?? ""
    },
    success_url: params.successUrl ?? `${params.origin}/cart?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: params.cancelUrl ?? `${params.origin}/cart?checkout=cancelled`
  };

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(flattenStripeBody(body))
  });

  const session = (await response.json()) as StripeSessionResponse & { error?: { message?: string } };
  if (!response.ok) {
    throw new Error(session.error?.message || "Stripe checkout could not be started.");
  }

  if (!session.url) {
    throw new Error("Stripe checkout did not return a payment link.");
  }

  return session;
}

export async function createStripeOrderPaymentSession(params: {
  orderId: string;
  sellerOrderIds: string[];
  items: StripeOrderPaymentItem[];
  origin: string;
  userId: string;
  successUrl?: string;
  cancelUrl?: string;
}) {
  if (!params.items.length) {
    throw new Error("Order has no payable items.");
  }

  const body = {
    mode: "payment",
    line_items: orderPaymentLineItems(params.items),
    metadata: {
      userId: params.userId,
      orderId: params.orderId,
      sellerOrderIds: params.sellerOrderIds.join(","),
      paymentPurpose: "pay_later_order"
    },
    success_url:
      params.successUrl ??
      `${params.origin}/account/orders?payment=success&session_id={CHECKOUT_SESSION_ID}&order_id=${encodeURIComponent(params.orderId)}`,
    cancel_url:
      params.cancelUrl ??
      `${params.origin}/account/orders?payment=cancelled&order_id=${encodeURIComponent(params.orderId)}`
  };

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(flattenStripeBody(body))
  });

  const session = (await response.json()) as StripeSessionResponse & { error?: { message?: string } };
  if (!response.ok) {
    throw new Error(session.error?.message || "Stripe checkout could not be started.");
  }

  if (!session.url) {
    throw new Error("Stripe checkout did not return a payment link.");
  }

  return session;
}

export async function retrieveStripeCheckoutSession(sessionId: string) {
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${sessionId}`, {
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`
    }
  });

  const session = (await response.json()) as StripeSessionResponse & { error?: { message?: string } };
  if (!response.ok) {
    throw new Error(session.error?.message || "Stripe checkout session could not be loaded.");
  }

  return session;
}

function flattenStripeBody(value: unknown, prefix?: string): Record<string, string> {
  if (value === undefined || value === null) {
    return {};
  }

  if (Array.isArray(value)) {
    return value.reduce<Record<string, string>>(
      (result, item, index) => ({
        ...result,
        ...flattenStripeBody(item, `${prefix}[${index}]`)
      }),
      {}
    );
  }

  if (typeof value === "object") {
    return Object.entries(value).reduce<Record<string, string>>(
      (result, [key, child]) => ({
        ...result,
        ...flattenStripeBody(child, prefix ? `${prefix}[${key}]` : key)
      }),
      {}
    );
  }

  return prefix ? { [prefix]: String(value) } : {};
}
