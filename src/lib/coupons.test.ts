import { describe, expect, it } from "vitest";
import { validateCouponForItems } from "@/lib/coupons";

function firestoreWithCoupons(coupons: Array<Record<string, unknown>>) {
  return {
    collection: () => ({
      where: (_field: string, _operator: string, code: string) => ({
        get: async () => {
          const docs = coupons
            .filter((coupon) => coupon.code === code)
            .map((coupon, index) => ({
              id: `coupon-${index + 1}`,
              data: () => coupon
            }));

          return {
            empty: docs.length === 0,
            docs
          };
        }
      })
    })
  } as never;
}

describe("coupon validation", () => {
  it("applies a seller percentage coupon to matching seller items only", async () => {
    const coupon = await validateCouponForItems({
      firestore: firestoreWithCoupons([
        {
          code: "SAVE10",
          sellerId: "seller-1",
          sellerName: "Seller One",
          discountType: "percentage",
          discountValue: 10,
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          expiresAt: new Date("2026-12-31T23:59:59.999Z")
        }
      ]),
      code: " save10 ",
      now: new Date("2026-07-16T00:00:00.000Z"),
      items: [
        { sellerId: "seller-1", sellerName: "Seller One", price: 20, quantity: 2 },
        { sellerId: "seller-2", sellerName: "Seller Two", price: 50, quantity: 1 }
      ]
    });

    expect(coupon?.code).toBe("SAVE10");
    expect(coupon?.discountTotal).toBe(4);
    expect(coupon?.applications).toEqual([
      expect.objectContaining({ sellerId: "seller-1", discountAmount: 4 })
    ]);
  });

  it("rejects expired coupons", async () => {
    await expect(
      validateCouponForItems({
        firestore: firestoreWithCoupons([
          {
            code: "OLD10",
            sellerId: "seller-1",
            sellerName: "Seller One",
            discountType: "fixed",
            discountValue: 10,
            status: "active",
            startsAt: new Date("2026-01-01T00:00:00.000Z"),
            expiresAt: new Date("2026-02-01T23:59:59.999Z")
          }
        ]),
        code: "OLD10",
        now: new Date("2026-07-16T00:00:00.000Z"),
        items: [{ sellerId: "seller-1", sellerName: "Seller One", price: 20, quantity: 1 }]
      })
    ).rejects.toThrow("Coupon has expired.");
  });
});
