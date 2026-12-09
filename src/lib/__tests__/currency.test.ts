import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listingCurrency,
  listingCurrencyAmount,
  listingCurrencyDisplay,
  listingPriceDecimalMode,
  priceInputLabel
} from "@/lib/currency";
import { money } from "@/lib/format";

describe("listing currency config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("falls back to USD", () => {
    vi.stubEnv("NEXT_PUBLIC_LISTING_CURRENCY", "");

    expect(listingCurrency()).toBe("USD");
    expect(listingCurrencyDisplay()).toBe("symbol");
    expect(listingPriceDecimalMode()).toBe("fixed");
    expect(priceInputLabel()).toBe("Price (USD)");
    expect(money(39)).toBe("$39.00");
  });

  it("uses NEXT_PUBLIC_LISTING_CURRENCY for labels and money formatting", () => {
    vi.stubEnv("NEXT_PUBLIC_LISTING_CURRENCY", "aud");

    expect(listingCurrency()).toBe("AUD");
    expect(priceInputLabel()).toBe("Price (AUD)");
    expect(listingCurrencyAmount(34)).toBe("A$34.00");
    expect(money(12.55)).toBe("A$12.55");
  });

  it("can show currency code with automatic decimals", () => {
    vi.stubEnv("NEXT_PUBLIC_LISTING_CURRENCY", "pkr");
    vi.stubEnv("NEXT_PUBLIC_LISTING_CURRENCY_DISPLAY", "code");
    vi.stubEnv("NEXT_PUBLIC_LISTING_PRICE_DECIMAL_MODE", "auto");

    expect(listingCurrency()).toBe("PKR");
    expect(listingCurrencyDisplay()).toBe("code");
    expect(listingPriceDecimalMode()).toBe("auto");
    expect(listingCurrencyAmount(34)).toBe("PKR 34");
    expect(money(39.99)).toBe("PKR 39.99");
  });

  it("can show symbol pricing with automatic decimals", () => {
    vi.stubEnv("NEXT_PUBLIC_LISTING_CURRENCY", "usd");
    vi.stubEnv("NEXT_PUBLIC_LISTING_CURRENCY_DISPLAY", "narrowSymbol");
    vi.stubEnv("NEXT_PUBLIC_LISTING_PRICE_DECIMAL_MODE", "auto");

    expect(money(34)).toBe("$34");
    expect(money(39.99)).toBe("$39.99");
  });
});
