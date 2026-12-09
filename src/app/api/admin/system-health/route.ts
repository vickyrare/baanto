import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";

type HealthStatus = "ok" | "warning" | "error";

type HealthCheck = {
  label: string;
  status: HealthStatus;
  detail: string;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function configured(...names: string[]) {
  return names.every((name) => Boolean(process.env[name]?.trim()));
}

function check(label: string, ok: boolean, okDetail: string, missingDetail: string, status: HealthStatus = "error") {
  return {
    label,
    status: ok ? "ok" : status,
    detail: ok ? okDetail : missingDetail
  } satisfies HealthCheck;
}

function locationLookupCheck() {
  const provider = process.env.NEXT_PUBLIC_LOCATION_LOOKUP_PROVIDER === "google" ? "google" : "mapbox";
  const label = provider === "google" ? "Google Maps address lookup" : "Mapbox address lookup";
  const envName = provider === "google" ? "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY" : "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN";
  const providerName = provider === "google" ? "Google Maps" : "Mapbox";

  return check(
    label,
    configured(envName),
    `${providerName} is configured for address autocomplete.`,
    `${envName} is missing, so address autocomplete will fall back to local suggestions.`,
    "warning"
  );
}

export async function GET(request: NextRequest) {
  try {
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

    const checks: HealthCheck[] = [
      check(
        "Firebase web app",
        configured(
          "NEXT_PUBLIC_FIREBASE_API_KEY",
          "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
          "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
          "NEXT_PUBLIC_FIREBASE_APP_ID"
        ),
        "Public Firebase app config is present.",
        "One or more NEXT_PUBLIC_FIREBASE_* values are missing."
      ),
      check(
        "Firebase Admin SDK",
        configured("FIREBASE_ADMIN_PROJECT_ID", "FIREBASE_ADMIN_CLIENT_EMAIL", "FIREBASE_ADMIN_PRIVATE_KEY"),
        "Service account credentials are present for server-side admin routes.",
        "Explicit FIREBASE_ADMIN_* service account values are missing. Local ADC may still work, but production should use service account env values.",
        "warning"
      ),
      check(
        "Firebase Storage",
        configured("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET"),
        "Storage bucket is configured for listing, avatar, and message uploads.",
        "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is missing."
      ),
      check(
        "Firebase App Check",
        process.env.ENFORCE_FIREBASE_APP_CHECK === "true",
        "App Check enforcement is enabled for protected API routes.",
        "ENFORCE_FIREBASE_APP_CHECK is not true. Enable it after registering the Android Play Integrity provider.",
        "warning"
      ),
      check(
        "Stripe checkout",
        configured("STRIPE_SECRET_KEY"),
        "Stripe server key is configured for checkout sessions.",
        "STRIPE_SECRET_KEY is missing."
      ),
      check(
        "Resend email",
        configured("RESEND_API_KEY"),
        "Resend API key is configured for email notifications.",
        "RESEND_API_KEY is missing, so notification emails will be skipped.",
        "warning"
      ),
      locationLookupCheck()
    ];

    const summary = {
      ok: checks.filter((item) => item.status === "ok").length,
      warning: checks.filter((item) => item.status === "warning").length,
      error: checks.filter((item) => item.status === "error").length
    };

    return NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      summary,
      checks
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "System health could not be loaded."
      },
      { status: 500 }
    );
  }
}
