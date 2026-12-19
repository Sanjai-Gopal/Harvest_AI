import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "Demo@1234";
const FARMER = "farmer1@harvestai.demo";
const STORAGE = "storage@harvestai.demo";
const TRANSPORT = "transport@harvestai.demo";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function logout(page: Page) {
  await page.getByTestId("sign-out").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function selectCrop(page: Page, selector: string, cropName: string) {
  const select = page.locator(selector);
  await expect(select.locator("option")).not.toHaveCount(0);
  const value = await select.locator("option").evaluateAll((options, name) => {
    const hit = options.find((option) => (option.textContent ?? "").trim().startsWith(name));
    return hit ? (hit as HTMLOptionElement).value : "";
  }, cropName);
  expect(value, `${cropName} must exist in the crop catalogue`).not.toBe("");
  await select.selectOption(value);
}

function bookingIdFromCard(text: string | null): number {
  const match = text?.match(/Booking #(\d+)/);
  expect(match, `Booking id should be present in: ${text}`).not.toBeNull();
  return Number(match![1]);
}

test("storage provider creates facility, farmer books, provider confirms and capacity decreases", async ({ page }) => {
  const unique = Date.now();
  const facilityName = `E2E Paddy Store ${unique}`;
  await login(page, STORAGE);
  await expect(page).toHaveURL(/\/storage\/provider$/);
  await page.locator("#facility-name").fill(facilityName);
  await page.locator("#facility-type").selectOption("dry");
  await page.locator("#facility-district").fill("Thanjavur");
  await page.locator("#facility-state").fill("Tamil Nadu");
  await page.locator("#facility-total-capacity").fill("20");
  await page.locator("#facility-price").fill("400");
  await page.locator("#facility-crops").fill("Paddy");
  await page.locator("#facility-submit").click();
  await expect(page.locator('p[role="status"]')).toContainText("created");

  const providerFacility = page.locator('[data-testid="provider-facility-card"]').filter({ hasText: facilityName });
  await expect(providerFacility).toBeVisible();
  const capacity = providerFacility.locator('[data-testid^="facility-capacity-"]');
  await expect(capacity).toContainText("20");
  const facilityId = Number((await capacity.getAttribute("data-testid"))?.replace("facility-capacity-", ""));
  expect(facilityId).toBeGreaterThan(0);

  await logout(page);
  await login(page, FARMER);
  await page.goto("/storage");
  const facilityCard = page.locator('[data-testid="storage-facility-card"]').filter({ hasText: facilityName });
  await expect(facilityCard).toBeVisible();
  await facilityCard.locator(`[data-testid="select-facility-${facilityId}"]`).click();
  await selectCrop(page, "#storage-crop", "Paddy");
  await page.locator("#storage-quantity").fill("5");
  await page.locator("#storage-quote").click();
  await expect(page.getByText("Ready to request")).toBeVisible();
  await page.locator("#storage-booking-submit").click();
  await expect(page.locator('p[role="status"]')).toContainText("was requested");
  const farmerBooking = page.locator('[data-testid="my-storage-booking"]').filter({ hasText: facilityName });
  await expect(farmerBooking).toContainText("Requested");
  const bookingId = bookingIdFromCard(await farmerBooking.locator("h3").textContent());

  await logout(page);
  await login(page, STORAGE);
  const providerBooking = page.locator('[data-testid="provider-storage-booking"]').filter({ hasText: facilityName });
  await expect(providerBooking).toContainText("Requested");
  await providerBooking.locator(`[data-testid="storage-action-${bookingId}-confirm"]`).click();
  await expect(page.locator('p[role="status"]')).toContainText("confirmed");
  await expect(providerBooking).toContainText("Confirmed");
  await expect(providerFacility.locator(`[data-testid="facility-capacity-${facilityId}"]`)).toContainText("15");
});

test("transport provider registers vehicle, farmer books, provider accepts and delivery completes", async ({ page }) => {
  const unique = Date.now();
  const registration = `E2E TN ${String(unique).slice(-6)}`;
  const pickup = `E2E Pickup ${unique}`;
  await login(page, TRANSPORT);
  await expect(page).toHaveURL(/\/transport\/provider$/);
  await page.locator("#vehicle-registration").fill(registration);
  await page.locator("#vehicle-type").selectOption("mini_truck");
  await page.locator("#vehicle-capacity").fill("2000");
  await page.locator("#vehicle-driver").fill("E2E Driver");
  await page.locator("#vehicle-submit").click();
  await expect(page.locator('p[role="status"]')).toContainText("registered");
  await expect(page.locator('[data-testid="provider-vehicle-card"]').filter({ hasText: registration })).toBeVisible();

  await logout(page);
  await login(page, FARMER);
  await page.goto("/transport");
  const providerCard = page.locator('[data-testid="transport-provider-card"]').filter({ hasText: "Cauvery Logistics" });
  await expect(providerCard).toBeVisible();
  await providerCard.locator('[data-testid^="select-transport-provider-"]').click();
  await page.locator("#transport-pickup").fill(pickup);
  await page.locator("#transport-drop").fill("E2E Buyer Warehouse, Chennai");
  await page.locator("#transport-distance").fill("50");
  await page.locator("#transport-weight").fill("500");
  await page.locator("#transport-cargo").fill("E2E tomato crates");
  await page.locator("#transport-vehicle").selectOption({ label: `${registration} · 2,000 kg` });
  await page.locator("#transport-estimate").click();
  await expect(page.getByText(/Estimated cost:/)).toBeVisible();
  await page.locator("#transport-booking-submit").click();
  await expect(page.locator('p[role="status"]')).toContainText("requested");
  const farmerBooking = page.locator('[data-testid="my-transport-booking"]').filter({ hasText: pickup });
  await expect(farmerBooking).toContainText("Requested");
  const bookingId = bookingIdFromCard(await farmerBooking.locator("h3").textContent());

  await logout(page);
  await login(page, TRANSPORT);
  const providerBooking = page.locator('[data-testid="provider-transport-booking"]').filter({ hasText: pickup });
  await expect(providerBooking).toContainText("Requested");
  await providerBooking.locator(`[data-testid="transport-vehicle-${bookingId}"]`).selectOption({ label: `${registration} · 2,000 kg` });
  await providerBooking.locator(`[data-testid="transport-action-${bookingId}-accept"]`).click();
  await expect(page.locator('p[role="status"]')).toContainText("pickup assigned");
  await providerBooking.locator(`[data-testid="transport-action-${bookingId}-pick_up"]`).click();
  await expect(page.locator('p[role="status"]')).toContainText("picked up");
  await providerBooking.locator(`[data-testid="transport-action-${bookingId}-start_transit"]`).click();
  await expect(page.locator('p[role="status"]')).toContainText("in transit");
  await providerBooking.locator(`[data-testid="transport-action-${bookingId}-deliver"]`).click();
  await expect(page.locator('p[role="status"]')).toContainText("delivered");
  await expect(providerBooking).toContainText("Delivered");
  await providerBooking.getByRole("button", { name: "View status history" }).click();
  await expect(providerBooking.locator('[data-testid="transport-event"]')).toHaveCount(5);
  await expect(providerBooking).toContainText("Delivery completed");
});

test("unauthorized user is blocked from admin UI and management APIs", async ({ page }) => {
  await login(page, FARMER);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "This page is not available for your role" })).toBeVisible();
  const status = await page.evaluate(async () => {
    const token = localStorage.getItem("harvestai_token");
    const response = await fetch("/api/admin/users", { headers: { Authorization: `Bearer ${token}` } });
    return response.status;
  });
  expect(status).toBe(403);
  const anonymous = await page.context().request.get("/api/admin/users");
  expect(anonymous.status()).toBe(401);
});

