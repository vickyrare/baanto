import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";

const projectId = "demo-ecommerce";
const bucketUrl = `gs://${projectId}.appspot.com`;

let testEnv: RulesTestEnvironment;

function authedStorage(uid: string) {
  return testEnv.authenticatedContext(uid).storage(bucketUrl);
}

function anonStorage() {
  return testEnv.unauthenticatedContext().storage(bucketUrl);
}

async function seedStorageObject(path: string) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context.storage(bucketUrl).ref(path).putString("seed data", "raw", {
      contentType: "image/png",
    });
  });
}

async function seedFirestoreDoc(path: string, data: Record<string, unknown>) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), data);
  });
}

async function seedActiveSeller(userId: string) {
  await seedFirestoreDoc(`users/${userId}`, {
    isSeller: true,
    accountStatus: "active",
  });
}

describe("storage.rules", () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
      },
      storage: {
        rules: readFileSync("storage.rules", "utf8"),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearStorage();
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it("allows public reads for listing images and profile avatars", async () => {
    await seedStorageObject("listing-images/seller-1/game.png");
    await seedStorageObject("user-avatars/user-1/profile.png");

    await assertSucceeds(
      anonStorage().ref("listing-images/seller-1/game.png").getMetadata(),
    );
    await assertSucceeds(
      anonStorage().ref("user-avatars/user-1/profile.png").getMetadata(),
    );
  });

  it("allows only the owner to write listing images", async () => {
    await seedActiveSeller("seller-1");
    await assertSucceeds(
      authedStorage("seller-1")
        .ref("listing-images/seller-1/game.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );

    await assertFails(
      authedStorage("seller-2")
        .ref("listing-images/seller-1/game.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );

    await assertFails(
      anonStorage()
        .ref("listing-images/seller-1/game.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
  });

  it("blocks listing-image uploads from buyers and restricted sellers", async () => {
    await seedFirestoreDoc("users/buyer-1", { isSeller: false, accountStatus: "active" });
    await seedFirestoreDoc("users/restricted-seller", { isSeller: true, accountStatus: "restricted" });

    await assertFails(
      authedStorage("buyer-1")
        .ref("listing-images/buyer-1/item.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
    await assertFails(
      authedStorage("restricted-seller")
        .ref("listing-images/restricted-seller/item.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
  });

  it("allows only the owner to replace and delete profile avatars", async () => {
    await seedStorageObject("user-avatars/user-1/profile.png");

    await assertSucceeds(
      authedStorage("user-1")
        .ref("user-avatars/user-1/profile.png")
        .putString("new image", "raw", { contentType: "image/png" }),
    );
    await assertSucceeds(
      authedStorage("user-1").ref("user-avatars/user-1/profile.png").delete(),
    );

    await seedStorageObject("user-avatars/user-1/profile.png");

    await assertFails(
      authedStorage("user-2")
        .ref("user-avatars/user-1/profile.png")
        .putString("new image", "raw", { contentType: "image/png" }),
    );
    await assertFails(
      authedStorage("user-2").ref("user-avatars/user-1/profile.png").delete(),
    );
  });

  it("allows only conversation participants to read conversation attachments", async () => {
    await seedFirestoreDoc("conversations/convo-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      participantIds: ["buyer-1", "seller-1"],
    });
    await seedStorageObject("conversation-images/convo-1/buyer-1/photo.png");

    await assertSucceeds(
      authedStorage("seller-1")
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .getMetadata(),
    );
    await assertSucceeds(
      authedStorage("buyer-1")
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .getMetadata(),
    );
    await assertFails(
      authedStorage("other-user")
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .getMetadata(),
    );
    await assertFails(
      anonStorage()
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .getMetadata(),
    );
  });

  it("allows only the owner path user to write conversation attachments", async () => {
    await seedFirestoreDoc("conversations/convo-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      participantIds: ["buyer-1", "seller-1"],
    });

    await assertSucceeds(
      authedStorage("buyer-1")
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );

    await assertFails(
      authedStorage("seller-1")
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );

    await assertFails(
      anonStorage()
        .ref("conversation-images/convo-1/buyer-1/photo.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
  });

  it("rejects non-image uploads on image paths", async () => {
    await seedActiveSeller("seller-1");
    await seedFirestoreDoc("conversations/convo-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      participantIds: ["buyer-1", "seller-1"],
    });

    await assertFails(
      authedStorage("seller-1")
        .ref("listing-images/seller-1/file.txt")
        .putString("text", "raw", {
          contentType: "text/plain",
        }),
    );
    await assertFails(
      authedStorage("user-1")
        .ref("user-avatars/user-1/profile.txt")
        .putString("text", "raw", {
          contentType: "text/plain",
        }),
    );
    await assertFails(
      authedStorage("buyer-1")
        .ref("conversation-images/convo-1/buyer-1/file.txt")
        .putString("text", "raw", {
          contentType: "text/plain",
        }),
    );
  });

  it("rejects oversized image uploads", async () => {
    await seedActiveSeller("seller-1");
    const avatarPayload = "x".repeat(5 * 1024 * 1024 + 1);
    const listingPayload = "x".repeat(8 * 1024 * 1024 + 1);

    await assertFails(
      authedStorage("user-1")
        .ref("user-avatars/user-1/large.png")
        .putString(avatarPayload, "raw", {
          contentType: "image/png",
        }),
    );
    await assertFails(
      authedStorage("seller-1")
        .ref("listing-images/seller-1/large.png")
        .putString(listingPayload, "raw", {
          contentType: "image/png",
        }),
    );
  });

  it("rejects nested image upload paths", async () => {
    await seedActiveSeller("seller-1");
    await seedFirestoreDoc("conversations/convo-1", {
      buyerId: "buyer-1",
      sellerId: "seller-1",
      participantIds: ["buyer-1", "seller-1"],
    });

    await assertFails(
      authedStorage("seller-1")
        .ref("listing-images/seller-1/nested/photo.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
    await assertFails(
      authedStorage("user-1")
        .ref("user-avatars/user-1/nested/profile.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
    await assertFails(
      authedStorage("buyer-1")
        .ref("conversation-images/convo-1/buyer-1/nested/photo.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
  });

  it("blocks unmatched storage paths by default", async () => {
    await seedStorageObject("private/user-1/file.png");

    await assertFails(
      anonStorage().ref("private/user-1/file.png").getMetadata(),
    );
    await assertFails(
      authedStorage("user-1")
        .ref("private/user-1/file.png")
        .putString("image", "raw", { contentType: "image/png" }),
    );
  });
});
