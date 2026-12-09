import { expect, test, type Page } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Timestamp, getFirestore } from "firebase-admin/firestore";

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "demo-ecommerce";
const authEmulatorHost = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreEmulatorHost = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";

test.describe.configure({ mode: "serial" });
test.setTimeout(60_000);

type AuthAccount = {
  email?: string;
  idToken?: string;
  localId?: string;
  emailVerified?: boolean;
};

type SeededAccount = Required<Pick<AuthAccount, "email" | "idToken" | "localId">>;

type TestAddress = {
  id: string;
  label: string;
  recipientName: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
};

async function clearAuthAccounts() {
  await fetch(`http://${authEmulatorHost}/emulator/v1/projects/${projectId}/accounts`, {
    method: "DELETE"
  });
}

async function clearFirestoreDocuments() {
  await fetch(`http://${firestoreEmulatorHost}/emulator/v1/projects/${projectId}/databases/(default)/documents`, {
    method: "DELETE"
  });
}

async function lookupAuthAccount(email: string, password: string) {
  const signInResponse = await fetch(
    `http://${authEmulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true
      })
    }
  );

  if (!signInResponse.ok) {
    throw new Error(`Auth emulator sign-in lookup failed with ${signInResponse.status}.`);
  }

  const signInPayload = (await signInResponse.json()) as { idToken?: string; localId?: string };
  const lookupResponse = await fetch(
    `http://${authEmulatorHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: signInPayload.idToken })
    }
  );

  if (!lookupResponse.ok) {
    throw new Error(`Auth emulator account lookup failed with ${lookupResponse.status}.`);
  }

  const lookupPayload = (await lookupResponse.json()) as { users?: AuthAccount[] };
  return {
    ...lookupPayload.users?.[0],
    idToken: signInPayload.idToken,
    localId: lookupPayload.users?.[0]?.localId ?? signInPayload.localId
  };
}

async function createVerifiedAccount(email: string, password: string, displayName: string) {
  const user = await adminAuth().createUser({
    displayName,
    email,
    emailVerified: true,
    password
  });
  const account = await lookupAuthAccount(email, password);

  return {
    email,
    idToken: account.idToken ?? "",
    localId: user.uid
  };
}

function adminApp() {
  return getApps()[0] ?? initializeApp({ projectId });
}

function adminAuth() {
  return getAuth(adminApp());
}

function adminFirestore() {
  return getFirestore(adminApp());
}

function firestoreValue(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }

  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(firestoreValue) } };
  }

  if (typeof value === "object") {
    return {
      mapValue: {
        fields: firestoreFields(value as Record<string, unknown>)
      }
    };
  }

  if (typeof value === "boolean") {
    return { booleanValue: value };
  }

  if (typeof value === "number") {
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }

    return { doubleValue: value };
  }

  return { stringValue: String(value) };
}

function firestoreFields(data: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, firestoreValue(value)])
  );
}

async function writeDocument(path: string, data: Record<string, unknown>, idToken: string) {
  const response = await fetch(
    `http://${firestoreEmulatorHost}/v1/projects/${projectId}/databases/(default)/documents/${path}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        fields: firestoreFields(data)
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Firestore emulator write to ${path} failed with ${response.status}: ${await response.text()}`);
  }
}

function defaultAddress(displayName: string): TestAddress {
  return {
    id: "shipping-address-1",
    label: "Shipping address 1",
    recipientName: displayName,
    street1: "1600 Amphitheatre Parkway",
    street2: "",
    city: "Mountain View",
    state: "CA",
    postalCode: "94043",
    country: "US",
    phone: "0400000000"
  };
}

async function seedUserProfile(
  account: SeededAccount,
  displayName: string,
  location: string,
  options: Partial<{
    addresses: TestAddress[];
    isAdmin: boolean;
    primaryAddressId: string;
  }> = {}
) {
  const addresses = options.addresses ?? [defaultAddress(displayName)];

  await adminFirestore().collection("users").doc(account.localId).set({
    displayName,
    email: account.email,
    handle: displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    location,
    photoURL: "",
    addresses,
    primaryAddressId: options.primaryAddressId ?? addresses[0]?.id ?? "",
    isAdmin: options.isAdmin === true,
    accountStatus: "active",
    restrictionReason: "",
    messagesLastSeenAt: 0
  });
}

async function seedListing(seller: SeededAccount) {
  await adminFirestore().collection("listings").doc("listing-pay-later-e2e").set({
    title: "E2E Pay Later Quest",
    slug: "e2e-pay-later-quest",
    platform: "PS5",
    category: "Video Games",
    condition: "Like new",
    format: "Physical",
    region: "PAL",
    description: "A seeded listing for the pay-later checkout journey.",
    shipping: "Dispatches within 2 business days",
    location: "Mountain View, CA",
    sellerId: seller.localId,
    sellerEmail: seller.email,
    sellerName: "Seller E2E",
    sellerHandle: "seller-e2e",
    sellerRating: 5,
    status: "active",
    moderationState: "clear",
    moderationNote: "",
    moderationAppealNote: "",
    price: 19.99,
    quantity: 3,
    itemSpecifics: ["Complete in box"],
    colors: ["#0f5bd8", "#19a286"],
    primaryImageUrl: "",
    imageUrls: [],
    imageRotations: [],
    coverStyle: "adventure"
  });
}

