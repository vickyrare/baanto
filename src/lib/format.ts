import { listingCurrencyAmount } from "@/lib/currency";

export function money(value: number) {
  return listingCurrencyAmount(value);
}
