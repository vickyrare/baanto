import { NextResponse, type NextRequest } from "next/server";
import { cleanupAbandonedCommerceResources } from "@/lib/maintenance/cleanup";
import { enforceRateLimit } from "@/lib/rate-limit";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import { adminDb } from "@/lib/firebase/admin";

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function numberFromQuery(request: NextRequest, name: string, fallback: number) {
  const value = Number(request.nextUrl.searchParams.get(name));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

async function authorizeCleanup(request: NextRequest) {
  const configuredSecret = process.env.MAINTENANCE_CLEANUP_SECRET?.trim();
  const providedSecret = request.headers.get("x-maintenance-secret")?.trim() || bearerToken(request);
  if (configuredSecret && providedSecret === configuredSecret) return;

  const decoded = await verifyApiUser(bearerToken(request));
  const profileSnapshot = await adminDb().collection("users").doc(decoded.uid).get();
  if (profileSnapshot.data()?.isAdmin !== true) {
    throw Object.assign(new Error("Only admins can run maintenance cleanup."), { status: 403 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:admin-maintenance-cleanup", "adminMutation");
    if (limited) return limited;

    await authorizeCleanup(request);
    const result = await cleanupAbandonedCommerceResources({
      pendingCheckoutMaxAgeHours: numberFromQuery(request, "pendingCheckoutMaxAgeHours", 24),
      listingUploadMaxAgeHours: numberFromQuery(request, "listingUploadMaxAgeHours", 24),
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    const status = typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 400;
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Maintenance cleanup could not be run." },
      { status },
    );
  }
}
