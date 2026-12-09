import { describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import { buildDefaultProfile, upsertUserProfile } from "@/lib/firebase/user-profile";

const firestoreMocks = vi.hoisted(() => ({
  doc: vi.fn(() => ({ path: "users/user-1" })),
  setDoc: vi.fn(),
  serverTimestamp: vi.fn(() => "server-time")
}));

vi.mock("firebase/firestore", () => ({
  doc: firestoreMocks.doc,
  setDoc: firestoreMocks.setDoc,
  serverTimestamp: firestoreMocks.serverTimestamp
}));

describe("user profile defaults", () => {
  it("does not default new user profiles to a specific city", () => {
    const profile = buildDefaultProfile({
      uid: "user-1",
      email: "seller@example.com",
      displayName: null,
      photoURL: null
    } as unknown as User);

    expect(profile.location).toBe("");
  });

  it("does not write an empty location when creating a default profile", async () => {
    firestoreMocks.setDoc.mockResolvedValue(undefined);

    await upsertUserProfile({} as never, {
      uid: "user-1",
      email: "seller@example.com",
      displayName: null,
      photoURL: null
    } as unknown as User);

    expect(firestoreMocks.setDoc).toHaveBeenCalledWith(
      { path: "users/user-1" },
      expect.not.objectContaining({ location: "" }),
      { merge: true }
    );
  });

  it("writes location when it is explicitly provided", async () => {
    firestoreMocks.setDoc.mockResolvedValue(undefined);

    await upsertUserProfile(
      {} as never,
      {
        uid: "user-1",
        email: "seller@example.com",
        displayName: null,
        photoURL: null
      } as unknown as User,
      { location: "Brisbane, QLD" }
    );

    expect(firestoreMocks.setDoc).toHaveBeenCalledWith(
      { path: "users/user-1" },
      expect.objectContaining({ location: "Brisbane, QLD" }),
      { merge: true }
    );
  });
});