async function seedSellerOrder(
  id: string,
  seller: SeededAccount,
  buyer: SeededAccount,
  overrides: Partial<{
    status: "placed" | "packed" | "shipped" | "completed" | "cancelled";
    paymentStatus: "paid" | "pending";
    trackingNumber: string;
    title: string;
  }> = {}
) {
  const createdAt = Timestamp.fromDate(new Date("2026-05-20T06:30:00.000Z"));
  const title = overrides.title ?? "E2E Pay Later Quest";

  await adminFirestore().collection("sellerOrders").doc(id).set({
    orderId: `buyer-order-${id}`,
    buyerId: buyer.localId,
    buyerEmail: buyer.email,
    buyerLabel: "Fulfilment Buyer",
    sellerId: seller.localId,
    sellerEmail: seller.email,
    sellerName: "Fulfilment Seller",
    dispatchNote: "",
    trackingNumber: overrides.trackingNumber ?? "",
    status: overrides.status ?? "placed",
    paymentProvider: overrides.paymentStatus === "pending" ? "pay_later" : "stripe",
    paymentStatus: overrides.paymentStatus ?? "paid",
    subtotal: 19.99,
    shippingTotal: 7,
    total: 26.99,
    buyerShippingAddress: {
      label: "Shipping address 1",
      recipientName: "Fulfilment Buyer",
      street1: "1 Apple Park Way",
      street2: "",
      city: "Cupertino",
      state: "CA",
      postalCode: "95014",
      country: "US",
      phone: "0400000000"
    },
    items: [
      {
        listingId: "listing-pay-later-e2e",
        title,
        sellerId: seller.localId,
        sellerEmail: seller.email,
        sellerName: "Fulfilment Seller",
        quantity: 1,
        price: 19.99,
        deliveryLabel: "Standard postage",
        deliveryFee: 7
      }
    ],
    createdAt,
    updatedAt: createdAt,
    statusUpdatedAt: createdAt
  });
}

