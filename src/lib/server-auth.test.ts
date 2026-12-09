import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyIdToken = vi.fn();
const getUser = vi.fn();

vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({
    verifyIdToken,
    getUser,
  }),
}));

describe("server auth helpers", () => {
  beforeEach(() => {
    verifyIdToken.mockReset();
    getUser.mockReset();
    verifyIdToken.mockResolvedValue({ uid: "user-1" });
    getUser.mockResolvedValue({ uid: "user-1", disabled: false });
  });

  it("verifies ID tokens with revoked-token checking enabled", async () => {
    const { verifyApiUser } = await import("./server-auth");

    await expect(verifyApiUser("token-1")).resolves.toEqual({ uid: "user-1" });

    expect(verifyIdToken).toHaveBeenCalledWith("token-1", true);
    expect(getUser).toHaveBeenCalledWith("user-1");
  });

  it("rejects disabled Firebase users", async () => {
    getUser.mockResolvedValue({ uid: "user-1", disabled: true });
    const { verifyApiUser, authErrorResponse } = await import("./server-auth");

    await expect(verifyApiUser("token-1")).rejects.toMatchObject({
      message: "This account has been disabled.",
      status: 403,
    });

    const response = authErrorResponse(
      await verifyApiUser("token-1").catch((error) => error),
    );
    expect(response?.status).toBe(403);
    await expect(response?.json()).resolves.toEqual({
      ok: false,
      error: "This account has been disabled.",
    });
  });

  it("returns a friendly response for revoked ID tokens", async () => {
    const { authErrorResponse } = await import("./server-auth");

    const response = authErrorResponse({ code: "auth/id-token-revoked" });

    expect(response?.status).toBe(401);
    await expect(response?.json()).resolves.toEqual({
      ok: false,
      error: "Your session has expired. Please sign in again.",
    });
  });
});
