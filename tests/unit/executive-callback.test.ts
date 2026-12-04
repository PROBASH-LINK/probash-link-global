import { beforeEach, expect, it, vi } from "vitest";
import { loader as callback } from "../../app/routes/auth/callback";
import { action as login } from "../../app/routes/auth/login";
import { action as mfa } from "../../app/routes/auth/mfa";

const h = vi.hoisted(() => ({
  exchange: vi.fn(),
  password: vi.fn(),
  rpc: vi.fn(),
  level: vi.fn(),
  verify: vi.fn(),
}));
vi.mock("../../app/.server/platform", async (original) => {
  const real = await original<typeof import("../../app/.server/platform")>();
  const session = () => ({
    headers: new Headers({ "Set-Cookie": "fixture=synthetic; HttpOnly" }),
    client: {
      rpc: h.rpc,
      auth: {
        exchangeCodeForSession: h.exchange,
        signInWithPassword: h.password,
        mfa: {
          getAuthenticatorAssuranceLevel: h.level,
          challengeAndVerify: h.verify,
        },
      },
    },
  });
  return {
    ...real,
    session,
    member: async () => ({ ...session(), user: { id: "synthetic" } }),
  };
});
const user = { id: "synthetic", email_confirmed_at: "confirmed" };
const args = (path: string, body?: Record<string, string>) => {
  const url = new URL(path, "http://localhost:5175");
  const request = new Request(
    url,
    body
      ? {
          method: "POST",
          body: new URLSearchParams(body),
          headers: { Origin: url.origin },
        }
      : undefined,
  );
  return { request, url, pattern: url.pathname, params: {}, context: {} };
};
beforeEach(() => {
  vi.resetAllMocks();
  h.rpc.mockResolvedValue({ data: { office: "platform_executive" } });
  h.level.mockResolvedValue({ data: { currentLevel: "aal2" } });
});
it("returns the session cookies with the assigned executive's OAuth redirect", async () => {
  h.exchange.mockResolvedValue({ data: { user }, error: null });
  const res = await callback(args("/auth/callback?code=test-code"));
  expect(h.exchange).toHaveBeenCalledWith("test-code");
  expect(res.headers.get("Location")).toBe("/executive");
  expect(res.headers.get("Set-Cookie")).toContain("HttpOnly");
});
it("stops at the login error if the PKCE exchange failed", async () => {
  h.exchange.mockResolvedValue({
    data: { user: null },
    error: { code: "bad_code" },
  });
  const res = await callback(args("/auth/callback?code=invalid"));
  expect(h.rpc).not.toHaveBeenCalled();
  expect(res.headers.get("Location")).toBe("/login?reason=oauth");
});
it("routes a password-authenticated executive to MFA and accepts only the fixed executive return path", async () => {
  h.level.mockResolvedValue({ data: { currentLevel: "aal1" } });
  h.password.mockResolvedValue({ data: { user }, error: null });
  const loginResult = await login(
    args("/login", {
      intent: "password",
      email: "example@example.invalid",
      password: "synthetic",
    }),
  );
  expect((loginResult as Response).headers.get("Location")).toBe(
    "/auth/mfa?next=executive",
  );
  const form = {
    intent: "verify",
    factor: "11111111-1111-4111-8111-111111111111",
    code: "000000",
  };
  h.verify.mockResolvedValue({ error: null });
  const success = await mfa(args("/auth/mfa?next=executive", form));
  expect((success as Response).headers.get("Location")).toBe("/executive");
  const external = await mfa(
    args("/auth/mfa?next=https://example.invalid", form),
  );
  expect(external).not.toBeInstanceOf(Response);
});
