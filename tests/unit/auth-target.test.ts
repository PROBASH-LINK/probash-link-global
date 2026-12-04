import { afterEach, expect, it, vi } from "vitest";
import { authConfigured } from "../../app/.server/platform";

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["http://127.0.0.1:55431", "synthetic-local-key", true],
  ["https://sbrgxhsbpvtatayizjbg.supabase.co", "sb_publishable_fixture", true],
  ["https://sbrgxhsbpvtatayizjbg.supabase.co", "synthetic-wrong-key-type", false],
  ["https://sbrgxhsbpvtatayizjbg.supabase.co", "", false],
  ["https://gbstbwhnjwnjqjsoamnn.supabase.co", "sb_publishable_fixture", false],
  ["https://example.invalid", "sb_publishable_fixture", false],
] as const)("validates the configured authentication target %s", (url, key, expected) => {
  vi.stubEnv("SUPABASE_URL", url);
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", key);
  expect(authConfigured()).toBe(expected);
});
