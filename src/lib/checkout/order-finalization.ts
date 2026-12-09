import { FieldValue } from "firebase-admin/firestore";
import { appConfig } from "@/lib/app-config";
import { validateCouponForItems } from "@/lib/coupons";
import { adminDb } from "@/lib/firebase/admin";
import { normalizeListing } from "@/lib/listings";
import type { Listing } from "@/lib/mock-data";
import { notifyOrderPlaced } from "@/lib/notifications";
import {
  getDeliveryChoices,
  type DeliveryOption,
  type OrderPaymentProvider,
  type OrderPaymentStatus,
} from "@/lib/orders";
import { selectedVariant } from "@/lib/variants";

export type CheckoutItem = {
  listingId?: unknown;
  variantId?: unknown;
  quantity?: unknown;
  deliveryOption?: unknown;
};

export type CheckoutAddress = {
  label?: unknown;
  recipientName?: unknown;
  street1?: unknown;
  street2?: unknown;
  city?: unknown;
  state?: unknown;
  postalCode?: unknown;
  country?: unknown;
  phone?: unknown;
} | null;

export type CheckoutOrderRequest = {
  paymentProvider?: unknown;
  paymentStatus?: unknown;
  stripeCheckoutSessionId?: unknown;
  couponCode?: unknown;
  items?: unknown;
  shippingAddress?: CheckoutAddress;
};

export type CheckoutOrderUser = {
  uid: string;
  email?: string;
};

export type CheckoutOrderResult = {
  ok: true;
  orderId: string;
  buyerEmail: string;
  buyerName: string;
  subtotal: number;
  shippingTotal: number;
  discountTotal: number;
  coupon: Awaited<ReturnType<typeof validateCouponForItems>> | null;
  total: number;
  sellerOrders: Array<{
    sellerId: string;
    sellerEmail: string;
    sellerName: string;
    paymentStatus: OrderPaymentStatus;
    discountTotal: number;
    total: number;
    items: Array<{
      listingId: string;
      variantId: string;
      variantLabel: string;
      title: string;
      sellerId: string;
      sellerEmail: string;
      sellerName: string;
      quantity: number;
      price: number;
      deliveryOption: DeliveryOption;
      deliveryLabel: string;
      deliveryFee: number;
    }>;
  }>;
  alreadyFinalized?: boolean;
};

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function quantityValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

function deliveryValue(value: unknown): DeliveryOption {
  return value === "express" || value === "pickup" || value === "digital" ? value : "standard";
}

function paymentProviderValue(value: unknown): OrderPaymentProvider {
  return value === "pay_later" ? "pay_later" : "stripe";
}

function paymentStatusValue(value: unknown): OrderPaymentStatus {
  return value === "pending" ? "pending" : "paid";
}

function normalizeShippingAddress(address: CheckoutAddress) {
  if (!address) return null;

  return {
    label: stringValue(address.label),
    recipientName: stringValue(address.recipientName),
    street1: stringValue(address.street1),
    street2: stringValue(address.street2),
    city: stringValue(address.city),
    state: stringValue(address.state),
    postalCode: stringValue(address.postalCode),
    country: stringValue(address.country),
    phone: stringValue(address.phone),
  };
}

function profileLabel(profile: FirebaseFirestore.DocumentData | undefined, fallback: string) {
  return stringValue(profile?.displayName) || stringValue(profile?.email) || fallback || `${appConfig.name} buyer`;
}

function existingOrderResult(id: string, data: FirebaseFirestore.DocumentData | undefined) {
  return {
    ok: true,
    orderId: id,
    buyerEmail: stringValue(data?.buyerEmail),
    buyerName: stringValue(data?.buyerName),
    subtotal: typeof data?.subtotal === "number" ? data.subtotal : 0,
    shippingTotal: typeof data?.shippingTotal === "number" ? data.shippingTotal : 0,
    discountTotal: typeof data?.discountTotal === "number" ? data.discountTotal : 0,
    coupon: data?.coupon ?? null,
    total: typeof data?.total === "number" ? data.total : 0,
    sellerOrders: [],
    alreadyFinalized: true,
  } satisfies CheckoutOrderResult;
}

