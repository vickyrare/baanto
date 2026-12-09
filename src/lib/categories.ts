export const ecommerceCategoryOptions = [
  "Automotive",
  "Beauty & Personal Care",
  "Books & Media",
  "Business & Office",
  "Digital Goods",
  "Electronics",
  "Fashion",
  "Handmade",
  "Home & Lifestyle",
  "Mixed Lots",
  "Sports & Outdoors",
  "Toys & Collectibles"
] as const;

export type EcommerceCategory = (typeof ecommerceCategoryOptions)[number];

export const defaultEcommerceCategory: EcommerceCategory = "Electronics";
