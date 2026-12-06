import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import Subscriptions from "../../app/routes/organization/subscriptions";

test("customer sees the complete discount before consenting on a phone", async ({ page }) => {
  const request = {
    id: "fixture", organization: "QA agency", offer: "Monthly plan", amount: "100.00", currency: "USD",
    modules: ["M05"], version: "1", period: "monthly", state: "requested", agreement: "QA agreement",
    discount: {
      gross: "100.00", deduction: "12.75", net: "87.25", from: "2026-12-01", until: "2027-02-01",
      authority: "QA signed terms", decision: "approved", customer: null, review: false, consent: true,
    },
  };
  const router = createMemoryRouter([{ id: "terms", path: "/", Component: Subscriptions }], {
    hydrationData: { loaderData: { terms: {
      desk: { executive: false, request: true, offers: [], drafts: [], requests: [request] }, target: "fixture",
    } } },
  });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider, { router })));
    const terms = page.getByRole("article");
    for (const text of ["Published price · USD 100.00", "Deduction · USD 12.75", "Discounted price · USD 87.25",
      "Covered period · 2026-12-01 to 2027-02-01", "Authority · QA signed terms"]) {
      await expect(terms.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(terms.getByRole("button", { name: "Accept discounted price" })).toBeVisible();
    await expect(terms.getByRole("button", { name: "Keep published price" })).toBeVisible();
    await expect(terms.getByRole("button", { name: "Approve discount" })).toHaveCount(0);
  } finally {
    router.dispose();
  }
});