async function findSellerOrderByTitle(
  sellerId: string,
  buyerId: string,
  title: string
) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < 5_000) {
    const snapshot = await adminFirestore()
      .collection("sellerOrders")
      .where("sellerId", "==", sellerId)
      .where("buyerId", "==", buyerId)
      .get();
    const match = snapshot.docs.find((sellerOrderDoc) => {
      const data = sellerOrderDoc.data();
      const items = Array.isArray(data.items) ? data.items : [];

      return items.some(
        (item) =>
          typeof item === "object" &&
          item !== null &&
          (item as { title?: unknown }).title === title
      );
    });

    if (match) {
      return {
        id: match.id,
        data: match.data()
      };
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Seller order for ${title} was not created.`);
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
}

async function waitForUserProfile(userId: string, idToken: string) {
  const url = `http://${firestoreEmulatorHost}/v1/projects/${projectId}/databases/(default)/documents/users/${userId}`;
  const startedAt = Date.now();

  while (Date.now() - startedAt < 5_000) {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${idToken}`
      }
    });
    if (response.ok) {
      return (await response.json()) as {
        name?: string;
        fields?: {
          displayName?: { stringValue?: string };
          email?: { stringValue?: string };
          location?: { stringValue?: string };
        };
      };
    } else if (response.status !== 404) {
      throw new Error(`Firestore emulator user profile lookup failed with ${response.status}.`);
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error("User profile was not written to the Firestore emulator.");
}

test.beforeEach(async () => {
  await clearAuthAccounts();
  await clearFirestoreDocuments();
});

test("email signup writes an emulator auth user/profile and unverified signin is blocked", async ({ page }) => {
  const email = `auth-e2e-${Date.now()}@example.com`;
  const password = "secret123";

  await page.goto("/login");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Display name").fill("Auth Emulator Player");
  const signupLocationInput = page.locator('input[name="location"]');
  await signupLocationInput.fill("Brisbane, QLD");
  await expect(signupLocationInput).toHaveValue("Brisbane, QLD");
  await page.getByRole("button", { name: "Create account" }).last().click();

  await expect(page.getByText("Account created. Verify your email, then sign in.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  const account = await lookupAuthAccount(email, password);

  expect(account.email).toBe(email);
  expect(account.localId).toBeTruthy();
  expect(account.idToken).toBeTruthy();
  expect(account?.emailVerified).toBe(false);

  const profile = await waitForUserProfile(account.localId ?? "", account.idToken ?? "");
  expect(profile.fields?.displayName?.stringValue).toBeTruthy();
  expect(profile.fields?.email?.stringValue).toBe(email);
  expect(profile.fields?.location?.stringValue).toBe("Brisbane, QLD");

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).last().click();

  await expect(page.getByText("Please verify your email before signing in. A new verification email has been sent.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Resend verification email" })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("buyer can add an item to cart and place a pay-later order visible to buyer and seller", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Buyer E2E");
  const seller = await createVerifiedAccount(sellerEmail, password, "Seller E2E");
  const orderNotificationRequests: Record<string, unknown>[] = [];

  await seedUserProfile(buyer, "Buyer E2E", "Cupertino, CA");
  await seedUserProfile(seller, "Seller E2E", "Mountain View, CA");
  await seedListing(seller);
  await page.route("**/api/notifications/order-placed", async (route) => {
    orderNotificationRequests.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        results: [
          { recipient: "buyer", email: buyerEmail, sent: true },
          { recipient: "seller", email: sellerEmail, sent: true }
        ]
      })
    });
  });

  await signIn(page, buyerEmail, password);

  await page.goto("/listing/e2e-pay-later-quest");
  await expect(page.getByRole("heading", { level: 1, name: "E2E Pay Later Quest" })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByText("Added to your cart.")).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Cart" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Pay Later Quest" })).toBeVisible();
  await page.getByRole("button", { name: "Place order, pay later" }).click();
  await expect(page.getByText("Order placed with payment pending. It is now visible to you and the seller.")).toBeVisible();
  await expect.poll(() => orderNotificationRequests.length).toBe(1);
  expect(orderNotificationRequests[0]).toMatchObject({
    buyerEmail,
    buyerName: "Buyer E2E",
    paymentStatus: "pending",
    total: 26.99,
    sellerOrders: [
      {
        sellerEmail,
        sellerName: "Seller E2E",
        paymentStatus: "pending",
        total: 26.99,
        items: [
          {
            deliveryFee: 7,
            deliveryLabel: "Standard postage",
            price: 19.99,
            quantity: 1,
            title: "E2E Pay Later Quest"
          }
        ]
      }
    ]
  });
  expect(orderNotificationRequests[0].orderId).toEqual(expect.any(String));

  await page.goto("/account/orders");
  await expect(page.getByRole("heading", { name: "Manage all orders" })).toBeVisible();
  await expect(page.getByText("E2E Pay Later Quest")).toBeVisible();
  await expect(page.locator(".status-pill--payment-pending").first()).toBeVisible();

  await signOut(page);
  await signIn(page, sellerEmail, password);

  await page.goto("/account/seller-orders");
  await expect(page.getByRole("heading", { name: "Manage all orders" })).toBeVisible();
  await expect(page.getByText("E2E Pay Later Quest")).toBeVisible();
  await expect(page.getByText("Buyer E2E")).toBeVisible();
  await expect(page.locator(".status-pill--payment-pending").first()).toBeVisible();
});

test("buyer and seller can complete a pay-later order lifecycle", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `happy-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `happy-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Happy Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Happy Seller");
  const sessionId = `cs_test_happy_path_${stamp}`;
  const orderPlacedNotifications: Record<string, unknown>[] = [];
  const orderUpdatedNotifications: Record<string, unknown>[] = [];
  let paymentRequestBody: Record<string, unknown> | null = null;
  let markPaidRequestBody: Record<string, unknown> | null = null;
  let markPaidAuthorization = "";

  await seedUserProfile(buyer, "Happy Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Happy Seller", "Mountain View, CA");
  await seedListing(seller);

  await page.route("**/api/notifications/order-placed", async (route) => {
    orderPlacedNotifications.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        results: [
          { recipient: "buyer", email: buyerEmail, sent: true },
          { recipient: "seller", email: sellerEmail, sent: true }
        ]
      })
    });
  });
  await page.route("**/api/notifications/order-updated", async (route) => {
    orderUpdatedNotifications.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        result: { sent: true }
      })
    });
  });
  await page.route("**/api/stripe/order-payment", async (route) => {
    paymentRequestBody = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        id: sessionId,
        url: `https://checkout.stripe.test/session/${sessionId}`
      })
    });
  });
  await page.route(`https://checkout.stripe.test/session/${sessionId}`, async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Stripe checkout test</title><h1>Stripe checkout test</h1>"
    });
  });

  await signIn(page, buyerEmail, password);
  await page.goto("/listing/e2e-pay-later-quest");
  await expect(page.getByRole("heading", { level: 1, name: "E2E Pay Later Quest" })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByText("Added to your cart.")).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByRole("link", { name: "E2E Pay Later Quest" })).toBeVisible();
  await page.getByRole("button", { name: "Place order, pay later" }).click();
  await expect(page.getByText("Order placed with payment pending. It is now visible to you and the seller.")).toBeVisible();
  await expect.poll(() => orderPlacedNotifications.length).toBe(1);

  const createdSellerOrder = await findSellerOrderByTitle(
    seller.localId,
    buyer.localId,
    "E2E Pay Later Quest"
  );
  const buyerOrderId = String(createdSellerOrder.data.orderId);
  expect(createdSellerOrder.data.paymentStatus).toBe("pending");
  expect(createdSellerOrder.data.status).toBe("placed");

  await page.goto("/account/orders");
  const buyerPendingRow = page.locator(".seller-order-row").filter({ hasText: "E2E Pay Later Quest" });
  await expect(buyerPendingRow.getByText("Payment Pending")).toBeVisible();
  await buyerPendingRow.getByRole("button", { name: "Pay now" }).click();
  await expect(page).toHaveURL(`https://checkout.stripe.test/session/${sessionId}`);
  expect(paymentRequestBody).toEqual({ orderId: buyerOrderId });

  await page.route("**/api/orders", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    if (body.action === "mark_paid") {
      markPaidAuthorization = route.request().headers().authorization ?? "";
      markPaidRequestBody = body;
      await adminFirestore().collection("sellerOrders").doc(createdSellerOrder.id).update({
        paymentProvider: "stripe",
        paymentStatus: "paid",
        stripeCheckoutSessionId: sessionId
      });
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true })
      });
      return;
    }

    await route.fallback();
  });

  await page.goto(`/account/orders?payment=success&session_id=${sessionId}&order_id=${buyerOrderId}`);
  await expect(page.getByText("Payment received. Your order is now marked paid.")).toBeVisible();
  await expect(page).toHaveURL(/\/account\/orders$/);
  expect(markPaidAuthorization).toMatch(/^Bearer .+/);
  expect(markPaidRequestBody).toEqual({
    action: "mark_paid",
    sellerOrderIds: [createdSellerOrder.id],
    stripeCheckoutSessionId: sessionId
  });
  const buyerPaidRow = page.locator(".seller-order-row").filter({ hasText: "E2E Pay Later Quest" });
  await expect(buyerPaidRow.getByText("Payment Pending")).toHaveCount(0);
  await expect(buyerPaidRow.getByRole("button", { name: "Pay now" })).toHaveCount(0);

  await page.unroute("**/api/orders");
  await signOut(page);
  await signIn(page, sellerEmail, password);
  await page.goto("/account/seller-orders");

  const sellerOrderRow = page.locator(".seller-order-row").filter({ hasText: "E2E Pay Later Quest" });
  await expect(sellerOrderRow.getByText("Happy Buyer")).toBeVisible();
  await expect(sellerOrderRow.getByText("Payment Pending")).toHaveCount(0);
  await sellerOrderRow.getByRole("button", { name: "View order details" }).click();
  await expect(sellerOrderRow.getByRole("button", { name: "Mark sent" })).toBeVisible();
  await sellerOrderRow.getByRole("button", { name: "Mark sent" }).click();
  await expect(page.getByText(/Order marked shipped/)).toBeVisible();
  await expect(sellerOrderRow.getByRole("button", { name: "Mark completed" })).toBeVisible();
  await sellerOrderRow.getByRole("button", { name: "Mark completed" }).click();
  await expect(page.getByText(/Order marked completed/)).toBeVisible();
  await expect.poll(() => orderUpdatedNotifications.length).toBeGreaterThanOrEqual(2);

  const completedSellerOrder = await adminFirestore()
    .collection("sellerOrders")
    .doc(createdSellerOrder.id)
    .get();
  expect(completedSellerOrder.data()?.paymentStatus).toBe("paid");
  expect(completedSellerOrder.data()?.status).toBe("completed");

  await signOut(page);
  await signIn(page, buyerEmail, password);
  await page.goto("/account/orders");
  const buyerCompletedRow = page.locator(".seller-order-row").filter({ hasText: "E2E Pay Later Quest" });
  await expect(buyerCompletedRow.getByText("Completed")).toBeVisible();
  await expect(buyerCompletedRow.getByRole("button", { name: "Pay now" })).toHaveCount(0);
});

