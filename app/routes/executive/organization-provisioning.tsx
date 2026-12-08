import { randomUUID } from "node:crypto";
import { useState } from "react";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { LocalText } from "../../components/Language";

const roles = ["Organization Admin", "Manager", "Officer", "Staff", "Business Partner", "Representative", "Client"] as const;
const title = z.string().trim().min(2).max(100);
const proof = z.string().trim().min(4).max(180);
const permission = z.string().regex(/^(?:M(?:0[1-9]|1[0-9]|2[0-8]):)?[a-z][a-z0-9_.]{2,45}$/);
const command = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("branch"), attempt: z.uuid(), title }),
  z.object({ intent: z.literal("department"), attempt: z.uuid(), title, parent: z.uuid() }),
  z.object({ intent: z.literal("designation"), title }),
  z.object({ intent: z.literal("template"), title, base: z.enum(roles) }),
  z.object({ intent: z.literal("invite"), email: z.email().max(254), designation: z.uuid(), unit: z.union([z.uuid(), z.literal("")]) }),
  z.object({ intent: z.literal("grant"), person: z.uuid(), attempt: z.uuid(), selection: z.string().min(4).max(60), ends: z.iso.date(), proof }),
  z.object({ intent: z.literal("revoke"), grant: z.uuid(), proof }),
  z.object({ intent: z.literal("archive"), item: z.uuid(), kind: z.enum(["designation","template"]), proof }),
  z.object({ intent: z.literal("review"), proposal: z.uuid(), decision: z.enum(["approved", "declined"]) }),
  z.object({ intent: z.literal("operation_request"), attempt: z.uuid(), capability: permission, ends: z.iso.date(), proof }),
  z.object({ intent: z.literal("operation_review"), proposal: z.uuid(), decision: z.enum(["approved", "declined"]) }),
  z.object({ intent: z.literal("operation_release"), proposal: z.uuid() }),
]);
type Desk = {
  organization: string;
  canBuild: boolean;
  canManage: boolean;
  modules: { code: string; until: string | null }[];
  units: { id: string; kind: "branch" | "department"; name: string }[];
  designations: { id: string; title: string; archived: boolean }[];
  templates: { id: string; title: string; base: string; scopes: string[]; archived: boolean }[];
  options: { module: string; capability: string }[];
  proposals: { id: string; email: string; request: string; scopes: string[]; until: string; deadline: string; canReview: boolean }[];
  people: { id: string; email: string; designation: string | null; unit: string | null;
    grants: { capability: string; until: string | null; managed: string | null }[] }[];
};

