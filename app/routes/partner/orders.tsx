import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { MarketplaceInvoice, type Invoice } from "../../components/MarketplaceInvoice";
import { OrderDispute, type Dispute } from "../../components/OrderDispute";
import TicketItinerary, { type Itinerary } from "../../components/TicketItinerary";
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
type OrderChange = {
  id: string; beforeScope: string; scope: string; beforePrice: string; price: string; currency: string;
  reason: string; expires: string; milestone: string | null; beforeDue: string | null; due: string | null;
  mine: boolean; state: string; receipt: string | null;
};
type Order = {
  changes?: OrderChange[];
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
  const orders = r.data as Order[];
  const bills=orders.some(o=>o.status==="completed") ? await client.rpc("global_order_invoice_desk",{target:params.org ?? null,finance:false}) : null;
  if(bills?.error) throw data("Invoices unavailable.",{headers,status:503});
  const disputes = orders.length ? await client.rpc("global_order_disputes",{target:params.org ?? null,review_desk:false}) : null;
  if(disputes?.error) throw data("Order dispute records unavailable.",{headers,status:503});
  const travel = orders.some((order) => ["ticketing","travel"].includes(order.category))
    ? await client.rpc("global_ticket_itineraries",{target:params.org ?? null}) : null;
  const tourAccess = params.org
    ? await client.rpc("global_tour_access", { target: params.org })
    : orders.some(order => order.category === "travel") ? await client.rpc("global_tour_catalog") : null;
  const lockedTours = !params.org && tourAccess && !tourAccess.error
    ? await client.rpc("global_tour_order_locks", { target: null }) : null;
  const tourLocks = Array.isArray(lockedTours?.data) ? lockedTours.data as string[] : [];
  const tours = Boolean(tourAccess && !tourAccess.error && (params.org ? tourAccess.data === true : Array.isArray(tourAccess.data)));
  const itineraries = Object.fromEntries(((travel?.data ?? []) as Itinerary[]).map((i) => [i.order,i]));
  let options: Options = { requests: [], offers: [] };
  if (!params.org) {
    const q = await client.rpc("global_order_options");
    if (q.error)
      throw data("Service offers unavailable", { status: 503, headers });
    options = q.data as Options;
  }
  return data(
    { orders, tours, tourLocks, bills:(bills?.data ?? []) as Invoice[], disputes:(disputes?.data ?? []) as Dispute[], itineraries, itineraryError:Boolean(travel?.error), org: params.org, options, draftId: crypto.randomUUID() },
    { headers },
  );
}
const id = z.uuid();
const utcInput = z.iso.datetime({local:true}).regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/);
const command = z.discriminatedUnion("intent", [
  z.object({intent:z.literal("invoice"),id,invoice:z.string().trim().min(4).max(140),supplier:z.string().trim().min(2).max(140),
    bill:z.string().trim().min(4).max(140),policy:id}),
  z.object({intent:z.literal("dispute_file"),id,attempt:id,reason:z.string().trim().min(10).max(1200),proof:z.string().trim().min(4).max(180)}),
  z.object({intent:z.literal("dispute_decide"),id,operation:z.literal("respond"),proof:z.string().trim().min(4).max(400)}),
  z.object({intent:z.literal("ticket"),id,attempt:id,traveler:z.string().trim().min(2).max(80),supplier:z.string().trim().min(2).max(100),
    booking:z.string().trim().regex(/^[a-z0-9]{5,12}$/i),ticket:z.string().trim().min(4).max(60),flight:z.string().trim().min(3).max(12),
    origin:z.string().trim().regex(/^[a-z]{3}$/i),destination:z.string().trim().regex(/^[a-z]{3}$/i),departs:utcInput,arrives:utcInput,proof:z.string().trim().min(4).max(140)}),
  z.object({intent:z.literal("change_propose"),id,attempt:id,terms:z.string().trim().min(10).max(2000),
    price:z.string().regex(/^[0-9]{1,14}(\.[0-9]{1,2})?$/),reason:z.string().trim().min(4).max(180),deadline:z.iso.date(),
    milestone:z.union([id,z.literal("")]),due:z.union([z.iso.date(),z.literal("")])}),
  z.object({intent:z.literal("change_decide"),id,proposal:id,choice:z.enum(["accepted","declined","withdrawn"]),proof:z.string().trim().min(4).max(180)}),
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
  if (x.intent === "invoice") {
    const result=await client.rpc("global_order_invoice",{target:params.org ?? null,item:x.id,invoice:x.invoice,supplier:x.supplier,bill:x.bill,chosen_policy:x.policy});
    return data({message:result.error?"Invoice unavailable. Check the accepted order, policy and references.":"Invoice issued."},{headers,status:result.error?409:200});
  }
  if (x.intent === "dispute_file" || x.intent === "dispute_decide") {
    const result=x.intent==="dispute_file"
      ? await client.rpc("global_order_dispute_file",{item:x.id,attempt:x.attempt,reason:x.reason,proof:x.proof})
      : await client.rpc("global_order_dispute_decide",{item:x.id,operation:x.operation,proof:x.proof});
    return data({message:result.error?"Unable to save this dispute evidence. Refresh the order.":"Dispute evidence recorded."},
      {headers,status:result.error?(result.error.code==="42501"?403:409):200});
  }
  if (x.intent === "ticket") {
    const {error}=await client.rpc("global_ticket_record",{target:params.org ?? null,item:x.id,attempt:x.attempt,traveler:x.traveler,supplier_name:x.supplier,
      booking:x.booking,ticket:x.ticket,flight_no:x.flight,from_airport:x.origin,to_airport:x.destination,departure:x.departs+"Z",arrival:x.arrives+"Z",proof:x.proof});
    return data({message:error?"Ticket segment unavailable. Check the order, itinerary and supplier evidence.":"Issued ticket segment recorded."},
      {headers,status:error?409:200});
  }
  if (x.intent === "change_propose" || x.intent === "change_decide") {
    const result = x.intent === "change_propose"
      ? await client.rpc("global_order_change_propose",{target:params.org ?? null,item:x.id,attempt:x.attempt,terms:x.terms,price:x.price,
          reason_ref:x.reason,deadline:x.deadline,deliverable:x.milestone || null,new_due_date:x.due || null})
      : await client.rpc("global_order_change_decide",{target:params.org ?? null,item:x.id,proposal:x.proposal,choice:x.choice,proof:x.proof});
    return data({message:result.error ? "The change could not be recorded. Check the order terms, dates and latest review." : "Change recorded."},
      {status:result.error ? 409 : 200,headers});
  }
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
  const { orders, tours, tourLocks, options, org, draftId, disputes = [], bills = [], itineraries = {}, itineraryError } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to={org ? "/workspace" : "/track"}><LocalText value={"← Workspace"} /></Link>
      <h1><LocalText value={org ? "Provider orders" : "My service orders"} /></h1>
      {org && tours && <p><Link to={"/organization/" + org + "/travel-packages"}><LocalText value="Tour packages and itineraries" /></Link></p>}
      {result && <p role="status"><LocalText value={result.message} /></p>}
      {itineraryError && <p role="status"><LocalText value={"Ticket itineraries are temporarily unavailable."} /></p>}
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
                  <LocalText value={"Select a provider"} />
                  <select name="offer">
                    {offers.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.organization} · {f.title}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="button"><LocalText value={"Request quotation"} /></button>
              </Form>
            ) : (
              <p><LocalText value={"No approved provider offer available."} /></p>
            )}
          </article>
        );
      })}
      {!orders.length && <p><LocalText value={"No service orders yet."} /></p>}
      {orders.map((o) => (
        <article className="card" key={o.id}>
          <h3>{o.title}</h3>
          <p>
            {o.provider} · <WorkflowState value={o.status} />
          </p>
          {o.scope && (
            <p>
              {o.scope} · {o.currency} {o.amount} <LocalText value={"· Expires"} /> {o.expires}
            </p>
          )}
          {tours && o.category==="travel" && <Link to={o.id + "/travel"}><LocalText value="Review tour packages and booking" /></Link>}
          {o.category==="pilgrimage" && <Link to={o.id+"/pilgrimage"}><LocalText value={"Review pilgrimage package and booking"} /></Link>}
          {itineraries[o.id]?.segments.length > 0 && <Link to={o.id + "/tickets"}><LocalText value={"Manage ticket changes and cancellations"} /></Link>}
          {itineraries[o.id] && <TicketItinerary itinerary={itineraries[o.id]} attempt={draftId} record={!!org && !o.mine && o.status==="accepted"}/>}
          {bills.filter(row=>row.order===o.id).map(row=><MarketplaceInvoice row={row} key={row.order} attempt={draftId}/>)}
          {disputes.filter(d=>d.order===o.id).map(d=><OrderDispute key={d.id} record={d}/>)}
          {!org && o.mine && ["accepted","delivered","disputed"].includes(o.status) && !disputes.some(d=>d.order===o.id && !d.decision) &&
            <details><summary><LocalText value={"Dispute order"} /></summary><Form method="post">
              <input type="hidden" name="intent" value="dispute_file"/><input type="hidden" name="id" value={o.id}/>
              <input type="hidden" name="attempt" value={draftId}/>
              <label><LocalText value={"What happened?"} /><textarea name="reason" required minLength={10} maxLength={1200}/></label>
              <label><LocalText value={"Customer evidence reference"} /><input name="proof" required minLength={4} maxLength={180}/></label>
              <button><LocalText value={"Submit for dispute review"} /></button>
            </Form></details>}
          {o.delivery && <p><LocalText value={"Delivery receipt ·"} /> {o.delivery}</p>}
          {o.category === "digital" && <DeliveryMilestones order={o} provider={Boolean(org) && !o.mine} customer={!org && o.mine} draftId={draftId} />}
          {o.category === "digital" && <OrderChanges order={o} provider={Boolean(org) && !o.mine} customer={!org && o.mine} draftId={draftId} />}
          {org && o.status === "requested" && (
            <Form method="post">
              <input type="hidden" name="intent" value="quote" />
              <input type="hidden" name="id" value={o.id} />
              <label>
                <LocalText value={"Scope, itinerary or deliverables"} />
                <textarea
                  name="details"
                  minLength={10}
                  maxLength={2000}
                  required
                />
              </label>
              <label>
                <LocalText value={"Quotation amount"} />
                <input name="price" inputMode="decimal" required />
              </label>
              <label>
                <LocalText value={"Currency code"} />
                <input name="unit" minLength={3} maxLength={3} required />
              </label>
              <label>
                <LocalText value={"Valid until (UTC)"} />
                <input name="expiry" type="date" required />
              </label>
              <button><LocalText value={"Issue quotation"} /></button>
            </Form>
          )}
          {((!org &&
            o.mine &&
            (o.status==="delivered" || (o.status==="quoted" && o.category!=="pilgrimage" && !tourLocks.includes(o.id)))) ||
            (org && !o.mine && o.status === "accepted" && (!itineraries[o.id]?.required || itineraries[o.id].segments.some(segment => !segment.state || segment.state === "issued")) && (o.milestones ?? []).every((m) => m.state === "accepted"))) && (
            <Form method="post">
              <input type="hidden" name="intent" value="step" />
              <input type="hidden" name="id" value={o.id} />
              {org ? (
                <>
                  <label>
                    <LocalText value={"Delivery receipt reference"} />
                    <input
                      name="reference"
                      required
                      minLength={4}
                      maxLength={180}
                    />
                  </label>
                  <button name="next" value="delivered">
                    <LocalText value={"Record delivery"} />
                  </button>
                </>
              ) : (
                <>
                  {o.status === "quoted" && (
                    <button name="next" value="accepted">
                      <LocalText value={"Accept quotation"} />
                    </button>
                  )}
                  {o.status === "delivered" && (
                    <button name="next" value="completed">
                      <LocalText value={"Accept delivery"} />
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
  const operationalLabel = useLabel();
  const planning = provider && order.status === "requested";
  const milestones = order.milestones ?? [];
  if (!planning && !milestones.length) return null;
  return <section aria-label={operationalLabel("Delivery milestones")}>
    <h4><LocalText value={"Delivery milestones"} /></h4>
    {milestones.map((m) => <section key={m.id} aria-label={m.label}>
      <p><strong>{m.label}</strong> <LocalText value={"· Due"} /> {m.due} · <WorkflowState value={m.state.replaceAll("_", " ")} /></p>
      {!!m.history.length && <ol>{m.history.map((h) => <li key={h.revision}><WorkflowState value={h.state.replaceAll("_", " ")} /> · {h.note}</li>)}</ol>}
      {order.status === "accepted" && ((provider && ["planned","changes_requested"].includes(m.state)) || (customer && m.state === "submitted")) &&
        <Form method="post">
          <input type="hidden" name="intent" value="milestone" />
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="milestone" value={m.id} />
          <input type="hidden" name="revision" value={m.revision} />
          <label>{provider ? operationalLabel("Deliverable reference") : operationalLabel("Review note or receipt")}<input name="detail" minLength={4} maxLength={180} required /></label>
          {provider ? <button name="decision" value="submitted"><LocalText value={"Submit for review"} /></button> :
            <><button name="decision" value="accepted"><LocalText value={"Accept milestone"} /></button><button name="decision" value="changes_requested"><LocalText value={"Request correction"} /></button></>}
        </Form>}
    </section>)}
    {planning && <Form method="post">
      <input type="hidden" name="intent" value="milestone" />
      <input type="hidden" name="id" value={order.id} />
      <input type="hidden" name="milestone" value={draftId} />
      <input type="hidden" name="revision" value="0" />
      <label><LocalText value={"Deliverable"} /><input name="detail" minLength={4} maxLength={180} required /></label>
      <label><LocalText value={"Due date"} /><input type="date" name="due" required /></label>
      <button name="decision" value="planned"><LocalText value={"Add milestone to quotation"} /></button>
    </Form>}
  </section>;
}
function OrderChanges({order, provider, customer, draftId}: {order: Order; provider: boolean; customer: boolean; draftId: string}) {
  const operationalLabel = useLabel();
  const changes = order.changes ?? [];
  const canPropose = provider && order.status === "accepted" && !changes.some((c) => c.state === "pending");
  if (!canPropose && !changes.length) return null;
  return <section aria-label={operationalLabel("Order changes")}>
    <h4><LocalText value={"Order changes"} /></h4>
    {changes.map((change) => <article key={change.id}>
      <h5>{change.reason} · <WorkflowState value={change.state} /></h5>
      <p><LocalText value={"Previous scope ·"} /> {change.beforeScope}</p><p><LocalText value={"Proposed scope ·"} /> {change.scope}</p>
      <p><LocalText value={"Previous total ·"} /> {change.currency} {change.beforePrice}</p><p><LocalText value={"Proposed total ·"} /> {change.currency} {change.price}</p>
      {change.milestone && <p>{change.milestone} · {change.beforeDue} → {change.due}</p>}
      <p><LocalText value={"Decision deadline ·"} /> {change.expires}</p>
      {change.receipt && <p><LocalText value={"Decision reference ·"} /> {change.receipt}</p>}
      {change.state === "pending" && (customer || (provider && change.mine)) && <Form method="post">
        <input type="hidden" name="intent" value="change_decide" /><input type="hidden" name="proposal" value={change.id} />
        <input type="hidden" name="id" value={order.id} />
        <label><LocalText value={"Decision reference"} /><input name="proof" minLength={4} maxLength={180} required /></label>
        {customer ? <><button name="choice" value="accepted"><LocalText value={"Accept revised terms"} /></button><button name="choice" value="declined"><LocalText value={"Decline change"} /></button></>
          : <button name="choice" value="withdrawn"><LocalText value={"Withdraw proposal"} /></button>}
      </Form>}
    </article>)}
    {canPropose && <details><summary><LocalText value={"Propose a change"} /></summary><Form method="post">
      <input type="hidden" name="intent" value="change_propose" /><input type="hidden" name="attempt" value={draftId} />
      <input type="hidden" name="id" value={order.id} />
      <label><LocalText value={"Reason for change"} /><input name="reason" minLength={4} maxLength={180} required /></label>
      <label><LocalText value={"Revised scope"} /><textarea name="terms" defaultValue={order.scope ?? ""} minLength={10} maxLength={2000} required /></label>
      <label><LocalText value={"Revised total ("} />{order.currency})<input name="price" defaultValue={order.amount ?? ""} inputMode="decimal" required /></label>
      <label><LocalText value={"Milestone to reschedule"} /><select name="milestone" defaultValue=""><option value=""><LocalText value={"Keep current dates"} /></option>
        {(order.milestones ?? []).filter((m) => ["planned","changes_requested"].includes(m.state)).map((m) => <option key={m.id} value={m.id}>{m.label} · {m.due}</option>)}
      </select></label>
      <label><LocalText value={"Revised due date, if rescheduling"} /><input type="date" name="due" /></label>
      <label><LocalText value={"Accept before (00:00 UTC)"} /><input type="date" name="deadline" required /></label>
      <button><LocalText value={"Send for customer review"} /></button>
    </Form></details>}
  </section>;
}