test("buyer can start payment later from a pending order", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `pay-now-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `pay-now-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Pay Now Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Pay Now Seller");
  const sellerOrderId = "seller-order-pay-now-e2e";
  const buyerOrderId = `buyer-order-${sellerOrderId}`;
  let paymentRequestBody: Record<string, unknown> | null = null;
  let paymentRequestAuthorization = "";

  await seedUserProfile(buyer, "Pay Now Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Pay Now Seller", "Mountain View, CA");
  await seedListing(seller);
  await seedSellerOrder(sellerOrderId, seller, buyer, {
    paymentStatus: "pending",
    status: "placed",
    title: "Pay Later Payment Quest"
  });

  await page.route("**/api/stripe/order-payment", async (route) => {
    paymentRequestAuthorization = route.request().headers().authorization ?? "";
    paymentRequestBody = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        id: "cs_test_pay_later_e2e",
        url: "https://checkout.stripe.test/session/pay-later-e2e"
      })
    });
  });
  await page.route("https://checkout.stripe.test/session/pay-later-e2e", async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Stripe checkout test</title><h1>Stripe checkout test</h1>"
    });
  });

  await signIn(page, buyerEmail, password);
  await page.goto("/account/orders");
  await expect(page.getByRole("heading", { name: "Manage all orders" })).toBeVisible();

  const orderRow = page.locator(".seller-order-row").filter({ hasText: "Pay Later Payment Quest" });
  await expect(orderRow.getByText("Payment Pending")).toBeVisible();
  await orderRow.getByRole("button", { name: "Pay now" }).click();
  await expect(page).toHaveURL("https://checkout.stripe.test/session/pay-later-e2e");
  await expect(page.getByRole("heading", { name: "Stripe checkout test" })).toBeVisible();
  expect(paymentRequestAuthorization).toMatch(/^Bearer .+/);
  expect(paymentRequestBody).toEqual({ orderId: buyerOrderId });
});

