import type { Listing, ProductVariant, ProductVariantOption } from "@/lib/mock-data";

export type SelectedVariant = {
  variant: ProductVariant | null;
  quantity: number;
  price: number;
  label: string;
};

export function variantOptionLabel(optionValues: Record<string, string>) {
  return Object.entries(optionValues)
    .filter(([, value]) => value.trim())
    .map(([name, value]) => `${name}: ${value}`)
    .join(" · ");
}

export function variantLabel(variant: ProductVariant | null) {
  return variant ? variantOptionLabel(variant.optionValues) : "";
}

export function variantQuantity(listing: Listing, variantId?: string | null) {
  if (!variantId) {
    return listing.quantity;
  }

  return (listing.variants ?? []).find((variant) => variant.id === variantId)?.quantity ?? 0;
}

export function selectedVariant(listing: Listing, variantId?: string | null): SelectedVariant {
  const variant = variantId
    ? (listing.variants ?? []).find((item) => item.id === variantId) ?? null
    : null;

  return {
    variant,
    quantity: variant ? variant.quantity : listing.quantity,
    price: variant?.price ?? listing.price,
    label: variantLabel(variant)
  };
}

export function firstAvailableVariant(listing: Listing) {
  return (listing.variants ?? []).find((variant) => variant.status === "active" && variant.quantity > 0) ?? null;
}

export function buildVariantId(optionValues: Record<string, string>) {
  const slug = Object.entries(optionValues)
    .map(([name, value]) => `${name}-${value}`)
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `variant-${Date.now().toString(36)}`;
}

export function parseVariantValues(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function buildVariantOptionsFromRows(rows: Array<{ name: string; values: string }>): ProductVariantOption[] {
  return rows
    .map((row) => ({
      name: row.name.trim(),
      values: parseVariantValues(row.values)
    }))
    .filter((option) => option.name && option.values.length > 0);
}

export function buildVariantOptions(sizeValues: string[], colorValues: string[]): ProductVariantOption[] {
  return [
    { name: "Size", values: sizeValues },
    { name: "Color", values: colorValues }
  ].filter((option) => option.values.length > 0);
}

export function buildVariantsFromVariantOptions(
  variantOptions: ProductVariantOption[],
  baseQuantity: number,
  existingVariants: ProductVariant[] = []
): ProductVariant[] {
  if (!variantOptions.length) {
    return [];
  }

  const variants: ProductVariant[] = [];

  function walk(optionIndex: number, optionValues: Record<string, string>) {
    if (optionIndex >= variantOptions.length) {
      if (!Object.keys(optionValues).length) {
        return;
      }

      const id = buildVariantId(optionValues);
      const existingVariant = existingVariants.find((variant) => variant.id === id);
      const quantity = existingVariant?.quantity ?? baseQuantity;

      variants.push({
        id,
        optionValues,
        ...(existingVariant?.sku ? { sku: existingVariant.sku } : {}),
        ...(existingVariant?.price !== undefined ? { price: existingVariant.price } : {}),
        ...(existingVariant?.compareAtPrice !== undefined ? { compareAtPrice: existingVariant.compareAtPrice } : {}),
        ...(existingVariant?.imageUrl ? { imageUrl: existingVariant.imageUrl } : {}),
        quantity,
        status: quantity > 0 ? existingVariant?.status === "disabled" ? "disabled" : "active" : "out_of_stock"
      });

      return;
    }

    const option = variantOptions[optionIndex];
    if (!option) {
      return;
    }

    for (const value of option.values) {
      walk(optionIndex + 1, { ...optionValues, [option.name]: value });
    }
  }

  walk(0, {});
  return variants;
}

export function buildVariantsFromOptions(
  sizeValues: string[],
  colorValues: string[],
  baseQuantity: number,
  existingVariants: ProductVariant[] = []
): ProductVariant[] {
  return buildVariantsFromVariantOptions(
    buildVariantOptions(sizeValues, colorValues),
    baseQuantity,
    existingVariants
  );
}

export function variantTotalQuantity(variants: ProductVariant[]) {
  return variants.reduce((total, variant) => total + variant.quantity, 0);
}
