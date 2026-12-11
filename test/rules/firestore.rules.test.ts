import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where
} from "firebase/firestore";

const projectId = "ecommerce-rules-test";

let testEnv: RulesTestEnvironment;

function authedDb(uid: string) {
  return testEnv.authenticatedContext(uid, { email_verified: true }).firestore();
}

function unverifiedDb(uid: string) {
  return testEnv
    .authenticatedContext(uid, { email_verified: false })
    .firestore();
}

function anonDb() {
  return testEnv.unauthenticatedContext().firestore();
}

async function seedDoc(path: string, data: Record<string, unknown>) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), data);
  });
}

function activeUser(overrides: Record<string, unknown> = {}) {
  return {
    displayName: "User",
    email: "user@example.com",
    accountStatus: "active",
    isAdmin: false,
    ...overrides
  };
}

function listingData(overrides: Record<string, unknown> = {}) {
  return {
    title: "Gran Turismo 7",
    slug: "gran-turismo-7",
    platform: "PS5",
    category: "Video Games",
    condition: "Like new",
    format: "Physical",
    region: "PAL",
    description: "Clean copy.",
    shipping: "Dispatches within 2 business days",
    sellerId: "seller-1",
    sellerName: "Seller One",
    sellerHandle: "seller-one",
    sellerLocation: "Melbourne, VIC",
    location: "Melbourne, VIC",
    locationLatitude: -37.8136,
    locationLongitude: 144.9631,
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    price: 25.08,
    quantity: 1,
    sellerRating: 5,
    itemSpecifics: ["Complete in box"],
    colors: ["#111111", "#222222"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    ...overrides
  };
}

describe("firestore.rules", () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8")
      }
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it("prevents users from creating themselves as admins", async () => {
    await assertFails(
      setDoc(doc(authedDb("user-1"), "users/user-1"), {
        displayName: "Self Admin",
        email: "self@example.com",
        isAdmin: true
      })
    );

    await assertSucceeds(
      setDoc(doc(authedDb("user-1"), "users/user-1"), {
        displayName: "Safe User",
        email: "safe@example.com"
      })
    );
  });

  it("prevents users from updating admin or restriction fields", async () => {
    await seedDoc("users/user-1", activeUser({ displayName: "Before" }));

    await assertSucceeds(
      updateDoc(doc(authedDb("user-1"), "users/user-1"), {
        displayName: "After"
      })
    );

    await assertFails(
      updateDoc(doc(authedDb("user-1"), "users/user-1"), {
        isAdmin: true
      })
    );

    await assertFails(
      updateDoc(doc(authedDb("user-1"), "users/user-1"), {
        accountStatus: "suspended"
      })
    );
  });

  it("blocks direct client writes to server-owned cart and order collections", async () => {
    await seedDoc("users/buyer-1", activeUser());

    await assertFails(
      setDoc(doc(authedDb("buyer-1"), "cartItems/cart-1"), {
        userId: "buyer-1",
        listingId: "listing-1"
      })
    );

    await assertFails(
      setDoc(doc(authedDb("buyer-1"), "orders/order-1"), {
        userId: "buyer-1"
      })
    );
  });

  it("allows members to save and remove only their own listings", async () => {
    await seedDoc("users/buyer-1", activeUser());
    const savedRef = doc(
      authedDb("buyer-1"),
      "savedListings/buyer-1_listing-1"
    );

    await assertSucceeds(
      setDoc(savedRef, {
        userId: "buyer-1",
        listingId: "listing-1",
        createdAt: serverTimestamp()
      })
    );
    await assertFails(
      setDoc(doc(authedDb("buyer-1"), "savedListings/not-owned"), {
        userId: "another-user",
        listingId: "listing-1",
        createdAt: serverTimestamp()
      })
    );
    await assertSucceeds(deleteDoc(savedRef));
  });

  it("requires verified email addresses for marketplace actions", async () => {
    await seedDoc("users/user-1", activeUser());

    await assertFails(
      setDoc(doc(unverifiedDb("user-1"), "savedListings/user-1_listing-1"), {
        userId: "user-1",
        listingId: "listing-1",
        createdAt: serverTimestamp()
      })
    );
  });

  it("requires each take request to atomically consume a protected weekly quota", async () => {
    await seedDoc("users/giver-1", activeUser());
    await seedDoc("users/taker-1", activeUser());
    await seedDoc(
      "listings/free-listing",
      listingData({
        sellerId: "giver-1",
        sellerName: "Giver One",
        price: 0,
        status: "active",
        moderationState: "clear"
      })
    );

    const requesterDb = authedDb("taker-1");
    const requestRef = doc(requesterDb, "takeRequests/free-listing_taker-1");
    const quotaRef = doc(requesterDb, "takeLimits/taker-1");

    await assertFails(
      setDoc(requestRef, {
        listingId: "free-listing",
        listingTitle: "Free item",
        giverId: "giver-1",
        requesterId: "taker-1",
        requesterName: "Taker One",
        status: "pending",
        createdAt: serverTimestamp()
      })
    );

    const batch = writeBatch(requesterDb);
    batch.set(requestRef, {
      listingId: "free-listing",
      listingTitle: "Free item",
      giverId: "giver-1",
      requesterId: "taker-1",
      requesterName: "Taker One",
      status: "pending",
      createdAt: serverTimestamp()
    });
    batch.set(quotaRef, {
      requestCount: 1,
      windowStartedAt: serverTimestamp(),
      nextEligibleAt: serverTimestamp(),
      lastRequestId: "free-listing_taker-1",
      updatedAt: serverTimestamp()
    });
    await assertSucceeds(batch.commit());
  });

  it("allows a signed-in member to check a new request ID before creating it", async () => {
    await assertSucceeds(
      getDoc(doc(authedDb("taker-1"), "takeRequests/new-listing_taker-1"))
    );
  });

  it("limits existing take request reads to its participants", async () => {
    await seedDoc("takeRequests/listing-1_taker-1", {
      listingId: "listing-1", requesterId: "taker-1", giverId: "giver-1",
      status: "accepted"
    });
    await assertSucceeds(getDoc(doc(authedDb("taker-1"), "takeRequests/listing-1_taker-1")));
    await assertSucceeds(getDoc(doc(authedDb("giver-1"), "takeRequests/listing-1_taker-1")));
    await assertFails(getDoc(doc(authedDb("stranger-1"), "takeRequests/listing-1_taker-1")));
  });

  it("rejects extra readers on a newly created conversation", async () => {
    await seedDoc("users/taker-1", activeUser());
    await seedDoc("listings/listing-1", listingData({ sellerId: "giver-1" }));
    await seedDoc("takeRequests/listing-1_taker-1", {
      listingId: "listing-1", requesterId: "taker-1", giverId: "giver-1",
      status: "accepted"
    });
    const conversation = {
      buyerId: "taker-1", sellerId: "giver-1", listingId: "listing-1",
      participantIds: ["taker-1", "giver-1", "stranger-1"],
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    };
    const ref = doc(authedDb("taker-1"), "conversations/listing-1__taker-1");
    await assertFails(setDoc(ref, conversation));
    await assertSucceeds(setDoc(ref, {
      ...conversation, participantIds: ["taker-1", "giver-1"]
    }));
  });

  it("blocks direct client writes to conversations and messages", async () => {
    await seedDoc("users/buyer-1", activeUser());
    await seedDoc("users/seller-1", activeUser());
    await seedDoc("conversations/convo-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      participantIds: ["buyer-1", "seller-1"]
    });

    await assertFails(
      setDoc(doc(authedDb("buyer-1"), "conversations/convo-2"), {
        buyerId: "buyer-1",
        sellerId: "seller-1",
        participantIds: ["buyer-1", "seller-1"]
      })
    );

    await assertFails(
      setDoc(doc(authedDb("buyer-1"), "conversations/convo-1/messages/message-1"), {
        senderId: "buyer-1",
        body: "Hello"
      })
    );
  });

  it("allows participants to list their conversations by buyer or seller id", async () => {
    await seedDoc("users/buyer-1", activeUser());
    await seedDoc("users/seller-1", activeUser());
    await seedDoc("users/outsider-1", activeUser());
    await seedDoc("conversations/convo-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      participantIds: ["buyer-1", "seller-1"]
    });

    await assertSucceeds(
      getDocs(
        query(
          collection(authedDb("buyer-1"), "conversations"),
          where("buyerId", "==", "buyer-1")
        )
      )
    );

    await assertSucceeds(
      getDocs(
        query(
          collection(authedDb("seller-1"), "conversations"),
          where("sellerId", "==", "seller-1")
        )
      )
    );

    await assertFails(
      getDocs(
        query(
          collection(authedDb("outsider-1"), "conversations"),
          where("buyerId", "==", "buyer-1")
        )
      )
    );
  });

  it("blocks all direct listing creates", async () => {
    await seedDoc("users/seller-1", activeUser());

    await assertFails(
      setDoc(doc(authedDb("seller-1"), "listings/listing-1"), listingData())
    );
  });

  it("requires a primary image for free listings", async () => {
    await seedDoc("users/seller-1", activeUser());

    await assertFails(
      setDoc(
        doc(authedDb("seller-1"), "listings/free-without-image"),
        listingData({ price: 0, primaryImageUrl: "", imageUrls: [] })
      )
    );

    await assertSucceeds(
      setDoc(
        doc(authedDb("seller-1"), "listings/free-with-image"),
        listingData({
          price: 0,
          primaryImageUrl: "https://storage.example/free-item.jpg",
          imageUrls: ["https://storage.example/free-item.jpg"]
        })
      )
    );
  });

  it("allows a giver to mark an active listing as given", async () => {
    await seedDoc("users/seller-1", activeUser());
    await seedDoc(
      "listings/free-listing",
      listingData({
        sellerId: "seller-1",
        price: 0,
        primaryImageUrl: "https://storage.example/free-item.jpg",
        imageUrls: ["https://storage.example/free-item.jpg"]
      })
    );

    await assertSucceeds(
      updateDoc(doc(authedDb("seller-1"), "listings/free-listing"), {
        status: "given",
        givenAt: serverTimestamp()
      })
    );

    await assertFails(
      updateDoc(doc(authedDb("outsider-1"), "listings/free-listing"), {
        status: "given",
        givenAt: serverTimestamp()
      })
    );
  });

  it("allows a giver to edit an active free listing", async () => {
    await seedDoc("users/seller-1", activeUser());
    await seedDoc(
      "listings/free-listing",
      listingData({
        sellerId: "seller-1",
        price: 0,
        primaryImageUrl: "https://storage.example/free-item.jpg",
        imageUrls: ["https://storage.example/free-item.jpg"],
      }),
    );

    await assertSucceeds(
      updateDoc(doc(authedDb("seller-1"), "listings/free-listing"), {
        title: "Updated item title",
        description: "Updated item description.",
        category: "Books",
        condition: "Used",
        location: "Karachi, Sindh, Pakistan",
        locationLatitude: 24.8607,
        locationLongitude: 67.0011,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("blocks direct listing creates with variants", async () => {
    await seedDoc("users/seller-1", activeUser());

    await assertFails(
      setDoc(
        doc(authedDb("seller-1"), "listings/listing-1"),
        listingData({
          category: "Fashion",
          condition: "New",
          price: 44.99,
          quantity: 7,
          variantOptions: [
            { name: "Size", values: ["S", "M"] },
            { name: "Color", values: ["Black", "White"] }
          ],
          variants: [
            {
              id: "size-s-color-black",
              optionValues: { Size: "S", Color: "Black" },
              price: 49.99,
              quantity: 3,
              status: "active"
            },
            {
              id: "size-m-color-white",
              optionValues: { Size: "M", Color: "White" },
              price: 44.99,
              quantity: 4,
              status: "active"
            }
          ]
        })
      )
    );
  });

  it("blocks restricted sellers from creating listings", async () => {
    await seedDoc("users/seller-1", activeUser({ accountStatus: "restricted" }));

    await assertFails(
      setDoc(doc(authedDb("seller-1"), "listings/listing-1"), listingData())
    );
  });

  it("blocks direct listing updates, including moderation fields", async () => {
    await seedDoc("users/seller-1", activeUser());
    await seedDoc("listings/listing-1", listingData());

    await assertFails(
      updateDoc(doc(authedDb("seller-1"), "listings/listing-1"), {
        moderationState: "clear",
        sellerRating: 100,
        status: "active"
      })
    );
  });

  it("allows public reads for active listings but blocks draft listings from other users", async () => {
    await seedDoc("users/seller-1", activeUser());
    await seedDoc("listings/active-listing", listingData({ status: "active" }));
    await seedDoc("listings/draft-listing", listingData({ status: "draft" }));

    await assertSucceeds(getDoc(doc(anonDb(), "listings/active-listing")));
    await assertFails(getDoc(doc(authedDb("buyer-1"), "listings/draft-listing")));
    await assertSucceeds(getDoc(doc(authedDb("seller-1"), "listings/draft-listing")));
  });

  it("blocks public reads of an active listing hidden by moderation", async () => {
    await seedDoc("users/seller-1", activeUser());
    await seedDoc(
      "listings/hidden-listing",
      listingData({ status: "active", moderationState: "hidden" }),
    );

    await assertFails(getDoc(doc(anonDb(), "listings/hidden-listing")));
    await assertSucceeds(getDoc(doc(authedDb("seller-1"), "listings/hidden-listing")));
  });

  it("allows only admins to read moderation and audit collections", async () => {
    await seedDoc("users/admin-1", activeUser({ isAdmin: true }));
    await seedDoc("users/user-1", activeUser());
    await seedDoc("messageModerationEvents/event-1", {
      status: "blocked",
      senderId: "buyer-1"
    });
    await seedDoc("adminAuditLogs/audit-1", {
      action: "test"
    });

    await assertSucceeds(getDoc(doc(authedDb("admin-1"), "messageModerationEvents/event-1")));
    await assertSucceeds(getDoc(doc(authedDb("admin-1"), "adminAuditLogs/audit-1")));
    await assertFails(getDoc(doc(authedDb("user-1"), "messageModerationEvents/event-1")));
    await assertFails(getDoc(doc(authedDb("user-1"), "adminAuditLogs/audit-1")));
  });

  it("allows only the buyer, seller, and admins to read return requests", async () => {
    await seedDoc("users/admin-1", activeUser({ isAdmin: true }));
    await seedDoc("returnRequests/return-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      status: "requested"
    });

    await assertSucceeds(getDoc(doc(authedDb("buyer-1"), "returnRequests/return-1")));
    await assertSucceeds(getDoc(doc(authedDb("seller-1"), "returnRequests/return-1")));
    await assertSucceeds(getDoc(doc(authedDb("admin-1"), "returnRequests/return-1")));
    await assertFails(getDoc(doc(authedDb("other-user"), "returnRequests/return-1")));
  });

  it("allows owners to delete active or given listings", async () => {
    await seedDoc("users/seller-1", activeUser());
    await seedDoc("listings/active-listing", listingData({ sellerId: "seller-1" }));
    await seedDoc("listings/given-listing", listingData({
      sellerId: "seller-1",
      status: "given"
    }));

    await assertSucceeds(deleteDoc(doc(authedDb("seller-1"), "listings/active-listing")));
    await assertSucceeds(deleteDoc(doc(authedDb("seller-1"), "listings/given-listing")));
    await assertFails(deleteDoc(doc(authedDb("other-user"), "listings/given-listing")));
  });
});
