const fallbackListingCurrency = "USD";
const currencyDisplays = ["symbol", "narrowSymbol", "code", "name"] as const;
const decimalModes = ["fixed", "auto", "none"] as const;

type ListingCurrencyDisplay = (typeof currencyDisplays)[number];
type ListingPriceDecimalMode = (typeof decimalModes)[number];

export function listingCurrency() {
  const currency = process.env.NEXT_PUBLIC_LISTING_CURRENCY?.trim().toUpperCase();
  return currency || fallbackListingCurrency;
}

export function listingCurrencyDisplay(): ListingCurrencyDisplay {
  const display = process.env.NEXT_PUBLIC_LISTING_CURRENCY_DISPLAY?.trim();
  return currencyDisplays.includes(display as ListingCurrencyDisplay)
    ? (display as ListingCurrencyDisplay)
    : "symbol";
}

export function listingPriceDecimalMode(): ListingPriceDecimalMode {
  const mode = process.env.NEXT_PUBLIC_LISTING_PRICE_DECIMAL_MODE?.trim();
  return decimalModes.includes(mode as ListingPriceDecimalMode)
    ? (mode as ListingPriceDecimalMode)
    : "fixed";
}

export function priceInputLabel() {
  return `Price (${listingCurrency()})`;
}

export function listingCurrencyAmount(value: number, fractionDigits?: number) {
  const decimalMode = listingPriceDecimalMode();
  const minimumFractionDigits =
    typeof fractionDigits === "number"
      ? fractionDigits
      : decimalMode === "fixed"
        ? 2
        : 0;
  const maximumFractionDigits =
    typeof fractionDigits === "number"
      ? fractionDigits
      : decimalMode === "none"
        ? 0
        : 2;

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: listingCurrency(),
    currencyDisplay: listingCurrencyDisplay(),
    minimumFractionDigits,
    maximumFractionDigits
  }).format(value).replace(/\u00a0/g, " ");
}
