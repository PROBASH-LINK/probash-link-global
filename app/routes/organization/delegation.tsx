import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

const roles=["Organization Admin","Manager","Officer","Staff","Business Partner","Representative","Client"] as const;
type Receipt={id:string;employee:string;base:string;permissions:string[];effective:string[];expires:string;state:string;revoke:boolean};
type Desk = {
  options: string[];
  employees: { id: string; name: string | null }[];
  issued: { employee: string; permission: string; expiry: string }[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_delegation_desk", { target: params.org });
  if (r.error) throw data("Delegated permissions unavailable", { headers, status: r.error.code === "42501" ? 403 : 503 });
  const saved=await client.rpc("global_role_receipts",{target:params.org});
  if(saved.error && saved.error.code!=="PGRST202")throw data("Role assignments unavailable.",{headers,status:503});
  return data({ desk: r.data as Desk, org: params.org, attempt:randomUUID(), receipts:(saved.data??[]) as Receipt[] }, { headers });
}
const input = z.object({ employee: z.uuid(), capability: z.enum(["crm.assigned","crm.unit_view","assistant.use","attendance.record"]),
  intent: z.enum(["issue","revoke"]), expiry: z.iso.date().optional() });
export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const fields=await posted(request);
  if(fields.intent==="role_issue" || fields.intent==="role_revoke"){
    const command=z.discriminatedUnion("intent",[
      z.object({intent:z.literal("role_issue"),employee:z.uuid(),attempt:z.uuid(),role:z.enum(roles),expiry:z.iso.date(),proof:z.string().trim().min(4).max(180)}),
      z.object({intent:z.literal("role_revoke"),id:z.uuid(),proof:z.string().trim().min(4).max(180)})
    ]).safeParse(fields);
    if(!command.success)return data({message:"Check the role, expiry and approval reference."},{headers,status:400});
    const v=command.data;
    const scopes=Object.keys(fields).filter(k=>k.startsWith("grant_") && fields[k]==="yes").map(k=>k.slice(6));
    const result=v.intent==="role_issue"?await client.rpc("global_role_assign",{target:params.org,person:v.employee,attempt:v.attempt,role_name:v.role,scopes,until_at:v.expiry+"T00:00:00Z",proof:v.proof}):
      await client.rpc("global_role_revoke",{target:params.org,item:v.id,proof:v.proof});
    return data({message:result.error?"Role change unavailable. Check MFA, delegation limits and existing permissions.":"Role decision recorded."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
  }
  const x = input.safeParse(fields);
  if (!x.success || !z.uuid().safeParse(params.org).success || (x.data.intent === "issue" && !x.data.expiry))
    return data({ message: "Check the employee, permission and expiry." }, { headers, status: 400 });
  const args = { target: params.org, employee: x.data.employee, capability: x.data.capability };
  const r = x.data.intent === "issue"
    ? await client.rpc("global_delegate_scope", { ...args, valid_until: x.data.expiry + "T00:00:00Z" })
    : await client.rpc("global_revoke_scope", args);
  return data({ message: r.error ? "Permission unchanged. Check your scope, existing grants and expiry." : "Permissions updated." },
    { headers, status: r.error ? (r.error.code === "42501" ? 403 : 409) : 200 });
}
export default function Delegation() {
  const operationalLabel = useLabel();
  const { desk, org, attempt, receipts } = useLoaderData<typeof loader>(), result = useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={"/organization/" + org}><LocalText value={"← Organization workspace"} /></Link>
    <h1><LocalText value={"Delegated permissions"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.options.length > 0 && desk.employees.length > 0 ? <Form method="post">
      <input type="hidden" name="intent" value="issue" />
      <label><LocalText value={"Employee"} /><select name="employee" required>{desk.employees.map(p => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}</select></label>
      <label><LocalText value={"Permission"} /><select name="capability" required>{desk.options.map(p => <option key={p}>{p}</option>)}</select></label>
      <label><LocalText value={"Access ends at midnight UTC on"} /><input type="date" name="expiry" required /></label>
      <button><LocalText value={"Grant temporary access"} /></button>
    </Form> : <p><LocalText value={"No eligible employee or permission is available."} /></p>}
    <h2><LocalText value={"Organization roles"} /></h2>
    {desk.employees.length>0 && <details><summary><LocalText value={"Assign a time-limited role"} /></summary><Form method="post">
      <input type="hidden" name="intent" value="role_issue"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Member"} /><select name="employee">{desk.employees.map(p=><option key={p.id} value={p.id}>{p.name??p.id}</option>)}</select></label>
      <label><LocalText value={"Base role"} /><select name="role">{roles.map(r=><option key={r}>{r}</option>)}</select></label>
      <fieldset><legend><LocalText value={"Permissions included with this assignment"} /></legend>{desk.options.map(cap=><label key={cap}><input type="checkbox" name={"grant_"+cap} value="yes"/>{cap}</label>)}</fieldset>
      <label><LocalText value={"Authority reference"} /><input name="proof" required minLength={4} maxLength={180}/></label><label><LocalText value={"Expires at midnight UTC on"} /><input type="date" name="expiry" required/></label>
      <button><LocalText value={"Issue role and selected permissions"} /></button></Form></details>}
    {receipts.map(r=><article className="card" key={r.id}><h3>{r.base} · <WorkflowState value={r.state} /></h3><p>{desk.employees.find(p=>p.id===r.employee)?.name??r.employee} · {r.expires}</p>
      <p><LocalText value={"Issued permissions ·"} /> {r.permissions.join(", ")||operationalLabel("None")}</p><p><LocalText value={"Current permissions from this role ·"} /> {r.effective.join(", ")||operationalLabel("None")}</p>
      {r.revoke && <Form method="post"><input type="hidden" name="intent" value="role_revoke"/><input type="hidden" name="id" value={r.id}/>
        <label><LocalText value={"Revocation reference"} /><input name="proof" required minLength={4} maxLength={180}/></label><button><LocalText value={"Revoke this role"} /></button></Form>}</article>)}
    <h2><LocalText value={"Access you issued"} /></h2>
    {!desk.issued.length && <p><LocalText value={"No delegated permissions."} /></p>}
    {desk.issued.map(g => <Form key={g.employee+g.permission} method="post">
      <p>{desk.employees.find(p => p.id===g.employee)?.name || g.employee} · {g.permission} <LocalText value={"· Expires"} /> {g.expiry}</p>
      <input type="hidden" name="intent" value="revoke" /><input type="hidden" name="employee" value={g.employee} />
      <input type="hidden" name="capability" value={g.permission} /><button><LocalText value={"Revoke permission"} /></button>
    </Form>)}
  </section>;
}
