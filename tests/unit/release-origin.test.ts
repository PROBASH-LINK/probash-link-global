import { afterEach, expect, it, vi } from "vitest";
import { authCallback, ownOrigin } from "../../app/.server/release-origin";

const preview = "https://qa.example.invalid";
function previewRequest(url = preview, origin = url) {
  return new Request(url + "/login", { headers: { Origin: origin, "X-Forwarded-Host": "irrelevant.example.invalid" } });
}
afterEach(() => vi.unstubAllEnvs());
it("binds callbacks and accepted forms to the exact preview origin", () => {
  vi.stubEnv("VERCEL", "1").stubEnv("VERCEL_ENV", "preview").stubEnv("PLG_PREVIEW_ORIGIN", preview);
  expect(authCallback(previewRequest())).toBe(preview + "/auth/callback");
  expect(ownOrigin(previewRequest())).toBe(true);
  expect(ownOrigin(previewRequest(preview, "https://other.example.invalid"))).toBe(false);
  for (const origin of ["http://localhost:5175", "https://other.example.invalid", "http://qa.example.invalid"]) {
    expect(() => authCallback(previewRequest(origin))).toThrow();
    expect(ownOrigin(previewRequest(origin))).toBe(false);
  }
});
it("disables hosted authentication callbacks on production and unconfigured previews", () => {
  vi.stubEnv("VERCEL", "1").stubEnv("VERCEL_ENV", "production").stubEnv("PLG_PREVIEW_ORIGIN", preview);
  expect(() => authCallback(previewRequest())).toThrow();
  vi.stubEnv("VERCEL_ENV", "preview").stubEnv("PLG_PREVIEW_ORIGIN", "");
  expect(() => authCallback(previewRequest())).toThrow();
});
it("keeps local callbacks on the requested loopback host", () => {
  vi.stubEnv("VERCEL", "");
  for (const origin of ["http://localhost:5175", "http://127.0.0.1:5175"])
    expect(authCallback(previewRequest(origin))).toBe(origin + "/auth/callback");
  expect(() => authCallback(previewRequest())).toThrow();
});
