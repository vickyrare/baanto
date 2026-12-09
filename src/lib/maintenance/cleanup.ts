import { Timestamp } from "firebase-admin/firestore";
import { adminDb, adminStorageBucket } from "@/lib/firebase/admin";

export type CleanupResult = {
  pendingCheckoutsDeleted: number;
  listingUploadsDeleted: number;
};

const PENDING_CHECKOUT_STATUSES = ["creating", "pending", "failed"] as const;

function cutoffDate(maxAgeHours: number) {
  return new Date(Date.now() - Math.max(1, maxAgeHours) * 60 * 60 * 1000);
}

export function storagePathFromListingImageUrl(value: unknown) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("listing-images/")) return trimmed;
  if (trimmed.startsWith("gs://")) {
    const [, path = ""] = trimmed.replace("gs://", "").split(/\/(.+)/);
    return path.startsWith("listing-images/") ? path : "";
  }

  try {
    const url = new URL(trimmed);
    const marker = "/o/";
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex === -1) return "";
    const encodedPath = url.pathname.slice(markerIndex + marker.length);
    const decodedPath = decodeURIComponent(encodedPath);
    return decodedPath.startsWith("listing-images/") ? decodedPath : "";
  } catch {
    return "";
  }
}

async function referencedListingImagePaths() {
  const firestore = adminDb();
  const snapshot = await firestore
    .collection("listings")
    .select("primaryImageUrl", "imageUrls", "mediumImageUrls", "thumbnailImageUrls")
    .get();
  const paths = new Set<string>();
  snapshot.docs.forEach((doc) => {
    const data = doc.data();
    const values = [
      data.primaryImageUrl,
      ...(Array.isArray(data.imageUrls) ? data.imageUrls : []),
      ...(Array.isArray(data.mediumImageUrls) ? data.mediumImageUrls : []),
      ...(Array.isArray(data.thumbnailImageUrls) ? data.thumbnailImageUrls : [])
    ];
    values.forEach((value) => {
      const path = storagePathFromListingImageUrl(value);
      if (path) paths.add(path);
    });
  });
  return paths;
}

export async function cleanupAbandonedPendingCheckouts(maxAgeHours = 24) {
  const firestore = adminDb();
  const cutoff = Timestamp.fromDate(cutoffDate(maxAgeHours));
  let deleted = 0;

  for (const status of PENDING_CHECKOUT_STATUSES) {
    const snapshot = await firestore
      .collection("pendingCheckouts")
      .where("status", "==", status)
      .where("createdAt", "<", cutoff)
      .limit(100)
      .get();

    if (snapshot.empty) continue;
    const batch = firestore.batch();
    snapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
      deleted += 1;
    });
    await batch.commit();
  }

  return deleted;
}

export async function cleanupAbandonedListingUploads(maxAgeHours = 24) {
  const cutoffMs = cutoffDate(maxAgeHours).getTime();
  const referencedPaths = await referencedListingImagePaths();
  const [files] = await adminStorageBucket().getFiles({ prefix: "listing-images/" });
  let deleted = 0;

  await Promise.all(
    files.map(async (file) => {
      if (referencedPaths.has(file.name)) return;
      const updatedAt = Date.parse(String(file.metadata?.updated ?? ""));
      const createdAt = Date.parse(String(file.metadata?.timeCreated ?? ""));
      const lastTouched = Number.isFinite(updatedAt) ? updatedAt : createdAt;
      if (!Number.isFinite(lastTouched) || lastTouched >= cutoffMs) return;
      await file.delete({ ignoreNotFound: true });
      deleted += 1;
    }),
  );

  return deleted;
}

export async function cleanupAbandonedCommerceResources(options: {
  pendingCheckoutMaxAgeHours?: number;
  listingUploadMaxAgeHours?: number;
} = {}): Promise<CleanupResult> {
  const [pendingCheckoutsDeleted, listingUploadsDeleted] = await Promise.all([
    cleanupAbandonedPendingCheckouts(options.pendingCheckoutMaxAgeHours),
    cleanupAbandonedListingUploads(options.listingUploadMaxAgeHours),
  ]);

  return { pendingCheckoutsDeleted, listingUploadsDeleted };
}
