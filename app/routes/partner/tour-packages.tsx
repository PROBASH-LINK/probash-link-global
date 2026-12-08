import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted, session } from "../../.server/platform";
import { LocalText, WorkflowState } from "../../components/Language";

type Package = { id: string; title: string; start: string; end: string; itinerary: string[]; org?: string; status?: string; review?: boolean };
type Desk = { offers: { id: string; title: string }[]; packages: Package[] };
type Order = { total: string | null; currency: string | null; status: string; canBook: boolean; canQuote: boolean; booked: string | null; packages: Package[] };
const proof = z.string().trim().min(4).max(180);
const form = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("propose"), offer: z.uuid(), attempt: z.uuid(), title: z.string().trim().min(2).max(120),
    from: z.iso.date(), to: z.iso.date(), itinerary: z.string().trim().max(7000)
      .transform(text => text.split(/\r?\n/).map(line => line.trim()))
      .pipe(z.array(z.string().min(4).max(220)).min(1).max(31)) }),
  z.object({ intent: z.literal("review"), id: z.uuid(), choice: z.enum(["approved", "declined"]), proof }),
  z.object({ intent: z.literal("quote"), id: z.uuid(), price: z.string().regex(/^\d{1,14}(?:\.\d{1,2})?$/),
    currency: z.string().regex(/^[A-Z]{3}$/), expires: z.iso.date(), terms: z.string().trim().min(10).max(2000) }),
  z.object({ intent: z.literal("book"), id: z.uuid(), price: z.string().regex(/^\d{1,14}(?:\.\d{1,2})?$/),
    currency: z.string().regex(/^[A-Z]{3}$/), proof }),
]);

export async function loader({ request, params }: LoaderFunctionArgs) {
  if (!params.org && !params.order) {
    const { client, headers } = session(request);
    const r = await client?.rpc("global_tour_catalog");
    return data({ mode: "catalog" as const, packages: (r?.data ?? []) as Package[], unavailable: !r || Boolean(r.error) }, { headers });
  }
  const { client, headers } = await member(request);
  if (params.org && !z.uuid().safeParse(params.org).success || params.order && !z.uuid().safeParse(params.order).success)
    throw data("Travel package unavailable", { status: 404, headers });
  if (params.order) {
    const r = await client.rpc("global_tour_order", { target: params.org ?? null, item: params.order });
    if (r.error) throw data("Travel booking unavailable", { status: r.error.code === "42501" ? 403 : 503, headers });
    return data({ mode: "booking" as const, org: params.org, order: r.data as Order }, { headers });
  }
  const r = await client.rpc("global_tour_desk", { target: params.org });
  if (r.error) throw data("Travel package desk unavailable", { status: r.error.code === "42501" ? 403 : 503, headers });
  return data({ mode: "desk" as const, org: params.org, desk: r.data as Desk, attempt: randomUUID() }, { headers });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const input = form.safeParse(await posted(request));
  if (!input.success) return data({ message: "Check the package, itinerary, dates and evidence." }, { status: 400, headers });
  const x = input.data;
  const org = z.uuid().safeParse(params.org);
  const order = z.uuid().safeParse(params.order);
  if (x.intent === "book" && (params.org || !order.success)
    || x.intent === "quote" && (!org.success || !order.success)
    || (x.intent === "propose" || x.intent === "review") && (!org.success || params.order))
    return data({ message: "Access unavailable." }, { status: 403, headers });
  let result;
  if (x.intent === "propose") {
    result = await client.rpc("global_tour_propose", { target: params.org, offer: x.offer, attempt: x.attempt, label: x.title,
      start_day: x.from, end_day: x.to, days: x.itinerary });
  } else if (x.intent === "review") {
    result = await client.rpc("global_tour_review", { target: params.org, item: x.id, choice: x.choice, evidence: x.proof });
  } else if (x.intent === "quote") {
    result = await client.rpc("global_tour_quote", { target: params.org, item: params.order, edition: x.id,
      terms: x.terms, price: x.price, unit: x.currency, expires: x.expires + "T00:00:00Z" });
  } else {
    result = await client.rpc("global_tour_book", { item: params.order, package_id: x.id, price: x.price, unit: x.currency, consent: x.proof });
  }
  return data({ message: result.error ? "Unable to save. Check the current quotation, itinerary and approval." : "Travel package saved." },
    { status: result.error ? result.error.code === "42501" ? 403 : 409 : 200, headers });
}

