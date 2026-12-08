import { Children, type ReactNode } from "react";
import { LocalText, useLabel, useText, WorkflowState } from "../../components/Language";
import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Org = { id: string; name: string };
const staffAlerts = z.object({
  newLeads: z.number().int().nonnegative().nullable(),
  openWork: z.number().int().nonnegative().nullable(),
});
const provisionedScope = z.object({
  designation: z.string().nullable(),
  roles: z.array(z.object({ id: z.uuid(), name: z.string(), until: z.string(), scope: z.array(z.string()) })),
});
type Review = {
  id: string;
  title: string;
  kind: string;
  statement: string;
  status: string;
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const index = await client.rpc("global_workspaces");
  if (index.error)
    throw data("Workspace unavailable", { status: 503, headers });
  const scope = index.data as { executive: boolean; organizations: Org[] };
  let reviews: Review[] = [];
  let reviewAccess = false;
  let canDelegate = false;
  let vacancies = false;
  let activation = false;
  let training = false;
  let attendance = false;
  let timesheets = false;
  let shiftRequests = false;
  let employeeWork = false;
  let organizationAudit = false;
  let alerts: z.infer<typeof staffAlerts> | null = null;
  let approvedRoles: z.infer<typeof provisionedScope> | null = null;
  let employmentTerms = false;
  let payroll = false;
  let personnelChanges = false;
  let staffReviews = false;
  let offboarding = false;
  let ownRoles:{id:string;base:string;state:string;effective:string[]}[]=[];
  let unitNames=false;
  let employerDemands=false;
  let brandDomains=false;
  let pilgrimRosters: {id:string;title:string}[] = [];
  let pilgrimageReviews: {id:string;title:string}[] = [];
  let flights = false;
  let subscriptions = false;
  let retained = false;
  let signAgreements = false;
  let campaigns = false;
  let assistant = false;
  let access = {
    placement: false,
    unitName: null as string | null,
    structure: false,
    hiring: false,
    crm: false,
    processing: false,
    finance: false,
    cases: false,
    orders: false,
  };
  if (params.org) {
    if (!scope.organizations.some((o) => o.id === params.org))
      throw data("Access denied", { status: 403, headers });
    const rights = await client.rpc("global_workspace_access", {
      target: params.org,
    });
    if (rights.error)
      throw data("Workspace access unavailable", { status: 503, headers });
    access = rights.data as typeof access;
    const [delegateAccess, vacancyAccess, activationAccess, trainingAccess, flightAccess, subscriptionAccess, attendanceAccess, recordAccess, signingAccess, timesheetAccess, shiftRequestAccess, employeeWorkAccess, employmentTermsAccess, payrollAccess, personnelAccess, staffReviewAccess, exitAccess, packageQueue, rosterQueue, brandQueue, demandQueue, fieldQueue, roles, campaignAccess, assistantAccess, provisioned, audit] = await Promise.all([
      client.rpc("global_delegation_access", { target: params.org }),
      client.rpc("global_requisition_access", { target: params.org }),
      client.rpc("global_activation_available", { target: params.org }),
      client.rpc("global_training_access", { target: params.org }),
      client.rpc("global_flight_access", { target: params.org }),
      client.rpc("global_subscription_access", { target: params.org }),
      client.rpc("global_attendance_access", { target: params.org }),
      client.rpc("global_retained_access", { target: params.org }),
      client.rpc("global_contract_signing_access", { target: params.org }),
      client.rpc("global_timesheet_access", { target: params.org }),
      client.rpc("global_shift_requests_access", { target: params.org }),
      client.rpc("global_employee_work_access", { target: params.org }),
      client.rpc("global_employment_terms_access", { target: params.org }),
      client.rpc("global_payroll_access", { target: params.org }),
      client.rpc("global_personnel_access", { target: params.org }),
      client.rpc("global_staff_case_access", { target: params.org }),
      client.rpc("global_employee_exit_access", { target: params.org }),
      client.rpc("global_pilgrimage_review_queue", { target: params.org }),
      client.rpc("global_pilgrim_work_queue", { target: params.org }),
      client.rpc("global_brand_access", { target: params.org }),
      client.rpc("global_demand_access", { target: params.org }),
      client.rpc("global_unit_name_access", { target: params.org }),
      client.rpc("global_role_receipts", { target: params.org }),
      client.rpc("global_campaign_access", { target: params.org }),
      client.rpc("global_assistant_access", { target: params.org }),
      client.rpc("global_my_provisioned_access", { target: params.org }),
      client.rpc("global_organization_audit_access", { target: params.org }),
    ]);
    organizationAudit = !audit.error && audit.data === true;
    if (!provisioned.error) {
      const parsed = provisionedScope.safeParse(provisioned.data);
      if (parsed.success) approvedRoles = parsed.data;
    }
    campaigns = !campaignAccess.error && campaignAccess.data === true;
    assistant = !assistantAccess.error && assistantAccess.data === true;
    if (!assistant && scope.executive) {
      const executiveAssistant = await client.rpc("global_executive_assistant_access", { target: params.org });
      assistant = !executiveAssistant.error && executiveAssistant.data === true;
    }
    canDelegate = delegateAccess.data === true;
    vacancies = vacancyAccess.data === true;
    activation = activationAccess.data === true;
    training = trainingAccess.data === true;
    timesheets = timesheetAccess.data === true;
    shiftRequests = shiftRequestAccess.data === true;
    employeeWork = employeeWorkAccess.data === true;
    const staffAlertResult = access.crm || employeeWork
      ? await client.rpc("global_my_work_alerts", { target: params.org })
      : null;
    if (staffAlertResult && !staffAlertResult.error) {
      const parsed = staffAlerts.safeParse(staffAlertResult.data);
      if (parsed.success) alerts = parsed.data;
    }
    employmentTerms = employmentTermsAccess.data === true;
    payroll = payrollAccess.data === true;
    personnelChanges = personnelAccess.data === true;
    staffReviews = staffReviewAccess.data === true;
    offboarding = exitAccess.data === true;
    pilgrimageReviews = packageQueue.data ?? [];
    ownRoles = (roles.data??[]).filter((r:{mine:boolean;state:string})=>r.mine && r.state==="assigned");
    unitNames = fieldQueue.data === true;
    employerDemands = demandQueue.data === true;
    brandDomains = brandQueue.data === true;
    pilgrimRosters = rosterQueue.data ?? [];
    attendance = attendanceAccess.data === true;
    flights = flightAccess.data === true;
    subscriptions = subscriptionAccess.data === true;
    signAgreements = signingAccess.data === true;
    retained = recordAccess.data?.contracts === true || recordAccess.data?.journals === true;
    const result = await client.rpc("global_review_queue", {
      target: params.org,
    });
    if (result.error && result.error.code !== "42501")
      throw data("Review queue unavailable", { status: 503, headers });
    if (!result.error) {
      reviews = result.data as Review[];
      reviewAccess = true;
    }
  }
  return data(
    {
      scope,
      reviews,
      reviewAccess,
      canDelegate,
      vacancies,
      attendance,
      timesheets,
      shiftRequests,
      employeeWork,
      alerts,
      approvedRoles,
      organizationAudit,
      employmentTerms,
      payroll,
      personnelChanges,
      staffReviews,
      offboarding,
      pilgrimageReviews,
      ownRoles,
      unitNames,
      employerDemands,
      brandDomains,
      pilgrimRosters,
      activation,
      training,
      flights,
      subscriptions,
      retained,
      signAgreements,
      campaigns,
      assistant,
      access,
      org: params.org,
    },
    { headers },
  );
}
const decision = z.object({
  application: z.uuid(),
  previous: z.enum(["submitted", "under_review"]),
  decision: z.enum(["under_review", "shortlisted", "rejected"]),
});
export async function action({ request, params }: ActionFunctionArgs) {
  const input = decision.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success || !z.uuid().safeParse(params.org).success)
    return data(
      { message: "Invalid review decision." },
      { status: 400, headers },
    );
  const result = await client.rpc("global_review", {
    target: params.org,
    ...input.data,
  });
  return data(
    {
      message: result.error
        ? "Decision unavailable. Refresh the queue."
        : "Decision recorded.",
    },
    { status: result.error ? 409 : 200, headers },
  );
}
function WorkspaceGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const links = Children.toArray(children);
  if (links.length === 0) return null;
  return (
    <section className="workspaceGroup" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <div className="workspaceLinks">{links}</div>
    </section>
  );
}