test("buyer Stripe return marks a pay-later order paid for buyer and seller", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `payment-return-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `payment-return-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Payment Return Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Payment Return Seller");
  const sellerOrderId = "seller-order-payment-return-e2e";
  const buyerOrderId = `buyer-order-${sellerOrderId}`;
  const sessionId = "cs_test_payment_return_e2e";
  let markPaidRequestBody: Record<string, unknown> | null = null;
  let markPaidAuthorization = "";

  await seedUserProfile(buyer, "Payment Return Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Payment Return Seller", "Mountain View, CA");
  await seedListing(seller);
  await seedSellerOrder(sellerOrderId, seller, buyer, {
    paymentStatus: "pending",
    status: "placed",
    title: "Payment Return Quest"
  });

  await page.route("**/api/orders", async (route) => {
    markPaidAuthorization = route.request().headers().authorization ?? "";
    markPaidRequestBody = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    await adminFirestore().collection("sellerOrders").doc(sellerOrderId).update({
      paymentProvider: "stripe",
      paymentStatus: "paid",
      stripeCheckoutSessionId: sessionId
    });
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true })
    });
  });

  await signIn(page, buyerEmail, password);
  await page.goto(`/account/orders?payment=success&session_id=${sessionId}&order_id=${buyerOrderId}`);
  await expect(page.getByText("Payment received. Your order is now marked paid.")).toBeVisible();
  await expect(page).toHaveURL(/\/account\/orders$/);
  const buyerOrderRow = page.locator(".seller-order-row").filter({ hasText: "Payment Return Quest" });
  await expect(buyerOrderRow).toBeVisible();
  await expect(buyerOrderRow.getByText("Payment Pending")).toHaveCount(0);
  await expect(buyerOrderRow.getByRole("button", { name: "Pay now" })).toHaveCount(0);
  expect(markPaidAuthorization).toMatch(/^Bearer .+/);
  expect(markPaidRequestBody).toEqual({
    action: "mark_paid",
    sellerOrderIds: [sellerOrderId],
    stripeCheckoutSessionId: sessionId
  });

  await signOut(page);
  await signIn(page, sellerEmail, password);
  await page.goto("/account/seller-orders");
  const sellerOrderRow = page.locator(".seller-order-row").filter({ hasText: "Payment Return Quest" });
  await expect(sellerOrderRow).toBeVisible();
  await expect(sellerOrderRow.getByText("Payment Pending")).toHaveCount(0);
  await sellerOrderRow.getByRole("button", { name: "View order details" }).click();
  await expect(sellerOrderRow.getByLabel(/Fulfillment status/)).toBeVisible();
  await expect(sellerOrderRow.getByRole("button", { name: "Mark sent" })).toBeVisible();
});

test("listing create form validation links focus the missing fields", async ({ page }) => {
  const stamp = Date.now();
  const sellerEmail = `listing-validation-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const seller = await createVerifiedAccount(sellerEmail, password, "Listing Validation Seller");

  await seedUserProfile(seller, "Listing Validation Seller", "Mountain View, CA");
  await signIn(page, sellerEmail, password);

  await page.goto("/sell");
  await expect(page.getByRole("heading", { name: "Create listing" })).toBeVisible();
  await page.locator("form.seller-form").evaluate((form) => {
    form.setAttribute("novalidate", "true");
  });
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page.getByText("Fill in all required fields and set a quantity of at least 1 before publishing.")).toBeVisible();

  await expect(page.getByRole("button", { name: "Fix Product title" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fix Valid price" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fix Description" })).toBeVisible();
  await expect(page.getByLabel("Product title")).toBeFocused();

  await page.getByRole("button", { name: "Fix Valid price" }).click();
  await expect(page.getByLabel("Price (USD)")).toBeFocused();

  await page.getByRole("button", { name: "Fix Description" }).click();
  await expect(page.getByLabel("Description")).toBeFocused();
});

test("seller can edit a listing and return to My Listings", async ({ page }) => {
  const stamp = Date.now();
  const sellerEmail = `listing-edit-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const seller = await createVerifiedAccount(sellerEmail, password, "Listing Edit Seller");

  await seedUserProfile(seller, "Listing Edit Seller", "Mountain View, CA");
  await seedListing(seller);
  await signIn(page, sellerEmail, password);

  await page.goto("/account/listings/listing-pay-later-e2e/edit");
  await expect(page.getByRole("heading", { name: "Update price, specifics, delivery, and photos" })).toBeVisible();

  await page.getByLabel("Product title").fill("E2E Edited Quest");
  await page.getByLabel("Price (USD)").fill("42.99");
  await page.getByLabel("Quantity").fill("5");
  await page.getByLabel("Condition").selectOption("Good");
  await page.getByLabel("Shipping note").fill("Ships next business day");
  await page.getByLabel("Description").fill("Updated E2E listing description with clean case and manual.");
  await page.getByLabel("Item specifics").fill("Manual included, tested, smoke-free home");
  await page.getByRole("button", { name: "Save listing" }).click();

  await expect(page).toHaveURL(/\/account\/listings$/);
  await expect(page.getByRole("heading", { name: "My Listings" })).toBeVisible();
  const editedListingRow = page.locator(".inventory-row").filter({ hasText: "E2E Edited Quest" });
  await expect(editedListingRow.getByRole("link", { name: "E2E Edited Quest" })).toBeVisible();
  await expect(editedListingRow).toContainText("$42.99");
  await expect(editedListingRow).toContainText("5");

  const listingSnapshot = await adminFirestore().collection("listings").doc("listing-pay-later-e2e").get();
  const listingData = listingSnapshot.data();
  expect(listingData?.title).toBe("E2E Edited Quest");
  expect(listingData?.price).toBe(42.99);
  expect(listingData?.quantity).toBe(5);
  expect(listingData?.condition).toBe("Good");
  expect(listingData?.shipping).toBe("Ships next business day");
  expect(listingData?.description).toBe("Updated E2E listing description with clean case and manual.");
  expect(listingData?.itemSpecifics).toEqual(["Manual included", "tested", "smoke-free home"]);
  expect(listingData?.status).toBe("active");
});

