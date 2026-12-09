import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { notifyOrderUpdated } from "@/lib/notifications";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { retrieveStripeCheckoutSession } from "@/lib/stripe/checkout";

type SellerOrderStatus =
  "placed" | "packed" | "shipped" | "completed" | "cancelled";

type OrderAction =
  "update_status" | "mark_paid" | "dispatch_note" | "tracking" | "cancel";

type OrderRequestBody = {
  action?: OrderAction;
  sellerOrderId?: unknown;
  sellerOrderIds?: unknown;
  orderId?: unknown;
  status?: unknown;
  dispatchNote?: unknown;
  trackingNumber?: unknown;
  stripeCheckoutSessionId?: unknown;
};

const statuses: SellerOrderStatus[] = [
  "placed",
  "packed",
  "shipped",
  "completed",
  "cancelled",
];

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function stringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is string =>
          typeof entry === "string" && entry.trim().length > 0,
      )
    : [];
}

function isStatus(value: unknown): value is SellerOrderStatus {
  return (
    typeof value === "string" && statuses.includes(value as SellerOrderStatus)
  );
}

function canCancel(order: FirebaseFirestore.DocumentData) {
  return (
    (order.status === "placed" || order.status === "packed") &&
    !stringValue(order.trackingNumber)
  );
}

function canFulfill(order: FirebaseFirestore.DocumentData) {
  return (
    order.paymentStatus === "paid" &&
    order.status !== "cancelled" &&
    order.status !== "completed"
  );
}

function isForwardStatus(
  currentStatus: unknown,
  nextStatus: SellerOrderStatus,
) {
  if (currentStatus === nextStatus) {
    return true;
  }

  if (currentStatus === "placed") {
    return (
      nextStatus === "packed" ||
      nextStatus === "shipped" ||
      nextStatus === "completed"
    );
  }

  if (currentStatus === "packed") {
    return nextStatus === "shipped" || nextStatus === "completed";
  }

  return currentStatus === "shipped" && nextStatus === "completed";
}

function notificationKind(
  action: OrderAction,
  status: unknown,
): "status" | "tracking" | "dispatch-note" | "payment" | "cancelled" {
  if (action === "tracking") return "tracking";
  if (action === "dispatch_note") return "dispatch-note";
  if (action === "mark_paid") return "payment";
  if (action === "cancel" || status === "cancelled") return "cancelled";
  return "status";
}

function notificationPayload(
  orderId: string,
  order: FirebaseFirestore.DocumentData,
  action: OrderAction,
  notifySeller: boolean,
) {
  return {
    buyerId: stringValue(order.buyerId),
    buyerEmail: stringValue(order.buyerEmail),
    buyerName: stringValue(order.buyerLabel) || "Buyer",
    sellerId: stringValue(order.sellerId),
    sellerEmail: stringValue(order.sellerEmail),
    sellerName: stringValue(order.sellerName) || "Seller",
    orderId: stringValue(order.orderId) || orderId,
    status: stringValue(order.status) || "updated",
    updateKind: notificationKind(action, order.status),
    trackingNumber: stringValue(order.trackingNumber),
    dispatchNote: stringValue(order.dispatchNote),
    items: Array.isArray(order.items)
      ? order.items.map((item: FirebaseFirestore.DocumentData) => ({
          title: stringValue(item.title) || "Order item",
          quantity: typeof item.quantity === "number" ? item.quantity : 1,
        }))
      : [],
    notifySeller,
  };
}

async function feedbackAutomation(
  firestore: FirebaseFirestore.Firestore,
  sellerId: string,
  status: string,
) {
  if (status !== "completed" || !sellerId) {
    return { feedbackPrompt: "", remindSellerFeedback: false };
  }

  const snapshot = await firestore.collection("sellerPreferences").doc(sellerId).get();
  const preferences = snapshot.data()?.preferences;
  const feedback =
    typeof preferences === "object" && preferences !== null
      ? (preferences as Record<string, unknown>)["feedback-automation"]
      : null;
  const values =
    typeof feedback === "object" && feedback !== null
      ? (feedback as Record<string, unknown>)
      : {};
  return {
    feedbackPrompt:
      values.promptBuyersAfterCompletion === false
        ? ""
        : typeof values.buyerFeedbackMessage === "string" && values.buyerFeedbackMessage.trim()
          ? values.buyerFeedbackMessage.trim().slice(0, 1200)
          : "Thanks for your order. Feedback is appreciated.",
    remindSellerFeedback: values.remindSellerFeedback !== false,
  };
}

