export type Listing = {
  id: string;
  sellerId: string;
  sellerEmail: string;
  slug: string;
  title: string;
  category: string;
  condition: string;
  price: number;
  quantity: number;
  sellerName: string;
  sellerHandle: string;
  sellerRating: number;
  location: string;
  description: string;
  itemSpecifics: string[];
  shipping: string;
  postageCost?: number;
  localPickup?: boolean;
  pickupInstructions?: string;
  status: "active" | "draft" | "sold";
  moderationState: "clear" | "hidden" | "appealed";
  moderationNote: string;
  moderationAppealNote: string;
  coverStyle:
    | "activewear"
    | "artisan-collectibles"
    | "auto-accessories"
    | "auto-electronics"
    | "auto-parts"
    | "beauty-wellness"
    | "books-media-learning"
    | "business-office"
    | "collectibles-premium"
    | "computers-office-tech"
    | "digital-product"
    | "electronics-gadgets"
    | "fashion-accessories"
    | "garden-outdoor-living"
    | "general-merchandise"
    | "handmade-goods"
    | "home-goods"
    | "kitchen-dining"
    | "office-electronics"
    | "office-supplies"
    | "outdoor-electronics"
    | "outdoor-travel"
    | "parts-accessories"
    | "parts-tools"
    | "personal-care"
    | "premium-goods"
    | "software-license"
    | "sports-fitness"
    | "template-learning-resource"
    | "toys-games";
  colors: [string, string];
  primaryImageUrl: string;
  imageUrls: string[];
  mediumImageUrls?: string[];
  thumbnailImageUrls?: string[];
  imageRotations: number[];
  savedCount?: number;
  cartAddCount?: number;
  orderCount?: number;
  popularScore?: number;
  variantOptions?: ProductVariantOption[];
  variants?: ProductVariant[];
};

export type ProductVariantOption = {
  name: string;
  values: string[];
};

export type ProductVariant = {
  id: string;
  sku?: string;
  optionValues: Record<string, string>;
  price?: number;
  compareAtPrice?: number;
  quantity: number;
  imageUrl?: string;
  status: "active" | "out_of_stock" | "disabled";
};

export const marketplaceHighlights = [
  {
    label: "Launch focus",
    value: "MVP",
    copy: "Browse, auth, seller listings, saved items, and cart flows first."
  },
  {
    label: "Backend",
    value: "Firebase",
    copy: "Auth, Firestore, and Storage support the eBay-style marketplace foundation."
  },
  {
    label: "Commerce model",
    value: "Fixed price",
    copy: "Every listing is a direct purchase flow with no bidding or auction states."
  }
] as const;

export const sampleListings: Listing[] = [
  {
    id: "ec-1001",
    sellerId: "seller-pixelpawn",
    sellerEmail: "",
    slug: "aurora-wireless-headphones",
    title: "Aurora Wireless Headphones",
    category: "Electronics",
    condition: "Like new",
    price: 84,
    quantity: 3,
    sellerName: "Urban Supply Co",
    sellerHandle: "urbansupply",
    sellerRating: 4.9,
    location: "Melbourne, VIC",
    description: "Noise-cancelling over-ear headphones with USB-C charging, soft carry case, and same-day dispatch.",
    itemSpecifics: ["Bluetooth", "USB-C charging", "Carry case included"],
    shipping: "Dispatches within 24 hours",
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    coverStyle: "electronics-gadgets",
    colors: ["#0f5bd8", "#19a286"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    variantOptions: [
      { name: "Color", values: ["Black", "White"] }
    ],
    variants: [
      {
        id: "color-black",
        optionValues: { Color: "Black" },
        quantity: 2,
        status: "active"
      },
      {
        id: "color-white",
        optionValues: { Color: "White" },
        quantity: 1,
        status: "active"
      }
    ]
  },
  {
    id: "ec-1002",
    sellerId: "seller-savepointsam",
    sellerEmail: "",
    slug: "linen-desk-organiser-set",
    title: "Linen Desk Organiser Set",
    category: "Home & Lifestyle",
    condition: "Good",
    price: 35,
    quantity: 2,
    sellerName: "Studio Nook",
    sellerHandle: "studionook",
    sellerRating: 4.7,
    location: "Geelong, VIC",
    description: "Three-piece desk organiser with linen-wrapped trays and light surface wear.",
    itemSpecifics: ["Three-piece set", "Linen finish", "Local pickup optional"],
    shipping: "Pickup or standard tracked shipping",
    localPickup: true,
    pickupInstructions: "Arrange collection after checkout.",
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    coverStyle: "kitchen-dining",
    colors: ["#1f2d56", "#0e7c86"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    variantOptions: [],
    variants: []
  },
  {
    id: "ec-1003",
    sellerId: "seller-frameperfect",
    sellerEmail: "",
    slug: "ceramic-tea-tasting-bundle",
    title: "Ceramic Tea Tasting Bundle",
    category: "Toys & Collectibles",
    condition: "Like new",
    price: 118,
    quantity: 1,
    sellerName: "FramePerfect",
    sellerHandle: "frameperfect",
    sellerRating: 5,
    location: "Perth, WA",
    description: "Small-batch ceramic cup set with tasting notes, gift sleeve, and boxed shipping.",
    itemSpecifics: ["Ceramic set", "Gift sleeve", "Tasting notes"],
    shipping: "Boxed shipment with signature on delivery",
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    coverStyle: "collectibles-premium",
    colors: ["#24634c", "#d88b32"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    variantOptions: [],
    variants: []
  },
  {
    id: "ec-1004",
    sellerId: "seller-docksidegames",
    sellerEmail: "",
    slug: "brand-launch-template-pack",
    title: "Brand Launch Template Pack",
    category: "Digital Goods",
    condition: "New",
    price: 24,
    quantity: 10,
    sellerName: "Dockside Digital",
    sellerHandle: "docksidedigital",
    sellerRating: 4.8,
    location: "Brisbane, QLD",
    description: "Editable launch checklist, campaign calendar, and product page copy templates delivered after purchase.",
    itemSpecifics: ["Digital files", "Editable templates", "Instant delivery window"],
    shipping: "Sent by secure message after checkout",
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    coverStyle: "digital-product",
    colors: ["#c24a2b", "#ef9150"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    variantOptions: [],
    variants: []
  },
  {
    id: "ec-1005",
    sellerId: "seller-retrorelay",
    sellerEmail: "",
    slug: "trailproof-camp-lantern",
    title: "Trailproof Camp Lantern",
    category: "Sports & Outdoors",
    condition: "Used",
    price: 58,
    quantity: 1,
    sellerName: "RetroRelay",
    sellerHandle: "retrorelay",
    sellerRating: 4.6,
    location: "Adelaide, SA",
    description: "Rechargeable camp lantern with tested battery, weather-resistant shell, and protective sleeve.",
    itemSpecifics: ["Rechargeable", "Tested", "Weather-resistant"],
    shipping: "Tracked shipping with protective sleeve",
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    coverStyle: "outdoor-travel",
    colors: ["#5b6f2a", "#d3a345"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    variantOptions: [],
    variants: []
  }
];

export const sellerListings = sampleListings.filter((listing) =>
  ["urbansupply", "frameperfect"].includes(listing.sellerHandle)
);

export const savedListings = [sampleListings[1], sampleListings[4]];

export const cartListings = [sampleListings[0], sampleListings[2]];

export function getListingBySlug(slug: string) {
  return sampleListings.find((listing) => listing.slug === slug);
}
