import type { NextRequest } from "next/server";

export function bearerToken(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

export function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function adminLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.handle === "string" && profile.handle)
    || (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}

export function userLabel(profile: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return (
    (typeof profile?.displayName === "string" && profile.displayName)
    || (typeof profile?.email === "string" && profile.email)
    || uid
  );
}
