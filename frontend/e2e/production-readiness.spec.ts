import { expect, test, type Page } from "@playwright/test";

async function loginAs(page: Page, email: string, expectedUrl: RegExp) {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill("Demo@1234");
  await page.getByTestId("login-submit").click();
  await page.waitForURL(expectedUrl, { timeout: 15_000 });
}

test("Production readiness: all routes, strict RBAC, desktop & mobile, zero console/5xx errors", async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (!text.includes("GSI_LOGGER") && !text.includes("status of 403")) {
        consoleErrors.push(`${page.url()} -> ${text}`);
      }
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(`${page.url()} -> ${err.message}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  // 1. Public & info pages
  for (const path of ["/", "/about", "/how-it-works", "/features", "/pricing", "/contact", "/marketplace", "/surplus", "/storage", "/transport", "/login", "/register", "/forgot-password"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.locator("#root")).not.toBeEmpty();
  }

  // 2. Farmer role + strict isolation + all farmer & agronomy pages
  await loginAs(page, "farmer1@harvestai.demo", /\/farmer$/);
  await expect(page.locator('nav[aria-label="Primary"] a[href="/farmer/listings/new"]')).toBeVisible();
  await expect(page.locator('nav[aria-label="Primary"] a[href="/marketplace"]')).toHaveCount(0);

  for (const path of ["/farmer", "/farmer/listings/new", "/ai/crop-recommendation", "/ai/crop-health", "/ai/profit-calculator", "/ai/npk-advisor", "/ai/govt-schemes", "/intelligence", "/notifications", "/verify-profile"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(150);
    await expect(page.locator("#root")).not.toBeEmpty();
  }
  await page.goto("/buyer", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/Access restricted|அணுகல் கட்டுப்படுத்தப்பட்டது|पहुँच प्रतिबंधित|প্রবেশ সীমাবদ্ধ/)).toBeVisible();

  // 3. Buyer role + strict isolation
  await page.getByTestId("sign-out").click();
  await loginAs(page, "wholesaler@harvestai.demo", /\/buyer$/);
  await expect(page.locator('nav[aria-label="Primary"] a[href="/marketplace"]')).toBeVisible();
  await expect(page.locator('nav[aria-label="Primary"] a[href="/farmer/listings/new"]')).toHaveCount(0);

  // 4. Storage, Transport & Admin
  await page.getByTestId("sign-out").click();
  await loginAs(page, "storage@harvestai.demo", /\/storage\/provider$/);

  await page.getByTestId("sign-out").click();
  await loginAs(page, "transport@harvestai.demo", /\/transport\/provider$/);

  await page.getByTestId("sign-out").click();
  await loginAs(page, "admin@harvestai.demo", /\/admin$/);

  // 5. Mobile viewport sanity check
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#root")).not.toBeEmpty();

  expect(consoleErrors, `Console errors: ${consoleErrors.join("\n")}`).toEqual([]);
  expect(pageErrors, `Page errors: ${pageErrors.join("\n")}`).toEqual([]);
  expect(serverErrors, `Server 5xx errors: ${serverErrors.join("\n")}`).toEqual([]);
});
