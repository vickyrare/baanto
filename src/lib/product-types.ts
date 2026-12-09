import type { Listing } from "@/lib/mock-data";
import type { EcommerceCategory } from "@/lib/categories";

export type ProductTypeOption = { value: Listing["coverStyle"]; label: string };

export const productTypeOptions: ProductTypeOption[] = [
  { value: "general-merchandise", label: "General merchandise" },
  { value: "outdoor-travel", label: "Outdoor & travel" },
  { value: "parts-tools", label: "Parts & tools" },
  { value: "beauty-wellness", label: "Beauty & wellness" },
  { value: "fashion-accessories", label: "Fashion & accessories" },
  { value: "electronics-gadgets", label: "Electronics & gadgets" },
  { value: "collectibles-premium", label: "Collectibles & premium goods" },
  { value: "business-office", label: "Business & office" },
  { value: "digital-product", label: "Digital product" },
  { value: "sports-fitness", label: "Sports & fitness" },
  { value: "books-media-learning", label: "Books, media & learning" }
];

export const productTypeOptionsByCategory: Record<EcommerceCategory, ProductTypeOption[]> = {
  Automotive: [
    { value: "auto-parts", label: "Parts & tools" },
    { value: "auto-accessories", label: "Accessories" },
    { value: "auto-electronics", label: "Electronics" }
  ],
  "Beauty & Personal Care": [
    { value: "beauty-wellness", label: "Beauty & wellness" },
    { value: "personal-care", label: "Personal care" },
    { value: "premium-goods", label: "Premium goods" }
  ],
  "Books & Media": [
    { value: "books-media-learning", label: "Books, media & learning" },
    { value: "digital-product", label: "Digital product" },
    { value: "collectibles-premium", label: "Collectibles & premium goods" }
  ],
  "Business & Office": [
    { value: "business-office", label: "Business & office" },
    { value: "office-electronics", label: "Office electronics" },
    { value: "office-supplies", label: "Office supplies" }
  ],
  "Digital Goods": [
    { value: "digital-product", label: "Digital product" },
    { value: "template-learning-resource", label: "Template or learning resource" },
    { value: "software-license", label: "Software or license" }
  ],
  Electronics: [
    { value: "electronics-gadgets", label: "Electronics & gadgets" },
    { value: "computers-office-tech", label: "Computers & office tech" },
    { value: "parts-accessories", label: "Parts & accessories" }
  ],
  Fashion: [
    { value: "fashion-accessories", label: "Fashion & accessories" },
    { value: "premium-goods", label: "Premium goods" },
    { value: "activewear", label: "Activewear" }
  ],
  Handmade: [
    { value: "handmade-goods", label: "Handmade goods" },
    { value: "artisan-collectibles", label: "Artisan collectibles" },
    { value: "beauty-wellness", label: "Beauty & wellness" }
  ],
  "Home & Lifestyle": [
    { value: "home-goods", label: "Home goods" },
    { value: "kitchen-dining", label: "Kitchen & dining" },
    { value: "garden-outdoor-living", label: "Garden & outdoor living" }
  ],
  "Mixed Lots": [
    { value: "general-merchandise", label: "General merchandise" },
    { value: "collectibles-premium", label: "Collectibles & premium goods" },
    { value: "parts-tools", label: "Parts & tools" }
  ],
  "Sports & Outdoors": [
    { value: "sports-fitness", label: "Sports & fitness" },
    { value: "outdoor-travel", label: "Outdoor & travel" },
    { value: "outdoor-electronics", label: "Outdoor electronics" }
  ],
  "Toys & Collectibles": [
    { value: "collectibles-premium", label: "Collectibles & premium goods" },
    { value: "toys-games", label: "Toys & games" },
    { value: "books-media-learning", label: "Books, media & learning" }
  ]
};

export function getProductTypeOptionsForCategory(category: string): ProductTypeOption[] {
  return productTypeOptionsByCategory[category as EcommerceCategory] ?? productTypeOptions;
}

export function getDefaultProductTypeForCategory(category: string): Listing["coverStyle"] {
  return getProductTypeOptionsForCategory(category)[0]?.value ?? "general-merchandise";
}

export function normalizeProductTypeForCategory(
  category: string,
  value: Listing["coverStyle"]
): Listing["coverStyle"] {
  return getProductTypeOptionsForCategory(category).some((option) => option.value === value)
    ? value
    : getDefaultProductTypeForCategory(category);
}
