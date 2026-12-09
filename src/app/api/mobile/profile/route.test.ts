import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUserProfile = vi.fn();
const setUserProfile = vi.fn();
const userRef = { get: getUserProfile, set: setUserProfile };

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken,
    getUser: vi.fn().mockResolvedValue({ disabled: false })
  }),
  adminDb: () => ({
    collection: (name: string) => {
      if (name !== "users") throw new Error(`Unexpected collection ${name}`);
      return { doc: () => userRef };
    }
  })
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    serverTimestamp: () => ({ __serverTimestamp: true })
  }
}));

function profileRequest(body: Record<string, unknown>, token = "token") {
  return new Request("http://localhost/api/mobile/profile", {
    method: "POST",
    headers: token
      ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
      : { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("/api/mobile/profile", () => {
  beforeEach(() => {
    vi.resetModules();
    verifyIdToken.mockReset();
    getUserProfile.mockReset();
    setUserProfile.mockReset();
    verifyIdToken.mockResolvedValue({ uid: "buyer-1", email: "buyer@example.com", name: "Buyer One" });
    getUserProfile.mockResolvedValue({ data: () => ({ addresses: [], primaryAddressId: "" }) });
    setUserProfile.mockResolvedValue(undefined);
  });

  it("updates profile fields server-side", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      profileRequest({
        action: "update_profile",
        displayName: "Waqqas Sharif",
        handle: "@Waqqas Store!",
        location: "Karachi"
      }) as never
    );

    expect(response.status).toBe(200);
    expect(setUserProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "Waqqas Sharif",
        handle: "waqqasstore",
        location: "Karachi",
        email: "buyer@example.com"
      }),
      { merge: true }
    );
  });

  it("saves an address and makes it primary when requested", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      profileRequest({
        action: "save_address",
        makePrimary: true,
        address: {
          id: "home",
          label: "Home",
          recipientName: "Waqqas",
          street1: "1 Market Road",
          city: "Karachi",
          state: "Sindh",
          postalCode: "74000",
          country: "PK",
          phone: "03000000000"
        }
      }) as never
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.primaryAddressId).toBe("home");
    expect(setUserProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        primaryAddressId: "home",
        addresses: [expect.objectContaining({ id: "home", city: "Karachi" })]
      }),
      { merge: true }
    );
  });

  it("rejects invalid address payloads", async () => {
    const { POST } = await import("./route");
    const response = await POST(profileRequest({ action: "save_address", address: { id: "bad" } }) as never);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toContain("Fill in recipient");
    expect(setUserProfile).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    const { POST } = await import("./route");
    const response = await POST(profileRequest({ action: "sync_profile" }, "") as never);

    expect(response.status).toBe(401);
    expect(setUserProfile).not.toHaveBeenCalled();
  });
});
