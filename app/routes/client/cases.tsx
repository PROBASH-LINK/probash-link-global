import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { employmentLinks } from "../../.server/employment-links";
import { randomUUID } from "node:crypto";
import { ArrivalReports, type ArrivalReport } from "../../components/ArrivalReports";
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
  const [reports, options] = await Promise.all([client.rpc("global_arrival_reports", { target: null }), client.rpc("global_my_arrival_options")]);
  if ([reports, options].some(result => result.error && result.error.code !== "PGRST202"))
    throw data("Post-arrival reports unavailable", { headers, status: 503 });
  const reviewIds = (await employmentLinks(client, null, headers)).map(row => row.item);
  return data({ reviewIds, cases: r.data as Item[], reports: (reports.data ?? []) as ArrivalReport[],
    options: (options.data ?? []) as { item: string; milestone: string }[], attempt: randomUUID() }, { headers });
}
export async function action({ request }: ActionFunctionArgs) {
  const fields = await posted(request);
  const { client, headers } = await member(request);
  if (fields.intent === "arrival") {
    const parsed = z.object({ item: z.uuid(), attempt: z.uuid(), milestone: z.enum(["arrival","employer_handover","employment_pending","joined"]),
      reference: z.string().trim().min(4).max(180) }).safeParse(fields);
    if (!parsed.success) return data({ message: "Check the milestone and evidence reference." }, { headers, status: 400 });
    const x = parsed.data;
    const saved = await client.rpc("global_post_arrival", { item: x.item, attempt: x.attempt, milestone_name: x.milestone, evidence_ref: x.reference });
    return data({ message: saved.error ? "Unable to record this milestone." : "Report submitted for independent review." }, { headers, status: saved.error ? 409 : 200 });
  }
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
  const operationalLabel = useLabel();
  const { reviewIds, cases, reports, options, attempt } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/track"><LocalText value={"← Application tracking"} /></Link>
      <h1><LocalText value={"My employment cases"} /></h1>
      {cases.some(c=>c.disputes.some(d=>d.outcome)) && <Link to="/track/appeals"><LocalText value={"Review a complaint decision or appeal"} /></Link>}
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      {cases.length === 0 && (
        <p><LocalText value={"No employment case has been opened for your applications."} /></p>
      )}
      {cases.map((c) => (
        <article className="card" key={c.id}>
          <h2>{c.title}</h2>
          <p><WorkflowState value={c.status} /></p>
          <Link to={"/employment/"+c.id+"/cancellation"}><LocalText value={"Cancellation and follow-up"} /></Link>
          <Link to={"/track/cases/" + c.id + "/history"}><LocalText value={"Case history and flight itinerary"} /></Link>
          {reviewIds.includes(c.id) && <Link to={"/employment/"+c.id+"/review"}><LocalText value={"Contract and employment review"} /></Link>}
          <ol>
            {(c.stages ?? []).map((s) => (
              <li key={s.label}>
                {s.label} · {s.verified ? operationalLabel("Verified") : operationalLabel("Pending")} · {s.due}
              </li>
            ))}
          </ol>
          <ArrivalReports reports={reports.filter(row => row.item === c.id)} />
          {options.some(row => row.item === c.id) && <Form method="post">
            <h3><LocalText value={"Report a post-arrival milestone"} /></h3>
            <input type="hidden" name="item" value={c.id} /><input type="hidden" name="intent" value="arrival" />
            <input type="hidden" name="attempt" value={attempt} />
            <label><LocalText value={"Milestone"} /><select name="milestone" required defaultValue=""><option disabled value=""><LocalText value={"Select milestone"} /></option>
              {options.filter(row => row.item === c.id).map(row => <option key={row.milestone} value={row.milestone}><WorkflowState value={row.milestone.replaceAll("_"," ")} /></option>)}
            </select></label>
            <label><LocalText value={"Evidence reference"} /><input name="reference" minLength={4} maxLength={180} required /></label>
            <button><LocalText value={"Submit milestone"} /></button>
          </Form>}
          {c.disputes.map((d) => (
            <p key={d.id}>
              <LocalText value={"Dispute"} /> {d.id.slice(0, 8)} · {d.outcome ? <WorkflowState value={d.outcome} /> : operationalLabel("Open")}
            </p>
          ))}
          <Form method="post">
            <input type="hidden" name="item" value={c.id} />
            <label>
              <LocalText value={"Report a concern"} />
              <textarea
                name="detail"
                minLength={10}
                maxLength={1000}
                required
              />
            </label>
            <label>
              <LocalText value={"Staff identifier concerned (optional)"} />
              <input name="subject" />
            </label>
            <button><LocalText value={"Submit confidential dispute"} /></button>
          </Form>
        </article>
      ))}
    </section>
  );
}
