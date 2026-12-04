import { test, expect } from "@playwright/test";
for (const width of [390, 768, 1440]) {
  test("email verification guidance fits at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login?reason=confirm_email");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Open the verification email" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Email a sign-in or recovery link" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
test("signed-out visitors reach login from the executive, appeal, report and export routes", async ({
  page,
}) => {
  const id = "11111111-1111-4111-8111-111111111111";
  for (const path of [
    "/executive",
    "/track/appeals",
    "/organization/" + id + "/appeals",
    "/executive/reports/" + id,
    "/executive/reports/" + id + "/" + id + "/csv",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
    await expect(
      page.getByRole("heading", { name: "Secure login" }),
    ).toBeVisible();
  }
});
