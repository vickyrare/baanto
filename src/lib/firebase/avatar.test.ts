/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deleteObject: vi.fn(),
  getDownloadURL: vi.fn(),
  ref: vi.fn(),
  uploadBytes: vi.fn(),
  optimizeImageForUpload: vi.fn()
}));

vi.mock("firebase/storage", () => ({
  deleteObject: mocks.deleteObject,
  getDownloadURL: mocks.getDownloadURL,
  ref: mocks.ref,
  uploadBytes: mocks.uploadBytes
}));

vi.mock("@/lib/image-upload", () => ({
  optimizeImageForUpload: mocks.optimizeImageForUpload
}));

function encodedAvatarUrl(path: string) {
  return `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/${encodeURIComponent(path)}?alt=media`;
}

describe("uploadUserAvatar", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-20T10:00:00.000Z"));
    mocks.deleteObject.mockReset();
    mocks.getDownloadURL.mockReset();
    mocks.ref.mockReset();
    mocks.uploadBytes.mockReset();
    mocks.optimizeImageForUpload.mockReset();

    mocks.ref.mockImplementation((_storage, path: string) => ({ path }));
    mocks.getDownloadURL.mockResolvedValue("https://storage.test/new-avatar.jpg");
  });

  it("uploads the optimized avatar and deletes the previous avatar for the same user", async () => {
    const { uploadUserAvatar } = await import("./avatar");
    const originalFile = new File(["original"], "profile.png", { type: "image/png" });
    const optimizedFile = new File(["optimized"], "profile.jpg", { type: "image/jpeg" });
    mocks.optimizeImageForUpload.mockResolvedValue({
      file: optimizedFile,
      extension: "jpg",
      contentType: "image/jpeg"
    });

    const result = await uploadUserAvatar(
      {} as never,
      "user-1",
      originalFile,
      encodedAvatarUrl("user-avatars/user-1/profile-old.jpg")
    );

    expect(result).toBe("https://storage.test/new-avatar.jpg");
    expect(mocks.optimizeImageForUpload).toHaveBeenCalledWith(originalFile, {
      maxWidth: 512,
      maxHeight: 512,
      quality: 0.86
    });
    expect(mocks.uploadBytes).toHaveBeenCalledWith(
      { path: "user-avatars/user-1/profile-1779271200000.jpg" },
      optimizedFile,
      { contentType: "image/jpeg" }
    );
    expect(mocks.deleteObject).toHaveBeenCalledWith({
      path: "user-avatars/user-1/profile-old.jpg"
    });
  });

  it("does not delete an avatar URL outside the current user's avatar folder", async () => {
    const { uploadUserAvatar } = await import("./avatar");
    const originalFile = new File(["original"], "profile.png", { type: "image/png" });
    const optimizedFile = new File(["optimized"], "profile.jpg", { type: "image/jpeg" });
    mocks.optimizeImageForUpload.mockResolvedValue({
      file: optimizedFile,
      extension: "jpg",
      contentType: "image/jpeg"
    });

    await uploadUserAvatar(
      {} as never,
      "user-1",
      originalFile,
      encodedAvatarUrl("user-avatars/user-2/profile-old.jpg")
    );

    expect(mocks.deleteObject).not.toHaveBeenCalled();
  });

  it("still returns the new avatar URL when previous avatar cleanup fails", async () => {
    const { uploadUserAvatar } = await import("./avatar");
    const originalFile = new File(["original"], "profile.png", { type: "image/png" });
    const optimizedFile = new File(["optimized"], "profile.jpg", { type: "image/jpeg" });
    mocks.optimizeImageForUpload.mockResolvedValue({
      file: optimizedFile,
      extension: "jpg",
      contentType: "image/jpeg"
    });
    mocks.deleteObject.mockRejectedValue(new Error("cleanup failed"));

    const result = await uploadUserAvatar(
      {} as never,
      "user-1",
      originalFile,
      encodedAvatarUrl("user-avatars/user-1/profile-old.jpg")
    );

    expect(result).toBe("https://storage.test/new-avatar.jpg");
    expect(mocks.deleteObject).toHaveBeenCalledTimes(1);
  });
});
