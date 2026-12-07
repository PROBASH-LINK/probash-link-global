import { beforeEach, expect, it, vi } from "vitest";
import { loader as callback } from "../../app/routes/auth/callback";
import { action as login, headers as loginHeaders, loader as loginPage } from "../../app/routes/auth/login";
import { action as mfa, headers as mfaHeaders, loader as mfaStatus } from "../../app/routes/auth/mfa";

const h = vi.hoisted(() => ({
  exchange: vi.fn(),
  getUser: vi.fn(),
  google: vi.fn(),
  password: vi.fn(),
  rpc: vi.fn(),
  level: vi.fn(),
  verify: vi.fn(),
  list: vi.fn(),
  enroll: vi.fn(),
}));
vi.mock("../../app/.server/google-provider", () => ({ googleEnabled: h.google }));
vi.mock("../../app/.server/platform", async (original) => {
  const real = await original<typeof import("../../app/.server/platform")>();
  const session = () => ({
    headers: new Headers({
      "Set-Cookie": "fixture=synthetic; HttpOnly",
      "Cache-Control": "private, no-store",
    }),
    client: {
      rpc: h.rpc,
      auth: {
        getUser: h.getUser,
        exchangeCodeForSession: h.exchange,
        signInWithPassword: h.password,
        mfa: {
          getAuthenticatorAssuranceLevel: h.level,
          challengeAndVerify: h.verify,
          listFactors: h.list,
          enroll: h.enroll,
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
  h.google.mockResolvedValue(false);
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
  expect((external as Response).headers.get("Location")).toBe("/auth/mfa");
});

const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path fill="#000" d="M0 0h1v1z"/></svg>';
const fixtureKey = "JBSWY3DPEHPK3PXP";
it.each([svg, "data:image/svg+xml;utf-8," + svg, ""])(
  "offers private manual setup and keeps SVG color references intact",
  async (image) => {
    h.list.mockResolvedValue({ data: { totp: [] } });
    h.enroll.mockResolvedValue({ data: { id: user.id, totp: { qr_code: image, secret: fixtureKey } } });
    const result = await mfa(args("/auth/mfa", { intent: "enroll" }));
    if (result instanceof Response) throw new Error("Unexpected redirect");
    expect(result.data.setup?.secret).toBe(fixtureKey);
    expect(result.data.setup?.factor).toBe(user.id);
    const qr = result.data.setup?.qr;
    if (image) {
      expect(qr).toMatch(/^data:image\/svg\+xml;base64,/);
      expect(Buffer.from(qr!.split(",")[1], "base64").toString("utf8")).toBe(svg);
    } else expect(qr).toBeNull();
    expect(mfaHeaders()["Cache-Control"]).toBe("private, no-store");
  },
);
it("keeps existing factors and omits setup keys from status and failed challenges", async () => {
  const factor = { id: "11111111-1111-4111-8111-111111111111", factor_type: "totp", status: "verified" };
  h.list.mockResolvedValue({ data: { all: [factor], totp: [factor] } });
  const status = await mfaStatus(args("/auth/mfa"));
  expect(status.data.factors).toEqual([{ id: factor.id, name: "Authenticator" }]);
  const existing = await mfa(args("/auth/mfa", { intent: "enroll" }));
  if (existing instanceof Response) throw new Error("Unexpected redirect");
  expect(existing.init?.status).toBe(409);
  expect(existing.data.setup).toBeNull();
  expect(h.enroll).not.toHaveBeenCalled();
  h.verify.mockResolvedValue({ error: { code: "mfa_verification_failed" } });
  const failure = await mfa(args("/auth/mfa?next=executive", { intent: "verify", factor: factor.id, code: "111111" }));
  if (failure instanceof Response) throw new Error("Unexpected redirect");
  expect(failure.init?.status).toBe(403);
  expect(failure.data.setup).toBeNull();
});


it("resumes a verified executive from the ordinary login entry and forwards refreshed cookies", async () => {
  h.getUser.mockResolvedValue({ data: { user }, error: null });
  const result = await loginPage(args("/login"));
  if (!(result instanceof Response)) throw new Error("Expected the existing workspace");
  expect(result.headers.get("Location")).toBe("/executive");
  expect(result.headers.get("Cache-Control")).toBe("private, no-store");
  expect(result.headers.get("Set-Cookie")).toContain("HttpOnly");
  expect(h.google).not.toHaveBeenCalled();
});

it("routes an existing executive with AAL1 to the existing authenticator challenge", async () => {
  h.getUser.mockResolvedValue({ data: { user }, error: null });
  h.level.mockResolvedValue({ data: { currentLevel: "aal1" } });
  const result = await loginPage(args("/login"));
  if (!(result instanceof Response)) throw new Error("Expected an MFA return path");
  expect(result.headers.get("Location")).toBe("/auth/mfa?next=executive");
});

it("shows sign-in when the identity service rejects the current session", async () => {
  h.getUser.mockResolvedValue({ data: { user: null }, error: { code: "session_not_found" } });
  const result = await loginPage(args("/login"));
  if (result instanceof Response) throw new Error("Rejected session must reach sign-in");
  expect(result.data.reason).toBeNull();
  expect(loginHeaders()["Cache-Control"]).toBe("private, no-store");
  expect(h.rpc).not.toHaveBeenCalled();
  expect(h.google).toHaveBeenCalledOnce();
});

it.each(["reauth", "invite", "invite_expired", "confirm_email", "oauth"])(
  "keeps the explicit %s authentication flow available",
  async (reason) => {
    h.getUser.mockResolvedValue({ data: { user }, error: null });
    const result = await loginPage(args("/login?reason=" + reason));
    if (result instanceof Response) throw new Error("Expected the requested sign-in flow");
    expect(result.data.reason).toBe(reason);
    expect(h.getUser).not.toHaveBeenCalled();
  },
);
