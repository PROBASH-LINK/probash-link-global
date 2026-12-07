import { LocalText, useLabel, useWorkflowLabel } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Segment = { id: string; flight: string; origin: string; destination: string; status: string; ticket: string | null; canRequest: boolean };
type Service = {
  id: string; segment: string; kind: "change" | "cancel"; state: string; reason: string;
  terms: string | null; expires: string | null; live: boolean; consent: string | null; supplier: string | null;
  flight: string | null; origin: string | null; destination: string | null; departs: string | null; arrives: string | null;
  replacement: string | null; canEnter: boolean; settled: boolean;
  costs: { kind: "fee" | "refund"; amount: string; currency: string; version: string; state: string }[];
};
type Desk = { owner: boolean; provider: boolean; finance: boolean; currency: string; policies: { id: string; label: string; version: string; amount: string }[]; segments: Segment[]; requests: Service[] };

async function context({ request, params }: LoaderFunctionArgs | ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const item = z.uuid().safeParse(params.order);
  if (!item.success || (params.org && !z.uuid().safeParse(params.org).success)) throw data("Unknown order", { status: 404, headers });
  const target = params.org ?? null;
  const result = await client.rpc("global_ticket_service_desk", { target, item: item.data });
  if (result.error) throw data("Ticket servicing unavailable", { status: result.error.code === "42501" ? 403 : 503, headers });
  return { client, headers, target, item: item.data, desk: result.data as Desk };
}

export async function loader(args: LoaderFunctionArgs) {
  const { headers, target, desk } = await context(args);
  return data({ target, desk, attempt: randomUUID() }, { headers });
}

const id = z.uuid();
const proof = z.string().trim().min(4).max(140);
const date = z.iso.datetime({ local: true }).regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).transform(value => value + "Z");
const airport = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const optionalId = z.union([id, z.literal("")]).transform(value => value || null);
const command = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("request"), leg: id, attempt: id, kind: z.enum(["change", "cancel"]), reason: z.string().trim().min(4).max(400) }),
  z.object({ intent: z.literal("quote"), service: id, terms: z.string().trim().min(4).max(400), until: date,
    fee: optionalId, refund: optionalId, flight: z.string().trim().toUpperCase().min(3).max(12).optional(),
    origin: airport.optional(), destination: airport.optional(), departs: date.optional(), arrives: date.optional() }),
  z.object({ intent: z.literal("decide"), service: id, choice: z.enum(["accepted", "declined", "withdrawn"]), proof }),
  z.object({ intent: z.literal("supplier"), service: id, proof, booking: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{5,12}$/).optional(), ticket: z.string().trim().min(4).max(60).optional() }),
  z.object({ intent: z.literal("receipt"), service: id, attempt: id, kind: z.enum(["fee", "refund"]), proof })
]);

export async function action(args: ActionFunctionArgs) {
  const parsed = command.safeParse(await posted(args.request));
  const { client, headers, target, item, desk } = await context(args);
  if (!parsed.success) return data({ message: "Check the dates, references and selected terms." }, { status: 400, headers });
  const x = parsed.data;
  const scoped = x.intent === "request" ? desk.owner && desk.segments.some(leg => leg.id === x.leg) : desk.requests.some(service => service.id === x.service);
  if (!scoped) throw data("Unknown ticket request", { status: 403, headers });
  const result = await (() => {
    switch (x.intent) {
      case "request": return client.rpc("global_ticket_service_open", { item, leg: x.leg, attempt: x.attempt, operation: x.kind, detail: x.reason });
      case "quote": return client.rpc("global_ticket_service_quote", { target, service_id: x.service, conditions: x.terms, until_at: x.until, fee_policy: x.fee, refund_policy: x.refund,
        next_flight: x.flight ?? null, from_airport: x.origin ?? null, to_airport: x.destination ?? null, departure: x.departs ?? null, arrival: x.arrives ?? null });
      case "decide": return client.rpc("global_ticket_service_decide", { service_id: x.service, choice: x.choice, proof: x.proof });
      case "supplier": return client.rpc("global_ticket_supplier_result", { target, service_id: x.service, proof: x.proof, new_booking: x.booking ?? null, new_ticket: x.ticket ?? null });
      case "receipt": return client.rpc("global_ticket_finance_enter", { target, service_id: x.service, component: x.kind, attempt: x.attempt, proof: x.proof });
    }
  })();
  return data({ message: result.error ? "Could not record this action. Check the current decision, permissions and evidence." : "Recorded." }, { headers, status: result.error ? 409 : 200 });
}

function Reference({ label }: { label: string }) {
  return <label>{label}<input name="proof" minLength={4} maxLength={140} required /></label>;
}

