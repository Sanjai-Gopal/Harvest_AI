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
