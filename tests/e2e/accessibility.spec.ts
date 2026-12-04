import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const path of [
  "/",
  "/services",
  "/jobs",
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
