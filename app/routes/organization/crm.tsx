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
  if (r.error)
    throw data("CRM unavailable", {
      headers,
      status: r.error.code === "42501" ? 403 : 503,
    });
  const routing = await client.rpc("global_central_crm_access");
  return data({ ...r.data as Inbox, routing: routing.data === true }, { headers });
}
const command = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("central"),
    channel: z.enum(["phone", "web", "whatsapp", "facebook"]),
    reference: z.string().trim().min(4).max(100),
    title: z.string().trim().min(4).max(140),
    consent: z.literal("yes"),
  }),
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
  const q = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace">← My workspaces</Link>
      <h1>Lead inbox</h1>
      {result && <p role="status">{result.message}</p>}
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
              ? "Available for new leads"
              : "Unavailable for new leads"}
          </p>
          <button className="button">
            {q.accepting ? "Pause assignments" : "Accept assignments"}
          </button>
        </Form>
      )}
      {q.routing && (
        <Form method="post">
          <h2>Route a central enquiry</h2>
          <input type="hidden" name="intent" value="central" />
          <label>Source channel
            <select name="channel">
              <option value="phone">Phone</option><option value="web">Website</option>
              <option value="whatsapp">WhatsApp</option><option value="facebook">Facebook</option>
            </select>
          </label>
          <label>Original enquiry reference<input name="reference" required minLength={4} maxLength={100} /></label>
          <label>Subject<input name="title" required minLength={4} maxLength={140} /></label>
          <label><input type="checkbox" name="consent" value="yes" required /> The enquirer agreed to referral to an eligible organization.</label>
          <button className="button">Route to an available team</button>
        </Form>
      )}
      {q.manager && (
        <Form method="post">
          <h2>Record an enquiry</h2>
          <input type="hidden" name="intent" value="intake" />
          <label>
            Source reference
            <input name="reference" minLength={4} maxLength={100} required />
          </label>
          <label>
            Subject
            <input name="title" minLength={4} maxLength={140} required />
          </label>
          <button className="button">Save enquiry</button>
        </Form>
      )}
      <h2>Leads</h2>
      {q.leads.length === 0 && <p>No leads available.</p>}
      {q.leads.map((l) => (
        <article key={l.id} className="card">
          <small>{l.reference}</small>
          <h3>{l.title}</h3>
          <p>
            {l.status} ·{" "}
            {l.mine
              ? "Assigned to you"
              : l.assigned
                ? "Assigned"
                : "Awaiting assignment"}
          </p>
          {l.mine && l.status !== "closed" && (
            <Form method="post">
              <input type="hidden" name="intent" value="progress" />
              <input type="hidden" name="id" value={l.id} />
              <input type="hidden" name="expected" value={l.status} />
              <label>
                Next status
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
              <button className="button">Update lead</button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
