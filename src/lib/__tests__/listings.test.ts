import { describe, expect, it } from "vitest";
import { getOrderedListingImageEntries, getOrderedListingImages, normalizeListing, slugify } from "@/lib/listings";

describe("listing helpers", () => {
  it("slugifies listing titles", () => {
    expect(slugify("Gran Turismo 7: 25th Anniversary!")).toBe("gran-turismo-7-25th-anniversary");
  });

  it("keeps the primary image first without duplicating it", () => {
    const images = getOrderedListingImages({
      primaryImageUrl: "second.jpg",
      imageUrls: ["first.jpg", "second.jpg", "third.jpg"]
    });

    expect(images).toEqual(["second.jpg", "first.jpg", "third.jpg"]);
  });

  it("keeps image rotations aligned to original image order", () => {
    const entries = getOrderedListingImageEntries({
      primaryImageUrl: "second.jpg",
      imageUrls: ["first.jpg", "second.jpg"],
      imageRotations: [90, 180]
    });

    expect(entries).toEqual([
      { url: "second.jpg", mediumUrl: "second.jpg", thumbnailUrl: "second.jpg", rotationDegrees: 180 },
      { url: "first.jpg", mediumUrl: "first.jpg", thumbnailUrl: "first.jpg", rotationDegrees: 90 }
    ]);
  });

  it("normalizes seller location from seller profile data first", () => {
    const listing = normalizeListing("listing-1", {
      title: "Gran Turismo 7",
      sellerLocation: "Brisbane, QLD",
      location: "Melbourne, VIC",
      imageUrls: [],
      primaryImageUrl: ""
    });

    expect(listing.location).toBe("Brisbane, QLD");
  });

  it("removes placeholder item specifics from saved listings", () => {
    const listing = normalizeListing("listing-1", {
      title: "Leather wallet",
      itemSpecifics: ["Brand", " size ", "Hand stitched", "Warranty", ""]
    });

    expect(listing.itemSpecifics).toEqual(["Hand stitched"]);
  });

  it("normalizes popularity counters and calculates a score when needed", () => {
    const listing = normalizeListing("listing-1", {
      title: "Desk lamp",
      savedCount: 2,
      cartAddCount: 3,
      orderCount: 4
    });

    expect(listing.savedCount).toBe(2);
    expect(listing.cartAddCount).toBe(3);
    expect(listing.orderCount).toBe(4);
    expect(listing.popularScore).toBe(33);
  });
});
