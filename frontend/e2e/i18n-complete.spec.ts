import { test, expect } from "@playwright/test";

test("Tamil language switches Storage and Transport UI completely while keeping vehicle numbers intact", async ({ page }) => {
  await page.goto("/storage", { waitUntil: "domcontentloaded" });
  await page.locator("#language-select").selectOption("ta");
  await expect(page.locator("html")).toHaveAttribute("lang", "ta");
  await expect(page.getByText("வசதிகளைத் தேடு")).toBeVisible();
  await expect(page.getByText("கிடைக்கும் கொள்ளளவு").first()).toBeVisible();
  await expect(page.getByText("பட்டியலிடப்பட்ட விலை").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "வரைபடத்தைக் காட்டு" })).toBeVisible();

  await page.goto("/transport", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("அடுத்த பயணத்திற்கு வாகனத்தை முன்பதிவு செய்யுங்கள்")).toBeVisible();
  await expect(page.locator("li", { hasText: "TN 49 AB 1234" })).toContainText("லாரி");
  await expect(page.locator("li", { hasText: "TN 49 AB 1234" })).toContainText("கிலோ");
});
