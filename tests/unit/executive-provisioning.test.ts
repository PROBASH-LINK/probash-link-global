import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import Provisioning, { action, loader } from "../../app/routes/executive/organization-provisioning";

const { rpc, uiData } = vi.hoisted(() => ({ rpc: vi.fn(), uiData: vi.fn() }));
vi.mock("../../app/.server/platform", () => ({
  member: async () => ({ client: { rpc }, headers: new Headers() }),
  posted: async (request: Request) => Object.fromEntries(await request.formData()),
}));
vi.mock("react-router", async importOriginal => ({
  ...await importOriginal<typeof import("react-router")>(),
  useLoaderData: uiData,
  useActionData: () => undefined,
  Form: "form",
  Link: "a",
}));

const org = "10000000-0000-4000-8000-000000000001";
const employee = "20000000-0000-4000-8000-000000000002";
const proposal = "30000000-0000-4000-8000-000000000003";
const current = {
  organization: "Synthetic intake desk", canBuild: true, canManage: true,
  modules: [{ code: "M04", until: null }],
  units: [{ id: org, kind: "branch", name: "QA branch" }],
  designations: [{ id: employee, title: "QA intake coordinator" }],
  templates: [],
  options: [{ module: "M09", capability: "crm.assigned" }],
  proposals: [{ id: proposal, email: "recipient@example.invalid", request: "Intake template",
    scopes: ["crm.assigned"], until: "2099-01-01T00:00:00Z", deadline: "2098-01-02T00:00:00Z", canReview: true }],
  people: [{ id: employee, email: "recipient@example.invalid", designation: "QA intake coordinator", unit: org, grants: [] }],
};

beforeEach(() => rpc.mockReset());

function submit(fields: Record<string, string>) {
  const url = new URL("http://localhost:5175/executive/organizations/" + org + "/provisioning");
  return {
    url, pattern: "/executive/organizations/:org/provisioning", params: { org }, context: {} as never,
    request: new Request(url, {
      method: "POST", body: new URLSearchParams(fields),
    }),
  };
}

it("renders the organization provisioning actions and only lets a different executive review", async () => {
  rpc.mockResolvedValue({ data: current, error: null });
  const next = await loader({ ...submit({}), request: new Request("http://localhost:5175") });
  uiData.mockReturnValue(next.data);
  let html = renderToStaticMarkup(createElement(Provisioning));
  expect(html).toContain("QA intake coordinator");
  expect(html).toMatch(/<button[^>]*value="approved"[^>]*name="decision"[^>]*>Approve/);
  expect(html).toContain("crm.assigned");
  expect(html).toContain("Add department");
  expect(html).toContain("Prepare membership invitation");
  uiData.mockReturnValue({ ...next.data, desk: { ...next.data.desk, proposals: [{ ...current.proposals[0], canReview: false }] } });
  html = renderToStaticMarkup(createElement(Provisioning));
  expect(html).not.toContain('name="decision"');
});

it("forwards an existing-account invitation and rejects authenticated requests denied by the backend", async () => {
  rpc.mockResolvedValueOnce({ data: proposal, error: null }).mockResolvedValueOnce({ data: null, error: { code: "42501" } });
  const prepared = await action(submit({ intent: "invite", email: "recipient@example.invalid", designation: employee, unit: "" }));
  expect(prepared.init?.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("global_provision_invite", { target: org, address: "recipient@example.invalid",
    designation_key: employee, destination: null });
  const forbidden = await action(submit({ intent: "review", proposal, decision: "approved" }));
  expect(forbidden.init?.status).toBe(403);
  expect(rpc).toHaveBeenCalledWith("global_provision_review", { target: org, item: proposal, choice: "approved" });
});

it("validates action and expiry before creating a permission proposal", async () => {
  const invalid = await action(submit({ intent: "grant", person: employee, attempt: proposal,
    selection: "scope:crm.assigned", ends: "January", proof: "QA authorization" }));
  expect(invalid.init?.status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});
