import { test, expect } from "@playwright/test";
import { build } from "esbuild";
test("personal planning and learning stay with the current executive on the same device", async ({
  page,
}) => {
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
    import {createRoot} from "react-dom/client";
    import {MemoryRouter} from "react-router";
    import {ExecutiveDesk} from "./app/components/ExecutiveDesk";
    const person=location.search==="?deputy"?"qa-deputy":"qa-founder";
    createRoot(document.getElementById("root")).render(<MemoryRouter><ExecutiveDesk person={person} title={person==="qa-founder"?"Founder & Managing Director":"Co-Founder & Deputy Managing Director"} organizations={[]} memberships={[]} shortcuts={[]} photo={false} pending={0} ready={0} selectedOrg="" snapshot={null} reportUnavailable={false}>Approvals</ExecutiveDesk></MemoryRouter>);
    `,
    },
  });
  await page.route("http://localhost:5175/__qa_learning**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body:
        '<!doctype html><html><body><div id="root"></div><script>' +
        fixture.outputFiles[0].text.replaceAll("</script", "<\\/script") +
        "</script></body></html>",
    }),
  );
  await page.goto("/__qa_learning");
  await page.locator(".deskRail").getByRole("link", { name: "Daily planner" }).click();
  await page
    .getByRole("checkbox", { name: "Review pending decisions", exact: true })
    .check();
  await page.locator(".deskRail").getByRole("link", { name: "Learning academy" }).click();
  await page.getByText("Open lesson and exercise").click();
  await page.getByRole("button", { name: "Check the number against the source" }).click();
  await expect(page.getByRole("status")).toContainText("Lesson completed");
  await page.reload();
  await page.locator(".deskRail").getByRole("link", { name: "Daily planner" }).click();
  await expect(
    page.getByRole("checkbox", {
      name: "Review pending decisions",
      exact: true,
    }),
  ).toBeChecked();
  await page.locator(".deskRail").getByRole("link", { name: "Learning academy" }).click();
  await expect(page.getByText(/Completed on this device · 1/)).toBeVisible();
  await page.goto("/__qa_learning?deputy");
  await page.locator(".deskRail").getByRole("link", { name: "Daily planner" }).click();
  await expect(
    page.getByRole("checkbox", {
      name: "Review pending decisions",
      exact: true,
    }),
  ).not.toBeChecked();
  await page.locator(".deskRail").getByRole("link", { name: "Learning academy" }).click();
  await expect(page.getByText(/Completed on this device · 0/)).toBeVisible();
});
