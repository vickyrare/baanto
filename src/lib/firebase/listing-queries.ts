import {
  doc,
  getDoc,
  type Firestore,
} from "firebase/firestore";
import { normalizeListing } from "@/lib/listings";
import type { Listing } from "@/lib/mock-data";

export async function getListingsByIds(
  firestore: Firestore,
  ids: string[],
  options: {
    activeOnly?: boolean;
  } = {}
): Promise<Listing[]> {
  if (!ids.length) {
    return [];
  }

  const activeOnly = options.activeOnly ?? true;
  const snapshots = await Promise.all(
    ids.map(async (id) => {
      const snapshot = await getDoc(doc(firestore, "listings", id));
      if (!snapshot.exists()) {
        return null;
      }

      const listing = normalizeListing(snapshot.id, snapshot.data());
      if (activeOnly && listing.status !== "active") {
        return null;
      }

      return listing;
    })
  );

  return snapshots.filter((listing): listing is Listing => Boolean(listing));
}
