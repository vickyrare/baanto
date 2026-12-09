export type SellerAccessProfile = {
  isAdmin?: boolean;
  isSeller?: boolean;
} | null | undefined;

export function requiresSellerRole() {
  return process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE === "true";
}

export function hasSellerAccess(profile: SellerAccessProfile) {
  if (!requiresSellerRole()) {
    return true;
  }

  return profile?.isAdmin === true || profile?.isSeller === true;
}