function Itinerary({ tour }: { tour: Package }) {
  return <>
    <h2>{tour.title}</h2>
    {tour.org && <p>{tour.org}</p>}
    <p><time dateTime={tour.start}>{tour.start}</time> → <time dateTime={tour.end}>{tour.end}</time></p>
    <ol>{tour.itinerary.map((day, index) => <li key={index}>{day}</li>)}</ol>
    {tour.status && <p><WorkflowState value={tour.status} /></p>}
  </>;
}

export default function TourPackages() {
  const current = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const packages = current.mode === "desk" ? current.desk.packages
    : current.mode === "booking" ? current.order.packages : current.packages;
  return <section className="wrap page narrow">
    {current.mode === "desk" && <Link to={"/organization/" + current.org + "/orders"}><LocalText value="Provider orders" /></Link>}
    {current.mode === "booking" && <Link to={current.org ? "/organization/" + current.org + "/orders" : "/track/orders"}><LocalText value="My orders" /></Link>}
    <h1><LocalText value="Tour packages and itineraries" /></h1>
    {result && <p role="status"><LocalText value={result.message} /></p>}
    {current.mode === "catalog" && <p><Link to="/request/travel"><LocalText value="Request a travel quote" /></Link></p>}
    {current.mode === "catalog" && current.unavailable
      ? <p role="status"><LocalText value="Tour catalog is temporarily unavailable." /></p>
      : !packages.length && <p><LocalText value="No tour packages available." /></p>}
    {current.mode === "desk" && current.desk.offers.length > 0 && <Form method="post" key={current.attempt}>
      <input type="hidden" name="intent" value="propose" />
      <input type="hidden" name="attempt" value={current.attempt} />
      <label><LocalText value="Approved service offer" /><select name="offer" required>{current.desk.offers.map(offer =>
        <option value={offer.id} key={offer.id}>{offer.title}</option>)}</select></label>
      <label><LocalText value="Package name" /><input name="title" minLength={2} maxLength={120} required /></label>
      <label><LocalText value="Departure date" /><input type="date" name="from" required /></label>
      <label><LocalText value="Return date" /><input type="date" name="to" required /></label>
      <label><LocalText value="Itinerary, one line for each travel day" /><textarea name="itinerary" rows={6} maxLength={7000} required /></label>
      <button><LocalText value="Submit package for independent verification" /></button>
    </Form>}
    {packages.map(tour => <article className="card" key={tour.id}>
      <Itinerary tour={tour} />
      {current.mode === "desk" && tour.review && <Form method="post">
        <input type="hidden" name="intent" value="review" />
        <input type="hidden" name="id" value={tour.id} />
        <label><LocalText value="Independent verification reference" /><input name="proof" minLength={4} maxLength={180} required /></label>
        <button name="choice" value="approved"><LocalText value="Publish approved package" /></button>
        <button name="choice" value="declined"><LocalText value="Decline" /></button>
      </Form>}
      {current.mode === "booking" && current.order.canQuote && <details>
        <summary><LocalText value="Quote this tour package" /></summary>
        <Form method="post">
          <input type="hidden" name="intent" value="quote" />
          <input type="hidden" name="id" value={tour.id} />
          <label><LocalText value="Scope and terms" /><textarea name="terms" minLength={10} maxLength={2000} required /></label>
          <label><LocalText value="Amount" /><input name="price" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" required /></label>
          <label><LocalText value="Currency" /><input name="currency" pattern="[A-Z]{3}" maxLength={3} required /></label>
          <label><LocalText value="Access expires at midnight UTC" /><input name="expires" type="date" max={tour.start} required /></label>
          <button><LocalText value="Send package quotation" /></button>
        </Form>
      </details>}
      {current.mode === "booking" && current.order.booked === tour.id && <p><LocalText value="Package booked" /></p>}
      {current.mode === "booking" && current.order.canBook && current.order.total && current.order.currency && <Form method="post">
        <input type="hidden" name="intent" value="book" />
        <input type="hidden" name="id" value={tour.id} />
        <input type="hidden" name="price" value={current.order.total} />
        <input type="hidden" name="currency" value={current.order.currency} />
        <label><LocalText value="My consent reference" /><input name="proof" minLength={4} maxLength={180} required /></label>
        <button><LocalText value="Accept this package for" /> {current.order.currency} {current.order.total}</button>
      </Form>}
    </article>)}
  </section>;
}
