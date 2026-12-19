import { expect, test } from "@playwright/test";

test("language selection updates the interface and persists across navigation", async ({ page }) => {
  await page.goto("/");

  const languageSelect = page.locator("#language-select");
  await expect(languageSelect.locator("option")).toHaveCount(4);
  await languageSelect.selectOption("bn");

  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await expect(page.getByRole("link", { name: "বাজার", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "খামারের উদ্বৃত্ত থেকে" })).toBeVisible();

  await page.goto("/register");
  await expect(page.locator("#reg-language")).toHaveValue("bn");
  await page.reload();

  await expect(page.locator("#language-select")).toHaveValue("bn");
  await expect(page.getByRole("link", { name: "বাজার", exact: true })).toBeVisible();
});

test("login controls and demo roles stay usable in translated languages", async ({ page }) => {
  await page.goto("/login");

  const password = page.locator("#login-password");
  await password.fill("Demo@1234");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");

  await page.locator("#language-select").selectOption("ta");
  await expect(page.getByRole("button", { name: /விவசாயி/ })).toBeVisible();
});