async function updateSingleOrder(
  firestore: FirebaseFirestore.Firestore,
  uid: string,
  orderId: string,
  body: OrderRequestBody,
  paymentSessionId = "",
) {
  const orderRef = firestore.collection("sellerOrders").doc(orderId);
  const orderSnapshot = await orderRef.get();
  const order = orderSnapshot.data();

  if (!orderSnapshot.exists || !order) {
    throw new Error("Order could not be found.");
  }

  const isSeller = order.sellerId === uid;
  const isBuyer = order.buyerId === uid;
  if (!isSeller && !isBuyer) {
    throw new Error("You cannot update this order.");
  }

  const now = FieldValue.serverTimestamp();

  if (body.action === "cancel") {
    if (!canCancel(order)) {
      throw new Error("Orders can only be cancelled before they are shipped.");
    }

    await orderRef.update({
      status: "cancelled",
      cancelledBy: uid,
      updatedAt: now,
      statusUpdatedAt: now,
    });
  } else if (body.action === "update_status") {
    if (!isSeller) {
      throw new Error("Only the seller can update fulfilment for this order.");
    }

    if (!canFulfill(order)) {
      throw new Error(
        "Tracking and dispatch notes are only available after payment is received.",
      );
    }

    if (!isStatus(body.status) || body.status === "cancelled") {
      throw new Error("Invalid order status.");
    }

    if (!isForwardStatus(order.status, body.status)) {
      throw new Error("That status change is not allowed.");
    }

    await orderRef.update({
      status: body.status,
      updatedAt: now,
      statusUpdatedAt: now,
    });
  } else if (body.action === "mark_paid") {
    if (order.paymentStatus !== "pending") {
      throw new Error("Order is not pending payment.");
    }

    if (!isSeller && !paymentSessionId) {
      throw new Error("Payment confirmation is missing.");
    }

    await orderRef.update({
      paymentStatus: "paid",
      paymentProvider: paymentSessionId ? "stripe" : order.paymentProvider,
      stripeCheckoutSessionId:
        paymentSessionId || order.stripeCheckoutSessionId || "",
      updatedAt: now,
    });
  } else {
    if (!isSeller) {
      throw new Error("Only the seller can update fulfilment for this order.");
    }

    if (!canFulfill(order)) {
      throw new Error(
        "Tracking and dispatch notes are only available after payment is received.",
      );
    }

    if (body.action === "dispatch_note") {
      await orderRef.update({
        dispatchNote: stringValue(body.dispatchNote),
        updatedAt: now,
      });
    } else if (body.action === "tracking") {
      await orderRef.update({
        trackingNumber: stringValue(body.trackingNumber),
        updatedAt: now,
      });
    } else {
      throw new Error("Invalid order action.");
    }
  }

  const nextSnapshot = await orderRef.get();
  return notificationPayload(
    orderId,
    nextSnapshot.data() ?? order,
    body.action,
    !isSeller,
  );
}

async function verifyBuyerStripePayment(
  firestore: FirebaseFirestore.Firestore,
  uid: string,
  sellerOrderIds: string[],
  sessionId: string,
) {
  if (!sessionId) {
    return "";
  }

  const snapshots = await Promise.all(
    sellerOrderIds.map((orderId) =>
      firestore.collection("sellerOrders").doc(orderId).get(),
    ),
  );
  const orders = snapshots.map((snapshot) => snapshot.data());

  if (
    orders.some(
      (order) =>
        !order || order.buyerId !== uid || order.paymentStatus !== "pending",
    )
  ) {
    throw new Error("Payment could not be matched to this order.");
  }

  const session = await retrieveStripeCheckoutSession(sessionId);
  const expectedAmount = orders.reduce(
    (sum, order) =>
      sum +
      Math.round((typeof order?.total === "number" ? order.total : 0) * 100),
    0,
  );

  if (
    session.payment_status !== "paid" ||
    session.amount_total !== expectedAmount
  ) {
    throw new Error("Payment has not been confirmed for this order.");
  }

  const metadata = session.metadata ?? {};
  const expectedOrderIds = new Set(sellerOrderIds);
  const sessionOrderIds = new Set(
    typeof metadata.sellerOrderIds === "string"
      ? metadata.sellerOrderIds.split(",").filter(Boolean)
      : [],
  );

  if (
    metadata.userId !== uid ||
    metadata.paymentPurpose !== "pay_later_order" ||
    sellerOrderIds.some((orderId) => !sessionOrderIds.has(orderId)) ||
    Array.from(sessionOrderIds).some(
      (orderId) => !expectedOrderIds.has(orderId),
    )
  ) {
    throw new Error("Payment session does not match this order.");
  }

  return session.id;
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:orders", "standardMutation");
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
      "api:orders:user-device",
      decoded.uid,
      "standardMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as OrderRequestBody;
    const action = body.action;
    const sellerOrderId = stringValue(body.sellerOrderId);
    let sellerOrderIds = sellerOrderId
      ? [sellerOrderId]
      : stringList(body.sellerOrderIds);

    if (!action) {
      return NextResponse.json(
        { ok: false, error: "Invalid order request." },
        { status: 400 },
      );
    }

    const firestore = adminDb();
    if (!sellerOrderIds.length && action === "mark_paid") {
      const orderId = stringValue(body.orderId);
      if (orderId) {
        const snapshot = await firestore
          .collection("sellerOrders")
          .where("orderId", "==", orderId)
          .where("buyerId", "==", decoded.uid)
          .get();
        sellerOrderIds = snapshot.docs.map((doc) => doc.id);
      }
    }

    if (!sellerOrderIds.length) {
      return NextResponse.json(
        { ok: false, error: "Invalid order request." },
        { status: 400 },
      );
    }

    const paymentSessionId =
      action === "mark_paid"
        ? await verifyBuyerStripePayment(
            firestore,
            decoded.uid,
            sellerOrderIds,
            stringValue(body.stripeCheckoutSessionId),
          )
        : "";

    const updatedOrders = [];
    for (const orderId of sellerOrderIds) {
      updatedOrders.push(
        await updateSingleOrder(
          firestore,
          decoded.uid,
          orderId,
          body,
          paymentSessionId,
        ),
      );
    }

    await Promise.all(
      updatedOrders.map(async (order) => {
        const automation = await feedbackAutomation(
          firestore,
          order.sellerId,
          order.status,
        ).catch(() => ({
          feedbackPrompt: "",
          remindSellerFeedback: false,
        }));
        return notifyOrderUpdated({
          ...order,
          ...automation,
          appUrl: request.headers.get("origin") || "",
        }).catch(() => undefined);
      }),
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Order could not be updated.",
      },
      { status: 400 },
    );
  }
}
