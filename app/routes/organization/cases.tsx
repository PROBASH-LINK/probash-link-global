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
type Stage = {
  position: number;
  label: string;
  due: string;
  evidence: string | null;
  verified: boolean;
  canRecord: boolean;
  canVerify: boolean;
};
type Case = {
  id: string;
  application: string;
  status: string;
  close: boolean;
  stages: Stage[];
  disputes: { id: string; detail: string; canResolve: boolean }[];
};
type Desk = {
  manage: boolean;
  applications: string[];
  officers: string[];
  workflows: { id: string; label: string }[];
  cases: Case[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_case_desk", { target: params.org });
  if (r.error)
    throw data("Case access unavailable", {
      status: r.error.code === "42501" ? 403 : 503,
      headers,
    });
  return data(r.data as Desk, { headers });
}
const id = z.uuid(),
  ref = z.string().trim().min(4).max(180),
  step = z.coerce.number().int().positive();
const command = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("open"),
    application: id,
    workflow: id,
    officer: id,
    date: z.iso.date(),
  }),
  z.object({ intent: z.literal("record"), item: id, step, reference: ref }),
  z.object({ intent: z.literal("verify"), item: id, step }),
  z.object({ intent: z.literal("close"), item: id }),
  z.object({
    intent: z.literal("resolve"),
    dispute: id,
    reference: ref,
    outcome: z.enum([
      "resolved_with_compensation",
      "resolved_without_compensation",
    ]),
  }),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const input = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success)
    return data(
      { message: "Check the selected case and evidence reference." },
      { status: 400, headers },
    );
  const x = input.data,
    target = params.org;
  const rpc = () => {
    switch (x.intent) {
      case "open":
        return client.rpc("global_case_open", {
          target,
          application: x.application,
          workflow: x.workflow,
          officer: x.officer,
          first_deadline: x.date + "T00:00:00Z",
        });
      case "record":
      case "verify":
        return client.rpc("global_stage_record", {
          target,
          item: x.item,
          step: x.step,
          evidence_ref: x.intent === "record" ? x.reference : null,
          verify: x.intent === "verify",
        });
      case "resolve":
        return client.rpc("global_resolve_dispute", {
          target,
          dispute: x.dispute,
          outcome: x.outcome,
          evidence_ref: x.reference,
        });
      case "close":
        return client.rpc("global_case_close", { target, item: x.item });
    }
  };
  const result = await rpc();
  return data(
    {
      message: result.error
        ? "Action unavailable. Check preceding stages, evidence and outstanding disputes."
        : "Case updated.",
    },
    { status: result.error ? 409 : 200, headers },
  );
}
export default function Cases() {
  const q = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace">← My workspaces</Link>
      <h1>Employment cases</h1>
      {r && <p role="status">{r.message}</p>}
      {q.manage && q.applications.length > 0 && q.workflows.length > 0 && (
        <Form method="post">
          <input type="hidden" name="intent" value="open" />
          <label>
            Shortlisted application
            <select name="application">
              {q.applications.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            Approved workflow
            <select name="workflow">
              {q.workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Responsible officer
            <select name="officer">
              {q.officers.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            Initial deadline (UTC)
            <input name="date" type="date" required />
          </label>
          <button className="button">Open case</button>
        </Form>
      )}
      {!q.cases.length && <p>No accessible cases.</p>}
      {q.cases.map((c) => (
        <article className="card" key={c.id}>
          <h2>Case {c.id.slice(0, 8)}</h2>
          <p>
            {c.status} · Application {c.application}
          </p>
          {c.stages.map((s) => (
            <section key={s.position}>
              <h3>
                {s.position}. {s.label}
              </h3>
              <p>
                {s.verified
                  ? "Verified"
                  : s.evidence
                    ? "Awaiting verification"
                    : "Pending evidence"}{" "}
                · Due {s.due}
              </p>
              {s.evidence && <p>Evidence · {s.evidence}</p>}
              {(s.canRecord || s.canVerify) && (
                <Form method="post">
                  <input
                    type="hidden"
                    name="intent"
                    value={s.canRecord ? "record" : "verify"}
                  />
                  <input type="hidden" name="item" value={c.id} />
                  <input type="hidden" name="step" value={s.position} />
                  {s.canRecord && <Reference />}
                  <button>
                    {s.canRecord ? "Record evidence" : "Verify evidence"}
                  </button>
                </Form>
              )}
            </section>
          ))}
          {c.disputes.map((d) => (
            <section key={d.id}>
              <h3>Dispute</h3>
              <p>{d.detail}</p>
              {d.canResolve && (
                <Form method="post">
                  <input type="hidden" name="intent" value="resolve" />
                  <input type="hidden" name="dispute" value={d.id} />
                  <label>
                    Outcome
                    <select name="outcome">
                      <option value="resolved_without_compensation">
                        Resolved without compensation
                      </option>
                      <option value="resolved_with_compensation">
                        Resolved with compensation
                      </option>
                    </select>
                  </label>
                  <Reference />
                  <button>Record resolution</button>
                </Form>
              )}
            </section>
          ))}
          {c.close && (
            <Form method="post">
              <input type="hidden" name="intent" value="close" />
              <input type="hidden" name="item" value={c.id} />
              <button>Close after verification</button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
function Reference() {
  return (
    <label>
      Evidence reference
      <input name="reference" required minLength={4} maxLength={180} />
    </label>
  );
}
