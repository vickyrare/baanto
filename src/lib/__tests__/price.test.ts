import { describe, expect, it } from "vitest";
import { parsePriceInput } from "@/lib/price";

describe("parsePriceInput", () => {
  it("supports cents", () => {
    expect(parsePriceInput("9.99")).toBe(9.99);
  });

  it("rounds to two decimal places", () => {
    expect(parsePriceInput("12.345")).toBe(12.35);
  });

  it("rejects zero, negative, and non-numeric values", () => {
    expect(parsePriceInput("0")).toBeNull();
    expect(parsePriceInput("-1")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
  });
});
