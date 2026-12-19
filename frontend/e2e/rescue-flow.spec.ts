import { expect, test, type Page } from "@playwright/test";

/**
 * One repeatable browser journey through the core HarvestAI rescue workflow:
 * farmer publishes a lot -> checks explainable buyer matches -> buyer requests ->
 * farmer accepts -> buyer converts to an order -> lifecycle accepted, confirmed,
 * dispatched, delivered -> mock payment -> completed -> review -> stock decremented.
 *
 * Requires the seeded demo database (demo accounts use password Demo@1234).
 */

const DEMO_PASSWORD = "Demo@1234";
const FARMER = "farmer1@harvestai.demo";
const WHOLESALER = "wholesaler@harvestai.demo";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(DEMO_PASSWORD);
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function logout(page: Page) {
  await page.getByTestId("sign-out").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("farmer to buyer rescue flow completes end to end", async ({ page }) => {
  const apiErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (res) => {
    if (res.url().includes("/api/") && res.status() >= 400) {
      apiErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  const uniqueTitle = `E2E Tomato lot ${Date.now()}`;

  // 1. Public home page loads live stats and demo accounts.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /From farm surplus to/i })).toBeVisible();
  await expect(page.getByText("One-click role sign-in")).toBeVisible();

  // 2. Farmer signs in and lands on the farmer dashboard.
  await login(page, FARMER);
  await expect(page).toHaveURL(/\/farmer$/);
  await expect(page.getByRole("heading", { name: /Namaste,/ })).toBeVisible();

  // 3. Farmer publishes a new surplus tomato lot.
  await page.getByRole("link", { name: "+ New produce listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/new$/);
  const cropSelect = page.locator("#listing-crop");
  await expect(cropSelect.locator("option")).not.toHaveCount(0);
  const tomatoValue = await cropSelect.locator("option").evaluateAll((options) => {
    const hit = options.find((o) => (o.textContent ?? "").trim().startsWith("Tomato "));
    return hit ? (hit as HTMLOptionElement).value : "";
  });
  expect(tomatoValue, "Tomato should exist in the seeded crop catalogue").not.toBe("");
  await cropSelect.selectOption(tomatoValue);
  await page.locator("#listing-title").fill(uniqueTitle);
  await page.locator("#listing-description").fill("Automated Playwright journey lot — fresh tomatoes from Thanjavur.");
  await page.locator("#listing-quantity").fill("500");
  await page.locator("#listing-price").fill("24");
  await page.locator("#listing-min-order").fill("10");
  await page.locator("#listing-surplus").check();
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer$/);
  await expect(page.locator('p[role="status"]')).toContainText("published");
  const listingCard = page.locator("article").filter({ hasText: uniqueTitle });
  await expect(listingCard).toBeVisible();
  await expect(listingCard).toContainText("500");
  await expect(listingCard).toContainText("Surplus");

  // 4. Farmer opens explainable buyer matches, expands a breakdown and saves a snapshot.
  await listingCard.getByRole("link", { name: "Buyer matches →" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/\d+\/matches$/);
  await expect(page.getByRole("heading", { name: "Ranked buyers for this lot" })).toBeVisible();
  const recommendations = page.locator('section[aria-label="Buyer recommendations"] ol > li');
  await expect(recommendations.first()).toBeVisible();
  const firstRec = recommendations.first();
  // The top recommendation is expanded by default with its factor breakdown.
  await expect(firstRec).toContainText("Crop match");
  await expect(firstRec).toContainText("Buyer trust");
  await firstRec.getByRole("button", { name: "Hide score breakdown" }).click();
  await firstRec.getByRole("button", { name: "Show score breakdown" }).click();
  await expect(firstRec).toContainText("Crop match");
  await page.getByRole("button", { name: "Save ranking snapshot" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("saved");

  // 5. Wholesaler finds the new lot in the marketplace and sends a purchase request.
  await logout(page);
  await login(page, WHOLESALER);
  await expect(page).toHaveURL(/\/buyer$/);
  await page.locator('nav[aria-label="Primary"] a[href="/marketplace"]').click();
  await expect(page).toHaveURL(/\/marketplace$/);
  await page.locator("#f-q").fill(uniqueTitle);
  const marketCard = page.locator("article").filter({ hasText: uniqueTitle });
  await expect(marketCard).toBeVisible();
  await marketCard.getByRole("link", { name: uniqueTitle }).click();
  await expect(page).toHaveURL(/\/marketplace\/\d+$/);
  await page.locator("#pr-qty").fill("100");
  await expect(page.locator("#pr-qty")).toHaveValue("100");
  await page.locator("#pr-price").fill("24");
  await page.locator("#pr-delivery").fill("Koyambedu market, Chennai");
  await page.locator("#pr-message").fill("E2E purchase request — pickup this week.");
  await page.getByRole("button", { name: "Send purchase request" }).click();
  await expect(page.getByRole("heading", { name: "Your purchase request is pending" })).toBeVisible();
  await page.getByRole("link", { name: "Track in my dashboard" }).click();
  await expect(page).toHaveURL(/\/buyer$/);
  const buyerRequestCard = page.locator("article").filter({ hasText: uniqueTitle });
  await expect(buyerRequestCard).toContainText("Pending");

  // 6. Farmer accepts the purchase request.
  await logout(page);
  await login(page, FARMER);
  await expect(page).toHaveURL(/\/farmer$/);
  await page.getByRole("tab", { name: /Purchase requests/ }).click();
  const farmerRequestCard = page.locator("article").filter({ hasText: uniqueTitle });
  await expect(farmerRequestCard).toContainText("Pending");
  await farmerRequestCard.getByPlaceholder("e.g. Can hold until Friday").fill("Accepted in E2E — ready for pickup.");
  await farmerRequestCard.getByRole("button", { name: "Accept request" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("accepted");
  await expect(farmerRequestCard).toContainText("Accepted");

  // 7. Wholesaler converts the accepted request into an order (stock is reserved).
  await logout(page);
  await login(page, WHOLESALER);
  await expect(page).toHaveURL(/\/buyer$/);
  const acceptedCard = page.locator("article").filter({ hasText: uniqueTitle });
  await expect(acceptedCard).toContainText("Accepted");
  await acceptedCard.getByRole("button", { name: "Convert to order →" }).click();
  await expect(acceptedCard.getByRole("heading", { name: "Create order from accepted request" })).toBeVisible();
  await expect(page.locator('[id^="convert-address-"]')).toHaveValue("Koyambedu market, Chennai");
  await acceptedCard.getByRole("button", { name: "Place order & reserve stock" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("Stock is reserved");
  const confirmation = (await page.locator('p[role="status"]').textContent()) ?? "";
  const orderMatch = confirmation.match(/HA-\d{8}-[A-F0-9]+/);
  expect(orderMatch, "Order confirmation should include the order number").not.toBeNull();
  const orderNumber = orderMatch![0];

  const buyerOrderCard = page.locator("article").filter({ hasText: orderNumber });
  await expect(buyerOrderCard).toBeVisible();
  await expect(buyerOrderCard).toContainText("Pending");
  await expect(buyerOrderCard).toContainText("Tomato");
  await expect(buyerOrderCard).toContainText("₹2,400");

  // 8. Order lifecycle: farmer accepts the order.
  await logout(page);
  await login(page, FARMER);
  await page.getByRole("tab", { name: /Orders/ }).click();
  const farmerOrderCard = page.locator("article").filter({ hasText: orderNumber });
  await expect(farmerOrderCard).toContainText("Pending");
  await farmerOrderCard.getByRole("button", { name: "Accept order" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("accepted");
  await expect(farmerOrderCard).toContainText("Accepted");

  // 9. Buyer confirms the order.
  await logout(page);
  await login(page, WHOLESALER);
  await page.getByRole("tab", { name: /My orders/ }).click();
  const buyerOrder = page.locator("article").filter({ hasText: orderNumber });
  await expect(buyerOrder).toContainText("Accepted");
  await buyerOrder.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("confirmed");
  await expect(buyerOrder).toContainText("Confirmed");

  // 10. Farmer dispatches the order.
  await logout(page);
  await login(page, FARMER);
  await page.getByRole("tab", { name: /Orders/ }).click();
  const farmerOrderCard2 = page.locator("article").filter({ hasText: orderNumber });
  await farmerOrderCard2.getByRole("button", { name: "Mark dispatched" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("dispatched");
  await expect(farmerOrderCard2).toContainText("Dispatched");

  // 11. Buyer marks delivered, pays via the labelled mock gateway and completes the order.
  await logout(page);
  await login(page, WHOLESALER);
  await page.getByRole("tab", { name: /My orders/ }).click();
  const buyerOrderCard2 = page.locator("article").filter({ hasText: orderNumber });
  await buyerOrderCard2.getByRole("button", { name: "Mark as delivered" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("delivered");
  await expect(buyerOrderCard2).toContainText("Delivered");
  await expect(buyerOrderCard2).toContainText("Unpaid");
  await buyerOrderCard2.getByRole("button", { name: /Pay .* \(mock gateway\)/ }).click();
  await expect(page.locator('p[role="status"]')).toContainText("Mock payment");
  await expect(buyerOrderCard2).toContainText("Paid");
  await buyerOrderCard2.getByRole("button", { name: "Mark as completed" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("completed");
  await expect(buyerOrderCard2).toContainText("Completed");

  // 12. Buyer leaves a review on the completed order.
  await buyerOrderCard2.getByRole("button", { name: "Leave a review" }).click();
  await page.locator('[id^="review-comment-"]').fill("Great quality tomatoes, smooth pickup (Playwright journey).");
  await page.getByRole("button", { name: "Submit review" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("Review submitted");

  // 13. Listing stock reflects the completed sale (500 - 100 = 400 kg available).
  await page.locator('nav[aria-label="Primary"] a[href="/marketplace"]').click();
  await expect(page).toHaveURL(/\/marketplace$/);
  await page.locator("#f-q").fill(uniqueTitle);
  const updatedCard = page.locator("article").filter({ hasText: uniqueTitle });
  await expect(updatedCard).toContainText("400 kg available");

  expect(pageErrors, `Uncaught page errors:\n${pageErrors.join("\n")}`).toEqual([]);
  expect(apiErrors, `Unexpected API error responses:\n${apiErrors.join("\n")}`).toEqual([]);
});

test("role guards, anonymous redirects and public pages behave correctly", async ({ page }) => {
  // Anonymous visitor is redirected from a protected dashboard to login.
  await page.goto("/buyer");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(/Please sign in to continue/)).toBeVisible();

  // Buyer role cannot open farmer-only pages.
  await login(page, WHOLESALER);
  await expect(page).toHaveURL(/\/buyer$/);
  await page.goto("/farmer");
  await expect(page.getByRole("heading", { name: "This page is not available for your role" })).toBeVisible();
  await page.goto("/farmer/listings/new");
  await expect(page.getByRole("heading", { name: "This page is not available for your role" })).toBeVisible();

  // Public price intelligence page loads with the synthetic-data disclosure.
  await page.goto("/intelligence");
  await expect(page.getByRole("heading", { name: "Prices, forecasts and a grounded assistant" })).toBeVisible();
  await expect(page.getByText("Synthetic demo data")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Tomato ·/ })).toBeVisible();
  await expect(page.locator('section[aria-label="Price history and forecast chart"] svg')).toBeVisible();

  // Assistant gives a grounded reply from stored data.
  await page.locator("#assistant-message").fill("What is the price of tomato?");
  await page.getByRole("button", { name: "Ask assistant" }).click();
  await expect(page.locator('section[aria-label="HarvestAI assistant"]')).toContainText("Intent: price");

  // Unknown route renders the honest 404 page.
  await page.goto("/not-a-real-route");
  await expect(page.getByRole("heading", { name: "This page is not part of the MVP yet" })).toBeVisible();

  // Admin account lands on the database-backed activity overview.
  await logout(page);
  await login(page, "admin@harvestai.demo");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Activity overview" })).toBeVisible();
  await expect(page.locator('section[aria-label="Platform counts"]')).toContainText("Registered users");
  await expect(page.getByText("Seeded demo data", { exact: true })).toBeVisible();
  await expect(page.locator('section[aria-label="Recent audit activity"] table')).toBeVisible();
  await page.goto("/farmer");
  await expect(page.getByRole("heading", { name: "This page is not available for your role" })).toBeVisible();
});
