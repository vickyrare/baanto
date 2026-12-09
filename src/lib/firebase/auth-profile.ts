import type { Auth, User } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { ensureCurrentUser } from "@/lib/firebase/session";
import { getUserProfile, upsertUserProfile, type UserProfile } from "@/lib/firebase/user-profile";

export async function ensureCurrentUserProfile(auth: Auth, firestore: Firestore) {
  const user = await ensureCurrentUser(auth);
  const existingProfile = await getUserProfile(firestore, user.uid);

  if (existingProfile) {
    return { user, profile: existingProfile };
  }

  const profile = await upsertUserProfile(firestore, user);
  return { user, profile };
}

export async function syncUserProfile(
  firestore: Firestore,
  user: User,
  profile: Partial<UserProfile> = {}
) {
  const existingProfile = await getUserProfile(firestore, user.uid);
  const {
    isAdmin: _existingIsAdmin,
    isSeller: _existingIsSeller,
    sellerActivatedAt: _existingSellerActivatedAt,
    sellerActivatedBy: _existingSellerActivatedBy,
    ...existingProfileFields
  } = existingProfile ?? {};
  const {
    isAdmin: _profileIsAdmin,
    isSeller: _profileIsSeller,
    sellerActivatedAt: _profileSellerActivatedAt,
    sellerActivatedBy: _profileSellerActivatedBy,
    ...profileFields
  } = profile;

  return upsertUserProfile(firestore, user, {
    ...existingProfileFields,
    ...profileFields
  });
}