const scopedAction = z.object({ module: z.string(), capability: permission });
const operatingItem = scopedAction.extend({ id: z.uuid(), until: z.iso.datetime({ offset: true }) });
const operatingDesk = z.object({
  options: z.array(scopedAction),
  requests: z.array(operatingItem.extend({ office: z.enum(["MD", "DMD"]), proof: z.string(), canReview: z.boolean() })),
  granted: z.array(operatingItem),
});
type ExecutiveOperations = z.infer<typeof operatingDesk>;

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const org = z.uuid().safeParse(params.org);
  if (!org.success) throw data("Organization unavailable", { status: 404, headers });
  const args = { target: org.data };
  const [result, operations] = await Promise.all([
    client.rpc("global_provision_desk", args),
    client.rpc("global_executive_operating_desk", args),
  ]);
  if (result.error) throw data("Organization provisioning unavailable", {
    status: result.error.code === "42501" ? 403 : 503, headers,
  });
  const desk = result.data as Desk;
  const operating = operations.error ? null : operatingDesk.safeParse(operations.data);
  return data({ org: org.data, desk: { ...desk, people: desk.people.map(person => ({ ...person, attempt: randomUUID() })) },
    operations: operating?.success ? operating.data : null, operatingAttempt: randomUUID(),
    branch: randomUUID(), department: randomUUID() }, { headers });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const fields = await posted(request);
  const org = z.uuid().safeParse(params.org);
  const parsed = command.safeParse(fields);
  const invalid = () => data({ message: "Check the organization, selections and approval reference." }, { status: 400, headers });
  if (!org.success || !parsed.success) return invalid();
  const target = org.data;
  const availability = await client.rpc("global_provision_available", { target });
  if (availability.error || availability.data !== true) {
    return data({ message: "Organization provisioning unavailable." },
      { status: availability.error && availability.error.code !== "42501" ? 503 : 403, headers });
  }
  const x = parsed.data;
  let result;
  switch (x.intent) {
    case "branch":
    case "department":
      result = await client.rpc("global_structure_change", { target, unit: x.attempt, operation: x.intent, label: x.title,
        parent: x.intent === "department" ? x.parent : null, expected: 0 });
      break;
    case "designation":
    case "template": {
      const selected = Object.entries(fields).flatMap(([key, value]) =>
        key.startsWith("permission:") && value === "on" ? [key.slice("permission:".length)] : []);
      if (x.intent === "template" && !z.array(permission).min(1).max(64).safeParse(selected).success) return invalid();
      result = await client.rpc("global_provision_define", { target, label: x.title,
        base_role: x.intent === "template" ? x.base : null, scopes: x.intent === "template" ? selected : null });
      break;
    }
    case "invite":
      result = await client.rpc("global_provision_invite", { target, address: x.email, designation_key: x.designation, destination: x.unit || null });
      break;
    case "grant": {
      const template = x.selection.startsWith("template:");
      const value = x.selection.slice(template ? "template:".length : "scope:".length);
      if (!(template ? z.uuid().safeParse(value).success : x.selection.startsWith("scope:") && permission.safeParse(value).success)) return invalid();
      result = await client.rpc("global_provision_grant", { target, person: x.person, attempt: x.attempt,
        template_id: template ? value : null, capability: template ? null : value, until_at: x.ends + "T00:00:00Z", authority: x.proof });
      break;
    }
    case "review":
      result = await client.rpc("global_provision_review", { target, item: x.proposal, choice: x.decision });
      break;
    case "operation_request":
      result = await client.rpc("global_executive_operating_request", { target, attempt: x.attempt, requested_action: x.capability,
        until_at: x.ends + "T00:00:00Z", evidence: x.proof });
      break;
    case "operation_review":
      result = await client.rpc("global_executive_operating_decide", { target, item: x.proposal, choice: x.decision });
      break;
    case "operation_release":
      result = await client.rpc("global_executive_operating_release", { target, item: x.proposal });
      break;
    case "archive":
      result = await client.rpc("global_provision_archive", { target, item: x.item, kind: x.kind, proof: x.proof });
      break;
    case "revoke":
      result = await client.rpc("global_provision_revoke", { target, item: x.grant, proof: x.proof });
  }
  const status = result.error ? result.error.code === "42501" ? 403 : 409 : 200;
  const message = result.error
    ? "Unable to save. Check verified MFA, active module entitlements, duplicate grants, and the current organization."
    : x.intent === "invite" ? "Membership invitation prepared. The recipient can accept it after signing in with their verified email."
    : x.intent === "grant" || x.intent === "operation_request" ? "Permission proposal saved for independent executive approval."
    : "Organization provisioning saved.";
  return data({ message }, { headers, status });
}

function ArchiveDefinition({ id, kind }: { id: string; kind: "designation" | "template" }) {
  return <Form method="post">
    <input type="hidden" name="intent" value="archive" />
    <input type="hidden" name="item" value={id} />
    <input type="hidden" name="kind" value={kind} />
    <label><LocalText value="Archive reference" /><input name="proof" required minLength={4} maxLength={180} /></label>
    <button><LocalText value="Archive" /></button>
  </Form>;
}

function OperatingAccess({ desk, attempt }: { desk: ExecutiveOperations; attempt: string }) {
  return <article className="card" id="executive-operations">
    <h2><LocalText value="Executive operating access" /></h2>
    <p><LocalText value="Request an organization-specific action for your own office. The other executive approves it." /></p>
    {desk.options.length > 0 && <Form method="post" key={attempt}>
      <input type="hidden" name="intent" value="operation_request" />
      <input type="hidden" name="attempt" value={attempt} />
      <label><LocalText value="Module actions" /><select name="capability" defaultValue="" required>
        <option value="" disabled><LocalText value="Select an action" /></option>
        {desk.options.map(item => <option value={item.capability} key={item.capability}>
          {item.module} · {item.capability.split(":").at(-1)}
        </option>)}
      </select></label>
      <label><LocalText value="Access expires at midnight UTC" /><input type="date" name="ends" required /></label>
      <label><LocalText value="Approval reference" /><input name="proof" minLength={4} maxLength={180} required /></label>
      <button><LocalText value="Request operating permission" /></button>
    </Form>}
    {desk.requests.map(item => <section key={item.id}>
      <h3>{item.office} · {item.module} · {item.capability.split(":").at(-1)}</h3>
      <p><bdi>{item.proof}</bdi> · <time dateTime={item.until}>{new Date(item.until).toUTCString()}</time></p>
      {item.canReview ? <Form method="post">
        <input type="hidden" name="intent" value="operation_review" />
        <input type="hidden" name="proposal" value={item.id} />
        <button name="decision" value="approved"><LocalText value="Approve" /></button>
        <button name="decision" value="declined"><LocalText value="Decline" /></button>
      </Form> : <p><LocalText value="Awaiting the other executive." /></p>}
    </section>)}
    {desk.granted.length > 0 && <><h3><LocalText value="My approved operating permissions" /></h3>
      <ul>{desk.granted.map(item => <li key={item.id}>
        {item.module} · {item.capability.split(":").at(-1)} · <time dateTime={item.until}>{new Date(item.until).toUTCString()}</time>
        <Form method="post">
          <input type="hidden" name="intent" value="operation_release" />
          <input type="hidden" name="proposal" value={item.id} />
          <button><LocalText value="Release my operating permission" /></button>
        </Form>
      </li>)}</ul>
    </>}
  </article>;
}