export default function TicketServicing() {
  const text = useLabel();
  const stateLabel = useWorkflowLabel();
  const { desk, target, attempt } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const orders = target ? "/organization/" + target + "/orders" : "/track/orders";
  return <section className="wrap page narrow"><h1>{text("Ticket changes and cancellations")}</h1>
    {desk.owner || desk.provider ? <Link to={orders}>{text("Back to orders")}</Link> : <Link to={"/organization/" + target + "/finance"}>{text("Back to finance")}</Link>}
    {result && <p role="status">{text(result.message)}</p>}
    {desk.segments.map(leg => <section key={leg.id}><h2>{leg.flight} · {leg.origin} → {leg.destination}</h2>
      <p>{leg.ticket} · {stateLabel(leg.status)}</p>
      {leg.canRequest && <Form method="post">
        <input type="hidden" name="intent" value="request" /><input type="hidden" name="leg" value={leg.id} /><input type="hidden" name="attempt" value={attempt} />
        <label>{text("Request")}<select name="kind"><option value="change">{text("Change itinerary")}</option><option value="cancel">{text("Cancel ticket")}</option></select></label>
        <label>{text("Reason")}<textarea name="reason" required minLength={4} maxLength={400} /></label><button>{text("Submit request")}</button>
      </Form>}
      {desk.requests.filter(s => s.segment === leg.id).map(s => <article key={s.id}><h3>{s.kind === "change" ? text("Change") : text("Cancellation")} · {stateLabel(s.state)}</h3>
        <p>{s.reason}</p>
        {s.terms && <><p>{text("Quoted terms")} · {s.terms}</p><p>{text("Decision deadline")} · {s.expires}</p>
          {s.flight && <p>{text("Replacement")} · {s.flight} · {s.origin} → {s.destination} · {s.departs} <LocalText value={"to"} /> {s.arrives}</p>}
          {(["fee", "refund"] as const).map(kind => {
            const cost = s.costs.find(c => c.kind === kind);
            return <p key={kind}>{kind === "fee" ? text("Customer fee") : text("Refund to customer")} · {desk.currency} {cost?.amount ?? "0.00"}{cost && " · " + cost.version + " · " + stateLabel(cost.state.replaceAll("_", " "))}</p>;
          })}</>}
        {s.consent && <p>{text("Customer decision reference")} · {s.consent}</p>}
        {s.supplier && <p>{text("Supplier confirmation")} · {s.supplier}</p>}
        {s.state === "confirmed" && <p>{!s.costs.length ? text("No fee or refund due.") : s.settled ? text("All ticket amounts reconciled.") : text("Financial reconciliation pending.")}</p>}
        {desk.provider && s.state === "requested" && <Form method="post">
          <input type="hidden" name="intent" value="quote" /><input type="hidden" name="service" value={s.id} />
          <label>{text("Supplier terms")}<textarea name="terms" required minLength={4} maxLength={400} /></label>
          <label>{text("Accept before (UTC)")}<input type="datetime-local" name="until" required /></label>
          {(["fee", "refund"] as const).map(k => <label key={k}>{k === "fee" ? text("Customer fee") : text("Refund to customer")}
            <select name={k} defaultValue="" ><option value="">{text("None")} · {desk.currency} 0.00</option>{desk.policies.map(p => <option key={p.id} value={p.id}>{p.label} · {p.version} · {desk.currency} {p.amount}</option>)}</select></label>)}
          {s.kind === "change" && <><label>{text("Replacement flight")}<input name="flight" minLength={3} maxLength={12} required /></label>
            <label>{text("Origin airport")}<input name="origin" pattern="[a-zA-Z]{3}" required /></label><label>{text("Destination airport")}<input name="destination" pattern="[a-zA-Z]{3}" required /></label>
            <label>{text("Departure (UTC)")}<input type="datetime-local" name="departs" required /></label><label>{text("Arrival (UTC)")}<input type="datetime-local" name="arrives" required /></label></>}
          <button>{text("Send terms for customer consent")}</button></Form>}
        {desk.owner && ["requested","quoted"].includes(s.state) && <Form method="post"><input type="hidden" name="intent" value="decide" /><input type="hidden" name="service" value={s.id} />
          <Reference label={text("Customer decision reference")} />{s.state === "quoted" && <>{s.live && <button name="choice" value="accepted">{text("Accept itinerary, fees and refund")}</button>}
            <button name="choice" value="declined">{text("Decline quoted terms")}</button></>}<button name="choice" value="withdrawn">{text("Withdraw request")}</button></Form>}
        {desk.provider && s.state === "accepted" && <Form method="post"><input type="hidden" name="intent" value="supplier" /><input type="hidden" name="service" value={s.id} />
          <Reference label={text("Supplier confirmation reference")} />{s.kind === "change" && <><label>{text("New booking reference")}<input name="booking" required pattern="[a-zA-Z0-9]{5,12}" /></label><label>{text("New ticket number")}<input name="ticket" required minLength={4} maxLength={60} /></label></>}
          <button>{s.kind === "change" ? text("Record reissued ticket") : text("Record confirmed cancellation")}</button></Form>}
        {s.canEnter && s.state === "confirmed" && s.costs.filter(c => c.state === "awaiting_receipt").map(c => <Form key={c.kind} method="post">
          <input type="hidden" name="intent" value="receipt" /><input type="hidden" name="service" value={s.id} /><input type="hidden" name="kind" value={c.kind} /><input type="hidden" name="attempt" value={attempt} />
          <Reference label={c.kind === "fee" ? text("Fee collection reference") : text("Outbound refund reference")} /><button>{text(c.kind === "fee" ? "Submit fee for finance review" : "Submit refund for finance review")}</button></Form>)}
      </article>)}
    </section>)}
  </section>;
}
