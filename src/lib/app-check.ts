import { NextResponse, type NextRequest } from "next/server";
import { adminAppCheck } from "@/lib/firebase/admin";

function appCheckToken(request: NextRequest) {
  return request.headers.get("x-firebase-appcheck")?.trim() ?? "";
}

export function isAppCheckEnforced() {
  return process.env.ENFORCE_FIREBASE_APP_CHECK === "true";
}

function isMobileOnlyEndpoint(request: NextRequest) {
  return new URL(request.url).pathname.startsWith("/api/mobile/");
}

export async function enforceAppCheck(request: NextRequest) {
  // The browser client does not yet mint Firebase App Check tokens. Keep
  // enforcement scoped to mobile-only endpoints until Web App Check is set up.
  if (!isAppCheckEnforced() || !isMobileOnlyEndpoint(request)) {
    return null;
  }

  const token = appCheckToken(request);
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "App Check token is required." },
      { status: 401 },
    );
  }

  try {
    await adminAppCheck().verifyToken(token);
    return null;
  } catch {
    return NextResponse.json(
      { ok: false, error: "App Check token is invalid." },
      { status: 401 },
    );
  }
}
