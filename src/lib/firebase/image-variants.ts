import { getDownloadURL, ref, uploadBytes, type FirebaseStorage } from "firebase/storage";
import { optimizeImageForUpload } from "@/lib/image-upload";

export type UploadedImageVariants = {
  url: string;
  mediumUrl: string;
  thumbnailUrl: string;
};

async function uploadVariant(
  storage: FirebaseStorage,
  path: string,
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality: number,
  rotationDegrees: number
) {
  const optimized = await optimizeImageForUpload(file, {
    maxWidth,
    maxHeight,
    quality,
    rotationDegrees,
    mimeType: "image/webp"
  });
  const imageRef = ref(storage, `${path}.${optimized.extension}`);
  await uploadBytes(imageRef, optimized.file, { contentType: optimized.contentType });
  return getDownloadURL(imageRef);
}

export async function uploadListingImageVariants(
  storage: FirebaseStorage,
  basePath: string,
  file: File,
  rotationDegrees = 0
): Promise<UploadedImageVariants> {
  const [url, mediumUrl, thumbnailUrl] = await Promise.all([
    uploadVariant(storage, `${basePath}-large`, file, 1600, 1600, 0.84, rotationDegrees),
    uploadVariant(storage, `${basePath}-medium`, file, 820, 820, 0.8, rotationDegrees),
    uploadVariant(storage, `${basePath}-thumbnail`, file, 260, 260, 0.74, rotationDegrees)
  ]);

  return { url, mediumUrl, thumbnailUrl };
}
