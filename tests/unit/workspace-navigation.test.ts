import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LoaderFunctionArgs } from "react-router";
import { loader } from "../../app/routes/organization/workspace";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../app/.server/platform", () => ({
  member: async () => ({ client: { rpc }, headers: new Headers() }),
  posted: vi.fn(),
}));

const org = "10000000-0000-4000-8000-000000000001";
const index = { executive: false, organizations: [{ id: org, name: "QA organization" }] };
const url = new URL("http://localhost:5175/organization/" + org);
const args: LoaderFunctionArgs = {
  request: new Request(url),
  url,
  pattern: "/organization/:org",
  params: { org },
  context: {},
};

beforeEach(() => rpc.mockReset());

function permissions(overrides: Record<string, { data: unknown; error?: { code: string } }>) {
  const replies: typeof overrides = {
    global_workspaces: { data: index },
    global_workspace_access: { data: { crm: false } },
    global_review_queue: { data: null, error: { code: "42501" } },
    ...overrides,
  };
  rpc.mockImplementation(async (name: string) => {
    const reply = replies[name];
    return { data: reply?.data ?? null, error: reply?.error ?? null };
  });
}

describe("organization workspace tools", () => {
  it("keeps campaign and assistant affordances independently scoped", async () => {
    permissions({
      global_campaign_access: { data: true },
      global_assistant_access: { data: false },
    });
    const staff = await loader(args);
    expect(staff.data).toMatchObject({ org, campaigns: true, assistant: false });
    expect(rpc.mock.calls).toContainEqual(["global_campaign_access", { target: org }]);
    expect(rpc.mock.calls).toContainEqual(["global_assistant_access", { target: org }]);
  });

  it("hides an unavailable capability while retaining the other approved tool", async () => {
    permissions({
      global_campaign_access: { data: true, error: { code: "42501" } },
      global_assistant_access: { data: true },
    });
    const staff = await loader(args);
    expect(staff.data).toMatchObject({ campaigns: false, assistant: true });
  });

  it("rejects an unassigned tenant before calling scoped tool checks", async () => {
    permissions({ global_workspaces: { data: { executive: true, organizations: [] } } });
    await expect(loader(args)).rejects.toMatchObject({ init: { status: 403 } });
    expect(rpc.mock.calls).toEqual([["global_workspaces"]]);
  });
});

it("exposes only the scoped work-alert totals returned for the active organization", async () => {
  permissions({
    global_workspace_access: { data: { crm: true } },
    global_my_work_alerts: { data: { newLeads: 2, openWork: null, title: "private lead detail" } },
  });
  const result = await loader(args);
  expect(result.data.alerts).toEqual({ newLeads: 2, openWork: null });
  expect(rpc.mock.calls).toContainEqual(["global_my_work_alerts", { target: org }]);
});

it("keeps the workspace usable when the staff alert capability is unavailable", async () => {
  permissions({
    global_employee_work_access: { data: true },
    global_my_work_alerts: { data: null, error: { code: "PGRST202" } },
  });
  const result = await loader(args);
  expect(result.data).toMatchObject({ employeeWork: true, alerts: null });
});