test("admin dashboard is hidden from standard users and available to admins", async ({ page }) => {
  const stamp = Date.now();
  const userEmail = `standard-admin-check-e2e-${stamp}@example.com`;
  const adminEmail = `admin-check-e2e-${stamp}@example.com`;
  const password = "secret123";
  const standardUser = await createVerifiedAccount(userEmail, password, "Standard Admin Check");
  const adminUser = await createVerifiedAccount(adminEmail, password, "Admin Check");

  await seedUserProfile(standardUser, "Standard Admin Check", "Cupertino, CA");
  await seedUserProfile(adminUser, "Admin Check", "Mountain View, CA", {
    isAdmin: true
  });
  await seedListing(adminUser);

  await signIn(page, userEmail, password);
  await expect(page.getByRole("banner").getByRole("link", { name: "Admin" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin access required" })).toBeVisible();
  await expect(page.getByText("This dashboard is only available to accounts with admin access.")).toBeVisible();

  await signOut(page);
  await signIn(page, adminEmail, password);
  await expect(page.getByRole("banner").getByRole("link", { name: "Admin" })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Admin dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Admin tools" })).toBeVisible();
  await expect(page.getByRole("link", { name: /User support/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Order support/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Message support/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Listing browser/ })).toBeVisible();
});

test("signed-in account navigation and seller orders remain usable on mobile", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `mobile-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `mobile-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Mobile Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Mobile Seller");

  await page.setViewportSize({ width: 414, height: 896 });
  await seedUserProfile(buyer, "Mobile Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Mobile Seller", "Mountain View, CA");
  await seedListing(seller);
  await seedSellerOrder("seller-order-mobile-e2e", seller, buyer, {
    paymentStatus: "paid",
    status: "placed",
    title: "Mobile Layout Quest"
  });

  await signIn(page, sellerEmail, password);

  const primaryNav = page.getByRole("navigation", { name: "Primary" });
  await expect(primaryNav.getByRole("link", { name: "Browse" })).toBeVisible();
  await expect(primaryNav.getByRole("link", { name: "Seller Orders" })).toBeVisible();
  await expect(primaryNav.getByRole("link", { name: "Messages" })).toBeVisible();
  await expect(primaryNav.getByRole("link", { name: "Cart" })).toBeVisible();
  await expect(page.getByRole("link", { name: "List an item" })).toBeVisible();

  await page.goto("/account/seller-orders");
  await expect(page.getByRole("heading", { name: "Manage all orders" })).toBeVisible();
  await expect(page.locator(".seller-order-row").filter({ hasText: "Mobile Layout Quest" })).toBeVisible();

  const overflow = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const header = document.querySelector(".site-header")?.getBoundingClientRect();
    const pageElement = document.querySelector(".page")?.getBoundingClientRect();

    return {
      viewportWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      headerRight: header?.right ?? 0,
      pageRight: pageElement?.right ?? 0
    };
  });

  expect(overflow.documentScrollWidth).toBeLessThanOrEqual(overflow.viewportWidth + 1);
  expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.viewportWidth + 1);
  expect(overflow.headerRight).toBeLessThanOrEqual(overflow.viewportWidth + 1);
  expect(overflow.pageRight).toBeLessThanOrEqual(overflow.viewportWidth + 1);
});

