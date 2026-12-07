import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, test } from "@playwright/test";
import Verify from "../../app/routes/public/verify";

test("calculates a checksum on the real verification page without sending the selected file", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/verify");
  const bytes = Buffer.from("%PDF-1.4 synthetic verification fixture");
  const expected = createHash("sha256").update(bytes).digest("hex");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.url());
  });

  const picker = page.getByLabel("Select a file to calculate its checksum on this device");
  await expect(picker).toBeEnabled();
  await picker.setInputFiles({ name: "synthetic.pdf", mimeType: "application/pdf", buffer: bytes });
  const checksum = page.getByRole("textbox", { name: "File SHA-256 checksum" });
  await expect(checksum).toHaveValue(expected);
  await expect(page.getByRole("status")).toHaveText("Checksum calculated on this device.");
  expect(await picker.evaluate(input => Array.from(new FormData((input as HTMLInputElement).form!).values())
    .some(value => value instanceof File))).toBe(false);
  expect(posts).toEqual([]);

  await picker.setInputFiles({ name: "empty.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) });
  await expect(checksum).toHaveValue("");
  await expect(page.getByRole("status")).toHaveText("Choose a non-empty file of up to 5 MB.");
  expect(posts).toEqual([]);
});

test("prefills a selected version from internal navigation without adding references to the URL", async ({ page }) => {
  const application = "22222222-2222-4222-8222-222222222222";
  const file = "33333333-3333-4333-8333-333333333333.pdf";
  const router = createMemoryRouter([{ id: "verify", path: "/verify", Component: Verify }], {
    initialEntries: [{ pathname: "/verify", state: { application, file } }],
  });
  try {
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider, { router })));
    await expect(page.getByLabel("Application ID")).toHaveValue(application);
    await expect(page.getByLabel("Stored filename")).toHaveValue(file);
    expect(router.state.location.search).toBe("");
    expect(router.state.location.hash).toBe("");
  } finally {
    router.dispose();
  }
});
