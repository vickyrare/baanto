import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";

type ReturnRequestBody = {
  sellerOrderId?: unknown;
  reason?: unknown;
  details?: unknown;
};

type ReturnActionBody = {
  action?: unknown;
  returnRequestId?: unknown;
  sellerOrderId?: unknown;
  returnInstructions?: unknown;
  returnTrackingNumber?: unknown;
  refundReference?: unknown;
};

type ReturnRequestAction =
  "approve" | "decline" | "add_tracking" | "mark_received" | "issue_refund";

type ReturnPolicy = {
  requireReturnTracking: boolean;
  returnPostageResponsibility: "Buyer pays return postage" | "Seller pays return postage" | "Decide per return";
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

function normalizeReturnRequest(
  id: string,
  data: FirebaseFirestore.DocumentData,
) {
  return {
    id,
    sellerOrderId: stringValue(data.sellerOrderId),
    orderId: stringValue(data.orderId) || id,
    buyerLabel: stringValue(data.buyerLabel) || "Buyer",
    reason: stringValue(data.reason) || "Return requested",
    details: stringValue(data.details),
    status: stringValue(data.status) || "requested",
    returnInstructions: stringValue(data.returnInstructions),
    returnTrackingNumber: stringValue(data.returnTrackingNumber),
    refundReference: stringValue(data.refundReference),
    items: Array.isArray(data.items) ? data.items : [],
  };
}

function returnPolicyFromPreferences(data: FirebaseFirestore.DocumentData | undefined): ReturnPolicy {
  const preferences = data?.preferences;
  const returnPreferences =
    typeof preferences === "object" && preferences !== null
      ? (preferences as Record<string, unknown>)["return-preferences"]
      : null;
  const values =
    typeof returnPreferences === "object" && returnPreferences !== null
      ? (returnPreferences as Record<string, unknown>)
      : {};
  const postageResponsibility = values.returnPostageResponsibility;

  return {
    requireReturnTracking: values.requireReturnTracking !== false,
    returnPostageResponsibility:
      postageResponsibility === "Buyer pays return postage" ||
      postageResponsibility === "Seller pays return postage"
        ? postageResponsibility
        : "Decide per return"
  };
}

async function sellerReturnPolicy(
  firestore: FirebaseFirestore.Firestore,
  sellerId: string,
) {
  const snapshot = await firestore.collection("sellerPreferences").doc(sellerId).get();
  return returnPolicyFromPreferences(snapshot.data());
}

export async function GET(request: NextRequest) {
  try {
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
      "api:returns:list:user-device",
      decoded.uid,
      "returnMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const firestore = adminDb();
    const sellerOrderId = new URL(request.url).searchParams.get("sellerOrderId")?.trim() ?? "";
    if (sellerOrderId) {
      const sellerOrderSnapshot = await firestore.collection("sellerOrders").doc(sellerOrderId).get();
      const sellerOrder = sellerOrderSnapshot.data();
      if (!sellerOrderSnapshot.exists || !sellerOrder) {
        return NextResponse.json({ ok: false, error: "Order could not be found." }, { status: 404 });
      }
      if (stringValue(sellerOrder.buyerId) !== decoded.uid) {
        return NextResponse.json({ ok: false, error: "You cannot view return details for this order." }, { status: 403 });
      }

      const policy = await sellerReturnPolicy(firestore, stringValue(sellerOrder.sellerId));
      return NextResponse.json({ ok: true, policy });
    }

    const snapshot = await firestore
      .collection("returnRequests")
      .where("sellerId", "==", decoded.uid)
      .get();
    const requests = snapshot.docs.map((requestDoc) =>
      normalizeReturnRequest(requestDoc.id, requestDoc.data()),
    );

    return NextResponse.json({ ok: true, requests });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not load return requests.",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:returns", "returnMutation");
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
      "api:returns:create:user-device",
      decoded.uid,
      "returnMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as ReturnRequestBody;
    const sellerOrderId = stringValue(body.sellerOrderId);
    const reason = stringValue(body.reason);
    const details = stringValue(body.details).slice(0, 1000);

    if (!sellerOrderId || !reason) {
      return NextResponse.json(
        { ok: false, error: "Return request is missing required details." },
        { status: 400 },
      );
    }

    const firestore = adminDb();
    const sellerOrderRef = firestore
      .collection("sellerOrders")
      .doc(sellerOrderId);
    const sellerOrderSnapshot = await sellerOrderRef.get();
    const sellerOrder = sellerOrderSnapshot.data();

    if (!sellerOrderSnapshot.exists || !sellerOrder) {
      return NextResponse.json(
        { ok: false, error: "Order could not be found." },
        { status: 404 },
      );
    }

    if (stringValue(sellerOrder.buyerId) !== decoded.uid) {
      return NextResponse.json(
        { ok: false, error: "You cannot request a return for this order." },
        { status: 403 },
      );
    }

    if (
      sellerOrder.paymentStatus === "pending" ||
      (sellerOrder.status !== "shipped" && sellerOrder.status !== "completed")
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Returns can be requested after the order has shipped.",
        },
        { status: 400 },
      );
    }

    const returnRequestId = `${sellerOrderId}_${decoded.uid}`;
    const returnRequestRef = firestore
      .collection("returnRequests")
      .doc(returnRequestId);
    const existingRequest = await returnRequestRef.get();

    if (existingRequest.exists) {
      return NextResponse.json(
        { ok: false, error: "A return request already exists for this item." },
        { status: 409 },
      );
    }

    const returnPolicy = await sellerReturnPolicy(firestore, stringValue(sellerOrder.sellerId));
    await returnRequestRef.set({
      sellerOrderId,
      orderId: stringValue(sellerOrder.orderId) || sellerOrderId,
      buyerId: decoded.uid,
      buyerLabel:
        stringValue(sellerOrder.buyerLabel) || decoded.email || "Buyer",
      sellerId: stringValue(sellerOrder.sellerId),
      sellerName: stringValue(sellerOrder.sellerName) || "Seller",
      reason,
      details,
      status: "requested",
      returnPostageResponsibility: returnPolicy.returnPostageResponsibility,
      requireReturnTracking: returnPolicy.requireReturnTracking,
      items: Array.isArray(sellerOrder.items) ? sellerOrder.items : [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await sellerOrderRef.update({
      returnRequestStatus: "requested",
      returnRequestedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ ok: true, returnRequestId, policy: returnPolicy });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Could not request return.",
      },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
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
      "api:returns:update:user-device",
      decoded.uid,
      "returnMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as ReturnActionBody;
    const returnRequestId =
      stringValue(body.returnRequestId) ||
      `${stringValue(body.sellerOrderId)}_${decoded.uid}`;
    const action = stringValue(body.action) as ReturnRequestAction;

    if (
      !returnRequestId ||
      ![
        "approve",
        "decline",
        "add_tracking",
        "mark_received",
        "issue_refund",
      ].includes(action)
    ) {
      return NextResponse.json(
        { ok: false, error: "Return action is missing required details." },
        { status: 400 },
      );
    }

    const firestore = adminDb();
    const returnRequestRef = firestore
      .collection("returnRequests")
      .doc(returnRequestId);
    const returnRequestSnapshot = await returnRequestRef.get();
    const returnRequest = returnRequestSnapshot.data();

    if (!returnRequestSnapshot.exists || !returnRequest) {
      return NextResponse.json(
        { ok: false, error: "Return request could not be found." },
        { status: 404 },
      );
    }

    const sellerOrderId = stringValue(returnRequest.sellerOrderId);
    if (!sellerOrderId) {
      return NextResponse.json(
        { ok: false, error: "Return request is missing an order reference." },
        { status: 400 },
      );
    }

    const now = FieldValue.serverTimestamp();
    const currentStatus = stringValue(returnRequest.status) || "requested";
    const returnRequestUpdate: Record<string, unknown> = { updatedAt: now };
    const sellerOrderUpdate: Record<string, unknown> = { updatedAt: now };

    if (action === "approve" || action === "decline") {
      if (stringValue(returnRequest.sellerId) !== decoded.uid) {
        return NextResponse.json(
          { ok: false, error: "You cannot update this return request." },
          { status: 403 },
        );
      }

      if (currentStatus !== "requested") {
        return NextResponse.json(
          { ok: false, error: "This return request has already been handled." },
          { status: 409 },
        );
      }

      const nextStatus = action === "approve" ? "approved" : "declined";
      returnRequestUpdate.status = nextStatus;
      returnRequestUpdate.sellerRespondedAt = now;
      sellerOrderUpdate.returnRequestStatus = nextStatus;
      sellerOrderUpdate.returnRespondedAt = now;

      if (action === "approve") {
        const returnInstructions = stringValue(body.returnInstructions).slice(
          0,
          1000,
        );
        returnRequestUpdate.returnInstructions = returnInstructions;
        sellerOrderUpdate.returnInstructions = returnInstructions;
      }

      await returnRequestRef.update(returnRequestUpdate);
      await firestore
        .collection("sellerOrders")
        .doc(sellerOrderId)
        .update(sellerOrderUpdate);

      return NextResponse.json({
        ok: true,
        status: nextStatus,
        returnInstructions: stringValue(returnRequestUpdate.returnInstructions),
      });
    }

    if (action === "add_tracking") {
      if (stringValue(returnRequest.buyerId) !== decoded.uid) {
        return NextResponse.json(
          { ok: false, error: "You cannot update this return request." },
          { status: 403 },
        );
      }

      if (currentStatus !== "approved") {
        return NextResponse.json(
          { ok: false, error: "Return tracking can be added after approval." },
          { status: 409 },
        );
      }

      const returnTrackingNumber = stringValue(body.returnTrackingNumber).slice(
        0,
        120,
      );
      if (!returnTrackingNumber) {
        return NextResponse.json(
          { ok: false, error: "Add return tracking before submitting." },
          { status: 400 },
        );
      }

      returnRequestUpdate.status = "in_transit";
      returnRequestUpdate.returnTrackingNumber = returnTrackingNumber;
      returnRequestUpdate.returnTrackingSubmittedAt = now;
      sellerOrderUpdate.returnRequestStatus = "in_transit";
      sellerOrderUpdate.returnTrackingNumber = returnTrackingNumber;
      sellerOrderUpdate.returnTrackingSubmittedAt = now;

      await returnRequestRef.update(returnRequestUpdate);
      await firestore
        .collection("sellerOrders")
        .doc(sellerOrderId)
        .update(sellerOrderUpdate);

      return NextResponse.json({
        ok: true,
        status: "in_transit",
        returnTrackingNumber,
      });
    }

    if (stringValue(returnRequest.sellerId) !== decoded.uid) {
      return NextResponse.json(
        { ok: false, error: "You cannot update this return request." },
        { status: 403 },
      );
    }

    if (action === "mark_received") {
      const returnPolicy = await sellerReturnPolicy(
        firestore,
        decoded.uid,
      );
      const requireTracking = returnPolicy.requireReturnTracking;
      if (
        currentStatus !== "in_transit" &&
        (currentStatus !== "approved" || requireTracking)
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: requireTracking
              ? "Buyer return tracking is required before the item can be received."
              : "Returns can be received after approval or buyer tracking.",
          },
          { status: 409 },
        );
      }

      returnRequestUpdate.status = "received";
      returnRequestUpdate.returnReceivedAt = now;
      sellerOrderUpdate.returnRequestStatus = "received";
      sellerOrderUpdate.returnReceivedAt = now;

      await returnRequestRef.update(returnRequestUpdate);
      await firestore
        .collection("sellerOrders")
        .doc(sellerOrderId)
        .update(sellerOrderUpdate);

      return NextResponse.json({ ok: true, status: "received" });
    }

    if (currentStatus !== "received") {
      return NextResponse.json(
        {
          ok: false,
          error: "Refunds can be recorded after the return is received.",
        },
        { status: 409 },
      );
    }

    const refundReference = stringValue(body.refundReference).slice(0, 500);
    returnRequestUpdate.status = "closed";
    returnRequestUpdate.refundReference = refundReference;
    returnRequestUpdate.refundIssuedAt = now;
    sellerOrderUpdate.returnRequestStatus = "closed";
    sellerOrderUpdate.returnRefundReference = refundReference;
    sellerOrderUpdate.returnClosedAt = now;

    await returnRequestRef.update(returnRequestUpdate);
    await firestore
      .collection("sellerOrders")
      .doc(sellerOrderId)
      .update(sellerOrderUpdate);

    return NextResponse.json({ ok: true, status: "closed", refundReference });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not update return request.",
      },
      { status: 500 },
    );
  }
}
