import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import SubscriptionDesk from "../../app/routes/organization/subscriptions";
import { loader as publicCatalog } from "../../app/routes/public/subscriptions";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../app/.server/platform", () => ({
  session: () => ({ client: { rpc }, headers: new Headers() }),
}));

const offer = {
  id: "test-offer", plan: "TEAM", version: "1", label: "Team plan", period: "monthly",
  seats: 3, branches: 0, amount: "25.00", currency: "USD", modules: ["M03"],
};

describe("published subscription packages", () => {
  it.each([
    [true, false, null, true, false],
    [false, true, "tenant", true, true],
    [false, false, "tenant", false, false],
  ] as const)("scopes published plans and ordering controls (%s, %s, %s)", (executive, request, target, visible, ordering) => {
    const router = createMemoryRouter([{ path: "/", id: "desk", Component: SubscriptionDesk }], {
      hydrationData: { loaderData: { desk: { target, attempt: "fixture",
        desk: { executive, request, offers: [offer], drafts: [], requests: [] },
      } } },
    });
    try {
      const html = renderToStaticMarkup(createElement(RouterProvider, { router }));
      expect(html.includes("Team plan")).toBe(visible);
      expect(html.includes("<dt>Maximum active branches</dt><dd>0</dd>")).toBe(visible);
      expect(html.includes("<dt>Maximum active memberships</dt><dd>3</dd>")).toBe(visible);
      expect(html.includes("Request package")).toBe(ordering);
    } finally {
      router.dispose();
    }
  });

  it.each([[null, false], [{ code: "PGRST202" }, true]] as const)(
    "distinguishes an empty catalog from an unavailable RPC", async (error, unavailable) => {
      rpc.mockResolvedValue({ data: error ? null : [], error });
      const url = new URL("http://localhost:5175/subscriptions");
      const result = await publicCatalog({ request: new Request(url), params: {}, url, pattern: "/subscriptions", context: {} });
      expect(result.data).toEqual({ offers: [], unavailable });
    },
  );
});
