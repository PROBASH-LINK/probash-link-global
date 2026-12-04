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
type Item = {
  id: string;
  title: string;
  status: string;
  stages: { label: string; verified: boolean; due: string }[];
  disputes: { id: string; outcome: string | null }[];
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_my_cases");
  if (r.error) throw data("Tracking unavailable", { headers, status: 503 });
  return data(r.data as Item[], { headers });
}
export async function action({ request }: ActionFunctionArgs) {
  const fields = await posted(request);
  const { client, headers } = await member(request);
  const input = z
    .object({
      item: z.uuid(),
      detail: z.string().trim().min(10).max(1000),
      subject: z.union([z.literal(""), z.uuid()]),
    })
    .safeParse(fields);
  if (!input.success)
    return data(
      { message: "Check the description and optional staff identifier." },
      { headers, status: 400 },
    );
  const x = input.data;
  const r = await client.rpc("global_case_dispute", {
    item: x.item,
    subject: x.subject || null,
    detail: x.detail,
  });
  return data(
    {
      message: r.error
        ? "Unable to record the dispute."
        : "Confidential dispute recorded.",
    },
    { headers, status: r.error ? 409 : 200 },
  );
}
export default function ClientCases() {
  const cases = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/track">← Application tracking</Link>
      <h1>My employment cases</h1>
      {result && <p role="status">{result.message}</p>}
      {cases.length === 0 && (
        <p>No employment case has been opened for your applications.</p>
      )}
      {cases.map((c) => (
        <article className="card" key={c.id}>
          <h2>{c.title}</h2>
          <p>{c.status}</p>
          <ol>
            {c.stages.map((s) => (
              <li key={s.label}>
                {s.label} · {s.verified ? "Verified" : "Pending"} · {s.due}
              </li>
            ))}
          </ol>
          {c.disputes.map((d) => (
            <p key={d.id}>
              Dispute {d.id.slice(0, 8)} · {d.outcome ?? "Open"}
            </p>
          ))}
          <Form method="post">
            <input type="hidden" name="item" value={c.id} />
            <label>
              Report a concern
              <textarea
                name="detail"
                minLength={10}
                maxLength={1000}
                required
              />
            </label>
            <label>
              Staff identifier concerned (optional)
              <input name="subject" />
            </label>
            <button>Submit confidential dispute</button>
          </Form>
        </article>
      ))}
    </section>
  );
}
