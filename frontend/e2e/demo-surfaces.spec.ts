import { expect, test } from "@playwright/test";

test("demo sign-in surfaces follow the configured environment", async ({ page }) => {
  const demoToolsEnabled = process.env.E2E_DEMO_TOOLS_ENABLED !== "false";
  const demoAccountRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/auth/demo-accounts")) {
      demoAccountRequests.push(request.url());
    }
  });

  await page.goto("/");
  const homeDemoHeading = page.getByRole("heading", { name: "One-click role sign-in" });
  if (demoToolsEnabled) {
    await expect(homeDemoHeading).toBeVisible();
  } else {
    await expect(homeDemoHeading).toHaveCount(0);
    const homeText = await page.locator("body").innerText();
    expect(homeText).toContain("HarvestAI helps farmers and buyers coordinate listings, requests and delivery");
    expect(homeText).not.toMatch(/hackathon|demo|mock gateway/i);
  }

  await page.goto("/login");
  const loginDemoHeading = page.getByRole("heading", { name: "Sign in with a demo account" });
  if (demoToolsEnabled) {
    await expect(loginDemoHeading).toBeVisible();
    expect(demoAccountRequests.length).toBeGreaterThan(0);
  } else {
    await expect(loginDemoHeading).toHaveCount(0);
    expect(demoAccountRequests).toHaveLength(0);
    expect(await page.locator("body").innerText()).not.toMatch(/demo/i);
  }
});