test("saved addresses can be made primary and are reused for checkout and fulfilment", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `address-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `address-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Address Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Address Seller");
  const sellerPrimaryAddress: TestAddress = {
    id: "seller-primary-address",
    label: "Dispatch address",
    recipientName: "Dispatch Seller",
    street1: "51 Therese Street",
    street2: "",
    city: "Brisbane",
    state: "QLD",
    postalCode: "4132",
    country: "AU",
    phone: "0433961794"
  };

  await seedUserProfile(buyer, "Address Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Address Seller", "Brisbane, QLD", {
    addresses: [defaultAddress("Address Seller"), sellerPrimaryAddress],
    primaryAddressId: sellerPrimaryAddress.id
  });
  await seedListing(seller);
  await seedSellerOrder("seller-order-address-e2e", seller, buyer, {
    paymentStatus: "paid",
    status: "placed",
    title: "Address Fulfilment Quest"
  });

  await signIn(page, buyerEmail, password);
  await page.goto("/account/profile");
  await expect(page.getByRole("heading", { name: "Address book" })).toBeVisible();

  const addressForm = page.locator(".account-address-form");
  await addressForm.getByRole("button", { name: "Add address" }).click();
  const editor = addressForm.locator(".address-card.is-editing");
  await editor.getByLabel("Label").fill("Office address");
  await editor.getByLabel("Recipient name").fill("Office Buyer");
  await editor.getByLabel("Street address").fill("1 Infinite Loop");
  await editor.getByLabel("City").fill("Cupertino");
  await editor.getByLabel("State / region").fill("CA");
  await editor.getByLabel("Postcode").fill("95014");
  await editor.getByLabel("Country").fill("US");
  await editor.getByLabel("Phone").fill("0411111111");
  await editor.getByRole("button", { name: "Make primary" }).click();
  await addressForm.getByRole("button", { name: "Save addresses" }).click();
  await expect(addressForm.getByText("Profile updated.")).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();

  const firstAddressSummary = addressForm.locator(".address-card__summary").first();
  await expect(firstAddressSummary).toContainText("Office address");
  await expect(firstAddressSummary).toContainText("Primary");
  await expect(firstAddressSummary).toContainText("1 Infinite Loop");

  await page.goto("/listing/e2e-pay-later-quest");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByText("Added to your cart.")).toBeVisible();
  await page.goto("/cart");

  const checkoutAddress = page.locator(".checkout-address");
  await expect(checkoutAddress.locator("select option:checked")).toHaveText("Office address");
  await expect(checkoutAddress.locator(".checkout-address__summary")).toContainText("Office Buyer");
  await expect(checkoutAddress.locator(".checkout-address__summary")).toContainText("1 Infinite Loop");
  await expect(checkoutAddress.locator(".checkout-address__summary")).toContainText("Cupertino CA 95014");

  await signOut(page);
  await signIn(page, sellerEmail, password);
  await page.goto("/account/seller-orders");

  const addressOrderRow = page.locator(".seller-order-row").filter({ hasText: "Address Fulfilment Quest" });
  await addressOrderRow.getByRole("button", { name: "View order details" }).click();
  await expect(addressOrderRow.getByLabel("Ship from saved address")).toHaveValue(sellerPrimaryAddress.id);
  await expect(addressOrderRow.locator(".seller-order-label-section").filter({ hasText: "Sender" }).getByLabel("Name")).toHaveValue("Dispatch Seller");
  await expect(addressOrderRow.locator(".seller-order-label-section").filter({ hasText: "Sender" }).getByLabel("Street")).toHaveValue("51 Therese Street");
  await expect(addressOrderRow.locator(".seller-order-label-section").filter({ hasText: "Sender" }).getByLabel("City")).toHaveValue("Brisbane");
  await expect(addressOrderRow.locator(".seller-order-label-section").filter({ hasText: "Recipient" }).getByLabel("Name")).toHaveValue("Fulfilment Buyer");
  await expect(addressOrderRow.locator(".seller-order-label-note").filter({ hasText: "Ship-to address from checkout:" })).toContainText("1 Apple Park Way");
});

test("buyer and seller can message through inbox and unsafe contact details are rejected", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `message-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `message-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Message Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Message Seller");
  const notificationRequests: Record<string, unknown>[] = [];

  await seedUserProfile(buyer, "Message Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Message Seller", "Mountain View, CA");
  await seedListing(seller);
  await page.route("**/api/notifications/message", async (route) => {
    notificationRequests.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        result: {
          sent: true
        }
      })
    });
  });

  await signIn(page, buyerEmail, password);
  await page.goto("/listing/e2e-pay-later-quest");
  await expect(page.getByRole("heading", { level: 1, name: "E2E Pay Later Quest" })).toBeVisible();
  await page.getByLabel("Your message").fill("Hi, is the manual included?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => notificationRequests.length).toBe(1);
  expect(notificationRequests[0]).toEqual({
    recipientEmail: sellerEmail,
    recipientName: "Seller E2E",
    senderName: "Message Buyer",
    listingTitle: "E2E Pay Later Quest",
    messagePreview: "Hi, is the manual included?",
    conversationId: `listing-pay-later-e2e__${buyer.localId}`
  });
  await expect(page).toHaveURL(/\/account\/messages/);

  await signOut(page);
  await signIn(page, sellerEmail, password);
  await expect(page.getByLabel("1 unread messages")).toBeVisible();

  await page.goto("/account/messages");
  await expect(page.getByRole("heading", { name: "Inbox", exact: true })).toBeVisible();
  await expect(page.getByText("E2E Pay Later Quest").first()).toBeVisible();
  await expect(
    page.locator(".conversation-thread").getByText("Hi, is the manual included?")
  ).toBeVisible();

  const replyBox = page.locator(".message-reply-card textarea");
  await replyBox.fill("Text me on 0412345678 and we can pay outside Ecommerce.");
  await page.locator(".message-reply-card").getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByText(
      "For buyer and seller protection, keep payment and contact on Ecommerce. Remove phone numbers, email addresses, website links, or off-platform payment details before sending."
    )
  ).toBeVisible();
  expect(notificationRequests).toHaveLength(1);

  await replyBox.fill("Yes, the manual is included and I can post it tomorrow.");
  await page.locator(".message-reply-card").getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/Reply sent/)).toBeVisible();
  await expect.poll(() => notificationRequests.length).toBe(2);
  expect(notificationRequests[1]).toEqual({
    recipientEmail: buyerEmail,
    recipientName: "Message Buyer",
    senderName: "Message Seller",
    listingTitle: "E2E Pay Later Quest",
    messagePreview: "Yes, the manual is included and I can post it tomorrow.",
    conversationId: `listing-pay-later-e2e__${buyer.localId}`
  });
  await expect(
    page.locator(".conversation-thread").getByText("Yes, the manual is included and I can post it tomorrow.")
  ).toBeVisible();

  await signOut(page);
  await signIn(page, buyerEmail, password);
  await page.goto("/account/messages");
  await expect(
    page.locator(".conversation-thread").getByText("Yes, the manual is included and I can post it tomorrow.")
  ).toBeVisible();
});

