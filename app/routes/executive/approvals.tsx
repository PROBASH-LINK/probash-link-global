import { LocalText, useLabel } from "../../components/Language";
import {
  createCookie,
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { executiveOfficeTitle } from "../../core/executive-office";

import type { Report } from "../../core/executive-report";
import { demandSummary } from "../../core/demand-summary";
import { ExecutiveDesk } from "../../components/ExecutiveDesk";
import { executiveModuleName, executiveModules } from "../../config/executive-modules";
import { executiveRecords } from "../../.server/executive-records";

const organizationPreference = createCookie("plg_executive_org", { path: "/executive", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
const savedOrganization = z.object({ person: z.uuid(), org: z.uuid() });

const workspaceLinks = [
  ["structure", "structure", "Branches and departments"],
  ["placement", "employees", "Staff placement"],
  ["crm", "crm", "Lead routing and conversion"],
  ["conversations", "conversations", "Conversations and follow-up"],
  ["processing", "processing", "Processing and document custody"],
  ["finance", "finance", "Accounts and settlements"],
  ["hiring", "hiring", "Corporate recruitment"],
  ["cases", "cases", "Employment and clearances"],
  ["orders", "orders", "Service orders"],
  ["training", "training", "Staff Training Academy"],
  ["taskWork", "employee-work", "Staff tasks and performance"],
  ["assistant", "assistant", "AI assistant"],
  ["departures", "departures", "Flights and overseas receiving"],
  ["campaigns", "campaigns", "Marketing analytics"],
  ["delegation", "delegation", "Delegated permissions"],
  ["employerDemand", "employer-demands", "Employer demand"],
  ["agreements", "agreements", "Agreements and partner settlements"],
  ["requisitions", "requisitions", "Corporate vacancy requests"],
  ["audit", "audit", "Organization audit history"],
  ["brand", "brand-domains", "Verified brand domains"],
  ["shiftRequests", "shift-requests", "Leave and overtime"],
  ["timesheets", "timesheets", "Shifts and timesheets"],
  ["terms", "employment-terms", "Employment terms and probation"],
  ["payroll", "payroll", "Gross payroll"],
  ["personnel", "personnel-changes", "Promotions and transfers"],
  ["staffCases", "staff-reviews", "Confidential staff reviews"],
  ["exit", "offboarding", "Employee offboarding"],
  ["attendance", "attendance", "My attendance"],
  ["tours", "travel-packages", "Tour packages and itineraries"],
  ["appeals", "appeals", "Complaint appeals"],
  ["assessment", "assessments", "Medical and skills assessments"],
] as const;

const legacyChecks = [
  ["training", "global_training_access"], ["taskWork", "global_employee_work_access"],
  ["assistant", "global_assistant_access"], ["departures", "global_flight_access"],
  ["campaigns", "global_campaign_access"], ["delegation", "global_delegation_access"],
  ["employerDemand", "global_demand_access"],
] as const;

export function executiveOperationLinks(rights: Readonly<Record<string, unknown>>) {
  return workspaceLinks.filter(([key]) => rights[key] === true || key === "structure" && rights.unitNames === true)
    .map(([, path, label]) => ({ path, label }));
}

type Queue = {
  organizations: { id: string; name: string }[];
  changes: {
    id: string;
    org: string;
    module: string;
    until: string;
    expires: string;
    canApprove: boolean;
  }[];
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers, user } = await member(request);
  const result = await client.rpc("global_executive_queue");
  if (result.error?.code === "42501") {
    const profile = await client.rpc("global_my_account");
    if (profile.error)
      throw data("Unable to check your assignment.", { status: 503, headers });
    if (!profile.data?.office)
      return redirect("/account?onboarding=invite", { headers });
    const level = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!level.error && level.data.currentLevel !== "aal2")
      return redirect("/auth/mfa?next=executive", { headers });
  }
  if (result.error)
    throw data("Executive assignment and verified MFA required", {
      status: result.error.code === "42501" ? 403 : 503,
      headers,
    });
  const [active, plans, account, photos, workspaces] = await Promise.all([
    client.rpc("global_activation_available", { target: null }),
    client.rpc("global_subscription_access", { target: null }),
    client.rpc("global_my_account"),
    client.storage
      .from("global-private-avatars")
      .list(user.id, { search: "profile", limit: 1 }),
    client.rpc("global_workspaces"),
  ]);
  const organizations = (result.data as Queue).organizations;
  const url = new URL(request.url);
  const requested = url.searchParams.get("org");
  const saved = savedOrganization.safeParse(await organizationPreference.parse(request.headers.get("Cookie")));
  const previous = saved.success && saved.data.person === user.id && organizations.some(org => org.id === saved.data.org) ? saved.data.org : null;
  const selectedOrg = requested ?? previous ?? organizations[0]?.id ?? "";
  if (selectedOrg && !organizations.some((o) => o.id === selectedOrg))
    throw data("Organization unavailable", { status: 404, headers });
  if (selectedOrg && selectedOrg !== previous) {
    headers.append("Set-Cookie", await organizationPreference.serialize({ person: user.id, org: selectedOrg }, { secure: url.protocol === "https:" }));
  }
  const memberships = (workspaces.data?.organizations ?? []) as Queue["organizations"];
  const assigned = memberships.some(org => org.id === selectedOrg);
  let managementAccess: boolean | null = null;
  let rights: Record<string, unknown> = {};
  if (selectedOrg) {
    const args = { target: selectedOrg };
    const operations = await client.rpc("global_executive_operations", args);
    if (!operations.error && operations.data) {
      managementAccess = true;
      rights = operations.data;
    } else if (operations.error?.code === "PGRST202" || operations.error?.code === "42501") {
      const [available, general, ...legacy] = await Promise.all([
        client.rpc("global_provision_available", args),
        assigned ? client.rpc("global_workspace_access", args) : null,
        ...(assigned ? legacyChecks.map(([, rpc]) => client.rpc(rpc, args)) : []),
      ]);
      managementAccess = available.error ? (available.error.code === "42501" ? false : null) : available.data === true;
      rights = general && !general.error ? (general.data ?? {}) :
        !assigned && !workspaces.error && managementAccess !== null ? { processing: false, cases: false, finance: false, crm: false } : {};
      for (const [i, result] of legacy.entries())
        if (!result.error && result.data === true) rights[legacyChecks[i][0]] = true;
    }
  }
  const provisioning = managementAccess === true;
  const records = selectedOrg ? executiveRecords(client, selectedOrg, managementAccess, workspaces.error ? null : assigned, rights) : null;
  const shortcuts = executiveOperationLinks(rights);
  const operatingReviews = typeof rights.operatingReviews === "number" ? rights.operatingReviews : 0;
  let demand: ReturnType<typeof demandSummary> | null = null;
  let demandUnavailable = false;
  if (rights.employerDemand === true) {
    const detail = await client.rpc("global_demand_desk", { target: selectedOrg });
    demandUnavailable = Boolean(detail.error);
    if (!detail.error) demand = demandSummary(detail.data.items);
  }
  let snapshot: Report | null = null;
  let reportUnavailable = false;
  if (selectedOrg) {
    const list = await client.rpc("global_executive_reports", {
      target: selectedOrg,
      selected: null,
    });
    reportUnavailable = Boolean(list.error);
    const latest = (list.data as Report[] | null)?.[0];
    if (latest) {
      const detail = await client.rpc("global_executive_reports", {
        target: selectedOrg,
        selected: latest.id,
      });
      snapshot = (detail.data as Report[] | null)?.find(row => row.id === latest.id) ?? null;
      reportUnavailable = Boolean(detail.error) || !snapshot;
    }
  }
  return data(
    {
      ...(result.data as Queue),
      selectedOrg,
      records: await records,
      provisioning,
      operatingReviews,
      demand,
      demandUnavailable,
      snapshot,
      reportUnavailable,
      person: user.id,
      name: typeof account.data?.name === "string" ? account.data.name : null,
      photo: photos.data?.some((p) => p.name === "profile") ?? false,
      memberships,
      shortcuts,
      officeTitle: executiveOfficeTitle(account.data?.office),
      subscriptions: plans.data === true,
      activation: active.data === true,
    },
    { headers },
  );
}
export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    const remaining = (url: URL) => {
      const params = new URLSearchParams(url.search);
      for (const key of ["q", "status", "late", "open", "module"]) params.delete(key);
      params.sort();
      return params.toString();
    };
    if (remaining(currentUrl) === remaining(nextUrl)) return false;
  }
  return defaultShouldRevalidate;
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  {
    title: [data?.officeTitle, "Executive workspace", "PROBASH LINK GLOBAL"]
      .filter(Boolean)
      .join(" · "),
  },
];

