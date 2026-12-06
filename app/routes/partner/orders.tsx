import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Options = {
  requests: { id: string; category: string; title: string }[];
  offers: {
    id: string;
    category: string;
    title: string;
    organization: string;
  }[];
};
type Milestone = {
  id: string;
  label: string;
  due: string;
  state: "planned" | "submitted" | "changes_requested" | "accepted";
  revision: number;
  history: { revision: number; state: string; note: string }[];
};
type Order = {
  category: string;
  milestones?: Milestone[];
  id: string;
  title: string;
  provider: string;
  status: string;
  scope: string | null;
  amount: string | null;
  currency: string | null;
  expires: string | null;
  delivery: string | null;
  mine: boolean;
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  if (params.org) {
    const access = await client.rpc("global_order_access", {
      target: params.org,
    });
    if (!access.data)
      throw data("Provider access required", { status: 403, headers });
  }
  const r = await client.rpc("global_orders", { target: params.org ?? null });
  if (r.error) throw data("Orders unavailable", { status: 503, headers });
  let options: Options = { requests: [], offers: [] };
  if (!params.org) {
    const q = await client.rpc("global_order_options");
    if (q.error)
      throw data("Service offers unavailable", { status: 503, headers });
    options = q.data as Options;
  }
  return data(
    { orders: r.data as Order[], org: params.org, options, draftId: crypto.randomUUID() },
    { headers },
  );
}
const id = z.uuid();
const command = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("milestone"), id, milestone: id,
    revision: z.coerce.number().int().min(0).max(2147483646),
    decision: z.enum(["planned", "submitted", "changes_requested", "accepted"]),
    detail: z.string().trim().min(4).max(180), due: z.iso.date().optional(),
  }),
  z.object({ intent: z.literal("open"), request: id, offer: id }),
  z.object({
    intent: z.literal("quote"),
    id,
    details: z.string().trim().min(10).max(2000),
    price: z.string().regex(/^[0-9]{1,14}(\.[0-9]{1,2})?$/),
    unit: z.string().regex(/^[A-Z]{3}$/),
    expiry: z.iso.date(),
  }),
  z.object({
    intent: z.literal("step"),
    id,
    next: z.enum(["accepted", "delivered", "completed", "disputed"]),
    reference: z.string().trim().min(4).max(180).optional(),
  }),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const fields = await posted(request);
  const { client, headers } = await member(request);
  const input = command.safeParse(fields);
  if (!input.success)
    return data(
      { message: "Check the quotation or selected service." },
      { status: 400, headers },
    );
  const x = input.data;
  if (x.intent === "milestone") {
    const { error } = await client.rpc("global_delivery_milestone", {
      target: params.org ?? null, item: x.id, milestone_id: x.milestone,
      expected: x.revision, decision: x.decision, detail: x.detail, due_date: x.due ?? null,
    });
    return data({ message: error ? "The milestone could not be updated. Check the order and its latest revision." : "Milestone recorded." },
      { status: error ? 409 : 200, headers });
  }
  const result =
    x.intent === "open"
      ? await client.rpc("global_order_open", {
          request_ref: x.request,
          offer: x.offer,
        })
      : x.intent === "step"
        ? await client.rpc("global_order_step", {
            item: x.id,
            next_status: x.next,
            evidence_ref: x.reference ?? null,
          })
        : await client.rpc("global_order_quote", {
            target: params.org,
            item: x.id,
            details: x.details,
            price: x.price,
            unit: x.unit,
            expires: x.expiry + "T00:00:00Z",
          });
  return data(
    {
      message: result.error
        ? "Operation unavailable. Check the order state and agreement expiry."
        : "Order updated.",
    },
    { status: result.error ? 409 : 200, headers },
  );
}
export default function Orders() {
  const { orders, options, org, draftId } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to={org ? "/workspace" : "/track"}>← Workspace</Link>
      <h1>{org ? "Provider orders" : "My service orders"}</h1>
      {result && <p role="status">{result.message}</p>}
      {options.requests.map((r) => {
        const offers = options.offers.filter((f) => f.category === r.category);
        return (
          <article className="card" key={r.id}>
            <h3>{r.title}</h3>
            {offers.length ? (
              <Form method="post">
                <input type="hidden" name="intent" value="open" />
                <input type="hidden" name="request" value={r.id} />
                <label>
                  Select a provider
                  <select name="offer">
                    {offers.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.organization} · {f.title}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="button">Request quotation</button>
              </Form>
            ) : (
              <p>No approved provider offer available.</p>
            )}
          </article>
        );
      })}
      {!orders.length && <p>No service orders yet.</p>}
      {orders.map((o) => (
        <article className="card" key={o.id}>
          <h3>{o.title}</h3>
          <p>
            {o.provider} · {o.status}
          </p>
          {o.scope && (
            <p>
              {o.scope} · {o.currency} {o.amount} · Expires {o.expires}
            </p>
          )}
          {o.delivery && <p>Delivery receipt · {o.delivery}</p>}
          {o.category === "digital" && <DeliveryMilestones order={o} provider={Boolean(org) && !o.mine} customer={!org && o.mine} draftId={draftId} />}
          {org && o.status === "requested" && (
            <Form method="post">
              <input type="hidden" name="intent" value="quote" />
              <input type="hidden" name="id" value={o.id} />
              <label>
                Scope, itinerary or deliverables
                <textarea
                  name="details"
                  minLength={10}
                  maxLength={2000}
                  required
                />
              </label>
              <label>
                Quotation amount
                <input name="price" inputMode="decimal" required />
              </label>
              <label>
                Currency code
                <input name="unit" minLength={3} maxLength={3} required />
              </label>
              <label>
                Valid until (UTC)
                <input name="expiry" type="date" required />
              </label>
              <button>Issue quotation</button>
            </Form>
          )}
          {((!org &&
            o.mine &&
            ["quoted", "accepted", "delivered"].includes(o.status)) ||
            (org && !o.mine && o.status === "accepted" && (o.milestones ?? []).every((m) => m.state === "accepted"))) && (
            <Form method="post">
              <input type="hidden" name="intent" value="step" />
              <input type="hidden" name="id" value={o.id} />
              {org ? (
                <>
                  <label>
                    Delivery receipt reference
                    <input
                      name="reference"
                      required
                      minLength={4}
                      maxLength={180}
                    />
                  </label>
                  <button name="next" value="delivered">
                    Record delivery
                  </button>
                </>
              ) : (
                <>
                  {o.status === "quoted" && (
                    <button name="next" value="accepted">
                      Accept quotation
                    </button>
                  )}
                  {o.status === "delivered" && (
                    <button name="next" value="completed">
                      Accept delivery
                    </button>
                  )}
                  {o.status !== "quoted" && (
                    <button name="next" value="disputed">
                      Dispute order
                    </button>
                  )}
                </>
              )}
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
function DeliveryMilestones({order, provider, customer, draftId}: {order: Order; provider: boolean; customer: boolean; draftId: string}) {
  const planning = provider && order.status === "requested";
  const milestones = order.milestones ?? [];
  if (!planning && !milestones.length) return null;
  return <section aria-label="Delivery milestones">
    <h4>Delivery milestones</h4>
    {milestones.map((m) => <section key={m.id} aria-label={m.label}>
      <p><strong>{m.label}</strong> · Due {m.due} · {m.state.replaceAll("_", " ")}</p>
      {!!m.history.length && <ol>{m.history.map((h) => <li key={h.revision}>{h.state.replaceAll("_", " ")} · {h.note}</li>)}</ol>}
      {order.status === "accepted" && ((provider && ["planned","changes_requested"].includes(m.state)) || (customer && m.state === "submitted")) &&
        <Form method="post">
          <input type="hidden" name="intent" value="milestone" />
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="milestone" value={m.id} />
          <input type="hidden" name="revision" value={m.revision} />
          <label>{provider ? "Deliverable reference" : "Review note or receipt"}<input name="detail" minLength={4} maxLength={180} required /></label>
          {provider ? <button name="decision" value="submitted">Submit for review</button> :
            <><button name="decision" value="accepted">Accept milestone</button><button name="decision" value="changes_requested">Request correction</button></>}
        </Form>}
    </section>)}
    {planning && <Form method="post">
      <input type="hidden" name="intent" value="milestone" />
      <input type="hidden" name="id" value={order.id} />
      <input type="hidden" name="milestone" value={draftId} />
      <input type="hidden" name="revision" value="0" />
      <label>Deliverable<input name="detail" minLength={4} maxLength={180} required /></label>
      <label>Due date<input type="date" name="due" required /></label>
      <button name="decision" value="planned">Add milestone to quotation</button>
    </Form>}
  </section>;
}
