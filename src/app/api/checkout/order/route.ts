import { NextResponse, type NextRequest } from "next/server";
import { enforceAppCheck } from "@/lib/app-check";
import { finalizeCheckoutOrder, type CheckoutOrderRequest } from "@/lib/checkout/order-finalization";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:checkout-order", "checkout");
    if (limited) return limited;

    const token = bearerToken(request);
    if (!token) {
      return NextResponse.json({ ok: false, error: "Please sign in to continue." }, { status: 401 });
    }

    const decoded = await verifyApiUser(token);
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:checkout-order:user-device", decoded.uid, "checkout");
    if (mobileLimited) return mobileLimited;

    const body = (await request.json()) as CheckoutOrderRequest;
    const result = await finalizeCheckoutOrder({
      user: { uid: decoded.uid, email: decoded.email },
      body,
      origin: request.headers.get("origin") || "",
    });

    return NextResponse.json(result);
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Could not place order." },
      { status: 400 },
    );
  }
}
