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
  await expect(page.getByRole("combobox", { name: "Profession", exact: true })).toHaveValue("driving");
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

test("keyboard users can dismiss discovery and pause the hero while browsing", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByLabel("Navigation language")).toBeEnabled();
  const menu = page.locator("summary").filter({ hasText: "Explore" }).first();
  await menu.focus();
  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(page.locator("#navigation details[open]")).toHaveCount(0);
  await page.getByRole("link", { name: "Start an application" }).focus();
  await expect(
    page.locator(".slideControls button[aria-pressed]"),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Navigation language").selectOption("ar");
  await expect(
    page.getByRole("button", { name: "المشهد التالي" }),
  ).toBeVisible();
});

test("Bangla account entry and Arabic job discovery keep the requested language", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Navigation language").selectOption("bn");
  await expect(
    page.getByRole("button", { name: "Google দিয়ে এগিয়ে যান" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "নিরাপদ লগইন" }),
  ).toBeVisible();
  await page.goto("/jobs");
  await page.getByLabel("Navigation language").selectOption("ar");
  await expect(
    page.getByPlaceholder("الوظيفة أو الموقع أو الوكالة"),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: "جميع الوجهات" }),
  ).toBeAttached();
});

test("the Arabic public journey includes guidance, support and application instructions", async ({page}) => {
  await page.goto("/");
  await page.getByLabel("Navigation language").selectOption("ar");
  await expect(page.getByText("قدّم شكوى سرية واحتفظ بمرجعها.")).toBeVisible();
  await page.goto("/support");
  await page.locator("main").getByRole("link", {name:"تواصل مع الدعم"}).click();
  await expect(page.getByRole("heading", {name:"تواصل مع الفريق"})).toBeVisible();
  await page.goto("/apply");
  await expect(page.getByRole("heading", {name:"اختر طلبك"})).toBeVisible();
});


test("V1 photo directories and agency search work through published routes", async ({ page }) => {
  for (const [route, count] of [["countries", 11], ["professions", 7]] as const) {
    await page.goto("/" + route);
    const images = page.locator(".photoTile img");
    await expect(images).toHaveCount(count);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate((element: HTMLImageElement) => element.decode());
    }
  }
  await page.goto("/");
  await expect(page.locator(".photoTile")).toHaveCount(12);
  const agency = page.getByRole("combobox", { name: "Agency", exact: true });
  const selected = await agency.selectOption({ label: "Development Training Agency" });
  await page.getByRole("button", { name: "Find openings" }).click();
  await expect(page).toHaveURL(/\/jobs\?/);
  await expect(agency).toHaveValue(selected[0]);
  await page.locator(".jobCategories a").first().click();
  await expect.poll(() => new URL(page.url()).searchParams.get("agency")).toBe(selected[0]);
  await page.goto("/how-it-works");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("footer a[href*='facebook.com']")).toBeVisible();
});