export default function Workspace() {
  const ui = useLabel();
  const t = useText();
  const { scope, org, reviews, reviewAccess, canDelegate, vacancies, activation, training, attendance, timesheets, shiftRequests, employeeWork, employmentTerms, payroll, personnelChanges, staffReviews, offboarding, pilgrimageReviews = [], pilgrimRosters = [], brandDomains, employerDemands, unitNames, ownRoles=[], flights, subscriptions, retained, signAgreements, campaigns, assistant, access, alerts, approvedRoles, organizationAudit } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  return (
    <section className="wrap page">
      <div className="workspaceMast"><p>{ui("Operations")}</p>
      <h1>
        {scope.organizations.find((o) => o.id === org)?.name ?? ui("My workspaces")}
      </h1>
        <div className="workspaceSummary">
          {scope.organizations.length > 0
            ? <a href="#assigned-workspaces"><strong>{scope.organizations.length}</strong>{ui("My workspaces")}</a>
            : <span>{t("No assigned organizations yet.", "এখনো কোনো প্রতিষ্ঠান বরাদ্দ হয়নি।", "لم تُسند إليك مؤسسات بعد.")}</span>}
          {org && reviewAccess && <a href="#application-reviews"><strong>{reviews.filter((review) => ["submitted", "under_review"].includes(review.status)).length}</strong>{ui("Awaiting review")}</a>}
          {org && (alerts?.newLeads ?? 0) > 0 && <Link to={"/organization/" + org + "/crm?view=assigned-new"}><strong>{alerts?.newLeads}</strong>{t("New enquiries assigned to you", "আপনাকে বরাদ্দ করা নতুন অনুসন্ধান", "استفسارات جديدة مسندة إليك")}</Link>}
          {org && (alerts?.openWork ?? 0) > 0 && <Link to={"/organization/" + org + "/employee-work?view=my-open-work"}><strong>{alerts?.openWork}</strong>{t("Tasks and measures ready to submit", "জমা দেওয়ার জন্য প্রস্তুত কাজ ও সূচক", "مهام ومؤشرات جاهزة للتسليم")}</Link>}
          {access.unitName && <span>{ui("Assigned location ·")} <bdi>{access.unitName}</bdi></span>}
        </div>
      </div>
      {org && organizationAudit && <p><Link to={"/organization/" + org + "/audit"}><LocalText value="Organization audit history" /></Link></p>}
      {approvedRoles?.designation && <p><LocalText value="Job designation" /> · <bdi>{approvedRoles.designation}</bdi></p>}
      {approvedRoles?.roles.map(role => <p key={role.id}><bdi>{role.name}</bdi> · {role.scope.join(", ")} · <time dateTime={role.until}>{role.until.slice(0, 10)} UTC</time></p>)}
      {ownRoles.map(r=><p key={r.id}>{r.base} · {r.effective.join(", ")||ui("No operational permissions assigned")}</p>)}
      <nav id="assigned-workspaces" className="workspaceGroups" aria-label={ui("Assigned workspaces")}>
        <WorkspaceGroup id="workspace-organizations" title={ui("Assigned workspaces")}>
          {scope.organizations.map((o) => (
            <Link to={"/organization/" + o.id} key={o.id}>
              {o.name}
            </Link>
          ))}
        </WorkspaceGroup>
        <WorkspaceGroup id="workspace-operations" title={t("Organization operations", "প্রতিষ্ঠানের কার্যক্রম", "عمليات المؤسسة")}>
          {access.orders && (
            <Link to={"/organization/" + org + "/orders"}>{ui("Provider orders")}</Link>
          )}
          {access.cases && (
            <Link to={"/organization/" + org + "/cases"}>{ui("Employment cases")}</Link>
          )}
          {access.finance && (
            <Link to={"/organization/" + org + "/finance"}>{ui("Finance ledger")}</Link>
          )}
          {access.processing && (
            <Link to={"/organization/" + org + "/processing"}>{ui("Processing & custody")}</Link>
          )}
          {canDelegate && <Link to={"/organization/" + org + "/delegation"}>{ui("Delegated permissions")}</Link>}
          {access.placement && <Link to={"/organization/" + org + "/employees"}>{ui("Staff assignments")}</Link>}
          {(access.structure || unitNames) && <Link to={"/organization/" + org + "/structure"}>{ui("Branches and departments")}</Link>}
          {signAgreements && <Link to={"/organization/"+org+"/agreements"}>{ui("Agreements and partner settlements")}</Link>}
          {retained && <Link to={"/organization/"+org+"/records"}>{ui("Retained records")}</Link>}
          {subscriptions && <Link to={"/work/subscriptions?org="+org}>{ui("Subscription management")}</Link>}
          {flights && <Link to={"/organization/" + org + "/departures"}>{ui("Departures and airport receiving")}</Link>}
          {employerDemands && <Link to={"/organization/"+org+"/employer-demands"}>{ui("Overseas employer demand")}</Link>}
          {brandDomains && <Link to={"/organization/"+org+"/brand-domains"}>{ui("Verified brand domains")}</Link>}
          {pilgrimRosters.map(p=><Link key={p.id} to={"/organization/"+org+"/orders/"+p.id+"/pilgrims"}><LocalText value={"Pilgrim roster ·"} /> {p.title}</Link>)}
          {pilgrimageReviews.map(p=><Link key={p.id} to={"/organization/"+org+"/orders/"+p.id+"/pilgrimage"}><LocalText value={"Review pilgrimage package ·"} /> {p.title}</Link>)}
          {activation && <Link to={"/recruitment/activation?org=" + org}>{ui("Recruitment activation")}</Link>}
          {vacancies && <Link to={"/organization/" + org + "/requisitions"}>{ui("Corporate vacancy requests")}</Link>}
          {access.hiring && <Link to={"/organization/" + org + "/hiring"}>{ui("Corporate hiring")}</Link>}
        </WorkspaceGroup>
        <WorkspaceGroup id="workspace-crm" title={t("CRM and tools", "CRM ও সরঞ্জাম", "إدارة العملاء والأدوات")}>
          {access.crm && <Link to={"/organization/" + org + "/crm"}>{ui("Lead inbox")}</Link>}
          {campaigns && <Link to={"/organization/" + org + "/campaigns"}>{ui("Campaigns and attribution")}</Link>}
          {assistant && <Link to={"/organization/" + org + "/assistant"}>{t("AI assistant", "এআই সহকারী", "مساعد الذكاء الاصطناعي")}</Link>}
        </WorkspaceGroup>
        <WorkspaceGroup id="workspace-staff" title={t("Staff workspace", "কর্মীদের কর্মক্ষেত্র", "مساحة عمل الموظفين")}>
          {offboarding && <Link to={"/organization/"+org+"/offboarding"}>{ui("Employee offboarding")}</Link>}
          {staffReviews && <Link to={"/organization/"+org+"/staff-reviews"}>{ui("Confidential staff reviews")}</Link>}
          {personnelChanges && <Link to={"/organization/"+org+"/personnel-changes"}>{ui("Promotions and transfers")}</Link>}
          {payroll && <Link to={"/organization/"+org+"/payroll"}>{ui("Gross payroll")}</Link>}
          {employmentTerms && <Link to={"/organization/"+org+"/employment-terms"}>{ui("Employment terms and probation")}</Link>}
          {employeeWork && <Link to={"/organization/"+org+"/employee-work"}>{ui("Employee tasks and performance")}</Link>}
          {shiftRequests && <Link to={"/organization/"+org+"/shift-requests"}>{ui("Leave and overtime")}</Link>}
          {timesheets && <Link to={"/organization/"+org+"/timesheets"}>{ui("Shifts and timesheets")}</Link>}
          {attendance && <Link to={"/organization/" + org + "/attendance"}>{ui("My attendance")}</Link>}
          {training && <Link to={"/organization/" + org + "/training"}>{ui("Staff training and readiness")}</Link>}
        </WorkspaceGroup>
        <WorkspaceGroup id="workspace-account" title={t("Account and access", "অ্যাকাউন্ট ও প্রবেশাধিকার", "الحساب والوصول")}>
          <Link to="/employee/invitations">{ui("Staff invitations")}</Link>
          <Link to="/organizations/register">{ui("Organization registration")}</Link>
          <Link to="/account">{ui("Profile & security")}</Link>
          <Link to="/auth/mfa">{ui("Authenticator")}</Link>
          <Link to="/track">{ui("My applications")}</Link>
          {scope.executive && <Link to="/executive">{ui("Executive approvals")}</Link>}
        </WorkspaceGroup>
      </nav>
      {result && <p role="status">{ui(result.message ?? "")}</p>}
      {org && (
        <>
          <h2 id="application-reviews">{ui("Application reviews")}</h2>
          {!reviewAccess ? (
            <p>{ui("Review permission is required for this organization.")}</p>
          ) : reviews.length === 0 ? (
            <p>{ui("No applications awaiting review.")}</p>
          ) : (
            reviews.map((r) => (
              <article className="card" key={r.id}>
                <small>{r.kind}</small>
                <h3>{r.title}</h3>
                <p>{r.statement}</p>
                <p><LocalText value={"Status ·"} /> <WorkflowState value={r.status} /></p>
                {["submitted", "under_review"].includes(r.status) && (
                  <Form method="post">
                    <input type="hidden" name="application" value={r.id} />
                    <input type="hidden" name="previous" value={r.status} />
                    <label>{ui("Decision")}<select name="decision">
                        {r.status === "submitted" ? (
                          <option value="under_review">{ui("Begin review")}</option>
                        ) : (
                          <option value="shortlisted">{ui("Shortlist")}</option>
                        )}
                        <option value="rejected">{ui("Reject")}</option>
                      </select>
                    </label>
                    <button className="button">{ui("Record decision")}</button>
                  </Form>
                )}
              </article>
            ))
          )}
        </>
      )}
    </section>
  );
}
