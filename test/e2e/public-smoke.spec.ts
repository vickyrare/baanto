import { expect, test } from "@playwright/test";

test("browse page loads marketplace search and results", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("link", { name: /Ecommerce/i })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: /search marketplace/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /results for/i })).toBeVisible();
});

test("browse search updates the URL and result heading", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("searchbox", { name: /search marketplace/i }).fill("Gran Turismo");
  await page.getByRole("button", { name: /^Search$/i }).click();

  await expect(page).toHaveURL(/q=Gran\+Turismo|q=Gran%20Turismo/);
  await expect(page.getByRole("heading", { level: 1, name: /Gran Turismo/i })).toBeVisible();
});

test("login page exposes sign-in and create-account flows", async ({ page }) => {
  await page.goto("/login");

  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.locator("form").getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
});

test("sign-in form exposes password reset without a password hint", async ({ page }) => {
  await page.goto("/login");

  const form = page.locator("form");
  await expect(form.getByLabel("Email")).toBeVisible();
  await expect(form.getByLabel("Password")).toHaveAttribute("placeholder", "");
  await expect(form.getByRole("button", { name: "Forgot password?" })).toBeVisible();
});

test("create-account form shows verification, profile, and location fields", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Create account" }).click();

  const form = page.locator("form");
  await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
  await expect(page.getByText("Email/password accounts must be verified first")).toBeVisible();
  await expect(form.getByLabel("Display name")).toBeVisible();
  await expect(form.getByText("Location", { exact: true })).toBeVisible();
  await expect(form.locator('input[type="file"][accept="image/*"]')).toBeVisible();
  await expect(form.getByLabel("Password")).toHaveAttribute("placeholder", "Minimum 6 characters");
  await expect(form.getByRole("button", { name: "Create account" })).toBeVisible();
});

test("commits page renders static commit history", async ({ page }) => {
  await page.goto("/commits");

  await expect(page.getByRole("heading", { level: 1, name: "Commits" })).toBeVisible();
  await expect(page.locator(".commit-row").first()).toBeVisible();
});

test("cart page is reachable for signed-out users", async ({ page }) => {
  await page.goto("/cart");

  await expect(page.getByRole("heading", { name: "Cart" })).toBeVisible();
  await expect(page.getByText(/sign in|empty|cart/i).first()).toBeVisible();
});