test("Original public bookmarks reach GLOBAL routes and work filters", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Your future\s*Beyond borders/);
  await page.locator(".sceneSelectors").getByRole("button", { name: /Hajj & Umrah/ }).click();
  await expect(page.locator(".cinematic picture img")).toHaveAttribute("src", "/images/hero-hajj-umrah.webp");
  await expect(page.locator('a.floatingContact')).toHaveAttribute("href", "/contact");
  await page.goto("/work-permits?country=saudi-arabia");
  const photos = page.locator(".workPermitGuide .photoTile img");
  await expect(photos).toHaveCount(8);
  await page.getByRole("combobox", { name: "Choose a destination" }).selectOption("qatar");
  await page.getByRole("button", { name: "Show work guides" }).click();
  await expect(page).toHaveURL(/country=qatar$/);
  await expect(page.locator(".workPermitBanner").getByRole("link", { name: "Qatar" })).toBeVisible();
  for (const photo of await photos.all()) {
    await photo.scrollIntoViewIfNeeded();
    await photo.evaluate((element: HTMLImageElement) => element.decode());
  }
  await page.goto("/jobs/info-saudi-arabia-coffee-shop-worker~alislah");
  await expect(page).toHaveURL(/\/work-permits\/coffee-shop-worker\?country=saudi-arabia/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Coffee shop worker");
  await expect(page.locator(".workPermitBanner img")).toHaveAttribute("src", "/images/v1-work-cafe.webp");
  await expect(page.locator(".workPermitNotes")).toContainText("Coffee preparation, counter service");
  await page.getByRole("link", { name: "Preparation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Preparation" })).toBeVisible();
  await expect(page.locator("main form")).toHaveCount(0);
  await page.getByRole("link", { name: "Browse opportunities", exact: true }).click();
  await expect(page).toHaveURL(/country=saudi-arabia&work=coffee-shop-worker/);
  await expect(page.locator('.jobCategories a[aria-current]').filter({ hasText: "Coffee shop worker" })).toBeVisible();
  await expect(page.locator('main a[href^="/jobs/"]')).toHaveCount(0);
  const work = page.getByRole("combobox", { name: "Type of work", exact: true });
  await expect(work).toHaveValue("coffee-shop-worker");
  await work.selectOption("factory-worker");
  await page.getByRole("button", { name: "Find openings" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("work")).toBe("factory-worker");
  await page.goto("/agencies?q=Training");
  await expect(page).toHaveURL(/\/directory\?q=Training$/);
  const agencyProfile = page.locator('main a[href^="/directory/"]').filter({ hasText: "Development Training Agency" });
  await expect(agencyProfile).toBeVisible();
  const agencyPath = await agencyProfile.getAttribute("href");
  await page.goto(agencyPath!.replace("/directory/", "/agencies/") + "?tab=licence");
  await expect(page).toHaveURL("http://localhost:5175" + agencyPath + "#registration");
  await expect(page.getByRole("region", { name: "Registration information" })).toBeVisible();
  await page.goto("/apply?interest=mobility&country=qatar");
  await expect(page).toHaveURL(/\/ticketing\?country=qatar$/);
});


