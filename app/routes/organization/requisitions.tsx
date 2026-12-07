import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Desk = {
  create: boolean;
  requests: { id: string; title: string; location: string; summary: string; closes: string;
    decision: string | null; opportunity: string | null; review: boolean }[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_requisition_desk", { target: params.org });
  if (r.error) throw data("Vacancy requests unavailable", {headers, status: r.error.code === "42501" ? 403 : 503});
  return data({ desk: r.data as Desk, org: params.org, attempt: randomUUID() }, { headers });
}
const command = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("request"), attempt: z.uuid(), title: z.string().trim().min(3).max(140),
    location: z.string().trim().min(2).max(140), summary: z.string().trim().min(20).max(3000), deadline: z.iso.date() }),
  z.object({ intent: z.literal("review"), item: z.uuid(), outcome: z.enum(["publish","decline"]), reference: z.string().trim().min(4).max(180) }),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const parsed = command.safeParse(await posted(request));
  if (!parsed.success || !z.uuid().safeParse(params.org).success)
    return data({ message: "Check the vacancy details and deadline." }, { headers, status: 400 });
  const x = parsed.data;
  const r = x.intent === "request" ? await client.rpc("global_request_vacancy", {
    target: params.org, attempt: x.attempt, position_title: x.title, work_location: x.location, description: x.summary,
    deadline: x.deadline + "T00:00:00Z",
  }) : await client.rpc("global_review_vacancy", {target: params.org, item: x.item, outcome: x.outcome, reference: x.reference});
  return data({ message: r.error ? "Vacancy action unavailable." : x.intent === "request" ? "Vacancy submitted for review." : "Decision recorded." },
    { headers, status: r.error ? (r.error.code === "42501" ? 403 : 409) : 200 });
}
export default function Requisitions() {
  const operationalLabel = useLabel();
  const { desk, org, attempt } = useLoaderData<typeof loader>(), result = useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={"/organization/" + org}><LocalText value={"← Organization workspace"} /></Link>
    <h1><LocalText value={"Corporate vacancy requests"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.create && <Form method="post">
      <input type="hidden" name="intent" value="request" /><input type="hidden" name="attempt" value={attempt} />
      <label><LocalText value={"Position title"} /><input name="title" minLength={3} maxLength={140} required /></label>
      <label><LocalText value={"Location"} /><input name="location" minLength={2} maxLength={140} required /></label>
      <label><LocalText value={"Vacancy description"} /><textarea name="summary" minLength={20} maxLength={3000} required /></label>
      <label><LocalText value={"Applications close at midnight UTC on"} /><input type="date" name="deadline" required /></label>
      <button><LocalText value={"Submit for approval"} /></button>
    </Form>}
    <h2><LocalText value={"Requests"} /></h2>{!desk.requests.length && <p><LocalText value={"No vacancy requests in your scope."} /></p>}
    {desk.requests.map(r => <article className="card" key={r.id}>
      <h3>{r.title}</h3><p>{r.location} <LocalText value={"· Closes"} /> {r.closes}</p><p>{r.summary}</p>
      {r.opportunity ? <Link to={"/careers/" + r.opportunity}><LocalText value={"View corporate vacancy"} /></Link> : <p>{r.decision === "decline" ? operationalLabel("Declined") : operationalLabel("Awaiting independent approval")}</p>}
      {r.review && <Form method="post">
        <input type="hidden" name="intent" value="review" /><input type="hidden" name="item" value={r.id} />
        <label><LocalText value={"Decision reference"} /><input name="reference" required minLength={4} maxLength={180} /></label>
        <button name="outcome" value="publish"><LocalText value={"Approve and publish vacancy"} /></button>
        <button name="outcome" value="decline"><LocalText value={"Decline request"} /></button>
      </Form>}
    </article>)}
  </section>;
}