export async function finalizeCheckoutOrder(params: {
  user: CheckoutOrderUser;
  body: CheckoutOrderRequest;
  origin?: string;
  cleanupCart?: boolean;
}): Promise<CheckoutOrderResult> {
  const paymentProvider = paymentProviderValue(params.body.paymentProvider);
  const paymentStatus = paymentStatusValue(params.body.paymentStatus);
  const stripeCheckoutSessionId = stringValue(params.body.stripeCheckoutSessionId);
  const couponCode = stringValue(params.body.couponCode);

  if (paymentProvider === "stripe" && paymentStatus !== "paid") {
    throw new Error("Stripe orders must be paid before order creation.");
  }

  const items = Array.isArray(params.body.items) ? (params.body.items as CheckoutItem[]) : [];
  if (!items.length) throw new Error("Your cart is empty.");

  const firestore = adminDb();
  const profileSnapshot = await firestore.collection("users").doc(params.user.uid).get();
  const profile = profileSnapshot.data();
  const buyerLabel = profileLabel(profile, params.user.email ?? "");
  const buyerEmail = stringValue(profile?.email) || params.user.email || "";
  const shippingAddress = normalizeShippingAddress(params.body.shippingAddress ?? null);

  const listingIds = Array.from(new Set(items.map((item) => stringValue(item.listingId)).filter(Boolean)));
  const listingSnapshots = await Promise.all(
    listingIds.map(async (listingId, index) => {
      const snapshot = await firestore.collection("listings").doc(listingId).get();
      return {
        listingId,
        snapshot,
        listing: snapshot.exists ? normalizeListing(snapshot.id, snapshot.data() ?? {}, index) : null,
      };
    }),
  );
  const listingMap = new Map(listingSnapshots.map((entry) => [entry.listingId, entry]));

  const orderItems = items.map((item) => {
    const listingId = stringValue(item.listingId);
    const variantId = stringValue(item.variantId);
    const entry = listingMap.get(listingId);
    const listing = entry?.listing;
    if (!entry?.snapshot.exists || !listing) throw new Error("One of the items in your cart is no longer available.");
    if (listing.sellerId === params.user.uid) throw new Error("You cannot buy your own listing.");

    const quantity = quantityValue(item.quantity);
    const variantSelection = selectedVariant(listing, variantId);
    if ((listing.variants ?? []).length > 0 && (!variantId || !variantSelection.variant)) {
      throw new Error(`Choose an option for "${listing.title}" before checkout.`);
    }
    const deliveryOption = deliveryValue(item.deliveryOption);
    const delivery = getDeliveryChoices(listing as Listing).find((choice) => choice.option === deliveryOption);
    if (!delivery) {
      throw new Error(`"${listing.title}" does not offer the selected delivery method.`);
    }

    return {
      listingId,
      variantId,
      variantLabel: variantSelection.label,
      title: listing.title,
      sellerId: listing.sellerId,
      sellerEmail: listing.sellerEmail,
      sellerName: listing.sellerName,
      quantity,
      price: variantSelection.price,
      deliveryOption: delivery.option,
      deliveryLabel: delivery.label,
      deliveryFee: delivery.fee,
    };
  });

  const quantityByListing = new Map<string, number>();
  const quantityByListingVariant = new Map<string, number>();
  orderItems.forEach((item) => {
    quantityByListing.set(item.listingId, (quantityByListing.get(item.listingId) ?? 0) + item.quantity);
    if (item.variantId) {
      const key = `${item.listingId}::${item.variantId}`;
      quantityByListingVariant.set(key, (quantityByListingVariant.get(key) ?? 0) + item.quantity);
    }
  });

  const sellerGroups = new Map<string, { sellerName: string; items: typeof orderItems }>();
  orderItems.forEach((item) => {
    const existing = sellerGroups.get(item.sellerId);
    if (existing) existing.items.push(item);
    else sellerGroups.set(item.sellerId, { sellerName: item.sellerName, items: [item] });
  });

  const subtotal = orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shippingTotal = orderItems.reduce((sum, item) => sum + item.deliveryFee, 0);
  const appliedCoupon = couponCode
    ? await validateCouponForItems({
        firestore,
        code: couponCode,
        items: orderItems.map((item) => ({ sellerId: item.sellerId, sellerName: item.sellerName, price: item.price, quantity: item.quantity })),
      })
    : null;
  const discountTotal = appliedCoupon?.discountTotal ?? 0;
  const discountBySeller = new Map(appliedCoupon?.applications.map((application) => [application.sellerId, application.discountAmount]) ?? []);
  const total = Math.max(0, subtotal + shippingTotal - discountTotal);
  const orderRef = firestore.collection("orders").doc();
  const finalizationLockRef = stripeCheckoutSessionId
    ? firestore.collection("stripeCheckoutFinalizations").doc(stripeCheckoutSessionId)
    : null;
  const sellerOrderRefs = Array.from(sellerGroups.entries()).map(([sellerId, group]) => ({
    ref: firestore.collection("sellerOrders").doc(),
    sellerId,
    group,
  }));
  let finalizedOrder: CheckoutOrderResult | null = null;

  await firestore.runTransaction(async (transaction) => {
    if (finalizationLockRef) {
      const lockSnapshot = await transaction.get(finalizationLockRef);
      if (lockSnapshot.exists) {
        const lock = lockSnapshot.data() ?? {};
        const finalizedOrderId = stringValue(lock.orderId);
        if (finalizedOrderId) {
          const finalizedOrderSnapshot = await transaction.get(firestore.collection("orders").doc(finalizedOrderId));
          finalizedOrder = existingOrderResult(finalizedOrderSnapshot.id, finalizedOrderSnapshot.data());
          return;
        }
        throw new Error("This checkout is already being finalized.");
      }
    }

    for (const { listingId, snapshot } of listingSnapshots) {
      const currentSnapshot = await transaction.get(snapshot.ref);
      if (!currentSnapshot.exists) throw new Error("One of the items in your cart is no longer available.");

      const listing = currentSnapshot.data() as Partial<Listing>;
      const variants = Array.isArray(listing.variants) ? listing.variants : [];
      const currentQuantity = typeof listing.quantity === "number" && Number.isFinite(listing.quantity) ? Math.max(0, Math.floor(listing.quantity)) : 0;
      const requestedQuantity = quantityByListing.get(listingId) ?? 0;
      const nextVariants = variants.map((variant) => {
        const requestedVariantQuantity = quantityByListingVariant.get(`${listingId}::${variant.id}`) ?? 0;
        if (!requestedVariantQuantity) return variant;
        const variantQuantity = typeof variant.quantity === "number" && Number.isFinite(variant.quantity) ? Math.max(0, Math.floor(variant.quantity)) : 0;
        if (variantQuantity < requestedVariantQuantity) {
          throw new Error(`"${stringValue(listing.title) || "This item"}" no longer has enough stock for checkout.`);
        }
        const nextVariantQuantity = variantQuantity - requestedVariantQuantity;
        return { ...variant, quantity: nextVariantQuantity, status: nextVariantQuantity === 0 ? "out_of_stock" : (variant.status ?? "active") };
      });

      if (listing.status !== "active" || currentQuantity < requestedQuantity) {
        throw new Error(`"${stringValue(listing.title) || "This item"}" no longer has enough stock for checkout.`);
      }

      const nextQuantity = currentQuantity - requestedQuantity;
      transaction.update(currentSnapshot.ref, {
        quantity: nextQuantity,
        ...(appConfig.features.featuredProducts ? { orderCount: FieldValue.increment(requestedQuantity), popularScore: FieldValue.increment(requestedQuantity * 5) } : {}),
        ...(variants.length ? { variants: nextVariants } : {}),
        status: nextQuantity === 0 ? "sold" : "active",
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    transaction.set(orderRef, {
      userId: params.user.uid,
      buyerEmail,
      buyerName: buyerLabel,
      status: "placed",
      paymentProvider,
      paymentStatus,
      ...(stripeCheckoutSessionId ? { stripeCheckoutSessionId } : {}),
      subtotal,
      shippingTotal,
      discountTotal,
      coupon: appliedCoupon,
      total,
      items: orderItems,
      shippingAddress,
      createdAt: FieldValue.serverTimestamp(),
    });

    if (finalizationLockRef) {
      transaction.set(finalizationLockRef, {
        stripeCheckoutSessionId,
        orderId: orderRef.id,
        userId: params.user.uid,
        status: "finalized",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    for (const { ref, sellerId, group } of sellerOrderRefs) {
      const sellerSubtotal = group.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const sellerShippingTotal = group.items.reduce((sum, item) => sum + item.deliveryFee, 0);
      const sellerDiscountTotal = discountBySeller.get(sellerId) ?? 0;
      transaction.set(ref, {
        orderId: orderRef.id,
        buyerId: params.user.uid,
        buyerEmail,
        buyerLabel,
        sellerId,
        sellerEmail: group.items.find((item) => item.sellerEmail)?.sellerEmail || "",
        sellerName: group.sellerName,
        dispatchNote: "",
        trackingNumber: "",
        status: "placed",
        paymentProvider,
        paymentStatus,
        ...(stripeCheckoutSessionId ? { stripeCheckoutSessionId } : {}),
        subtotal: sellerSubtotal,
        shippingTotal: sellerShippingTotal,
        discountTotal: sellerDiscountTotal,
        coupon: appliedCoupon
          ? { code: appliedCoupon.code, applications: appliedCoupon.applications.filter((application) => application.sellerId === sellerId) }
          : null,
        total: Math.max(0, sellerSubtotal + sellerShippingTotal - sellerDiscountTotal),
        buyerShippingAddress: shippingAddress,
        items: group.items.map((item) => ({
          listingId: item.listingId,
          variantId: item.variantId,
          variantLabel: item.variantLabel,
          title: item.title,
          sellerId: item.sellerId,
          sellerEmail: item.sellerEmail,
          sellerName: item.sellerName,
          quantity: item.quantity,
          price: item.price,
          deliveryOption: item.deliveryOption,
          deliveryLabel: item.deliveryLabel,
          deliveryFee: item.deliveryFee,
        })),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        statusUpdatedAt: FieldValue.serverTimestamp(),
      });
    }
  });

  if (finalizedOrder) return finalizedOrder;

  if (params.cleanupCart !== false) {
    const cartSnapshots = await Promise.all(
      listingIds.map((listingId) => firestore.collection("cartItems").where("userId", "==", params.user.uid).where("listingId", "==", listingId).get()),
    );
    const cleanupBatch = firestore.batch();
    cartSnapshots.flatMap((snapshot) => snapshot.docs).forEach((cartDoc) => cleanupBatch.delete(cartDoc.ref));
    await cleanupBatch.commit();
  }

  const sellerOrders = sellerOrderRefs.map(({ sellerId, group }) => {
    const sellerSubtotal = group.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const sellerShippingTotal = group.items.reduce((sum, item) => sum + item.deliveryFee, 0);
    const sellerDiscountTotal = discountBySeller.get(group.items[0]?.sellerId ?? "") ?? 0;
    return {
      sellerId,
      sellerEmail: group.items.find((item) => item.sellerEmail)?.sellerEmail || "",
      sellerName: group.sellerName,
      paymentStatus,
      discountTotal: sellerDiscountTotal,
      total: Math.max(0, sellerSubtotal + sellerShippingTotal - sellerDiscountTotal),
      items: group.items,
    };
  });

  await notifyOrderPlaced({
    orderId: orderRef.id,
    buyerId: params.user.uid,
    buyerEmail,
    buyerName: buyerLabel,
    paymentStatus,
    total,
    sellerOrders,
    appUrl: params.origin || "",
  }).catch(() => undefined);

  return { ok: true, orderId: orderRef.id, buyerEmail, buyerName: buyerLabel, subtotal, shippingTotal, discountTotal, coupon: appliedCoupon, total, sellerOrders } satisfies CheckoutOrderResult;
}
