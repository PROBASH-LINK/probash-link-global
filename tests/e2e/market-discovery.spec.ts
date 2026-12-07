import { test, expect } from "@playwright/test";
test("destination and profession journeys keep their filter and distinguish empty reports", async ({
  page,
}) => {
  await page.goto("/countries");
  await page.getByRole("link", { name: "Qatar" }).click();
  await expect(
    page.getByRole("heading", { name: "Country report" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Search openings" }).click();
  await expect(page.getByLabel("Destination")).toHaveValue("qatar");
  await page.goto("/professions/driving");
  await page.getByRole("link", { name: "Search openings" }).click();
  await expect(page.getByLabel("Profession")).toHaveValue("driving");
  await page.goto("/directory");
  await page.getByRole("link", { name: /Development Training Agency/ }).click();
  await expect(
    page.getByRole("heading", { name: "Development Training Agency" }),
  ).toBeVisible();
});
test("service scenes and persistent shell preferences work on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Next scene" }).click();
  await expect(page.locator(".slideControls a")).toHaveAttribute(
    "href",
    "/travel",
  );
  await page.getByLabel("Navigation language").selectOption("ar");
  await page.getByLabel("Appearance").selectOption("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: "استكشف الوجهات" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "القائمة" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("public service, work permit and receipt routes lead to real entry points", async ({
  page,
}) => {
  for (const [route, destination] of [
    ["travel", "/request/travel"],
    ["ticketing", "/request/ticketing"],
    ["pilgrimage", "/request/pilgrimage"],
    ["digital", "/request/digital"],
    ["work-permits", "/jobs"],
    ["verify", "/track/orders"],
    ["partnership", "/contact?topic=partnership"],
  ]) {
    await page.goto("/" + route);
    await expect(
      page.locator('main a[href="' + destination + '"]'),
    ).toBeVisible();
  }
  await page.goto("/request/travel");
  await expect(page).toHaveURL(/\/login/);
  expect(
    (await page.context().cookies()).some(
      (c) => c.name === "plg_application_return" && c.httpOnly,
    ),
  ).toBe(true);
});

test("country selection follows the service request and the safe sign-in return", async ({
  page,
}) => {
  await page.goto("/countries/qatar");
  await page.getByRole("link", { name: "Air tickets", exact: true }).click();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/login/);
  const destination = (await page.context().cookies()).find(
    (c) => c.name === "plg_application_return",
  );
  expect(decodeURIComponent(destination?.value ?? "")).toBe(
    "/request/ticketing?country=qatar",
  );
});

test("country reports, agencies and private record forms follow language preference", async ({
  page,
}) => {
  await page.goto("/countries/qatar");
  await page.getByLabel("Navigation language").selectOption("bn");
  await expect(page.getByRole("link", { name: "এজেন্সি খুঁজুন" })).toBeVisible();
  await page.goto("/verify");
  await expect(
    page.getByRole("button", { name: "চেকসম মিলিয়ে দেখুন" }),
  ).toBeVisible();
  await page.getByLabel("Navigation language").selectOption("ar");
  await expect(page.getByRole("button", { name: "قارن البصمة" })).toBeVisible();
  await page.goto("/directory");
  await page.getByRole("link", { name: /Development Training Agency/ }).click();
  await expect(
    page.getByRole("heading", { name: "الوظائف المنشورة" }),
  ).toBeVisible();
});
