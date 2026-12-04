import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Desk = {
  entry: boolean;
  approve: boolean;
  reconcile: boolean;
  policies: {
    id: string;
    label: string;
    version: string;
    currency: string;
    amount: string;
  }[];
  entries: {
    id: string;
    reference: string;
    version: string;
    book: string;
    currency: string;
    amount: string;
    posted: boolean;
    reconciled: boolean;
    canPost: boolean;
    canReconcile: boolean;
    canReverse: boolean;
  }[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const q = await client.rpc("global_finance_desk", { target: params.org });
  if (q.error)
    throw data("Finance unavailable", {
      status: q.error.code === "42501" ? 403 : 503,
      headers,
    });
  return data({ desk: q.data as Desk, key: randomUUID() }, { headers });
}
const create = z.object({
  intent: z.enum(["enter", "reverse"]),
  id: z.uuid(),
  key: z.uuid(),
  reference: z.string().trim().min(4).max(140),
});
const confirm = z.object({
  intent: z.enum(["post", "reconcile"]),
  id: z.uuid(),
});
export async function action({ request, params }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers } = await member(request);
  const c = create.safeParse(form),
    d = confirm.safeParse(form);
  const target = params.org;
  const result = c.success
    ? await client.rpc("global_finance_enter", {
        target,
        policy: c.data.intent === "enter" ? c.data.id : null,
        reversal: c.data.intent === "reverse" ? c.data.id : null,
        attempt: c.data.key,
        receipt_ref: c.data.reference,
      })
    : d.success
      ? await client.rpc("global_finance_confirm", {
          target,
          item: d.data.id,
          operation: d.data.intent,
        })
      : null;
  return data(
    {
      message:
        !result || result.error
          ? "Unable to record this financial action."
          : "Ledger updated.",
    },
    { headers, status: !result ? 400 : result.error ? 409 : 200 },
  );
}
export default function Finance() {
  const { desk: q, key } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace">← My workspaces</Link>
      <h1>Finance ledger</h1>
      <p>
        Each entry uses the approved policy amount and currency. Posting and
        reconciliation require separate reviewers.
      </p>
      {result && <p role="status">{result.message}</p>}
      {q.entry &&
        (q.policies.length ? (
          <Form method="post">
            <input type="hidden" name="intent" value="enter" />
            <input type="hidden" name="key" value={key} />
            <label>
              Approved policy
              <select name="id">
                {q.policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} · {p.version} · {p.currency} {p.amount}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Receipt reference
              <input name="reference" minLength={4} maxLength={140} required />
            </label>
            <button className="button">Create entry</button>
          </Form>
        ) : (
          <p>No approved payment policy is in effect.</p>
        ))}
      <h2>Entries</h2>
      {q.entries.length === 0 && <p>No ledger entries.</p>}
      {q.entries.map((e) => (
        <article className="card" key={e.id}>
          <h3>
            {e.currency} {e.amount}
          </h3>
          <p>
            {e.reference} · {e.book} · {e.version}
          </p>
          <p>
            {e.reconciled
              ? "Reconciled"
              : e.posted
                ? "Posted"
                : "Awaiting approval"}
          </p>
          {((q.approve && e.canPost) || (q.reconcile && e.canReconcile)) && (
            <Form method="post">
              <input type="hidden" name="id" value={e.id} />
              <button
                className="button"
                name="intent"
                value={e.canPost ? "post" : "reconcile"}
              >
                {e.canPost ? "Approve posting" : "Reconcile"}
              </button>
            </Form>
          )}
          {q.entry && e.canReverse && (
            <Form method="post">
              <input type="hidden" name="intent" value="reverse" />
              <input type="hidden" name="id" value={e.id} />
              <input type="hidden" name="key" value={key} />
              <label>
                Correction reference
                <input
                  name="reference"
                  minLength={4}
                  maxLength={140}
                  required
                />
              </label>
              <button>Request reversal</button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
