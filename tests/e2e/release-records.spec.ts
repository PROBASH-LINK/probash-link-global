import { test, expect, type Page } from "@playwright/test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import Reports from "../../app/routes/executive/reports";
import RetainedRecords from "../../app/routes/organization/retained-records";
import fixture from "../integration/report-reconciliation-fixture.json" with { type: "json" };

const org = "11111111-1111-4111-8111-111111111111";
const report = "22222222-2222-4222-8222-222222222222";

async function renderFixture(page: Page, component: ComponentType, path: string, model: unknown) {
  const router = createMemoryRouter([{ id: "qa", path, Component: component }], {
    initialEntries: [path],
    hydrationData: { loaderData: { qa: model } },
  });
  try {
    const markup = renderToStaticMarkup(createElement(RouterProvider, { router }));
    await page.setViewportSize({ width: 390, height: 840 });
    await page.route("**/__qa_release_records", (route) => route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: '<!doctype html><html data-theme="light"><head><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<link rel="stylesheet" href="/app/styles/site.css?direct"><link rel="stylesheet" href="/app/styles/aurora.css?direct">' +
        '</head><body><main><div class="workspaceBody">' + markup + "</div></main></body></html>",
    }));
    await page.goto("/__qa_release_records");
  } finally {
    router.dispose();
  }
}

test("a phone can navigate retained records without exposing an unassigned archive or export", async ({ page }) => {
  await renderFixture(page, RetainedRecords, "/organization/" + org + "/records", {
    org, access: { contracts: false, journals: true, export: false },
    category: "journals", page: 2, hasNext: true,
    records: [{ id: "qa-journal", reference: "Synthetic receipt", book: "partner", currency: "BDT", amount: "4.00", posted_at: "2026-02-01" }],
  });
  const categories = page.getByRole("navigation", { name: "Record categories" });
  await expect(categories.getByRole("link", { name: "Posted accounting journals" })).toHaveAttribute("aria-current", "page");
  await expect(categories.getByRole("link", { name: "Subscription agreements" })).toHaveCount(0);
  const pages = page.getByRole("navigation", { name: "Record pages" });
  await expect(pages.getByRole("link", { name: "Previous page" })).toBeVisible();
  await expect(pages.getByRole("link", { name: "Next page" })).toHaveAttribute("href", `/organization/${org}/records?category=journals&page=3`);
  await expect(pages.getByRole("link", { name: "Next page" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download record (JSON)" })).toHaveCount(0);
});

test("the saved report matches the synthetic ledger and retains portfolio and export context", async ({ page }) => {
  await renderFixture(page, Reports, "/executive/reports/" + org, {
    org, rows: [], current: {
      id: report, first_day: fixture.period.firstDay, last_day: fixture.period.lastDay,
      generated_at: "2026-02-03T01:00:00Z", metrics: fixture.expected,
    },
  });
  for (const ledger of fixture.expected.ledger) {
    await expect(page.getByText(`${ledger.book} · ${ledger.net} ${ledger.currency} · ${ledger.entries} reconciled entries`, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Download report CSV" })).toHaveAttribute("href", `/executive/reports/${org}/${report}/csv`);
  await expect(page.getByRole("link", { name: /Executive workspace/ })).toHaveAttribute("href", `/executive?org=${org}#operating-overview`);
});
