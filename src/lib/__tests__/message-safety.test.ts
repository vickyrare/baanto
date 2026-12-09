import { describe, expect, it } from "vitest";
import { appConfig } from "@/lib/app-config";
import { scanMessageForMarketplaceSafety } from "@/lib/message-safety";

describe("scanMessageForMarketplaceSafety", () => {
  it("allows blank messages because attachments may carry the conversation", () => {
    const result = scanMessageForMarketplaceSafety("   ");

    expect(result.blocked).toBe(false);
    expect(result.signals).toEqual([]);
    expect(result.userMessage).toBe("");
  });

  it("allows normal marketplace questions", () => {
    const result = scanMessageForMarketplaceSafety("Hi, is the manual included and is the item scratched?");

    expect(result.blocked).toBe(false);
    expect(result.signals).toEqual([]);
  });

  it("blocks phone numbers", () => {
    const result = scanMessageForMarketplaceSafety("Text me on 0433 961 794 and we can sort it.");

    expect(result.blocked).toBe(true);
    expect(result.signals.map((signal) => signal.type)).toContain("phone");
    expect(result.signals.find((signal) => signal.type === "phone")?.match).toBe("0433 961 794");
  });

  it("blocks email addresses", () => {
    const result = scanMessageForMarketplaceSafety("Send photos to buyer@example.com please.");

    expect(result.blocked).toBe(true);
    expect(result.signals.map((signal) => signal.type)).toContain("email");
  });

  it("blocks website addresses", () => {
    const result = scanMessageForMarketplaceSafety("Check my site www.example.com for the cheaper price.");

    expect(result.blocked).toBe(true);
    expect(result.signals.map((signal) => signal.type)).toContain("url");
  });

  it("blocks plain website domains without a protocol", () => {
    const result = scanMessageForMarketplaceSafety("The pictures are at example-store.com/gallery.");

    expect(result.blocked).toBe(true);
    expect(result.signals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "url",
          label: "Website address",
          match: "example-store.com/gallery"
        })
      ])
    );
  });

  it("blocks off-platform payment language", () => {
    const result = scanMessageForMarketplaceSafety("Pay me cash instead and I can do a better deal.");

    expect(result.blocked).toBe(true);
    expect(result.signals.map((signal) => signal.type)).toContain("off_platform_payment");
    expect(result.userMessage).toContain(`keep payment and contact on ${appConfig.name}`);
  });

  it("blocks off-platform contact language", () => {
    const result = scanMessageForMarketplaceSafety("Message me directly outside Ecommerce.");

    expect(result.blocked).toBe(true);
    expect(result.signals.map((signal) => signal.type)).toEqual(
      expect.arrayContaining(["off_platform_contact"])
    );
  });

  it("dedupes identical signal matches", () => {
    const result = scanMessageForMarketplaceSafety("Email me at buyer@example.com or buyer@example.com.");

    expect(result.blocked).toBe(true);
    expect(result.signals.filter((signal) => signal.type === "email")).toHaveLength(1);
  });
});
