import { FieldValue } from "firebase-admin/firestore";
import { NextResponse, type NextRequest } from "next/server";
import { enforceAppCheck } from "@/lib/app-check";
import { adminDb } from "@/lib/firebase/admin";
import { enforceMobileRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import { authErrorResponse, verifyApiUser } from "@/lib/server-auth";

type ProfileAction =
  | "sync_profile"
  | "update_profile"
  | "update_photo"
  | "save_address"
  | "delete_address"
  | "set_primary_address";

type ProfileRequestBody = {
  action?: unknown;
  displayName?: unknown;
  handle?: unknown;
  location?: unknown;
  email?: unknown;
  photoURL?: unknown;
  address?: unknown;
  addressId?: unknown;
  makePrimary?: unknown;
};

type Address = {
  id: string;
  label: string;
  recipientName: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
};

function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizedHandle(value: unknown) {
  return stringValue(value)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/^@+/, "")
    .slice(0, 30);
}

function addressFromBody(value: unknown): Address | string {
  if (!value || typeof value !== "object") return "Address is required.";
  const data = value as Record<string, unknown>;
  const address = {
    id: stringValue(data.id),
    label: stringValue(data.label),
    recipientName: stringValue(data.recipientName),
    street1: stringValue(data.street1),
    street2: stringValue(data.street2),
    city: stringValue(data.city),
    state: stringValue(data.state),
    postalCode: stringValue(data.postalCode),
    country: stringValue(data.country),
    phone: stringValue(data.phone),
  };

  if (!address.id) return "Address id is required.";
  if (!address.recipientName || !address.street1 || !address.city || !address.state || !address.postalCode || !address.country) {
    return "Fill in recipient, street, city, state, postcode, and country.";
  }

  return address;
}

function existingAddresses(profile: FirebaseFirestore.DocumentData | undefined) {
  const values = Array.isArray(profile?.addresses) ? profile?.addresses : [];
  return values
    .map(addressFromBody)
    .filter((address): address is Address => typeof address !== "string")
    .slice(0, 25);
}

export async function POST(request: NextRequest) {
  try {
    const limited = enforceRateLimit(request, "api:mobile-profile", "standardMutation");
    if (limited) return limited;

    const decoded = await verifyApiUser(bearerToken(request));
    const appCheckLimited = await enforceAppCheck(request);
    if (appCheckLimited) return appCheckLimited;
    const mobileLimited = enforceMobileRateLimit(request, "api:mobile-profile:user-device", decoded.uid, "mobileMutation");
    if (mobileLimited) return mobileLimited;

    const body = (await request.json()) as ProfileRequestBody;
    const action = stringValue(body.action) as ProfileAction;
    const firestore = adminDb();
    const profileRef = firestore.collection("users").doc(decoded.uid);
    const profileSnapshot = await profileRef.get();
    const profile = profileSnapshot.data();

    if (action === "sync_profile") {
      const displayName = stringValue(body.displayName) || stringValue(decoded.name) || stringValue(decoded.email).split("@")[0] || "Buyer";
      await profileRef.set(
        {
          displayName,
          email: stringValue(body.email) || stringValue(decoded.email),
          photoURL: stringValue(body.photoURL),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      return NextResponse.json({ ok: true });
    }

    if (action === "update_profile") {
      const displayName = stringValue(body.displayName);
      if (!displayName) {
        return NextResponse.json({ ok: false, error: "Display name is required." }, { status: 400 });
      }
      await profileRef.set(
        {
          displayName,
          handle: normalizedHandle(body.handle),
          location: stringValue(body.location),
          email: stringValue(decoded.email),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      return NextResponse.json({ ok: true });
    }

    if (action === "update_photo") {
      const photoURL = stringValue(body.photoURL);
      if (!photoURL) {
        return NextResponse.json({ ok: false, error: "Photo URL is required." }, { status: 400 });
      }
      await profileRef.set({ photoURL, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return NextResponse.json({ ok: true });
    }

    if (action === "save_address") {
      const address = addressFromBody(body.address);
      if (typeof address === "string") {
        return NextResponse.json({ ok: false, error: address }, { status: 400 });
      }
      const addresses = existingAddresses(profile);
      const existingIndex = addresses.findIndex((item) => item.id === address.id);
      if (existingIndex >= 0) addresses[existingIndex] = address;
      else addresses.push(address);
      const currentPrimary = stringValue(profile?.primaryAddressId);
      const primaryAddressId = body.makePrimary === true || !currentPrimary ? address.id : currentPrimary;
      await profileRef.set(
        { addresses, primaryAddressId, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
      return NextResponse.json({ ok: true, addresses, primaryAddressId });
    }

    if (action === "delete_address") {
      const addressId = stringValue(body.addressId);
      if (!addressId) return NextResponse.json({ ok: false, error: "Address id is required." }, { status: 400 });
      const addresses = existingAddresses(profile).filter((address) => address.id !== addressId);
      const currentPrimary = stringValue(profile?.primaryAddressId);
      const primaryAddressId = currentPrimary === addressId ? addresses[0]?.id ?? "" : currentPrimary;
      await profileRef.set(
        { addresses, primaryAddressId, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
      return NextResponse.json({ ok: true, addresses, primaryAddressId });
    }

    if (action === "set_primary_address") {
      const addressId = stringValue(body.addressId);
      if (!addressId) return NextResponse.json({ ok: false, error: "Address id is required." }, { status: 400 });
      if (!existingAddresses(profile).some((address) => address.id === addressId)) {
        return NextResponse.json({ ok: false, error: "Address could not be found." }, { status: 404 });
      }
      await profileRef.set(
        { primaryAddressId: addressId, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
      return NextResponse.json({ ok: true, primaryAddressId: addressId });
    }

    return NextResponse.json({ ok: false, error: "Unsupported profile action." }, { status: 400 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Profile could not be updated." },
      { status: 400 },
    );
  }
}
