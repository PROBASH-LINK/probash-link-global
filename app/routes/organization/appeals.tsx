import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import {
  data,
  Form,
  Link,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

const operations = [
  "submit",
  "claim",
  "escalate",
  "decide",
  "correct",
  "finance",
  "finalize",
] as const;
const labels = {
  submit: "Submit appeal",
  claim: "Take independent review",
  escalate: "Escalate overdue review",
  decide: "Record appeal decision",
  correct: "Record corrective action",
  finance: "Confirm financial review",
  finalize: "Record final resolution",
};
type Operation = (typeof operations)[number];
type Appeal = {
  id: string;
  original: string | null;
  originalRef: string | null;
  reason: string | null;
  submissionRef: string | null;
  state: string;
  revision: number;
  due: string | null;
  overdue: boolean;
  decision: string | null;
  decisionRef: string | null;
  actions: Operation[];
  history: { operation: string; at: string; evidence: string }[] | null;
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const result = await client.rpc("global_appeals", {
    target: params.org ?? null,
  });
  if (result.error)
    throw data(
      result.error.code === "PGRST202"
        ? "Appeals are awaiting the development database update."
        : "Appeal records unavailable.",
      { headers, status: 503 },
    );
  return data({ rows: result.data as Appeal[], org: params.org }, { headers });
}
export async function action({ request, params }: ActionFunctionArgs) {
  const fields = await posted(request);
  const { client, headers } = await member(request);
  const input = z
    .object({
      id: z.uuid(),
      revision: z.coerce.number().int().nonnegative(),
      operation: z.enum(operations),
      proof: z.string().trim().min(4).max(180),
      detail: z.string().trim().max(1000).optional(),
      deadline: z.iso.datetime({ local: true }).optional(),
    })
    .safeParse(fields);
  if (!input.success)
    return data(
      { message: "Check the evidence and form details." },
      { status: 400, headers },
    );
  const v = input.data;
  const result = await client.rpc("global_appeal_step", {
    target: params.org ?? null,
    item: v.id,
    expected: v.revision,
    operation: v.operation,
    proof: v.proof,
    detail: v.detail ?? null,
    deadline: v.deadline ? v.deadline + "Z" : null,
  });
  return data(
    {
      message: result.error
        ? "The appeal could not be updated. Check the deadline, permissions and current decision."
        : "Appeal saved.",
    },
    { headers, status: result.error ? 409 : 200 },
  );
}
export default function Appeals() {
  const operationalLabel = useLabel();
  const { rows, org } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to={org ? "/workspace" : "/track/cases"}>
        ← {org ? operationalLabel("My workspace") : operationalLabel("My employment cases")}
      </Link>
      <h1><LocalText value={"Complaint appeals"} /></h1>
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      {!rows.length && (
        <p><LocalText value={"No complaint decisions or appeals are available to this account."} /></p>
      )}
      {rows.map((row) => (
        <article className="card" key={row.id}>
          <h2><LocalText value={"Complaint"} /> {row.id.slice(0, 8)}</h2>
          {row.original && (
            <p>
              <LocalText value={"Original decision ·"} /> <WorkflowState value={row.original.replaceAll("_", " ")} /> ·{" "}
              {row.originalRef}
            </p>
          )}
          <p><LocalText value={"Appeal status ·"} /> <WorkflowState value={row.state} /></p>
          {row.reason && (
            <p>
              {row.reason} · {row.submissionRef}
            </p>
          )}
          {row.due && (
            <p>
              <LocalText value={"Review deadline ·"} />{" "}
              {new Date(row.due).toISOString().slice(0, 16).replace("T", " ")}{" "}
              UTC {row.overdue && operationalLabel("(overdue)")}
            </p>
          )}
          {row.decision && (
            <p>
              <LocalText value={"Appeal decision ·"} /> {row.decision} · {row.decisionRef}
            </p>
          )}
          {!!row.history?.length && (
            <details>
              <summary><LocalText value={"Decision and evidence history"} /></summary>
              <ol>
                {row.history.map((e, i) => (
                  <li key={i}>
                    {e.at.slice(0, 10)} · {e.operation} · {e.evidence}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {row.actions.map((op) => (
            <Form method="post" key={op}>
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="revision" value={row.revision} />
              <input type="hidden" name="operation" value={op} />
              {op === "submit" && (
                <label>
                  <LocalText value={"Reason for appeal"} />
                  <textarea
                    name="detail"
                    minLength={10}
                    maxLength={1000}
                    required
                  />
                </label>
              )}
              {op === "claim" && (
                <label>
                  <LocalText value={"Review deadline (UTC)"} />
                  <input name="deadline" type="datetime-local" required />
                </label>
              )}
              {op === "decide" && (
                <label>
                  <LocalText value={"Decision"} />
                  <select name="detail" required defaultValue="">
                    <option disabled value="">
                      <LocalText value={"Select a decision"} />
                    </option>
                    <option value="uphold"><LocalText value={"Uphold original decision"} /></option>
                    <option value="correct"><LocalText value={"Correct original decision"} /></option>
                    <option value="compensation"><LocalText value={"Review compensation"} /></option>
                    <option value="refund"><LocalText value={"Review refund"} /></option>
                  </select>
                </label>
              )}
              <label>
                {op === "finance"
                  ? operationalLabel("Reconciled payment or refund reference")
                  : operationalLabel("Evidence reference")}
                <input name="proof" minLength={4} maxLength={180} required />
              </label>
              <button>{operationalLabel(labels[op])}</button>
            </Form>
          ))}
        </article>
      ))}
    </section>
  );
}
