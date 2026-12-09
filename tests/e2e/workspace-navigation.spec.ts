import { expect, test } from "@playwright/test";
import { build } from "esbuild";

test("executive portfolio and mobile workspace keep their own navigation context", async ({ page }) => {
  const fixture = await build({
    write: false,
    bundle: true,
    jsx: "automatic",
    platform: "browser",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { BrowserRouter, MemoryRouter, useSearchParams } from "react-router";
        import { ExecutiveDesk } from "./app/components/ExecutiveDesk";
        import { WorkspaceFrame } from "./app/components/WorkspaceFrame";
        const organizations = [{ id: "alpha", name: "QA Alpha" }, { id: "beta", name: "QA Beta" }];
        function ExecutiveFixture() {
          const [query] = useSearchParams();
          const selected = query.get("org") || "alpha";
          return <ExecutiveDesk title="Co-Founder & Deputy Managing Director" person="qa-deputy" photo={false}
            pending={0} ready={0} organizations={organizations} memberships={[organizations[1]]}
            shortcuts={selected === "beta" ? [{ path:"campaigns", label:"Campaigns and attribution" }, { path:"finance", label:"Accounts and settlements" }] : []}
            selectedOrg={selected} snapshot={null} reportUnavailable={false}
            records={{users:[],clients:null,passports:null,finance:selected === "beta" ? [] : null,modules:["M08"],overdue:null,stageOverdue:1,
              access:{users:"ready",clients:"restricted",passports:"unavailable",finance:selected === "beta" ? "ready" : "restricted",modules:"ready",pipeline:"ready",crm:"ready"},
              crm:[{id:"lead-a",name:"Open lead fixture",status:"contacted"},{id:"lead-b",name:"Closed lead fixture",status:"closed"}],
              pipeline:[{id:"case-a",name:"A verified fixture",status:"active",overdue:true},{id:"case-b",name:"Returned fixture",status:"closed_successfully"}]}}>QA approvals</ExecutiveDesk>;
        }
        const mode = new URLSearchParams(location.search).get("view");
        createRoot(document.getElementById("root")).render(mode === "workspace" ?
          <MemoryRouter initialEntries={["/workspace"]}><WorkspaceFrame>QA assigned workspaces</WorkspaceFrame></MemoryRouter> :
          mode === "trailing" ?
          <MemoryRouter initialEntries={["/executive/"]}><WorkspaceFrame><ExecutiveFixture /></WorkspaceFrame></MemoryRouter> :
          <BrowserRouter><ExecutiveFixture /></BrowserRouter>);
      `,
    },
  });
  await page.route("**/__qa_workspace_navigation*", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/app/styles/site.css?direct"><link rel="stylesheet" href="/app/styles/aurora.css?direct"></head><body><div id="root"></div><script>' +
      fixture.outputFiles[0].text.replaceAll("</script", "<\\/script") +
      "</script></body></html>",
  }));

  await page.goto("/__qa_workspace_navigation?org=alpha&view=desk#operating-overview");
  await expect(page.getByRole("heading", { name: "Co-Founder & Deputy Managing Director" })).toBeVisible();
  const report = page.locator(".deskRail").getByRole("link", { name: "Operating overview" });
  await expect(report).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("link", { name: "Campaigns and attribution" })).toHaveCount(0);
  const rail = page.locator(".deskRail");
  await rail.getByRole("link", { name: "Finance", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restricted access" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Accounts and settlements", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Organization", exact: true }).selectOption("beta");
  await expect(page).toHaveURL(/\?org=beta&view=desk#finance$/);
  await expect(page.getByRole("status").filter({ hasText: "No records in this organization." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Accounts and settlements", exact: true })).toHaveAttribute("href", "/organization/beta/finance");
  await rail.getByRole("link", { name: "Operating overview", exact: true }).click();
  await expect(page).toHaveURL(/\?org=beta&view=desk#operating-overview$/);
  await rail.getByText("Commercial operations", { exact: true }).click();
  await rail.getByRole("link", { name: "Marketing, Advertising & Lead Distribution" }).click();
  await expect(page.getByRole("row", { name: /Marketing, Advertising/ })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Campaigns and attribution" })).toHaveAttribute("href", "/organization/beta/campaigns");
  await rail.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("link", { name: "Open assigned operations" })).toHaveAttribute("href", "/organization/beta");
  await expect(page.getByRole("link", { name: /Active workforce members/ })).toContainText("0");
  await expect(page.getByRole("link", { name: /Client applications/ })).toContainText("Restricted access");
  await expect(page.getByRole("link", { name: /Open custody cases/ })).toContainText("Data unavailable");
  await page.getByRole("link", { name: /Open CRM leads/ }).click();
  await expect(page.getByRole("row", { name: /Open lead fixture/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Closed lead fixture/ })).toHaveCount(0);
  const openLeads = page.getByRole("checkbox", { name: "Open leads only" });
  await openLeads.click();
  await expect(openLeads).not.toBeChecked();
  await expect(page.getByRole("row", { name: /Closed lead fixture/ })).toBeVisible();
  await rail.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: /Successful employment closures/ }).click();
  await expect(page.getByRole("row", { name: /Returned fixture/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /A verified fixture/ })).toHaveCount(0);
  await rail.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: /Overdue processing stages/ }).click();
  await expect(page).toHaveURL(/org=beta.*late=1#pipeline$/);
  await expect(page.getByRole("row", { name: /A verified fixture/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Returned fixture/ })).toHaveCount(0);
  const overdueOnly = page.getByRole("checkbox", { name: "Overdue only" });
  await overdueOnly.click();
  await expect(overdueOnly).not.toBeChecked();
  await page.getByRole("searchbox", { name: "Search records" }).fill("returned");
  await expect(page.getByRole("row", { name: /Returned fixture/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /A verified fixture/ })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 840 });
  await page.getByRole("button", { name: "Workspace menu" }).click();
  const mobile = page.getByRole("dialog", { name: "Workspace navigation" });
  await mobile.getByText("Recruitment & processing", { exact: true }).click();
  await mobile.getByRole("link", { name: "Passport, Documents & Custody" }).click();
  await expect(mobile).toBeHidden();
  await expect(page.getByRole("row", { name: /Passport, Documents/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/__qa_workspace_navigation?view=trailing");
  await expect(page.locator(".deskRail")).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/__qa_workspace_navigation?view=workspace");
  const opener = page.getByRole("button", { name: "Workspace menu" });
  await opener.click();
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: "My workspaces" }).click();
  await expect(drawer).toBeHidden();
  await expect(opener).toBeFocused();
});