test("service dropdown and return navigation keep Original discovery context", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/services");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  const panel = page.locator(".servicesMenu");
  const trigger = panel.locator(":scope > summary");
  await trigger.press("Enter");
  await panel.getByRole("link", { name: "Air tickets", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(panel).not.toHaveAttribute("open", "");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await panel.getByRole("link", { name: "Air tickets", exact: true }).click();
  await expect(page).toHaveURL(/\/ticketing$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");

  await page.goto("/jobs?q=operations&agency=Development+Training+Agency");
  await page.getByRole("link", { name: /Technical operations assistant/ }).click();
  await page.locator(".marketReturn a").click();
  await expect(page).toHaveURL(/\/jobs\?/);
  const filters = new URL(page.url()).searchParams;
  expect(filters.get("q")).toBe("operations");
  expect(filters.get("agency")).toBe("Development Training Agency");
  await expect(page.locator("footer .footerContact")).toHaveAttribute("href", "/contact");
});


test("national licence verification keeps the OEP source and GLOBAL directory separate", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/directory?view=licences");
  await expect(page.getByRole("heading", { name: "National Recruiting Agency Registry" })).toBeVisible();
  const official = page.getByRole("link", { name: "Verify on the official OEP website" });
  await expect(official).toHaveAttribute("href", "https://www.oep.gov.bd/agencies");
  await page.getByRole("searchbox", { name: "RL number or agency name" }).fill("RL-০০৩৩");
  await page.getByLabel("Licence status").selectOption("Active");
  await page.getByLabel("Validity date").selectOption("current");
  await page.getByRole("button", { name: "Search licences" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("RL-০০৩৩");
  await expect(page.getByRole("searchbox")).toHaveValue("RL-০০৩৩");
  await expect(page.getByLabel("Licence status")).toHaveValue("Active");
  await expect(page.getByLabel("Validity date")).toHaveValue("current");
  await page.getByLabel("Navigation language").selectOption("bn");
  await expect(page.getByRole("heading", { name: "জাতীয় রিক্রুটিং এজেন্সি রেজিস্ট্রি" })).toBeVisible();
  await expect(page.getByRole("link", { name: "সরকারি OEP সাইটে যাচাই করুন" })).toBeVisible();
  await page.getByRole("link", { name: "GLOBAL প্রোফাইল", exact: true }).click();
  await expect(page).toHaveURL(/\/directory$/);
  await expect(page.getByRole("heading", { name: "জাতীয় রিক্রুটিং এজেন্সি রেজিস্ট্রি" })).toHaveCount(0);
});


test("public discovery keeps selections through country, guide, vacancies and sign-in", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/?work=warehouse-worker");
  await page.getByRole("link", { name: "Browse by country", exact: true }).click();
  await page.getByRole("searchbox", { name: "Find a country" }).fill("Qatar");
  await page.locator("main form").getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator("main .photoTile")).toHaveCount(1);
  await page.locator("main").getByRole("link", { name: /Qatar/ }).click();
  const tabs = page.getByRole("navigation", { name: "Country information" });
  await tabs.getByRole("link", { name: "Preparation" }).click();
  await expect(page.getByRole("heading", { name: "Before you start" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("work")).toBe("warehouse-worker");
  await tabs.getByRole("link", { name: "Questions" }).click();
  await page.getByText("Where do I find current vacancies?", { exact: true }).click();
  await expect(page.locator("main details[open]")).toHaveCount(1);
  await page.getByRole("link", { name: "Work permit services", exact: true }).click();
  await page.locator("main").getByRole("link", { name: "Warehouse worker", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Warehouse worker", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Browse opportunities", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Overseas jobs", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Destination" })).toHaveValue("qatar");
  await expect(page.getByRole("combobox", { name: "Type of work" })).toHaveValue("warehouse-worker");
  await page.getByRole("combobox", { name: "Destination" }).selectOption("");
  await page.getByRole("combobox", { name: "Type of work" }).selectOption("");
  await page.getByRole("combobox", { name: "Sort results" }).selectOption("name");
  await page.getByRole("button", { name: "Find openings" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("sort")).toBe("name");
  await page.getByRole("link", { name: /Technical operations assistant/ }).click();
  await page.locator("main").getByRole("link", { name: "Development Training Agency", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Development Training Agency" })).toBeVisible();
  await page.locator("main").getByRole("link", { name: /Technical operations assistant/ }).click();
  await page.getByRole("textbox", { name: "Application statement" }).fill("Synthetic preview application statement.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/login/);
  const cookie = (await page.context().cookies()).find((entry) => entry.name === "plg_application_return");
  expect(cookie?.httpOnly).toBe(true);
  expect(decodeURIComponent(cookie?.value ?? "")).toMatch(/^\/jobs\/[^?]+\?sort=name$/);
});

test("Original guidance keeps destination on mobile and switches to agency onboarding", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/how-it-works?country=qatar");
  const body = page.locator("main");
  const artwork = body.locator('img[src="/images/v1-market-guidance.webp"]');
  await expect.poll(() => artwork.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(body.getByRole("link", { name: "Find a country and work" })).toHaveAttribute("href", "/jobs?country=qatar");
  await body.getByRole("link", { name: "For agencies" }).click();
  await expect(body.getByRole("link", { name: "For agencies" })).toHaveAttribute("aria-current", "page");
  await expect(body.getByRole("link", { name: "Introduce your agency" })).toHaveAttribute("href", "/organizations/register");
  await body.getByText("When will my agency profile appear?", { exact: true }).click();
  await expect(body.locator("details[open]")).toHaveCount(1);
});
