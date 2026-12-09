import {
  getDownloadURL,
  ref,
  uploadBytes,
  type FirebaseStorage
} from "firebase/storage";
import { optimizeImageForUpload } from "@/lib/image-upload";

function messageImagePath(conversationId: string, userId: string, extension: string) {
  return `conversation-images/${conversationId}/${userId}/message-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${extension}`;
}

async function uploadOptimizedMessageImage(
  storage: FirebaseStorage,
  conversationId: string,
  userId: string,
  file: File,
  sizeName: "large" | "medium" | "thumbnail",
  maxWidth: number,
  maxHeight: number,
  quality: number
) {
  const optimized = await optimizeImageForUpload(file, {
    maxWidth,
    maxHeight,
    quality,
    mimeType: "image/webp"
  });
  const imageRef = ref(storage, messageImagePath(conversationId, userId, `${sizeName}.${optimized.extension}`));

  await uploadBytes(imageRef, optimized.file, {
    contentType: optimized.contentType
  });

  return getDownloadURL(imageRef);
}

export async function uploadMessageImages(
  storage: FirebaseStorage,
  conversationId: string,
  userId: string,
  files: File[]
) {
  const uploaded = await Promise.all(
    files.map(async (file) => {
      const [url, mediumUrl, thumbnailUrl] = await Promise.all([
        uploadOptimizedMessageImage(storage, conversationId, userId, file, "large", 1200, 1200, 0.82),
        uploadOptimizedMessageImage(storage, conversationId, userId, file, "medium", 720, 720, 0.78),
        uploadOptimizedMessageImage(storage, conversationId, userId, file, "thumbnail", 240, 240, 0.72)
      ]);

      return { url, mediumUrl, thumbnailUrl };
    })
  );

  return {
    attachmentUrls: uploaded.map((image) => image.url),
    attachmentMediumUrls: uploaded.map((image) => image.mediumUrl),
    attachmentThumbnailUrls: uploaded.map((image) => image.thumbnailUrl)
  };
}
