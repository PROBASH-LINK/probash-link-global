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
type Registry = {
  reviewer: boolean;
  rows: {
    id: string;
    legal: string;
    country: string;
    licence: string;
    status: string;
    mine: boolean;
  }[];
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_org_registry");
  if (r.error) throw data("Registry unavailable", { status: 503, headers });
  return data({ key: randomUUID(), registry: r.data as Registry }, { headers });
}
const command = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("submit"),
    attempt: z.uuid(),
    nation: z.string().regex(/^[a-z]{2}$/i),
    legal: z.string().trim().min(3).max(160),
    licence_ref: z.string().trim().min(3).max(80),
  }),
  z.object({
    intent: z.literal("decide"),
    application: z.uuid(),
    decision: z.enum(["verified", "declined"]),
    evidence_ref: z.string().trim().min(4).max(180),
  }),
]);
export async function action({ request }: ActionFunctionArgs) {
  const input = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success)
    return data(
      { message: "Check the legal name, country, licence and reference." },
      { headers, status: 400 },
    );
  const x = input.data;
  const r =
    x.intent === "submit"
      ? await client.rpc("global_org_submit", {
          attempt: x.attempt,
          nation: x.nation,
          legal: x.legal,
          licence_ref: x.licence_ref,
        })
      : await client.rpc("global_org_decide", {
          application: x.application,
          decision: x.decision,
          evidence_ref: x.evidence_ref,
        });
  return data(
    {
      message: r.error
        ? "The registration could not be updated."
        : "Registration saved.",
    },
    { headers, status: r.error ? 409 : 200 },
  );
}
export default function Register() {
  const { key, registry } = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/directory">← Agency directory</Link>
      <h1>Organization registration</h1>
      <p>
        Submit the legal identity for independent review. Account assignment and
        operational activation require separate authorization.
      </p>
      {r && <p role="status">{r.message}</p>}
      <Form method="post">
        <input type="hidden" name="intent" value="submit" />
        <input type="hidden" name="attempt" value={key} />
        <label>
          Legal name
          <input name="legal" required minLength={3} maxLength={160} />
        </label>
        <label>
          Country code
          <input
            name="nation"
            minLength={2}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            required
          />
        </label>
        <label>
          Licence reference
          <input name="licence_ref" minLength={3} maxLength={80} required />
        </label>
        <button className="button">Submit for review</button>
      </Form>
      <h2>Registrations</h2>
      {!registry.rows.length && <p>No registrations available.</p>}
      {registry.rows.map((row) => (
        <article className="card" key={row.id}>
          <h3>{row.legal}</h3>
          <p>
            {row.country} · {row.licence} · {row.status}
          </p>
          {registry.reviewer && !row.mine && row.status === "submitted" && (
            <Form method="post">
              <input type="hidden" name="intent" value="decide" />
              <input type="hidden" name="application" value={row.id} />
              <label>
                Verification reference
                <input
                  name="evidence_ref"
                  minLength={4}
                  maxLength={180}
                  required
                />
              </label>
              <label>
                Decision
                <select name="decision">
                  <option value="verified">Verify legal identity</option>
                  <option value="declined">Decline registration</option>
                </select>
              </label>
              <button>Record decision</button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
