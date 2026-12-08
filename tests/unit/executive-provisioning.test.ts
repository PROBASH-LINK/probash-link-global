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

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) => name === "global_provision_available"
    ? { data: true, error: null } : { data: null, error: null });
});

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
  rpc.mockImplementation(async (name: string) => {
    if (name === "global_provision_available") return { data: true, error: null };
    if (name === "global_provision_invite") return { data: proposal, error: null };
    return { data: null, error: { code: "42501" } };
  });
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


it("renders only real executive operational rights and leaves the legacy page usable without the new RPC", async () => {
  const { executiveOperationLinks } = await import("../../app/routes/executive/approvals");
  const links = executiveOperationLinks({ crm: true, finance: true, payroll: false, departures: true, audit: true, assistant: true,
    assessment: true, tours: true, unitNames: true, agreements: true, campaigns: true, hire: true, arbitrary: true });
  expect(links.map(link => link.path)).toEqual(["structure","crm","finance","assistant","departures","campaigns","agreements","audit","travel-packages","assessments"]);
  rpc.mockImplementation(async (name: string) => name === "global_provision_desk"
    ? { data: current, error: null } : { data: null, error: { code: "PGRST202" } });
  const loaded = await loader({ ...submit({}), request: new Request("http://localhost:5175") });
  uiData.mockReturnValue(loaded.data);
  const html = renderToStaticMarkup(createElement(Provisioning));
  expect(html).toContain("Organization provisioning and user management");
  expect(html).not.toContain('name="intent" value="operation_request"');
});

it("shows scoped executive requests, approval for the other office and self-release", async () => {
  const row = { id: proposal, module: "M23", capability: "M23:order.fulfil", until: "2099-01-01T00:00:00+00:00" };
  rpc.mockImplementation(async (name: string) => name === "global_provision_desk"
    ? { data: { ...current, proposals: [] }, error: null } : { error: null, data: {
      options: [row], granted: [row],
      requests: [{ ...row, office: "DMD", proof: "QA approved mandate", canReview: false }],
    } });
  const loaded = await loader({ ...submit({}), request: new Request("http://localhost:5175") });
  uiData.mockReturnValue(loaded.data);
  let html = renderToStaticMarkup(createElement(Provisioning));
  expect(html).toContain("Executive operating access");
  expect(html).toContain("QA approved mandate");
  expect(html).toContain('value="M23:order.fulfil"');
  expect(html).toContain('value="operation_release"');
  expect(html).not.toContain('value="operation_review"');
  const operations = loaded.data.operations!;
  uiData.mockReturnValue({ ...loaded.data, operations: { ...operations, requests: [{ ...operations.requests[0], canReview: true }] } });
  html = renderToStaticMarkup(createElement(Provisioning));
  expect(html).toContain('value="operation_review"');
});

it("submits an executive operating request bound to the organization and respects server denial", async () => {
  rpc.mockImplementation(async (name: string) => {
    if (name === "global_provision_available") return { data: true, error: null };
    if (name === "global_executive_operating_request") return { data: null, error: null };
    return { data: null, error: { code: "42501" } };
  });
  const requested = await action(submit({ intent: "operation_request", attempt: proposal, capability: "M23:order.fulfil",
    ends: "2099-01-01", proof: "QA mandate" }));
  expect(requested.init?.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("global_executive_operating_request", { target: org, attempt: proposal,
    requested_action: "M23:order.fulfil", until_at: "2099-01-01T00:00:00Z", evidence: "QA mandate" });
  const denied = await action(submit({ intent: "operation_review", proposal, decision: "approved" }));
  expect(denied.init?.status).toBe(403);
});


it("runs the executive saved-report brief without loading or invoking model providers", async () => {
  const { loader: assistantLoader, action: assistantAction } = await import("../../app/routes/organization/model-assistant");
  rpc.mockImplementation(async (name: string) => ({
    error: null,
    data: name === "global_executive_assistant_access" ? true : name === "global_executive_assistant_brief" ? {
      id: proposal, from: "2099-01-01", until: "2099-01-02",
      counts: { leads: 3, successful: 1, resolved: 0, disputes: 0 }, ledger: ["not for this response"],
    } : false,
  }));
  const loaded = await assistantLoader({ ...submit({}), request: new Request("http://localhost:5175") });
  expect(loaded.data).toMatchObject({ canBrief: true, canModel: false, cloud: false, ready: false });
  const result = await assistantAction(submit({ intent: "executive_brief" }));
  expect(result.data.brief).toEqual({
    id: proposal, from: "2099-01-01", until: "2099-01-02", counts: { leads: 3, successful: 1, resolved: 0, disputes: 0 },
  });
  expect(rpc.mock.calls.map(([name])=>name)).toEqual(["global_assistant_access","global_executive_assistant_access","global_executive_assistant_brief"]);
});

it("requires an available executive organization before forwarding a provisioning action", async () => {
  rpc.mockResolvedValue({ data: false, error: null });
  const blocked = await action(submit({ intent: "review", proposal, decision: "approved" }));
  expect(blocked.init?.status).toBe(403);
  expect(rpc.mock.calls).toEqual([["global_provision_available", { target: org }]]);
});