export default function OrganizationProvisioning() {
  const { org, desk, branch, department, operations, operatingAttempt } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase();
  const members = desk.people.filter(person => !term ||
    [person.email, person.designation, desk.units.find(unit => unit.id === person.unit)?.name]
      .some(value => value?.toLocaleLowerCase().includes(term)));
  const designations = desk.designations.filter(item => !item.archived);
  const branches = desk.units.filter(unit => unit.kind === "branch");
  const available = new Set(desk.options.map(option => option.capability));
  const actionName = (capability: string) => capability.split(":").at(-1);

  return <section className="wrap page narrow">
    <Link to={"/executive?org=" + org}><LocalText value="Executive workspace" /></Link>
    <h1><LocalText value="Organization provisioning and user management" /></h1>
    <p>{desk.organization}</p>
    {result && <p role="status"><LocalText value={result.message} /></p>}

    <article className="card">
      <h2><LocalText value="Registration and module entitlements" /></h2>
      <p><Link to="/organizations/register"><LocalText value="Organization registration and activation" /></Link></p>
      <p><Link to={"/executive?org=" + org}><LocalText value="Entitlement approvals" /></Link></p>
      {desk.modules.length ? <ul>{desk.modules.map(module =>
        <li key={module.code}>{module.code}{module.until && <> · <time dateTime={module.until}>{module.until.slice(0, 10)} UTC</time></>}</li>)}</ul>
        : <p><LocalText value="No active module entitlements." /></p>}
    </article>

    {operations && <OperatingAccess desk={operations} attempt={operatingAttempt} />}
    {desk.modules.some(module => module.code === "M28") && <p><Link to={"/organization/" + org + "/audit"}>
      <LocalText value="Organization audit history" />
    </Link></p>}
    <article className="card">
      <h2><LocalText value="Branches and departments" /></h2>
      <ul>{desk.units.map(unit => <li key={unit.id}>{unit.name}</li>)}</ul>
      {desk.canBuild && <Form method="post" key={branch}>
        <input type="hidden" name="intent" value="branch" />
        <input type="hidden" name="attempt" value={branch} />
        <label><LocalText value="Branch name" /><input name="title" required minLength={2} maxLength={100} /></label>
        <button><LocalText value="Add branch" /></button>
      </Form>}
      {desk.canBuild && branches.length > 0 && <Form method="post" key={department}>
        <input type="hidden" name="intent" value="department" />
        <input type="hidden" name="attempt" value={department} />
        <label><LocalText value="Branch" /><select name="parent" required>{branches.map(unit =>
          <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
        <label><LocalText value="Department name" /><input name="title" required minLength={2} maxLength={100} /></label>
        <button><LocalText value="Add department" /></button>
      </Form>}
      {!desk.canBuild && <p><LocalText value="M03 must be active to add branches and departments." /></p>}
    </article>

    <article className="card">
      <h2><LocalText value="Organization designations" /></h2>
      <ul>{desk.designations.map(item => <li key={item.id}>{item.title}
        {item.archived ? <> · <LocalText value="Archived" /></> : desk.canManage && <ArchiveDefinition id={item.id} kind="designation" />}
      </li>)}</ul>
      {desk.canManage && <Form method="post">
        <input type="hidden" name="intent" value="designation" />
        <label><LocalText value="Job designation" /><input name="title" required minLength={2} maxLength={100} /></label>
        <button><LocalText value="Save designation" /></button>
      </Form>}
    </article>

    <article className="card">
      <h2><LocalText value="Organization role templates" /></h2>
      <ul>{desk.templates.map(item => <li key={item.id}>{item.title} · <LocalText value={item.base} /> · {item.scopes.join(", ")}
        {item.archived ? <> · <LocalText value="Archived" /></> : desk.canManage && <ArchiveDefinition id={item.id} kind="template" />}
      </li>)}</ul>
      {desk.canManage && desk.options.length > 0 && <details><summary><LocalText value="Add role template" /></summary>
        <Form method="post">
          <input type="hidden" name="intent" value="template" />
          <label><LocalText value="Template name" /><input name="title" required minLength={2} maxLength={100} /></label>
          <label><LocalText value="Base role" /><select name="base" defaultValue="Staff">
            {roles.map(role => <option key={role} value={role}><LocalText value={role} /></option>)}</select></label>
          <fieldset><legend><LocalText value="Module actions" /></legend>{desk.options.map(option =>
            <label key={option.capability}><input type="checkbox" name={"permission:" + option.capability} /> {option.module} · {actionName(option.capability)}</label>)}</fieldset>
          <button><LocalText value="Save role template" /></button>
        </Form>
      </details>}
    </article>

    <article className="card">
      <h2><LocalText value="Invite a user to this organization" /></h2>
      <p><Link to="/employee/invitations"><LocalText value="Staff invitations" /></Link></p>
      {desk.canManage && designations.length > 0 && <Form method="post">
        <input type="hidden" name="intent" value="invite" />
        <label><LocalText value="Email address" /><input name="email" type="email" maxLength={254} required /></label>
        <label><LocalText value="Job designation" /><select name="designation" required>{designations.map(item =>
          <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label><LocalText value="Branch or department" /><select name="unit"><option value=""><LocalText value="Organization only" /></option>
          {desk.units.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
        <button><LocalText value="Prepare membership invitation" /></button>
      </Form>}
      {!desk.canManage && <p><LocalText value="M04 must be active to provision users or permissions." /></p>}
    </article>

    <article className="card">
      <h2><LocalText value="Permission proposals" /></h2>
      {!desk.proposals.length && <p><LocalText value="No pending proposals." /></p>}
      {desk.proposals.map(item => <section key={item.id}>
        <h3>{item.email} · {item.request}</h3>
        <p>{item.scopes.join(", ")}</p>
        <p><LocalText value="Permission expiry" /> · <time dateTime={item.until}>{new Date(item.until).toUTCString()}</time></p>
        <p><LocalText value="Decision deadline" /> · <time dateTime={item.deadline}>{new Date(item.deadline).toUTCString()}</time></p>
        {desk.canManage && item.canReview && <Form method="post">
          <input type="hidden" name="intent" value="review" />
          <input type="hidden" name="proposal" value={item.id} />
          <button name="decision" value="approved"><LocalText value="Approve" /></button>
          <button name="decision" value="declined"><LocalText value="Decline" /></button>
        </Form>}
      </section>)}
    </article>

    <article className="card">
      <h2><LocalText value="Members and individual permissions" /></h2>
      {!desk.people.length && <p><LocalText value="No active ordinary members." /></p>}
      {desk.people.length > 0 && <label><LocalText value="Search members" />
        <input type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} /></label>}
      {desk.people.length > 0 && !members.length && <p role="status"><LocalText value="No matching members." /></p>}
      {members.map(person => <details key={person.id}>
        <summary>{person.email} · {person.designation ?? <LocalText value="No designation" />}</summary>
        {person.unit && <p>{desk.units.find(unit => unit.id === person.unit)?.name}</p>}
        <ul>{person.grants.map(grant => <li key={grant.capability}>
          {grant.capability}{grant.until && <> · <time dateTime={grant.until}>{grant.until.slice(0, 10)} UTC</time></>}
          {desk.canManage && grant.managed && <Form method="post">
            <input type="hidden" name="intent" value="revoke" />
            <input type="hidden" name="grant" value={grant.managed} />
            <label><LocalText value="Revocation reference" /><input name="proof" required minLength={4} maxLength={180} /></label>
            <button><LocalText value="Revoke permission" /></button>
          </Form>}
        </li>)}</ul>
        {desk.canManage && desk.options.length > 0 && <Form method="post" key={person.attempt}>
          <input type="hidden" name="intent" value="grant" />
          <input type="hidden" name="person" value={person.id} />
          <input type="hidden" name="attempt" value={person.attempt} />
          <label><LocalText value="Role template or individual action" /><select name="selection" required defaultValue="">
            <option disabled value=""><LocalText value="Select an action" /></option>
            <optgroup label="Role templates">{desk.templates.filter(template => !template.archived && template.scopes.every(scope => available.has(scope))).map(template =>
              <option key={template.id} value={"template:" + template.id}>{template.title}</option>)}</optgroup>
            <optgroup label="Individual actions">{desk.options.map(option =>
              <option key={option.capability} value={"scope:" + option.capability}>{option.module} · {actionName(option.capability)}</option>)}</optgroup>
          </select></label>
          <label><LocalText value="Access expires at midnight UTC" /><input type="date" name="ends" required /></label>
          <label><LocalText value="Approval reference" /><input name="proof" required minLength={4} maxLength={180} /></label>
          <button><LocalText value="Propose permissions" /></button>
        </Form>}
      </details>)}
    </article>
  </section>;
}
