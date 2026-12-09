function normalizedAppUrl() {
  const value = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (!value) {
    return "https://ecommerce-phi-steel-42.vercel.app";
  }

  return value.replace(/\/+$/, "");
}

export const appConfig = {
  name: process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Vendora",
  url: normalizedAppUrl(),
  shortName: process.env.NEXT_PUBLIC_APP_SHORT_NAME?.trim() || "V",
  features: {
    featuredProducts: process.env.NEXT_PUBLIC_FEATURED_PRODUCTS_ENABLED !== "false"
  },
  tagline:
    process.env.NEXT_PUBLIC_APP_TAGLINE?.trim()
    || "Discover more. Sell with confidence.",
  description:
    process.env.NEXT_PUBLIC_APP_DESCRIPTION?.trim()
    || "A trusted multi-vendor marketplace for buying and selling with confidence."
};

export function appPossessiveName() {
  return appConfig.name.endsWith("s") ? `${appConfig.name}'` : `${appConfig.name}'s`;
}
