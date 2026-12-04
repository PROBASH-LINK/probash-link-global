import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Desk = {
  options: string[];
  employees: { id: string; name: string | null }[];
  issued: { employee: string; permission: string; expiry: string }[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_delegation_desk", { target: params.org });
  if (r.error) throw data("Delegated permissions unavailable", { headers, status: r.error.code === "42501" ? 403 : 503 });
  return data({ desk: r.data as Desk, org: params.org }, { headers });
}
const input = z.object({ employee: z.uuid(), capability: z.enum(["crm.assigned","crm.unit_view","assistant.use","attendance.record"]),
  intent: z.enum(["issue","revoke"]), expiry: z.iso.date().optional() });
export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const x = input.safeParse(await posted(request));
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
  const { desk, org } = useLoaderData<typeof loader>(), result = useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={"/organization/" + org}>← Organization workspace</Link>
    <h1>Delegated permissions</h1>
    {result && <p role="status">{result.message}</p>}
    {desk.options.length > 0 && desk.employees.length > 0 ? <Form method="post">
      <input type="hidden" name="intent" value="issue" />
      <label>Employee<select name="employee" required>{desk.employees.map(p => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}</select></label>
      <label>Permission<select name="capability" required>{desk.options.map(p => <option key={p}>{p}</option>)}</select></label>
      <label>Access ends at midnight UTC on<input type="date" name="expiry" required /></label>
      <button>Grant temporary access</button>
    </Form> : <p>No eligible employee or permission is available.</p>}
    <h2>Access you issued</h2>
    {!desk.issued.length && <p>No delegated permissions.</p>}
    {desk.issued.map(g => <Form key={g.employee+g.permission} method="post">
      <p>{desk.employees.find(p => p.id===g.employee)?.name || g.employee} · {g.permission} · Expires {g.expiry}</p>
      <input type="hidden" name="intent" value="revoke" /><input type="hidden" name="employee" value={g.employee} />
      <input type="hidden" name="capability" value={g.permission} /><button>Revoke permission</button>
    </Form>)}
  </section>;
}
