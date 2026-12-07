import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import Contact, { action, loader } from "../../app/routes/public/contact";

afterEach(() => vi.unstubAllEnvs());

it.each(["preview", "production"])("closes contact intake on hosted %s before reading personal data", async (environment) => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", environment);
  vi.stubEnv("PLG_PREVIEW_ORIGIN", "https://global.example.invalid");
  const request = new Request("https://global.example.invalid/contact", {
    method: "POST", body: "subject=QA", headers: { Origin: "https://global.example.invalid" },
  });
  const args = { request, params:{}, context:{}, url:new URL(request.url), pattern:"/contact" };
  const model = loader(args);
  expect(model.available).toBe(false);
  const router = createMemoryRouter([{id:"contact", path:"/", Component:Contact}], {
    hydrationData:{loaderData:{contact:model}},
  });
  try {
    const html = renderToStaticMarkup(createElement(RouterProvider, {router}));
    expect(html).toContain("Contact intake is temporarily unavailable.");
    expect(html).not.toContain("<form");
  } finally { router.dispose(); }
  const result = await action(args);
  expect("init" in result && result.init?.status).toBe(503);
  expect(request.bodyUsed).toBe(false);
});
