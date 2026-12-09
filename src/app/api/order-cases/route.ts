import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";

const caseTypes = ["item_not_received", "not_as_described", "damaged", "other"] as const;
const sellerActions = ["respond", "resolve", "escalate"] as const;

type CaseType = (typeof caseTypes)[number];
type SellerAction = (typeof sellerActions)[number];

type CreateCaseBody = {
  sellerOrderId?: unknown;
  type?: unknown;
  details?: unknown;
};

type UpdateCaseBody = {
  caseId?: unknown;
  action?: unknown;
  response?: unknown;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function textValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isCaseType(value: unknown): value is CaseType {
  return typeof value === "string" && caseTypes.includes(value as CaseType);
}

function isSellerAction(value: unknown): value is SellerAction {
  return typeof value === "string" && sellerActions.includes(value as SellerAction);
}

function caseIdFor(sellerOrderId: string, buyerId: string) {
  return `${sellerOrderId}_${buyerId}`;
}

function normalizeCase(id: string, data: FirebaseFirestore.DocumentData) {
  return {
    id,
    sellerOrderId: textValue(data.sellerOrderId),
    orderId: textValue(data.orderId) || id,
    buyerLabel: textValue(data.buyerLabel) || "Buyer",
    type: isCaseType(data.type) ? data.type : "other",
    details: textValue(data.details),
    sellerResponse: textValue(data.sellerResponse),
    status: textValue(data.status) || "open",
    items: Array.isArray(data.items) ? data.items : []
  };
}

export async function GET(request: NextRequest) {
  try {
    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:order-cases:list:user-device", decoded.uid, "returnMutation");
    if (mobileLimited) return mobileLimited;

    const snapshot = await adminDb().collection("orderCases").where("sellerId", "==", decoded.uid).get();
    return NextResponse.json({
      ok: true,
      cases: snapshot.docs.map((caseDoc) => normalizeCase(caseDoc.id, caseDoc.data()))
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Cases could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:order-cases", "returnMutation");
    if (limited) return limited;
    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:order-cases:create:user-device", decoded.uid, "returnMutation");
    if (mobileLimited) return mobileLimited;

    const body = (await request.json()) as CreateCaseBody;
    const sellerOrderId = textValue(body.sellerOrderId);
    const details = textValue(body.details).slice(0, 1000);
    if (!sellerOrderId || !isCaseType(body.type) || !details) {
      return NextResponse.json({ ok: false, error: "Add a case type and details for the seller." }, { status: 400 });
    }

    const firestore = adminDb();
    const sellerOrderRef = firestore.collection("sellerOrders").doc(sellerOrderId);
    const orderSnapshot = await sellerOrderRef.get();
    const order = orderSnapshot.data();
    if (!orderSnapshot.exists || !order) {
      return NextResponse.json({ ok: false, error: "Order could not be found." }, { status: 404 });
    }
    if (textValue(order.buyerId) !== decoded.uid) {
      return NextResponse.json({ ok: false, error: "You cannot open a case for this order." }, { status: 403 });
    }
    if (order.paymentStatus === "pending" || order.status === "cancelled") {
      return NextResponse.json({ ok: false, error: "A case can only be opened for a paid, active order." }, { status: 400 });
    }

    const caseId = caseIdFor(sellerOrderId, decoded.uid);
    const caseRef = firestore.collection("orderCases").doc(caseId);
    const existing = await caseRef.get();
    if (existing.exists && !["resolved", "closed"].includes(textValue(existing.data()?.status))) {
      return NextResponse.json({ ok: false, error: "An open case already exists for this order." }, { status: 409 });
    }

    const now = FieldValue.serverTimestamp();
    await caseRef.set({
      sellerOrderId,
      orderId: textValue(order.orderId) || sellerOrderId,
      buyerId: decoded.uid,
      buyerLabel: textValue(order.buyerLabel) || decoded.email || "Buyer",
      sellerId: textValue(order.sellerId),
      sellerName: textValue(order.sellerName) || "Seller",
      type: body.type,
      details,
      sellerResponse: "",
      status: "open",
      items: Array.isArray(order.items) ? order.items : [],
      createdAt: now,
      updatedAt: now
    });
    await sellerOrderRef.update({ caseStatus: "open", caseId, caseOpenedAt: now, updatedAt: now });

    return NextResponse.json({ ok: true, caseId, status: "open" });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Case could not be opened." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:order-cases:update", "returnMutation");
    if (limited) return limited;
    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:order-cases:update:user-device", decoded.uid, "returnMutation");
    if (mobileLimited) return mobileLimited;

    const body = (await request.json()) as UpdateCaseBody;
    const caseId = textValue(body.caseId);
    const response = textValue(body.response).slice(0, 1000);
    if (!caseId || !isSellerAction(body.action) || !response) {
      return NextResponse.json({ ok: false, error: "Add a response before updating this case." }, { status: 400 });
    }

    const firestore = adminDb();
    const caseRef = firestore.collection("orderCases").doc(caseId);
    const caseSnapshot = await caseRef.get();
    const orderCase = caseSnapshot.data();
    if (!caseSnapshot.exists || !orderCase) {
      return NextResponse.json({ ok: false, error: "Case could not be found." }, { status: 404 });
    }
    if (textValue(orderCase.sellerId) !== decoded.uid) {
      return NextResponse.json({ ok: false, error: "You cannot update this case." }, { status: 403 });
    }
    if (["resolved", "closed"].includes(textValue(orderCase.status))) {
      return NextResponse.json({ ok: false, error: "This case is already closed." }, { status: 409 });
    }

    const status = body.action === "respond" ? "awaiting_buyer" : body.action === "resolve" ? "resolved" : "escalated";
    const now = FieldValue.serverTimestamp();
    await caseRef.update({ sellerResponse: response, status, sellerRespondedAt: now, updatedAt: now });
    await firestore.collection("sellerOrders").doc(textValue(orderCase.sellerOrderId)).update({
      caseStatus: status,
      caseSellerResponse: response,
      caseUpdatedAt: now,
      updatedAt: now
    });

    return NextResponse.json({ ok: true, status, sellerResponse: response });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Case could not be updated." }, { status: 500 });
  }
}
