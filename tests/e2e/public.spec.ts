import { test, expect } from "@playwright/test";
for (const width of [320, 390, 768, 1024, 1440]) {
  test("public navigation and page fit at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const photo of await page.locator("main img[loading=lazy]").all()) {
      await photo.scrollIntoViewIfNeeded();
      await photo.evaluate((element) => (element as HTMLImageElement).decode());
    }
    await page.evaluate(() => window.scrollTo({top: 0, behavior: "instant"}));
    await page.screenshot({
      path: "test-results/home-" + width + ".png",
      fullPage: true,
      caret: "initial",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (width <= 850) await page.getByRole("button", { name: "Menu" }).click();
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Work", exact: true })
      .click();
    await page
      .getByRole("link", { name: /Technical operations assistant/ })
      .click();
    await expect(
      page.getByRole("heading", { name: "Technical operations assistant" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test("distinct careers and public directory", async ({ page }) => {
  await page.goto("/careers");
  await expect(
    page.getByRole("link", { name: /Client relationship executive/ }),
  ).toBeVisible();
  await expect(page.getByText("Technical operations assistant")).toHaveCount(0);
  await page.goto("/directory");
  await expect(page.getByText("Development Training Agency")).toBeVisible();
  await expect(page.getByText("AL ISLAH")).toHaveCount(0);
});
test("records a local support enquiry", async ({ page }) => {
  await page.goto("/contact");
  await page.getByLabel("Reply email").fill("fixture@example.invalid");
  await page.getByLabel("Subject").fill("Synthetic preview enquiry");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Submit enquiry" }).click();
  await expect(page.getByRole("status")).toContainText("recorded");
});
test("tracking requires sign-in", async ({ page }) => {
  await page.goto("/track");
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole("heading", { name: "Secure login" }),
  ).toBeVisible();
});
test("cancelled Google sign-in returns a safe local status", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&error_description=synthetic-provider-detail");
  await expect(page).toHaveURL("http://localhost:5175/login?reason=oauth");
  await expect(page.getByRole("alert")).toContainText("Google sign-in was interrupted");
  await expect(page.getByText("synthetic-provider-detail")).toHaveCount(0);
});
test("invitation links remove provider fragments on the open homepage", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/#type=invite&access_token=fixture");
  await expect(page).toHaveURL("http://localhost:5175/login?reason=invite");
  await expect(page.getByRole("status")).toContainText("invited email address");
});
test("expired invitation links open email recovery", async ({ page }) => {
  await page.goto("/#error=access_denied&error_code=otp_expired");
  await expect(page).toHaveURL("http://localhost:5175/login?reason=invite_expired");
  await expect(page.getByRole("alert")).toContainText("expired");
  await expect(page.getByRole("button", { name: "Email a sign-in or recovery link" })).toBeEnabled();
});
