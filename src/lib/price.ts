export function parsePriceInput(value: string) {
  const price = Number(value);

  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }

  return Math.round(price * 100) / 100;
}
