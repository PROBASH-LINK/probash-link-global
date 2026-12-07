import { expect, test } from "@playwright/test";

test("public routes share one Aurora navbar and Original-style footer", async ({ page }) => {
  const paths = ["/", "/countries/qatar", "/work-permits", "/jobs", "/directory", "/verify", "/travel", "/contact"];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("banner")).toHaveAttribute("data-sticky-navbar", "true");
    await expect(page.locator(".servicesMenu")).toHaveCount(1);
    const footer = page.getByRole("contentinfo");
    await expect(footer).toHaveCount(1);
    await expect(footer.getByRole("link", { name: "RL licence verification", exact: true })).toHaveAttribute("href", "/directory?view=licences");
    await expect(footer.locator(".footerLegal")).toContainText(/© \d{4} PROBASH LINK GLOBAL/);
  }
});

test("shared footer fits four widths and its key journeys work", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await footer.evaluate((bar) => {
      const right = bar.getBoundingClientRect().right;
      return right <= window.innerWidth && bar.scrollWidth <= bar.clientWidth;
    })).toBe(true);
  }
  await expect(footer.locator(".footerIdentity .onDark")).toBeVisible();
  await expect.poll(() => footer.locator(".footerIdentity .onDark").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(footer.getByRole("link", { name: "Facebook", exact: true })).toHaveAttribute("rel", "noopener noreferrer");

  await footer.getByRole("link", { name: "Agency directory", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Agency directory", exact: true })).toBeVisible();
  await footer.getByRole("link", { name: "RL licence verification", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/directory\?view=licences$/);
  await expect(page.getByRole("heading", { name: "National Recruiting Agency Registry" })).toBeVisible();
  await footer.getByRole("link", { name: "Travel & tours", exact: true }).click();
  await expect(page).toHaveURL(/\/travel$/);
  await footer.getByRole("link", { name: "Privacy", exact: true }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await footer.locator(".footerContact").click();
  await expect(page.getByRole("heading", { name: "Contact the team" })).toBeVisible();
});
