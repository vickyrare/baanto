import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type Firestore
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { appConfig } from "@/lib/app-config";

export type UserProfile = {
  displayName: string;
  email: string;
  handle: string;
  location: string;
  photoURL: string;
  addresses: UserAddress[];
  primaryAddressId: string;
  activityLastSeenAt: number;
  messagesLastSeenAt: number;
  isAdmin: boolean;
  isSeller: boolean;
  sellerActivatedAt: number;
  sellerActivatedBy: string;
  accountStatus: "active" | "restricted" | "suspended";
  restrictionReason: string;
};

export type UserAddress = {
  id: string;
  label: string;
  recipientName: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
};

export function sanitizeHandle(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

function defaultHandle(user: User) {
  const emailRoot = user.email?.split("@")[0] ?? "";
  return sanitizeHandle(emailRoot || user.uid.slice(0, 12)) || `seller-${user.uid.slice(0, 6)}`;
}

export function buildDefaultProfile(user: User): UserProfile {
  return {
    displayName: user.displayName?.trim() || user.email?.split("@")[0] || `${appConfig.name} Seller`,
    email: user.email ?? "",
    handle: defaultHandle(user),
    location: "",
    photoURL: user.photoURL ?? "",
    addresses: [],
    primaryAddressId: "",
    activityLastSeenAt: 0,
    messagesLastSeenAt: 0,
    isAdmin: false,
    isSeller: false,
    sellerActivatedAt: 0,
    sellerActivatedBy: "",
    accountStatus: "active",
    restrictionReason: ""
  };
}

function normalizeAddress(value: unknown): UserAddress | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const address = value as Partial<UserAddress>;
  if (
    typeof address.id !== "string" ||
    typeof address.label !== "string" ||
    typeof address.recipientName !== "string" ||
    typeof address.street1 !== "string" ||
    typeof address.city !== "string" ||
    typeof address.state !== "string" ||
    typeof address.postalCode !== "string" ||
    typeof address.country !== "string"
  ) {
    return null;
  }

  return {
    id: address.id,
    label: address.label,
    recipientName: address.recipientName,
    street1: address.street1,
    street2: typeof address.street2 === "string" ? address.street2 : "",
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
    phone: typeof address.phone === "string" ? address.phone : ""
  };
}

export async function getUserProfile(firestore: Firestore, userId: string) {
  const snapshot = await getDoc(doc(firestore, "users", userId));
  if (!snapshot.exists()) {
    return null;
  }

  const data = snapshot.data();
  const addresses = Array.isArray(data.addresses)
    ? data.addresses.map(normalizeAddress).filter((address): address is UserAddress => Boolean(address))
    : [];
  const primaryAddressId =
    typeof data.primaryAddressId === "string" &&
    addresses.some((address) => address.id === data.primaryAddressId)
      ? data.primaryAddressId
      : addresses[0]?.id ?? "";

  return {
    displayName: typeof data.displayName === "string" ? data.displayName : `${appConfig.name} Seller`,
    email: typeof data.email === "string" ? data.email : "",
    handle: typeof data.handle === "string" ? data.handle : "",
    location: typeof data.location === "string" ? data.location : "",
    photoURL: typeof data.photoURL === "string" ? data.photoURL : "",
    addresses,
    primaryAddressId,
    activityLastSeenAt:
      typeof data.activityLastSeenAt === "number" ? data.activityLastSeenAt : 0,
    messagesLastSeenAt:
      typeof data.messagesLastSeenAt === "number" ? data.messagesLastSeenAt : 0,
    isAdmin: data.isAdmin === true,
    isSeller: data.isSeller === true,
    sellerActivatedAt:
      typeof data.sellerActivatedAt === "number"
        ? data.sellerActivatedAt
        : typeof data.sellerActivatedAt?.toMillis === "function"
          ? data.sellerActivatedAt.toMillis()
          : 0,
    sellerActivatedBy: typeof data.sellerActivatedBy === "string" ? data.sellerActivatedBy : "",
    accountStatus:
      data.accountStatus === "restricted" || data.accountStatus === "suspended"
        ? data.accountStatus
        : "active",
    restrictionReason: typeof data.restrictionReason === "string" ? data.restrictionReason : ""
  } satisfies UserProfile;
}

export async function upsertUserProfile(
  firestore: Firestore,
  user: User,
  profile: Partial<UserProfile> = {}
) {
  const base = buildDefaultProfile(user);
  const addresses = Array.isArray(profile.addresses) ? profile.addresses : base.addresses;
  const nextProfile: UserProfile = {
    displayName: profile.displayName?.trim() || base.displayName,
    email: profile.email?.trim() || user.email || base.email,
    handle: sanitizeHandle(profile.handle || base.handle) || base.handle,
    location: profile.location?.trim() || base.location,
    photoURL: profile.photoURL?.trim() || user.photoURL || base.photoURL,
    addresses,
    primaryAddressId:
      typeof profile.primaryAddressId === "string" &&
      addresses.some((address) => address.id === profile.primaryAddressId)
        ? profile.primaryAddressId
        : addresses[0]?.id ?? base.primaryAddressId,
    activityLastSeenAt:
      typeof profile.activityLastSeenAt === "number" ? profile.activityLastSeenAt : base.activityLastSeenAt,
    messagesLastSeenAt:
      typeof profile.messagesLastSeenAt === "number" ? profile.messagesLastSeenAt : base.messagesLastSeenAt,
    isAdmin: profile.isAdmin === true,
    isSeller: profile.isSeller === true,
    sellerActivatedAt:
      typeof profile.sellerActivatedAt === "number" ? profile.sellerActivatedAt : base.sellerActivatedAt,
    sellerActivatedBy:
      typeof profile.sellerActivatedBy === "string" ? profile.sellerActivatedBy : base.sellerActivatedBy,
    accountStatus:
      profile.accountStatus === "restricted" || profile.accountStatus === "suspended"
        ? profile.accountStatus
        : base.accountStatus,
    restrictionReason:
      typeof profile.restrictionReason === "string" ? profile.restrictionReason : base.restrictionReason
  };

  const profileData: Record<string, unknown> = {
    displayName: nextProfile.displayName,
    email: nextProfile.email,
    handle: nextProfile.handle,
    photoURL: nextProfile.photoURL,
    addresses: nextProfile.addresses,
    primaryAddressId: nextProfile.primaryAddressId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  if (Object.prototype.hasOwnProperty.call(profile, "location")) {
    profileData.location = nextProfile.location;
  }

  if (typeof profile.activityLastSeenAt === "number") {
    profileData.activityLastSeenAt = profile.activityLastSeenAt;
  }

  if (typeof profile.messagesLastSeenAt === "number") {
    profileData.messagesLastSeenAt = profile.messagesLastSeenAt;
  }

  if (typeof profile.isAdmin === "boolean") {
    profileData.isAdmin = profile.isAdmin;
  }

  if (typeof profile.isSeller === "boolean") {
    profileData.isSeller = profile.isSeller;
  }

  if (typeof profile.sellerActivatedAt === "number") {
    profileData.sellerActivatedAt = profile.sellerActivatedAt;
  }

  if (typeof profile.sellerActivatedBy === "string") {
    profileData.sellerActivatedBy = profile.sellerActivatedBy;
  }

  await setDoc(
    doc(firestore, "users", user.uid),
    profileData,
    { merge: true }
  );

  return nextProfile;
}

export async function markMessagesSeen(firestore: Firestore, user: User, seenAt: number) {
  await setDoc(
    doc(firestore, "users", user.uid),
    {
      messagesLastSeenAt: seenAt,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}
