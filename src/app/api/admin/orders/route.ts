import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

type AdminOrderStatus = "placed" | "packed" | "shipped" | "completed" | "cancelled";

type AdminOrderRequestBody = {
  sellerOrderId?: unknown;
  status?: unknown;
  note?: unknown;
};

const sellerOrderStatuses: AdminOrderStatus[] = ["placed", "packed", "shipped", "completed", "cancelled"];

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function adminLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.handle === "string" && profile.handle)
    || (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

function textValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isAdminOrderStatus(value: unknown): value is AdminOrderStatus {
  return typeof value === "string" && sellerOrderStatuses.includes(value as AdminOrderStatus);
}

function allowedNextStatuses(order: FirebaseFirestore.DocumentData) {
  const status = sellerOrderStatuses.includes(order.status) ? order.status as AdminOrderStatus : "placed";

  if (status === "cancelled" || status === "completed") {
    return [];
  }

  if (status === "shipped") {
    return ["completed"];
  }

  const hasTracking = textValue(order.trackingNumber).length > 0;
  const canCancel = !hasTracking;

  if (status === "packed") {
    return canCancel ? ["shipped", "completed", "cancelled"] : ["shipped", "completed"];
  }

  return canCancel ? ["packed", "shipped", "completed", "cancelled"] : ["packed", "shipped", "completed"];
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin:orders", "adminMutation");
    if (limited) {
      return limited;
    }

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Missing admin token." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const firestore = adminDb();
    const adminProfileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
    const adminProfile = adminProfileSnapshot.data();

    if (adminProfile?.isAdmin !== true) {
      return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
    }

    const body = (await request.json()) as AdminOrderRequestBody;
    const sellerOrderId = textValue(body.sellerOrderId);
    const nextStatus = body.status;
    const note = textValue(body.note);

    if (!sellerOrderId || !isAdminOrderStatus(nextStatus)) {
      return NextResponse.json({ ok: false, error: "Invalid admin order request." }, { status: 400 });
    }

    if (!note) {
      return NextResponse.json({ ok: false, error: "Add an internal note before changing an order status." }, { status: 400 });
    }

    const orderRef = firestore.collection("sellerOrders").doc(sellerOrderId);
    const orderSnapshot = await orderRef.get();
    const order = orderSnapshot.data();

    if (!orderSnapshot.exists || !order) {
      return NextResponse.json({ ok: false, error: "Seller order could not be found." }, { status: 404 });
    }

    const previousStatus = sellerOrderStatuses.includes(order.status) ? order.status as AdminOrderStatus : "placed";
    if (previousStatus === nextStatus) {
      return NextResponse.json({ ok: false, error: "Order already has that status." }, { status: 400 });
    }

    if (!allowedNextStatuses(order).includes(nextStatus)) {
      return NextResponse.json(
        { ok: false, error: "That order status change is not allowed for the current fulfilment state." },
        { status: 400 }
      );
    }

    const now = FieldValue.serverTimestamp();
    const label = adminLabel(adminProfile, decoded.uid);
    const targetTitle =
      textValue(order.orderId)
      || (Array.isArray(order.items) && typeof order.items[0]?.title === "string" ? order.items[0].title : "")
      || sellerOrderId;
    const batch = firestore.batch();

    batch.update(orderRef, {
      status: nextStatus,
      statusUpdatedAt: now,
      updatedAt: now,
      ...(nextStatus === "cancelled" ? { cancelledBy: decoded.uid } : {})
    });

    const noteRef = firestore.collection("adminSupportNotes").doc();
    batch.set(noteRef, {
      targetType: "order",
      targetOrderId: sellerOrderId,
      targetLabel: targetTitle,
      adminId: decoded.uid,
      adminLabel: label,
      category: "order_status",
      note,
      previousStatus,
      nextStatus,
      createdAt: now
    });

    const auditRef = firestore.collection("adminAuditLogs").doc();
    batch.set(auditRef, {
      adminId: decoded.uid,
      adminLabel: label,
      action: nextStatus === "cancelled" ? "order_cancelled_by_admin" : "order_status_updated_by_admin",
      targetCollection: "sellerOrders",
      targetId: sellerOrderId,
      targetTitle,
      note,
      previousStatus,
      nextStatus,
      createdAt: now
    });

    await batch.commit();

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Admin order action failed."
      },
      { status: 500 }
    );
  }
}
