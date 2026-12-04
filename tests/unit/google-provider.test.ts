import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

it.each([true, false])("uses the dev provider's Google setting (%s) without forwarding session headers", async (enabled) => {
  const { googleEnabled } = await import("../../app/.server/google-provider");
  vi.stubEnv("SUPABASE_URL", "https://sbrgxhsbpvtatayizjbg.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  const fetcher = vi.fn(async () => Response.json({ external: { google: enabled } }));
  vi.stubGlobal("fetch", fetcher);
  expect(await googleEnabled()).toBe(enabled);
  expect(fetcher).toHaveBeenCalledWith("https://sbrgxhsbpvtatayizjbg.supabase.co/auth/v1/settings",
    expect.objectContaining({ redirect: "error", headers: { apikey: "sb_publishable_fixture" } }));
  expect(await googleEnabled()).toBe(enabled);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("does not query provider settings for a protected project", async () => {
  const { googleEnabled } = await import("../../app/.server/google-provider");
  vi.stubEnv("SUPABASE_URL", "https://gbstbwhnjwnjqjsoamnn.supabase.co");
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  expect(await googleEnabled()).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});