test("seller fulfilment controls respect payment and terminal order states", async ({ page }) => {
  const stamp = Date.now();
  const buyerEmail = `fulfilment-buyer-e2e-${stamp}@example.com`;
  const sellerEmail = `fulfilment-seller-e2e-${stamp}@example.com`;
  const password = "secret123";
  const buyer = await createVerifiedAccount(buyerEmail, password, "Fulfilment Buyer");
  const seller = await createVerifiedAccount(sellerEmail, password, "Fulfilment Seller");

  await seedUserProfile(buyer, "Fulfilment Buyer", "Cupertino, CA");
  await seedUserProfile(seller, "Fulfilment Seller", "Mountain View, CA");
  await seedListing(seller);
  await seedSellerOrder("seller-order-pending-e2e", seller, buyer, {
    paymentStatus: "pending",
    status: "placed",
    title: "Pending Fulfilment Quest"
  });
  await seedSellerOrder("seller-order-paid-e2e", seller, buyer, {
    paymentStatus: "paid",
    status: "placed",
    title: "Paid Fulfilment Quest"
  });
  await seedSellerOrder("seller-order-completed-e2e", seller, buyer, {
    paymentStatus: "paid",
    status: "completed",
    trackingNumber: "TRACK-COMPLETE",
    title: "Completed Fulfilment Quest"
  });
  await seedSellerOrder("seller-order-cancelled-e2e", seller, buyer, {
    paymentStatus: "paid",
    status: "cancelled",
    title: "Cancelled Fulfilment Quest"
  });

  await signIn(page, sellerEmail, password);
  await page.goto("/account/seller-orders");
  await expect(page.getByRole("heading", { name: "Manage all orders" })).toBeVisible();

  const pendingRow = page.locator(".seller-order-row").filter({ hasText: "Pending Fulfilment Quest" });
  await pendingRow.getByRole("button", { name: "View order details" }).click();
  await expect(pendingRow.getByRole("button", { name: "Mark paid" })).toBeVisible();
  await expect(pendingRow.getByText("Tracking and dispatch notes become available after payment is received.")).toBeVisible();
  await expect(pendingRow.getByLabel(/Fulfillment status/)).toHaveCount(0);

  const paidRow = page.locator(".seller-order-row").filter({ hasText: "Paid Fulfilment Quest" });
  await paidRow.getByRole("button", { name: "View order details" }).click();
  await expect(paidRow.getByLabel(/Fulfillment status/)).toBeVisible();
  await expect(paidRow.getByRole("button", { name: "Mark sent" })).toBeVisible();
  await paidRow.getByLabel("Tracking number").fill("TRACK-123");
  await paidRow.getByRole("button", { name: "Save tracking" }).click();
  await expect(page.getByText(/Tracking number updated/)).toBeVisible();
  await paidRow.getByLabel("Dispatch note").fill("Packed safely for postage.");
  await paidRow.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText(/Dispatch note updated/)).toBeVisible();
  await paidRow.getByRole("button", { name: "Mark sent" }).click();
  await expect(page.getByText(/Order marked shipped/)).toBeVisible();
  await expect(paidRow.getByRole("button", { name: "Cancel order" })).toHaveCount(0);

  const completedRow = page.locator(".seller-order-row").filter({ hasText: "Completed Fulfilment Quest" });
  await completedRow.getByRole("button", { name: "View order details" }).click();
  await expect(completedRow.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  await expect(completedRow.getByLabel("Tracking number")).toHaveCount(0);

  const cancelledRow = page.locator(".seller-order-row").filter({ hasText: "Cancelled Fulfilment Quest" });
  await cancelledRow.getByRole("button", { name: "View order details" }).click();
  await expect(cancelledRow.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  await expect(cancelledRow.getByLabel("Tracking number")).toHaveCount(0);
});
