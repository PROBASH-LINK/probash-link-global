import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import MFA from "../../app/routes/auth/mfa";
import { authenticatorImage } from "../../app/.server/authenticator-qr";

test("Chrome displays the enrollment image and reveals the private manual key on request", async ({ page }) => {
  const key = "JBSWY3DPEHPK3PXP";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#000"/></svg>';
  // Render the actual route with synthetic enrollment data, isolated from real accounts.
  const router = createMemoryRouter([{ id: "mfa", path: "/auth/mfa", Component: MFA }], {
    initialEntries: ["/auth/mfa"],
    hydrationData: {
      loaderData: { mfa: { verified: false, factors: [] } },
      actionData: { mfa: { message: "", setup: {
        factor: "synthetic", qr: authenticatorImage("data:image/svg+xml;utf-8," + svg), secret: key,
      } } },
    },
  });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider, { router })));
    const image = page.getByRole("img", { name: "Scan with your authenticator app" });
    await expect(image).toHaveJSProperty("naturalWidth", 128);
    const secret = page.getByText(key, { exact: true });
    await expect(secret).toBeHidden();
    await page.getByText("Enter a setup key manually").click();
    await expect(secret).toBeVisible();
    expect(await page.locator("form").evaluate((form) =>
      [...new FormData(form as HTMLFormElement).values()],
    )).not.toContain(key);
  } finally {
    router.dispose();
  }
});
