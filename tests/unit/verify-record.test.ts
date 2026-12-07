import { beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { action } from "../../app/routes/public/verify";
import { member, posted } from "../../app/.server/platform";
vi.mock("../../app/.server/platform", () => ({
  member: vi.fn(),
  posted: vi.fn(),
}));
const application = "22222222-2222-4222-8222-222222222222";
const file = "33333333-3333-4333-8333-333333333333.pdf";
const bytes = "synthetic sample";
const checksum = createHash("sha256").update(bytes).digest("hex");
const rpc = vi.fn(),
  owner = vi.fn(),
  download = vi.fn();
const eq = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  eq.mockReturnValue({ eq, maybeSingle: owner });
  vi.mocked(member).mockResolvedValue({
    user: { id: "own" },
    headers: new Headers(),
    client: {
      rpc,
      from: () => ({ select: () => ({ eq }) }),
      storage: { from: () => ({ download }) },
    },
  } as unknown as Awaited<ReturnType<typeof member>>);
});
async function submit(form: Record<string, string>) {
  vi.mocked(posted).mockResolvedValue(form);
  const response = await action({
    request: new Request("http://localhost:5175/verify", { method: "POST" }),
    params: {},
    context: {},
    url: new URL("http://localhost:5175/verify"),
    pattern: "/verify",
  });
  return response.data.message;
}
it("only reads the recorded file in the authenticated applicant's storage prefix", async () => {
  owner.mockResolvedValue({ data: { id: application } });
  rpc.mockResolvedValue({ data: [{ name: file, revision: 2 }] });
  download.mockResolvedValue({ data: new Blob([bytes]) });
  expect(
    await submit({ kind: "document", application, file, checksum }),
  ).toContain("matches stored document version 2");
  expect(eq).toHaveBeenCalledWith("applicant_id", "own");
  expect(download).toHaveBeenCalledWith("own/" + application + "/" + file);
  expect(
    await submit({
      kind: "document",
      application,
      file,
      checksum: "0".repeat(64),
    }),
  ).toContain("differs");
});
it("does not fetch file or history without an owned application", async () => {
  owner.mockResolvedValue({ data: null });
  expect(
    await submit({ kind: "document", application, file, checksum }),
  ).toContain("No matching document");
  expect(rpc).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
});
it("matches invoices only to returned customer orders and ignores references from other orders", async () => {
  rpc.mockImplementation(async (name: string) =>
    name === "global_orders"
      ? {
          data: [
            {
              id: "a",
              provider: "QA Agency",
              delivery: null,
              status: "completed",
            },
          ],
        }
      : {
          data: [
            {
              order: "a",
              invoice: "QA-1",
              currency: "USD",
              total: "12.30",
              status: "issued",
            },
            { order: "other", invoice: "QA-2" },
          ],
        },
  );
  expect(await submit({ kind: "receipt", reference: "QA-1" })).toContain(
    "QA Agency · USD 12.30",
  );
  expect(await submit({ kind: "receipt", reference: "QA-2" })).toContain(
    "No matching",
  );
  expect(rpc).toHaveBeenCalledWith("global_order_invoice_desk", {
    target: null,
    finance: false,
  });
});

it("returns the applicant's selected language for unavailable document evidence", async () => {
  vi.mocked(posted).mockResolvedValue({
    kind: "document",
    application,
    file,
    checksum,
  });
  owner.mockResolvedValue({ data: null });
  const url = new URL("http://localhost:5175/verify");
  const result = await action({
    request: new Request(url, {
      method: "POST",
      headers: { Cookie: "plg_lang=ar" },
    }),
    params: {},
    context: {},
    pattern: "/verify",
    url,
  });
  expect(result.data.message).toBe("لا يوجد مستند مطابق في طلباتك.");
  expect(download).not.toHaveBeenCalled();
});
