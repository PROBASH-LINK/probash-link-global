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
type Order = {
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
    { orders: r.data as Order[], org: params.org, options },
    { headers },
  );
}
const id = z.uuid();
const command = z.discriminatedUnion("intent", [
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
  const { orders, options, org } = useLoaderData<typeof loader>(),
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
            (org && !o.mine && o.status === "accepted")) && (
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
