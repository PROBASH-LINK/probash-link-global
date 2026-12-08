import { LocalText, useLabel } from "../../components/Language";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { executiveOfficeTitle } from "../../core/executive-office";

import type { Report } from "../../core/executive-report";
import { demandSummary } from "../../core/demand-summary";
import { ExecutiveDesk } from "../../components/ExecutiveDesk";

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
  const requested = new URL(request.url).searchParams.get("org");
  const selectedOrg = requested ?? organizations[0]?.id ?? "";
  if (selectedOrg && !organizations.some((o) => o.id === selectedOrg))
    throw data("Organization unavailable", { status: 404, headers });
  const provisioning = selectedOrg
    ? (await client.rpc("global_provision_available", { target: selectedOrg })).data === true
    : false;
  const memberships = (workspaces.data?.organizations ??
    []) as Queue["organizations"];
  let demand: ReturnType<typeof demandSummary> | null = null;
  let demandUnavailable = false;
  const shortcuts: { path: string; label: string }[] = [];
  if (memberships.some((o) => o.id === selectedOrg)) {
    const extra = [
      ["global_training_access", "training", "Staff Training Academy"],
      [
        "global_employee_work_access",
        "employee-work",
        "Staff tasks and performance",
      ],
      ["global_assistant_access", "assistant", "AI assistant"],
      ["global_flight_access", "departures", "Flights and overseas receiving"],
      ["global_campaign_access", "campaigns", "Marketing analytics"],
      ["global_delegation_access", "delegation", "Delegated permissions"],
    ] as const;
    const [operational, ...permitted] = await Promise.all([
      client.rpc("global_workspace_access", { target: selectedOrg }),
      ...extra.map(([rpc]) => client.rpc(rpc, { target: selectedOrg })),
    ]);
    const desks = [
      ["structure", "structure", "Branches and departments"],
      ["placement", "employees", "Staff placement"],
      ["crm", "crm", "Lead routing and conversion"],
      ["processing", "processing", "Processing and document custody"],
      ["finance", "finance", "Accounts and settlements"],
      ["hiring", "hiring", "Corporate recruitment"],
      ["cases", "cases", "Employment and clearances"],
      ["orders", "orders", "Service orders"],
    ] as const;
    const demandAccess = await client.rpc("global_demand_access", {
      target: selectedOrg,
    });
    if (demandAccess.data === true) {
      const detail = await client.rpc("global_demand_desk", {
        target: selectedOrg,
      });
      demandUnavailable = Boolean(detail.error);
      if (!detail.error) demand = demandSummary(detail.data.items);
      shortcuts.push({ path: "employer-demands", label: "Employer demand" });
    }
    for (const [right, path, label] of desks)
      if (operational.data?.[right] === true) shortcuts.push({ path, label });
    extra.forEach(([, path, label], i) => {
      if (permitted[i].data === true) shortcuts.push({ path, label });
    });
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
      provisioning,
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
      selectedOrg={q.selectedOrg}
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
      {q.organizations.length > 0 && (
        <details>
          <summary>{ui("Organization workspaces")}</summary>
          <ul>
            {q.organizations.map((org) => (
              <li key={org.id}>
                {org.name} ·{" "}
                <Link to={"/executive/reports/" + org.id}>{ui("Reports")}</Link> ·{" "}
                <Link to={"/executive/fee-policies/" + org.id}>{ui("Fee policies")}</Link>{" "}
                ·{" "}
                <Link to={"/organization/" + org.id + "/records"}>{ui("Retained records")}</Link>
                {q.subscriptions && (
                  <>
                    {" "}
                    ·{" "}
                    <Link to={"/work/subscriptions?org=" + org.id}>{ui("Subscription usage")}</Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Link to="/account">{ui("Profile & security")}</Link>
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
            {Array.from(
              { length: 28 },
              (_, i) => "M" + String(i + 1).padStart(2, "0"),
            ).map((m) => (
              <option key={m}>{m}</option>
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
              {c.org} · {c.module}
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
