import { describe, expect, it } from "vitest";
import { formatDateWithCompactTime } from "@/lib/date-time";
import {
  formatOrderDate,
  getDeliveryChoices,
  isPaymentPending,
  orderStatusClassName,
  orderTimestampValue,
  paymentStatusClassName,
  paymentStatusLabel,
  summarizeBuyerOrderStatus
} from "@/lib/orders";
import type { Listing } from "@/lib/mock-data";

const baseListing: Listing = {
  id: "listing-1",
  sellerId: "seller-1",
  sellerEmail: "seller@example.com",
  slug: "gran-turismo-7",
  title: "Gran Turismo 7",
  category: "Electronics",
  condition: "Like new",
  price: 25.08,
  quantity: 3,
  sellerName: "Club Retro Gamer",
  sellerHandle: "club-retro",
  sellerRating: 5,
  location: "Wollert, Victoria, Australia",
  description: "Clean copy.",
  itemSpecifics: ["Complete in box"],
  shipping: "Dispatches within 2 business days",
  status: "active",
  moderationState: "clear",
  moderationNote: "",
  moderationAppealNote: "",
  coverStyle: "electronics-gadgets",
  colors: ["#111", "#222"],
  primaryImageUrl: "",
  imageUrls: [],
  imageRotations: []
};

describe("order helpers", () => {
  it("labels pending payments", () => {
    expect(isPaymentPending("pending")).toBe(true);
    expect(paymentStatusLabel("pending")).toBe("Payment pending");
    expect(paymentStatusClassName("pending")).toContain("status-pill--payment-pending");
  });

  it("labels paid and unknown payments", () => {
    expect(isPaymentPending("paid")).toBe(false);
    expect(paymentStatusLabel("paid")).toBe("Paid");
    expect(paymentStatusClassName("paid")).toBe("status-pill status-pill--payment-paid");
    expect(paymentStatusLabel(undefined)).toBe("Payment unknown");
    expect(paymentStatusClassName("unexpected")).toBe("status-pill");
  });

  it("builds order status pill class names", () => {
    expect(orderStatusClassName("cancelled")).toBe("status-pill status-pill--cancelled");
    expect(orderStatusClassName("completed")).toBe("status-pill status-pill--completed");
  });

  it("summarizes buyer order status from seller segments", () => {
    expect(summarizeBuyerOrderStatus([])).toBe("placed");
    expect(summarizeBuyerOrderStatus(["completed", "completed"])).toBe("completed");
    expect(summarizeBuyerOrderStatus(["cancelled", "cancelled"])).toBe("cancelled");
    expect(summarizeBuyerOrderStatus(["placed", "shipped"])).toBe("shipped");
    expect(summarizeBuyerOrderStatus(["placed", "packed"])).toBe("packed");
  });

  it("offers pickup only when a seller enables it for the listing", () => {
    const choices = getDeliveryChoices({ ...baseListing, localPickup: true });

    expect(choices.map((choice) => choice.option)).toEqual(["standard", "express", "pickup"]);
    expect(choices.find((choice) => choice.option === "standard")?.fee).toBe(7);
    expect(choices.find((choice) => choice.option === "pickup")?.detail).toContain(baseListing.location);
    expect(getDeliveryChoices(baseListing).map((choice) => choice.option)).toEqual(["standard", "express"]);
  });

  it("uses listing postage cost for standard delivery, including free postage", () => {
    expect(
      getDeliveryChoices({
        ...baseListing,
        postageCost: 12.5
      }).find((choice) => choice.option === "standard")
    ).toEqual({
      option: "standard",
      label: "Standard postage",
      fee: 12.5,
      detail: baseListing.shipping
    });

    expect(
      getDeliveryChoices({
        ...baseListing,
        postageCost: 0
      }).find((choice) => choice.option === "standard")
    ).toEqual({
      option: "standard",
      label: "Free postage",
      fee: 0,
      detail: baseListing.shipping
    });
  });

  it("only offers digital delivery for digital listings", () => {
    const choices = getDeliveryChoices({
      ...baseListing,
      category: "Digital Goods",
      itemSpecifics: ["Digital files", "Instant delivery"]
    });

    expect(choices).toEqual([
      {
        option: "digital",
        label: "Digital delivery",
        fee: 0,
        detail: "Code sent after checkout"
      }
    ]);
  });

  it("formats Firestore-style order dates and falls back to Just now", () => {
    expect(formatOrderDate({ seconds: 1_766_857_020 })).toBe(
      formatDateWithCompactTime(new Date(1_766_857_020_000))
    );
    expect(formatOrderDate(null)).toBe("Just now");
  });

  it("extracts sortable timestamp values from Firestore-style timestamps", () => {
    expect(orderTimestampValue({ seconds: 12345 })).toBe(12345);
    expect(orderTimestampValue({ seconds: "12345" })).toBe(0);
    expect(orderTimestampValue(null)).toBe(0);
  });
});
