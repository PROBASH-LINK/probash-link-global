import { expect, test } from "@playwright/test";

test("the new executive provisioning route requires an authenticated account", async ({ page }) => {
  await page.goto("/executive/organizations/10000000-0000-4000-8000-000000000001/provisioning");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await expect(page.getByRole("heading", { name: "Organization provisioning and user management" })).toHaveCount(0);
});

test("the travel service opens the tour catalog and its real quote request", async ({ page }) => {
  await page.goto("/travel");
  await page.getByRole("link", { name: "Tour packages and itineraries" }).click();
  await expect(page).toHaveURL(/\/travel-packages$/);
  await expect(page.getByRole("heading", { name: "Tour packages and itineraries" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Request a travel quote" })).toHaveAttribute("href", "/request/travel");
});
