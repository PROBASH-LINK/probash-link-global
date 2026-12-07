import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const path of [
  "/",
  "/services",
  "/jobs",
  "/work-permits?country=saudi-arabia",
  "/work-permits/coffee-shop-worker?country=saudi-arabia",
  "/careers",
  "/contact",
  "/login",
]) {
  test("public accessibility checks " + path, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const report = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      report.violations.map((v) => ({
        id: v.id,
        targets: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
  });
}
test("public service destinations and protected entry points", async ({
  page,
}) => {
  for (const path of [
    "/about",
    "/services",
    "/countries",
    "/jobs",
    "/careers",
    "/recruitment",
    "/travel",
    "/ticketing",
    "/pilgrimage",
    "/digital",
    "/apply",
    "/partnership",
    "/subscriptions",
    "/support",
    "/directory",
    "/contact",
  ]) {
    const result = await page.goto(path);
    expect(result?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  for (const path of [
    "/organizations/register",
    "/employee/invitations",
    "/auth/mfa",
    "/workspace",
    "/executive",
    "/complaints",
    "/track/cases",
    "/track/orders",
    "/request/travel",
  ]) {
    await page.goto(path, { waitUntil: "networkidle" });
    expect(new URL(page.url()).pathname, path).toBe("/login");
  }
});

test("appearance follows the device while the catalogue stays open", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/jobs");
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveCSS("color-scheme", "dark");
  await expect(page.getByRole("heading", { name: "Overseas jobs" })).toBeVisible();
  const report = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
  expect(report.violations.flatMap((violation) =>
    violation.nodes.map((node) => ({ rule: violation.id, target: node.target, detail: node.failureSummary })),
  )).toEqual([]);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveCSS("color-scheme", "light");
});

test("Escape dismisses the mobile menu and restores keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  const navigation = page.getByRole("navigation", { name: "Main" });
  await expect(navigation).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(navigation.getByRole("link", { name: "Home", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(navigation).toBeHidden();
});
