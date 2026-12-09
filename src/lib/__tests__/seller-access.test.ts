import { afterEach, describe, expect, it } from "vitest";
import { hasSellerAccess, requiresSellerRole } from "@/lib/seller-access";

describe("seller access config", () => {
  const originalRequireSellerRole = process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE;

  afterEach(() => {
    process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE = originalRequireSellerRole;
  });

  it("allows seller tools for everyone when role checks are disabled", () => {
    delete process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE;

    expect(requiresSellerRole()).toBe(false);
    expect(hasSellerAccess(null)).toBe(true);
  });

  it("requires seller or admin role when role checks are enabled", () => {
    process.env.NEXT_PUBLIC_REQUIRE_SELLER_ROLE = "true";

    expect(requiresSellerRole()).toBe(true);
    expect(hasSellerAccess(null)).toBe(false);
    expect(hasSellerAccess({ isSeller: true })).toBe(true);
    expect(hasSellerAccess({ isAdmin: true })).toBe(true);
  });
});
