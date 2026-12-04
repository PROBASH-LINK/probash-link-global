import { beforeEach, expect, it, vi } from "vitest";
import { action as security } from "../../app/routes/auth/credentials";
import { action as photo } from "../../app/routes/auth/photo";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  update: vi.fn(),
  upload: vi.fn(),
  link: vi.fn(),
  unlink: vi.fn(),
}));
const origin = "http://localhost:5175";
vi.mock("../../app/.server/platform", async (original) => ({
  ...(await original<typeof import("../../app/.server/platform")>()),
  member: async () => ({
    headers: new Headers(),
    user: { id: "owner", identities: [{ provider: "google" }] },
    client: {
      rpc: h.rpc,
      auth: {
        updateUser: h.update,
        linkIdentity: h.link,
        unlinkIdentity: h.unlink,
      },
      storage: { from: () => ({ upload: h.upload }) },
    },
  }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  h.rpc.mockResolvedValue({ data: true, error: null });
  h.update.mockResolvedValue({ error: null });
  h.upload.mockResolvedValue({ error: null });
});
const args = (request: Request) => ({
  request,
  params: {},
  context: {},
  pattern: "/account/security",
  url: new URL(request.url),
});
const post = (fields: Record<string, string>) =>
  args(
    new Request(origin + "/account/security", {
      method: "POST",
      headers: { Origin: origin },
      body: new URLSearchParams(fields),
    }),
  );
it("denies stale credential changes before contacting Auth", async () => {
  h.rpc.mockResolvedValue({ data: false, error: null });
  const result = await security(
    post({ intent: "email", email: "demo@example.invalid" }),
  );
  expect(result).toMatchObject({ init: { status: 403 } });
  expect(h.update).not.toHaveBeenCalled();
});
it("binds the requested address to the current subject before provider verification", async () => {
  await security(
    post({ intent: "email", email: "demo@example.invalid", userId: "other" }),
  );
  expect(h.rpc.mock.calls).toEqual([
    ["global_account_step_up"],
    ["global_request_my_email", { new_email: "demo@example.invalid" }],
  ]);
  expect(h.update).toHaveBeenCalledWith(
    { email: "demo@example.invalid" },
    { emailRedirectTo: origin + "/auth/callback" },
  );
});
it("keeps the final Google identity linked", async () => {
  const result = await security(post({ intent: "unlink_google" }));
  expect(result).toMatchObject({ init: { status: 409 } });
  expect(h.unlink).not.toHaveBeenCalled();
});
it("saves a photo only under the authenticated subject", async () => {
  const body = new FormData();
  body.set("userId", "other");
  body.set(
    "photo",
    new File(
      [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      "fixture.png",
      { type: "image/png" },
    ),
  );
  await photo(
    args(
      new Request(origin + "/account/photo", {
        method: "POST",
        headers: { Origin: origin },
        body,
      }),
    ),
  );
  expect(h.upload).toHaveBeenCalledWith("owner/profile", expect.any(File), {
    contentType: "image/png",
    upsert: true,
  });
});
it("rejects unsupported photo content", async () => {
  const body = new FormData();
  body.set(
    "photo",
    new File(["plain text"], "fixture.png", { type: "image/png" }),
  );
  const result = await photo(
    args(
      new Request(origin + "/account/photo", {
        method: "POST",
        headers: { Origin: origin },
        body,
      }),
    ),
  );
  expect(result.init?.status).toBe(415);
  expect(h.upload).not.toHaveBeenCalled();
});