test("user receives a booking notification and marks it read from the bell", async ({ page }) => {
  const unique = Date.now();
  const note = `E2E notification booking ${unique}`;
  await login(page, FARMER);
  await page.goto("/storage");
  const facility = page.locator('[data-testid="storage-facility-card"]').filter({ hasText: "Thanjavur Cold Chain Unit 1" });
  await expect(facility).toBeVisible();
  await facility.locator('[data-testid^="select-facility-"]').click();
  await selectCrop(page, "#storage-crop", "Tomato");
  await page.locator("#storage-quantity").fill("0.5");
  await page.locator("#storage-notes").fill(note);
  await page.locator("#storage-quote").click();
  await expect(page.getByText("Ready to request")).toBeVisible();
  await page.locator("#storage-booking-submit").click();
  await expect(page.locator('p[role="status"]')).toContainText("was requested");

  await logout(page);
  await login(page, STORAGE);
  const providerBooking = page.locator('[data-testid="provider-storage-booking"]').filter({ hasText: note });
  await expect(providerBooking).toContainText("Requested");
  const bookingId = bookingIdFromCard(await providerBooking.locator("h3").textContent());
  await providerBooking.locator(`[data-testid="storage-action-${bookingId}-confirm"]`).click();
  await expect(page.locator('p[role="status"]')).toContainText("confirmed");

  await logout(page);
  await login(page, FARMER);
  await expect(page).toHaveURL(/\/farmer$/);
  const badge = page.locator('[data-testid="notification-unread"]');
  await expect(badge).toBeVisible();
  const before = Number(await badge.textContent());
  expect(before).toBeGreaterThan(0);
  await page.locator("#notification-bell").click();
  const notification = page.locator('[data-testid="notification-item"]').filter({ hasText: "Storage booking confirmed" }).first();
  await expect(notification).toBeVisible();
  await notification.click();
  await expect(page).toHaveURL(/\/storage$/);
  await expect(badge).toHaveText(String(before - 1));
});
