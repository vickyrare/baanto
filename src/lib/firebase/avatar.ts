import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
  type FirebaseStorage
} from "firebase/storage";
import { optimizeImageForUpload } from "@/lib/image-upload";

function avatarPath(userId: string, extension: string) {
  return `user-avatars/${userId}/profile-${Date.now()}.${extension}`;
}

function storagePathFromUrl(imageUrl: string) {
  try {
    const url = new URL(imageUrl);
    const encodedPath = url.pathname.split("/o/")[1];

    return encodedPath ? decodeURIComponent(encodedPath) : null;
  } catch {
    return null;
  }
}

export async function uploadUserAvatar(
  storage: FirebaseStorage,
  userId: string,
  file: File,
  previousUrl?: string
) {
  const optimized = await optimizeImageForUpload(file, {
    maxWidth: 512,
    maxHeight: 512,
    quality: 0.86
  });
  const extension = optimized.extension;
  const avatarRef = ref(storage, avatarPath(userId, extension));

  await uploadBytes(avatarRef, optimized.file, {
    contentType: optimized.contentType
  });

  const nextUrl = await getDownloadURL(avatarRef);

  if (previousUrl) {
    const previousPath = storagePathFromUrl(previousUrl);

    try {
      if (previousPath?.startsWith(`user-avatars/${userId}/`)) {
        await deleteObject(ref(storage, previousPath));
      }
    } catch {
      // Ignore cleanup failures so the newly uploaded avatar still succeeds.
    }
  }

  return nextUrl;
}
