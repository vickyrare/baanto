import { FieldValue } from "firebase-admin/firestore";
import { NextResponse, type NextRequest } from "next/server";
import { enforceAppCheck } from "@/lib/app-check";
import { adminDb } from "@/lib/firebase/admin";
import { enforceRateLimit } from "@/lib/rate-limit";
import { authErrorResponse, requireApiUser } from "@/lib/server-auth";
import { hasSellerAccess } from "@/lib/seller-access";

type PreferenceValue = boolean | string;
type PreferenceValues = Record<string, PreferenceValue>;

type PreferenceField = {
  id: string;
  defaultValue: PreferenceValue;
  options?: readonly string[];
  type: "boolean" | "select" | "text";
};

const preferenceSchemas = {
  cancellations: [
    { id: "allowBuyerCancellationRequests", type: "boolean", defaultValue: true },
    { id: "autoRestockCancelledItems", type: "boolean", defaultValue: true },
    { id: "defaultCancellationHandling", type: "select", defaultValue: "Review manually", options: ["Review manually", "Approve before payment", "Approve before dispatch"] }
  ],
  "requests-disputes": [
    { id: "defaultResponseTarget", type: "select", defaultValue: "Within 2 business days", options: ["Within 1 business day", "Within 2 business days", "Within 3 business days"] },
    { id: "showSellerSupportNotes", type: "boolean", defaultValue: true },
    { id: "savedDisputeResponse", type: "text", defaultValue: "" }
  ],
  "postage-preferences": [
    { id: "defaultDispatchTime", type: "select", defaultValue: "Dispatches within 2 business days", options: ["Dispatches within 1 business day", "Dispatches within 2 business days", "Dispatches within 3 business days"] },
    { id: "defaultPostageType", type: "select", defaultValue: "Seller-specified postage", options: ["Seller-specified postage", "Free postage", "Local pickup"] },
    { id: "offerLocalPickup", type: "boolean", defaultValue: false }
  ],
  "feedback-automation": [
    { id: "promptBuyersAfterCompletion", type: "boolean", defaultValue: true },
    { id: "remindSellerFeedback", type: "boolean", defaultValue: true },
    { id: "buyerFeedbackMessage", type: "text", defaultValue: "" }
  ],
  "return-preferences": [
    { id: "returnPostageResponsibility", type: "select", defaultValue: "Decide per return", options: ["Buyer pays return postage", "Seller pays return postage", "Decide per return"] },
    { id: "requireReturnTracking", type: "boolean", defaultValue: true },
    { id: "defaultReturnPolicyNote", type: "text", defaultValue: "" }
  ]
} satisfies Record<string, PreferenceField[]>;

type SellerPreferenceKey = keyof typeof preferenceSchemas;

function isPreferenceKey(value: string): value is SellerPreferenceKey {
  return value in preferenceSchemas;
}

function queryKey(request: NextRequest) {
  return new URL(request.url).searchParams.get("key")?.trim() ?? "";
}

function requestKey(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function defaultValues(key: SellerPreferenceKey): PreferenceValues {
  return Object.fromEntries(preferenceSchemas[key].map((field) => [field.id, field.defaultValue]));
}

function normalizeValues(key: SellerPreferenceKey, input: unknown): PreferenceValues {
  const defaults = defaultValues(key);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return defaults;
  }

  const values = input as Record<string, unknown>;
  return preferenceSchemas[key].reduce<PreferenceValues>((result, field) => {
    const value = values[field.id];
    if (field.type === "boolean" && typeof value === "boolean") {
      result[field.id] = value;
    } else if (field.type === "select" && typeof value === "string" && field.options?.includes(value)) {
      result[field.id] = value;
    } else if (field.type === "text" && typeof value === "string") {
      result[field.id] = value.trim().slice(0, 1200);
    } else {
      result[field.id] = defaults[field.id];
    }
    return result;
  }, {});
}

function validateValues(key: SellerPreferenceKey, input: unknown): PreferenceValues {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Preference values are required.");
  }

  const values = input as Record<string, unknown>;
  const fields = preferenceSchemas[key];
  const allowedFields = new Set(fields.map((field) => field.id));
  if (Object.keys(values).some((field) => !allowedFields.has(field))) {
    throw new Error("Preference data contains an unsupported field.");
  }

  return fields.reduce<PreferenceValues>((result, field) => {
    const value = values[field.id];
    if (field.type === "boolean") {
      if (typeof value !== "boolean") throw new Error(`Choose a valid value for ${field.id}.`);
      result[field.id] = value;
      return result;
    }
    if (typeof value !== "string") throw new Error(`Choose a valid value for ${field.id}.`);
    if (field.type === "select") {
      if (!field.options?.includes(value)) throw new Error(`Choose a valid value for ${field.id}.`);
      result[field.id] = value;
      return result;
    }
    const text = value.trim();
    if (text.length > 1200) throw new Error("Notes must be 1,200 characters or fewer.");
    result[field.id] = text;
    return result;
  }, {});
}

async function requireSeller(request: NextRequest) {
  const decoded = await requireApiUser(request);
  const firestore = adminDb();
  const profileSnapshot = await firestore.collection("users").doc(decoded.uid).get();
  if (!hasSellerAccess(profileSnapshot.data())) {
    throw new Error("Seller access is required.");
  }
  return { decoded, firestore };
}

export async function GET(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:seller-preferences:read", "standardRead");
    if (limited) return limited;
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;

    const keyValue = queryKey(request);
    if (!isPreferenceKey(keyValue)) {
      return NextResponse.json({ ok: false, error: "Unknown preference group." }, { status: 400 });
    }

    const { decoded, firestore } = await requireSeller(request);
    const snapshot = await firestore.collection("sellerPreferences").doc(decoded.uid).get();
    const preferences = snapshot.data()?.preferences as Record<string, unknown> | undefined;
    return NextResponse.json({ ok: true, values: normalizeValues(keyValue, preferences?.[keyValue]) });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    const message = error instanceof Error ? error.message : "Preferences could not be loaded.";
    const status = message === "Seller access is required." ? 403 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:seller-preferences:write", "standardMutation");
    if (limited) return limited;
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;

    const body = (await request.json()) as { key?: unknown; values?: unknown };
    const keyValue = requestKey(body.key);
    if (!isPreferenceKey(keyValue)) {
      return NextResponse.json({ ok: false, error: "Unknown preference group." }, { status: 400 });
    }
    const values = validateValues(keyValue, body.values);
    const { decoded, firestore } = await requireSeller(request);
    const preferenceRef = firestore.collection("sellerPreferences").doc(decoded.uid);
    await preferenceRef.set({
      sellerId: decoded.uid,
      [`preferences.${keyValue}`]: values,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    return NextResponse.json({ ok: true, values });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    const message = error instanceof Error ? error.message : "Preferences could not be saved.";
    const status = message === "Seller access is required." ? 403 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
