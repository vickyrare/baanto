/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { optimizeImageForUpload } from "@/lib/image-upload";

type MockImageMode = "load" | "error";

let imageMode: MockImageMode = "load";
let imageWidth = 1200;
let imageHeight = 800;
let nextBlob: Blob | null = null;
let lastCanvas: { width: number; height: number } | null = null;
const createObjectURL = vi.fn(() => "blob:mock-image");
const revokeObjectURL = vi.fn();
const drawImage = vi.fn();
const fillRect = vi.fn();
const rotate = vi.fn();
const translate = vi.fn();

class MockImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  width = imageWidth;
  height = imageHeight;

  set src(_value: string) {
    this.width = imageWidth;
    this.height = imageHeight;
    window.setTimeout(() => {
      if (imageMode === "error") {
        this.onerror?.();
        return;
      }

      this.onload?.();
    }, 0);
  }
}

function imageFile(size = 1000, type = "image/png", name = "cover.png") {
  return new File([new Uint8Array(size)], name, { type });
}

describe("optimizeImageForUpload", () => {
  const originalImage = globalThis.Image;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalCreateElement = document.createElement.bind(document);

  beforeEach(() => {
    imageMode = "load";
    imageWidth = 1200;
    imageHeight = 800;
    nextBlob = new Blob(["small"], { type: "image/jpeg" });
    lastCanvas = null;
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    drawImage.mockClear();
    fillRect.mockClear();
    rotate.mockClear();
    translate.mockClear();

    globalThis.Image = MockImage as unknown as typeof Image;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    document.createElement = ((tagName: string, options?: ElementCreationOptions) => {
      if (tagName !== "canvas") {
        return originalCreateElement(tagName, options);
      }

      const canvas = originalCreateElement("canvas") as HTMLCanvasElement;
      canvas.getContext = vi.fn(() => ({
        drawImage,
        fillRect,
        rotate,
        translate,
        set fillStyle(_value: string) {
          // jsdom canvas context shim.
        }
      })) as unknown as HTMLCanvasElement["getContext"];
      canvas.toBlob = vi.fn((callback: BlobCallback) => {
        lastCanvas = { width: canvas.width, height: canvas.height };
        callback(nextBlob);
      });
      return canvas;
    }) as typeof document.createElement;
  });

  afterEach(() => {
    globalThis.Image = originalImage;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    document.createElement = originalCreateElement as typeof document.createElement;
  });

  it("passes through unsupported image types without loading them", async () => {
    const file = imageFile(100, "image/gif", "animated.gif");

    const result = await optimizeImageForUpload(file, {
      maxWidth: 512,
      maxHeight: 512
    });

    expect(result).toEqual({
      file,
      extension: "gif",
      contentType: "image/gif"
    });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("resizes and rotates images before upload", async () => {
    const file = imageFile();

    const result = await optimizeImageForUpload(file, {
      maxWidth: 600,
      maxHeight: 400,
      quality: 0.8,
      rotationDegrees: 90
    });

    expect(result.file).not.toBe(file);
    expect(result.file.name).toBe("cover.jpg");
    expect(result.extension).toBe("jpg");
    expect(result.contentType).toBe("image/jpeg");
    expect(lastCanvas).toEqual({ width: 267, height: 400 });
    expect(translate).toHaveBeenCalledWith(267 / 2, 400 / 2);
    expect(rotate).toHaveBeenCalledWith(Math.PI / 2);
    expect(drawImage).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-image");
  });

  it("keeps the original file when an unrotated optimized blob is larger", async () => {
    const file = imageFile(5, "image/jpeg", "small.jpg");
    nextBlob = new Blob(["this blob is larger"], { type: "image/jpeg" });

    const result = await optimizeImageForUpload(file, {
      maxWidth: 512,
      maxHeight: 512,
      rotationDegrees: 0
    });

    expect(result.file).toBe(file);
    expect(result.extension).toBe("jpg");
    expect(result.contentType).toBe("image/jpeg");
  });

  it("falls back to the original file when image loading fails", async () => {
    const file = imageFile();
    imageMode = "error";

    const result = await optimizeImageForUpload(file, {
      maxWidth: 512,
      maxHeight: 512
    });

    expect(result.file).toBe(file);
    expect(result.extension).toBe("png");
    expect(result.contentType).toBe("image/png");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-image");
  });
});
