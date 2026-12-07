import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { Form, Link, data, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type RequestRow = {
  id: string; kind: "leave" | "overtime"; decision: string | null; reason: string;
  note: string | null; canReview: boolean; approvedSeconds: number | null; claimedSeconds: number | null;
};
type Shift = {
  id: string; duty: string; employee: string; starts: string; ends: string; canLeave: boolean;
  intervals: {id: string; starts: string; ends: string}[]; requests: RequestRow[];
};
const proof = z.string().trim().min(4).max(180);
const requestForm = z.discriminatedUnion("intent", [
  z.object({intent: z.literal("leave"), shift: z.uuid(), attempt: z.uuid(), proof}),
  z.object({intent: z.literal("overtime"), shift: z.uuid(), interval: z.uuid(), attempt: z.uuid(), proof}),
  z.object({intent: z.literal("review"), item: z.uuid(), choice: z.enum(["approved","declined"]), proof}),
]);
export async function loader({request, params}: LoaderFunctionArgs) {
  const {client, headers} = await member(request);
  const now = new Date();
  now.setUTCDate(now.getUTCDate() - (now.getUTCDay() + 6) % 7);
  const start = new URL(request.url).searchParams.get("from") ?? now.toISOString().slice(0,10);
  if (!z.iso.date().safeParse(start).success) throw data("Invalid week.", {status: 400, headers});
  const result = await client.rpc("global_shift_requests_desk", {target: params.org, period_start: start + "T00:00:00Z"});
  if (result.error) throw data("Leave and overtime unavailable.", {status: result.error.code === "42501" ? 403 : 503, headers});
  return data({shifts: result.data as Shift[], start, org: params.org, attempt: randomUUID()}, {headers});
}
export async function action({request, params}: ActionFunctionArgs) {
  const {client, headers} = await member(request);
  const form = requestForm.safeParse(await posted(request));
  if (!form.success) return data({message: "Check the request and evidence."}, {status: 400, headers});
  const x = form.data;
  const result = x.intent === "review"
    ? await client.rpc("global_shift_decide", {target: params.org, item: x.item, choice: x.choice, evidence: x.proof})
    : await client.rpc("global_shift_request", {target: params.org, shift_item: x.shift, attempt: x.attempt, operation: x.intent,
        interval_item: x.intent === "overtime" ? x.interval : null, evidence: x.proof});
  if (result.error) return data({message: "Unable to save. Check the shift, latest attendance and review authority."}, {headers, status: result.error.code === "42501" ? 403 : 409});
  return data({message: x.intent === "review" ? "Decision recorded." : "Request submitted."}, {headers});
}
const utc = (stamp: string) => new Date(stamp).toUTCString();
function Evidence({label}: {label: string}) {
  return <label>{label}<input name="proof" minLength={4} maxLength={180} required /></label>;
}
export default function ShiftRequests() {
  const operationalLabel = useLabel();
  const {shifts, start, org, attempt} = useLoaderData<typeof loader>();
  const response = useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Leave and overtime"} /></h1>
    {response && <p role="status">{operationalLabel(response.message ?? "")}</p>}
    <Form method="get"><label><LocalText value={"Seven days starting (UTC)"} /><input type="date" name="from" defaultValue={start} required /></label><button><LocalText value={"Show week"} /></button></Form>
    {!shifts.length && <p><LocalText value={"No shifts or requests in this week."} /></p>}
    {shifts.map(s => <article className="card" key={s.id}><h2>{s.duty}</h2><p>{utc(s.starts)} <LocalText value={"to"} /> {utc(s.ends)}</p><p><LocalText value={"Employee ·"} /> {s.employee}</p>
      {s.requests.some(r => r.kind === "leave" && r.decision === "approved") && <strong><LocalText value={"Approved leave for this shift"} /></strong>}
      {s.canLeave && <details><summary><LocalText value={"Request leave"} /></summary><Form method="post"><input type="hidden" name="intent" value="leave" />
        <input type="hidden" name="shift" value={s.id} /><input type="hidden" name="attempt" value={attempt} />
        <Evidence label="Leave request reference" /><button><LocalText value={"Submit leave request"} /></button></Form></details>}
      {s.intervals.length > 0 && <details><summary><LocalText value={"Claim overtime"} /></summary><Form method="post"><input type="hidden" name="intent" value="overtime" />
        <input type="hidden" name="shift" value={s.id} /><input type="hidden" name="attempt" value={attempt} />
        <label><LocalText value={"Attendance interval"} /><select name="interval" required>{s.intervals.map(h => <option key={h.id} value={h.id}>{utc(h.starts)} <LocalText value={"to"} /> {utc(h.ends)}</option>)}</select></label>
        <Evidence label="Overtime evidence reference" /><button><LocalText value={"Submit overtime claim"} /></button></Form></details>}
      {s.requests.map(r => <section key={r.id}><h3>{r.kind === "leave" ? operationalLabel("Leave") : operationalLabel("Overtime")} · {r.decision ?? operationalLabel("pending")}</h3><p>{r.reason}</p>
        {r.note && <p><LocalText value={"Review ·"} /> {r.note}</p>}
        {r.claimedSeconds !== null && <p><LocalText value={"Claimed ·"} /> {r.claimedSeconds / 60} <LocalText value={"minutes"} /></p>}
        {r.kind === "overtime" && r.decision === "approved" && <p>{r.approvedSeconds === null ? operationalLabel("Attendance changed. A new overtime review is required for payroll.") : operationalLabel("Authorized for payroll · ") + r.approvedSeconds / 60 + operationalLabel(" minutes")}</p>}
        {r.canReview && <Form method="post"><input type="hidden" name="intent" value="review" /><input type="hidden" name="item" value={r.id} />
          <Evidence label="Review decision reference" /><button name="choice" value="approved"><LocalText value={"Approve"} /></button><button name="choice" value="declined"><LocalText value={"Decline"} /></button></Form>}</section>)}
    </article>)}</section>;
}
