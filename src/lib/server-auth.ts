import { NextResponse, type NextRequest } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";

export class ApiAuthError extends Error {
  constructor(
    message: string,
    readonly status = 401,
  ) {
    super(message);
    this.name = "ApiAuthError";
  }
}

export function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : "";
}

export async function verifyApiUser(token: string) {
  if (!token) {
    throw new ApiAuthError("Please sign in to continue.", 401);
  }

  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if ("getUser" in auth && typeof auth.getUser === "function") {
    const user = await auth.getUser(decoded.uid);
    if (user.disabled) {
      throw new ApiAuthError("This account has been disabled.", 403);
    }
  }

  return decoded;
}

export async function requireApiUser(request: NextRequest) {
  return verifyApiUser(bearerToken(request));
}

export function authErrorResponse(error: unknown) {
  if (error instanceof ApiAuthError) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: error.status },
    );
  }

  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  if (code === "auth/id-token-revoked") {
    return NextResponse.json(
      { ok: false, error: "Your session has expired. Please sign in again." },
      { status: 401 },
    );
  }
  if (code === "auth/user-disabled") {
    return NextResponse.json(
      { ok: false, error: "This account has been disabled." },
      { status: 403 },
    );
  }

  return null;
}
