import { NextResponse, type NextRequest } from "next/server";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";
import {
  registerNotificationToken,
  unregisterNotificationToken,
} from "@/lib/notifications";
import { enforceAppCheck } from "@/lib/app-check";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";

type NotificationTokenBody = {
  action?: unknown;
  token?: unknown;
  platform?: unknown;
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

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(
      request,
      "api:mobile:notification-token",
      "standardMutation",
    );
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
      "api:mobile:notification-token:user-device",
      decoded.uid,
      "mobileMutation",
    );
    if (mobileLimited) {
      return mobileLimited;
    }
    const body = (await request.json()) as NotificationTokenBody;
    const notificationToken = stringValue(body.token);
    const platform = stringValue(body.platform) || "android";
    const action = stringValue(body.action) || "register";

    if (!notificationToken) {
      return NextResponse.json(
        { ok: false, error: "Notification token is required." },
        { status: 400 },
      );
    }

    if (action === "unregister") {
      await unregisterNotificationToken({
        userId: decoded.uid,
        token: notificationToken,
      });
      return NextResponse.json({ ok: true });
    }

    const result = await registerNotificationToken({
      userId: decoded.uid,
      token: notificationToken,
      platform,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Notification token could not be saved.",
      },
      { status: 400 },
    );
  }
}