const proposal = z.object({
  target: z.uuid(),
  domain: z.string().regex(/^M(0[1-9]|1[0-9]|2[0-8])$/),
  until_date: z.iso.date(),
});
export async function action({ request }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers } = await member(request);
  if (form.intent === "approve" && z.uuid().safeParse(form.id).success) {
    const r = await client.rpc("global_approve", { change_id: form.id });
    return data(
      {
        message: r.error
          ? "Approval unavailable. Refresh to see current requests."
          : "Approval executed.",
      },
      { status: r.error ? 409 : 200, headers },
    );
  }
  const input = proposal.safeParse(form);
  if (form.intent !== "propose" || !input.success)
    return data(
      { message: "Check the organization, module and expiry date." },
      { status: 400, headers },
    );
  const r = await client.rpc("global_propose", {
    ...input.data,
    until_date: input.data.until_date + "T00:00:00Z",
  });
  return data(
    {
      message: r.error
        ? "Proposal could not be recorded."
        : "Proposal recorded for independent approval.",
    },
    { status: r.error ? 409 : 200, headers },
  );
}
export default function Approvals() {
  const ui = useLabel();
  const q = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <ExecutiveDesk
      demand={q.demand}
      demandUnavailable={q.demandUnavailable}
      shortcuts={q.shortcuts}
      provisioning={q.provisioning}
      operatingReviews={q.operatingReviews}
      selectedOrg={q.selectedOrg}
      records={q.records}
      subscriptions={q.subscriptions}
      snapshot={q.snapshot}
      reportUnavailable={q.reportUnavailable}
      title={q.officeTitle ?? ui("Executive workspace")}
      name={q.name}
      person={q.person}
      photo={q.photo}
      organizations={q.organizations}
      memberships={q.memberships}
      pending={q.changes.length}
      ready={q.changes.filter((c) => c.canApprove).length}
    >
      <h2>{ui("Entitlement approvals")}</h2>
      {q.provisioning && <Link to={"/executive/organizations/" + q.selectedOrg + "/provisioning"}>
        {ui("Organization provisioning and user management")}
      </Link>}
      <Link to="/executive/order-disputes">{ui("Order dispute review")}</Link>
      <Link to="/work/custody-recovery">{ui("Custody recovery")}</Link>
      <Link to="/executive/processing-agreements">{ui("Processing agreements")}</Link>
      <Link to="/organizations/register">{ui("Organization registration and activation")}</Link>
      {q.subscriptions && (
        <Link to="/work/subscriptions">{ui("Subscription plans and activation")}</Link>
      )}
      {q.activation && (
        <Link to="/recruitment/activation">{ui("Recruitment file approvals")}</Link>
      )}
      {q.memberships.some(org => org.id === q.selectedOrg) && <Link to={"/organization/" + q.selectedOrg + "/records"}>{ui("Retained records")}</Link>}
      <p>{ui("Both executive identities must verify MFA. An independent executive approves the exact organization, module and expiry.")}</p>
      {result && <p role="status">{ui(result.message ?? "")}</p>}
      {q.organizations.length > 0 && <Form method="post">
        <input type="hidden" name="intent" value="propose" />
        <label>{ui("Organization")}<select name="target" key={q.selectedOrg} defaultValue={q.selectedOrg}>
            {q.organizations.map((o) => (
              <option value={o.id} key={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>{ui("Module")}<select name="domain">
            {executiveModules.map(module => (
              <option key={module.code} value={module.code}>{ui(module.name)}</option>
            ))}
          </select>
        </label>
        <label>{ui("Access expires at midnight UTC")}<input type="date" name="until_date" required />
        </label>
        <button className="button">{ui("Submit proposal")}</button>
      </Form>}
      <h2>{ui("Pending proposals")}</h2>
      {q.changes.length === 0 ? (
        <p>{ui("No pending proposals.")}</p>
      ) : (
        q.changes.map((c) => (
          <article className="card" key={c.id}>
            <h3>
              {c.org} · {ui(executiveModuleName(c.module))}
            </h3>
            <p>
              <LocalText value={"Access until"} /> {c.until}<LocalText value={". Proposal expires"} /> {c.expires}.
            </p>
            {c.canApprove ? (
              <Form method="post">
                <input type="hidden" name="intent" value="approve" />
                <input type="hidden" name="id" value={c.id} />
                <button className="button">{ui("Approve and activate")}</button>
              </Form>
            ) : (
              <p>{ui("Awaiting the other executive.")}</p>
            )}
          </article>
        ))
      )}
    </ExecutiveDesk>
  );
}
