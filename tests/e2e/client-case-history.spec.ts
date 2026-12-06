import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import ClientCaseHistory from "../../app/routes/client/case-history";
import { executiveOfficeTitle } from "../../app/core/executive-office";

test("an owner's itinerary distinguishes planned travel from recorded payments", async ({ page }) => {
  const at = "2026-12-01T16:00:00Z";
  const router = createMemoryRouter([{ path: "/", id: "history", Component: ClientCaseHistory }], {
    hydrationData: { loaderData: { history: {
      title: "Fixture placement", flights: [{ number: "ZZ12", origin: "DAC", destination: "JED",
        departure: at, arrival: "2026-12-01T22:00:00Z", state: "scheduled" }],
      contacts: [{ flight:"ZZ12",destination:"JED",name:"QA receiving desk",phone:"+12025550121" }],
      events: [{ at, label: "Payment reconciled", detail: "Medical · BDT 100.00" }],
    } } },
  });
  try {
    const markup = renderToStaticMarkup(createElement(RouterProvider, { router }));
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      await page.setContent(markup);
      await expect(page.getByRole("heading", { name: "Flight itinerary" })).toBeVisible();
      await expect(page.getByRole("link",{name:"+12025550121"})).toHaveAttribute("href","tel:+12025550121");
      await expect(page.getByText("Payment reconciled")).toBeVisible();
      await expect(page.getByText("Departure recorded")).toHaveCount(0);
      await expect(page.getByText("ZZ12 · DAC → JED")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  } finally {
    router.dispose();
  }
});

test("executive office labels require a recognized authority", () => {
  expect(executiveOfficeTitle("platform_founder")).toBe("Founder & Managing Director");
  expect(executiveOfficeTitle("platform_executive")).toBe("Co-Founder & Deputy Managing Director");
  expect(executiveOfficeTitle("organization_admin")).toBeNull();
  expect(executiveOfficeTitle(null)).toBeNull();
});
