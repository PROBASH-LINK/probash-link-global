import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Desk = {
  sender: boolean;
  recoveryOrg?:string;
  candidates: { id: string; title: string }[];
  agreements: { id: string; name: string }[];
  cases: {
    id: string;
    application: string;
    status: string;
    due: string;
    returnOnly?: boolean;
    canReturn?: boolean;
    mine: boolean;
    source: boolean;
    office: string;
    licensedAgency: string;
    officer: string;
    history: { status: string; receipt: string; at: string }[];
  }[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_processing_desk", { target: params.org });
  if (r.error)
    throw data("Processing access unavailable", {
      headers,
      status: r.error.code === "42501" ? 403 : 503,
    });
  const recovery=await client.rpc("global_custody_recovery_desk",{target:params.org});
  return data({...r.data as Desk,recoveryOrg:recovery.data?.records?.length ? params.org : undefined}, { headers });
}
const receipt = z.string().trim().min(4).max(140);
const command = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("create"),
    application: z.uuid(),
    agreement: z.uuid(),
    date: z.iso.date(),
    receipt,
  }),
  z.object({
    intent: z.literal("step"),
    id: z.uuid(),
    next: z.enum([
      "accepted",
      "offered",
      "received",
      "return_offered",
      "returned",
    ]),
    receipt,
  }),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const input = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success)
    return data(
      { message: "Check the date, agreement and receipt reference." },
      { status: 400, headers },
    );
  const x = input.data,
    target = params.org;
  const r =
    x.intent === "create"
      ? await client.rpc("global_processing_request", {
          target,
          application: x.application,
          agreement: x.agreement,
          deadline: x.date + "T00:00:00Z",
          receipt_ref: x.receipt,
        })
      : await client.rpc("global_custody_step", {
          target,
          case_ref: x.id,
          next_step: x.next,
          receipt_ref: x.receipt,
        });
  return data(
    {
      message: r.error
        ? "Transfer unavailable. Check the agreement and current custody."
        : "Receipt recorded.",
    },
    { headers, status: r.error ? 409 : 200 },
  );
}
const sourceSteps: Record<string, string> = {
  accepted: "offered",
  return_offered: "returned",
};
const officeSteps: Record<string, string> = {
  requested: "accepted",
  offered: "received",
  received: "return_offered",
};
export default function Processing() {
  const operationalLabel = useLabel();
  const q = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace"><LocalText value={"← My workspaces"} /></Link>
      <h1><LocalText value={"Processing & custody"} /></h1>
      {q.recoveryOrg && <Link to={"/work/custody-recovery?org="+q.recoveryOrg}><LocalText value={"Custody recovery requests"} /></Link>}
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      {q.sender && q.candidates.length > 0 && q.agreements.length > 0 && (
        <Form method="post">
          <h2><LocalText value={"Request processing"} /></h2>
          <input type="hidden" name="intent" value="create" />
          <label>
            <LocalText value={"Shortlisted application"} />
            <select name="application">
              {q.candidates.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} · {a.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <LocalText value={"Processing agreement"} />
            <select name="agreement">
              {q.agreements.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <LocalText value={"Deadline (UTC)"} />
            <input type="date" name="date" required />
          </label>
          <label>
            <LocalText value={"Request reference"} />
            <input name="receipt" required minLength={4} maxLength={140} />
          </label>
          <button className="button"><LocalText value={"Request processing"} /></button>
        </Form>
      )}
      {q.cases.length === 0 && <p><LocalText value={"No processing cases assigned."} /></p>}
      {q.cases.map((c) => {
        const transition = (c.source ? sourceSteps : officeSteps)[c.status];
        const returning = transition === "return_offered" || transition === "returned";
        const canRecord = returning ? c.canReturn !== false : !c.returnOnly;
        return (
          <article key={c.id} className="card">
            <h2>{c.office}</h2>
            <p><LocalText value={"Licensed agency ·"} /> {c.licensedAgency}</p>
            <p><LocalText value={"Assigned officer ·"} /> {c.officer}</p>
            <p><LocalText value={"Application ·"} /> {c.application}</p>
            <p>
              <LocalText value={"Deadline ·"} /> {c.due} · <WorkflowState value={c.status} />
            </p>
            {c.returnOnly && <p><LocalText value={"Standard processing has ended."} />{c.canReturn ? operationalLabel(" The assigned parties can complete the return handover.") : ""}</p>}
            {c.mine && <p><LocalText value={"You currently hold custody."} /></p>}
            <ol>
              {c.history.map((h, i) => (
                <li key={i}>
                  <WorkflowState value={h.status} /> · {h.receipt} · {h.at}
                </li>
              ))}
            </ol>
            {transition && canRecord && (
              <Form method="post">
                <input type="hidden" name="intent" value="step" />
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="next" value={transition} />
                <label>
                  <LocalText value={"Receipt reference"} />
                  <input
                    name="receipt"
                    minLength={4}
                    maxLength={140}
                    required
                  />
                </label>
                <button className="button">
                  <LocalText value={"Record"} /> <WorkflowState value={transition.replaceAll("_", " ")} />
                </button>
              </Form>
            )}
          </article>
        );
      })}
    </section>
  );
}
