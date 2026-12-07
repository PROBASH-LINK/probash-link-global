import { expect, test, type Page } from "@playwright/test";

async function scrollDown(page: Page) {
  await page.evaluate(() => {
    const begin = performance.now();
    function frame(now: number) {
      window.scrollBy({ top: 14, behavior: "instant" });
      if (now - begin < 550) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}

for (const width of [1440, 768, 390]) {
  test("navbar hides while scrolling and returns at rest at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/");
    await expect(page.getByLabel("Navigation language")).toBeEnabled();
    const bar = page.locator(".marketHeader[data-sticky-navbar]");
    const layoutTop = await page.locator("main").evaluate((main: HTMLElement) => main.offsetTop);
    await expect.poll(() => bar.evaluate((header) => header.getBoundingClientRect().top)).toBe(0);

    await scrollDown(page);
    await expect(bar).toHaveAttribute("data-scroll-hidden", "");
    await expect.poll(() => bar.evaluate((header) => header.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
    await expect(bar).not.toHaveAttribute("data-scroll-hidden", "");
    await expect.poll(() => bar.evaluate((header) => header.getBoundingClientRect().top)).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
    expect(await page.locator("main").evaluate((main: HTMLElement) => main.offsetTop)).toBe(layoutTop);
  });
}

test("reduced motion keeps the public header visible", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/countries");
  await expect(page.getByLabel("Navigation language")).toBeEnabled();
  const bar = page.locator(".marketHeader");
  await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
  await expect(bar).not.toHaveAttribute("data-scroll-hidden", "");
  await expect(bar).toHaveCSS("transform", "none");
  await expect(bar).toHaveCSS("transition-duration", "0s");
});

test("desktop mega menu supports hover, pinning, nested Escape and click-away", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.goto("/services");
  await expect(page.getByLabel("Navigation language")).toBeEnabled();
  const mega = page.locator(".servicesMenu");
  const trigger = mega.locator(":scope > summary");
  const work = mega.locator(".serviceSubmenu").filter({ hasText: "Work directories" });
  await trigger.hover();
  await expect(mega).toHaveAttribute("open", "");
  await trigger.click();
  await expect(mega).toHaveAttribute("open", "");
  await work.locator("summary").click();
  const professions = work.getByRole("link", { name: "Professions" });
  await professions.focus();
  await scrollDown(page);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
  await expect(page.locator(".marketHeader")).not.toHaveAttribute("data-scroll-hidden", "");
  await expect(professions).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(work).not.toHaveAttribute("open", "");
  await expect(work.locator("summary")).toBeFocused();
  await expect(mega).toHaveAttribute("open", "");

  await page.locator("main").click({ position: { x: 5, y: 170 } });
  await expect(mega).not.toHaveAttribute("open", "");
});

test("mobile and tablet menus fit and open the nested licence route in RTL", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 820 });
  await page.goto("/");
  const language = page.getByLabel("Navigation language");
  await language.selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 820 });
    const toggle = page.locator("button[aria-controls=navigation]");
    await toggle.click();
    const main = page.getByRole("navigation", { name: "Main" });
    const mega = main.locator(".servicesMenu");
    await mega.locator(":scope > summary").click();
    const partners = mega.locator(".serviceSubmenu").filter({ hasText: "تسجيل الوكالات والتحقق منها" });
    await partners.locator("summary").click();
    const licence = partners.getByRole("link", { name: "التحقق من ترخيص RL" });
    await expect(licence).toBeVisible();
    expect(await main.evaluate((menu) => {
      const rect = menu.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight;
    })).toBe(true);

    if (width === 768) {
      await licence.focus();
      await page.keyboard.press("Escape");
      await expect(partners.locator("summary")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(mega.locator(":scope > summary")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    } else {
      await licence.click();
      await expect(page).toHaveURL(/\/directory\?view=licences$/);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    }
  }
});
