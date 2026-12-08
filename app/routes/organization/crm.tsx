import { useLabel, useText, LocalText, WorkflowState } from "../../components/Language";
import { AvailabilityAssistant } from "../../components/AvailabilityAssistant";
import {
  Form,
  Link,
  data,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Lead = {
  id: string;
  reference: string;
  title: string;
  mine: boolean;
  assigned: boolean;
  status: string;
};
type Inbox = {
  manager: boolean;
  worker: boolean;
  accepting: boolean;
  leads: Lead[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_crm_queue", { target: params.org });
  const unit = await client.rpc("global_unit_crm_summary", { target: params.org });
  if (unit.error && !["42501", "PGRST202"].includes(unit.error.code))
    throw data("Branch workload unavailable", { headers, status: 503 });
  if (r.error && (r.error.code !== "42501" || unit.error))
    throw data("CRM unavailable", { headers, status: r.error.code === "42501" ? 403 : 503 });
  const inbox: Inbox = r.data ?? { manager: false, worker: false, accepting: false, leads: [] };
  const campaign=inbox.manager ? await client.rpc("global_campaign_access",{target:params.org}) : null;
  const routing = inbox.manager ? await client.rpc("global_central_crm_access") : null;
  const assistant = inbox.worker ? await client.rpc("global_assistant_access", { target: params.org }) : null;
  const assignedNewOnly = inbox.worker && new URL(request.url).searchParams.get("view") === "assigned-new";
  return data({ ...inbox, campaign:campaign?.data===true, assistant: assistant?.data === true, routing: routing?.data === true,
    assignedNewOnly, leads: assignedNewOnly ? inbox.leads.filter(lead => lead.mine && lead.status === "new") : inbox.leads,
    unitSummary: unit.error ? null : unit.data as { name: string; status: string; count: number }[] }, { headers });
}
const command = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("assign_waiting"), id: z.uuid() }),
  z.object({
    intent: z.literal("central"),
    channel: z.enum(["phone", "web", "whatsapp", "facebook"]),
    reference: z.string().trim().min(4).max(100),
    title: z.string().trim().min(4).max(140),
    consent: z.literal("yes"),
  }),
  z.object({ intent:z.literal("assistant_brief"),tool:z.enum(["own_leads","own_deadlines"]) }),
  z.object({ intent: z.literal("assistant_availability"), previous: z.enum(["yes", "no"]), accepting: z.enum(["yes", "no"]) }),
  z.object({
    intent: z.literal("availability"),
    accepting: z.enum(["yes", "no"]),
  }),
  z.object({
    intent: z.literal("intake"),
    reference: z.string().trim().min(4).max(100),
    title: z.string().trim().min(4).max(140),
  }),
  z.object({
    intent: z.literal("progress"),
    id: z.uuid(),
    expected: z.enum(["new", "contacted", "qualified"]),
    status: z.enum(["contacted", "qualified", "closed"]),
  }),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const input = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success)
    return data({ message: "Check your entry." }, { headers, status: 400 });
  const x = input.data,
    target = params.org;
  if (x.intent === "assign_waiting") {
    const result = await client.rpc("global_assign_waiting_lead", {target, item:x.id});
    if (result.error) return data({message:"Assignment unavailable. Refresh your inbox."},{headers,status:409});
    return data({message:result.data ? "This enquiry has a handler." : "No eligible employee is accepting enquiries yet."},{headers});
  }
  if(x.intent==="assistant_brief"){
    const r=await client.rpc("global_assistant_brief",{target,tool:x.tool});
    if(r.error)return data({message:"This information or service is unavailable to your account in this organization."},{headers,status:r.error.code==="42501"?403:503});
    const counts=Object.entries(r.data.counts as Record<string,number>);
    const names:Record<string,string>={overdue:"মেয়াদ পেরিয়েছে",today:"আজ",next_seven_days:"পরবর্তী সাত দিন"};
    const summary=counts.map(([label,total])=>(names[label]??label)+" "+total).join(" · ");
    return data({message:r.data.day+" UTC · "+(summary || "আপনার নামে কোনো লিড নেই।")},{headers});
  }
  if (x.intent === "assistant_availability") {
    const wanted = x.accepting === "yes";
    const change = await client.rpc("global_assistant_availability", { target, expected: x.previous === "yes", accepting: wanted });
    if (change.error) return data({ message: "The assistant could not update your availability." },
      { headers, status: change.error.code === "42501" ? 403 : 409 });
    const state = await client.rpc("global_assistant_status", { target });
    if (state.error || state.data !== wanted) return data({ message: "Refresh to check your current availability." }, { headers, status: 409 });
    return data({ message: wanted ? "You are accepting leads." : "New assignments paused." }, { headers });
  }
  if (x.intent === "central") {
    const routed = await client.rpc("global_central_crm", {
      channel_name: x.channel, source_ref: x.reference, subject_text: x.title, consent: true,
    });
    if (routed.error) {
      const unavailable = routed.error.code === "P0002";
      return data({ message: unavailable ? "No eligible team is accepting leads. Retry with the same reference." : "Central routing unavailable." },
        { headers, status: routed.error.code === "42501" ? 403 : 409 });
    }
    return data({ message: "Routed lead reference: " + routed.data }, { headers });
  }
  const result =
    x.intent === "availability"
      ? await client.rpc("global_crm_availability", {
          target,
          accepting_work: x.accepting === "yes",
        })
      : x.intent === "intake"
        ? await client.rpc("global_crm_intake", {
            target,
            source_reference: x.reference,
            title: x.title,
          })
        : await client.rpc("global_crm_progress", {
            target,
            lead_id: x.id,
            expected: x.expected,
            next_status: x.status,
          });
  return data(
    {
      message: result.error
        ? "Operation unavailable. Refresh your inbox."
        : "Saved.",
    },
    { headers, status: result.error ? 409 : 200 },
  );
}
export default function CRM() {
  const operationalLabel = useLabel();
  const t = useText();
  const q = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace"><LocalText value={"← My workspaces"} /></Link>
      <h1><LocalText value={"Lead inbox"} /></h1>
      {(q.worker || q.manager) && <Link to="../conversations" relative="path"><LocalText value={"WhatsApp conversations"} /></Link>}
      {q.campaign && <Link to="../campaigns" relative="path"><LocalText value={"Campaigns and attribution"} /></Link>}
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      {q.assistant && <AvailabilityAssistant accepting={q.accepting} />}
      {q.assistant && <Link to="../assistant" relative="path"><LocalText value={"Model-assisted availability requests"} /></Link>}
      {q.worker && (
        <Form method="post">
          <input type="hidden" name="intent" value="availability" />
          <input
            type="hidden"
            name="accepting"
            value={q.accepting ? "no" : "yes"}
          />
          <p>
            {q.accepting
              ? operationalLabel("Available for new leads")
              : operationalLabel("Unavailable for new leads")}
          </p>
          <button className="button">
            {q.accepting ? operationalLabel("Pause assignments") : operationalLabel("Accept assignments")}
          </button>
        </Form>
      )}
      {q.routing && (
        <Form method="post">
          <h2><LocalText value={"Route a central enquiry"} /></h2>
          <input type="hidden" name="intent" value="central" />
          <label><LocalText value={"Source channel"} />
            <select name="channel">
              <option value="phone"><LocalText value={"Phone"} /></option><option value="web"><LocalText value={"Website"} /></option>
              <option value="whatsapp"><LocalText value={"WhatsApp"} /></option><option value="facebook"><LocalText value={"Facebook"} /></option>
            </select>
          </label>
          <label><LocalText value={"Original enquiry reference"} /><input name="reference" required minLength={4} maxLength={100} /></label>
          <label><LocalText value={"Subject"} /><input name="title" required minLength={4} maxLength={140} /></label>
          <label><input type="checkbox" name="consent" value="yes" required /> <LocalText value={"The enquirer agreed to referral to an eligible organization."} /></label>
          <button className="button"><LocalText value={"Route to an available team"} /></button>
        </Form>
      )}
      {q.manager && (
        <Form method="post">
          <h2><LocalText value={"Record an enquiry"} /></h2>
          <input type="hidden" name="intent" value="intake" />
          <label>
            <LocalText value={"Source reference"} />
            <input name="reference" minLength={4} maxLength={100} required />
          </label>
          <label>
            <LocalText value={"Subject"} />
            <input name="title" minLength={4} maxLength={140} required />
          </label>
          <button className="button"><LocalText value={"Save enquiry"} /></button>
        </Form>
      )}
      {q.unitSummary && <section>
        <h2><LocalText value={"Assigned unit workload"} /></h2>
        {!q.unitSummary.length ? <p><LocalText value={"No enquiries recorded for your assigned unit."} /></p> : (
          <table><thead><tr><th><LocalText value={"Unit"} /></th><th><LocalText value={"Status"} /></th><th><LocalText value={"Enquiries"} /></th></tr></thead>
            <tbody>{q.unitSummary.map((row, index) => <tr key={index}>
              <td>{row.name}</td><td><WorkflowState value={row.status} /></td><td>{row.count}</td>
            </tr>)}</tbody>
          </table>
        )}
      </section>}
      {(q.worker || q.manager) && <h2>{q.assignedNewOnly
        ? t("New enquiries assigned to you", "আপনাকে বরাদ্দ করা নতুন অনুসন্ধান", "استفسارات جديدة مسندة إليك")
        : operationalLabel("Leads")}</h2>}
      {q.assignedNewOnly && <Link to=".">{t("Show all available leads", "উপলভ্য সব লিড দেখুন", "عرض جميع العملاء المحتملين المتاحين")}</Link>}
      {(q.worker || q.manager) && q.leads.length === 0 && <p><LocalText value={"No leads available."} /></p>}
      {q.leads.map((l) => (
        <article key={l.id} className="card">
          <small>{l.reference}</small>
          <h3>{l.title}</h3>
          <p>
            <WorkflowState value={l.status} /> ·{" "}
            {l.mine
              ? operationalLabel("Assigned to you")
              : l.assigned
                ? operationalLabel("Assigned")
                : operationalLabel("Awaiting assignment")}
          </p>
          {q.manager && !l.assigned && l.status === "new" && <Form method="post"><input name="intent" type="hidden" value="assign_waiting"/><input name="id" type="hidden" value={l.id}/><button><LocalText value={"Assign available employee"} /></button></Form>}
          {q.worker && l.mine && l.status !== "closed" && (
            <Form method="post">
              <input type="hidden" name="intent" value="progress" />
              <input type="hidden" name="id" value={l.id} />
              <input type="hidden" name="expected" value={l.status} />
              <label>
                <LocalText value={"Next status"} />
                <select name="status">
                  {(l.status === "new"
                    ? ["contacted"]
                    : l.status === "contacted"
                      ? ["qualified", "closed"]
                      : ["closed"]
                  ).map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <button className="button"><LocalText value={"Update lead"} /></button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
