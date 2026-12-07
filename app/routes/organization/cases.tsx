import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { employmentLinks } from "../../.server/employment-links";
import { ArrivalReports, type ArrivalReport } from "../../components/ArrivalReports";
import { randomUUID } from "node:crypto";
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
type Clearance = { item: string; step: number; result: string | null; canRecord: boolean };
type Assignment = { item: string; step: number; officer: string; due: string; choices: {id: string; name: string | null}[] };
type Stage = {
  position: number;
  label: string;
  due: string;
  evidence: string | null;
  verified: boolean;
  canRecord: boolean;
  canVerify: boolean;
};
type Triage = { id: string; mine: boolean; reviewer: string | null; choices: {id: string; name: string}[] };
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
  const desk = r.data as Desk;
  const choices = desk.manage ? await client.rpc("global_stage_assignments", { target: params.org }) : null;
  if (choices?.error && choices.error.code !== "PGRST202") throw data("Stage assignments unavailable", { headers, status: 503 });
  const clearance = await client.rpc("global_clearance_desk", { target: params.org });
  if (clearance.error && clearance.error.code !== "PGRST202") throw data("Clearance records unavailable", { headers, status: 503 });
  const clearances = ((clearance.data ?? []) as Clearance[]).map(row => ({ ...row, attempt: randomUUID() }));
  const assessments = await client.rpc("global_assessment_desk", { target: params.org });
  const hasAssessments = Array.isArray(assessments.data) && assessments.data.length > 0;
  const reports = await client.rpc("global_arrival_reports", { target: params.org });
  if (reports.error && reports.error.code !== "PGRST202") throw data("Post-arrival reports unavailable", { headers, status: 503 });
  const reviewIds = (await employmentLinks(client, params.org ?? null, headers)).map(row => row.item);
  const triage = desk.cases.some(c=>c.disputes.length) ? await client.rpc("global_dispute_triage",{target:params.org}) : null;
  if(triage?.error && triage.error.code !== "PGRST202") throw data("Complaint assignments unavailable",{headers,status:503});
  return data({ ...desk, org:params.org, triage:(triage?.data??[]) as Triage[], reviewIds, hasAssessments, reports: (reports.data ?? []) as ArrivalReport[], clearances, assignments: (choices?.data ?? []) as Assignment[] }, { headers });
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
  z.object({ intent: z.literal("review_arrival"), report: id, outcome: z.enum(["verified","returned"]), reference: ref }),
  z.object({ intent: z.literal("clearance"), item: id, step, attempt: id, outcome: z.enum(["cleared", "further_information", "refused"]), reference: ref }),
  z.object({ intent: z.literal("assign"), item: id, step, officer: id, previous: id,
    priorDue: z.iso.datetime({ offset: true }), deadline: z.iso.datetime({ local: true }) }),
  z.object({intent:z.literal("triage"), dispute:id, person:id, previous:z.union([z.literal(""),id]), reference:ref}),
  z.object({ intent: z.literal("close"), item: id }),
  z.object({
    intent: z.enum(["resolve","resolve_assigned"]),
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
  const rpc = async () => {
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
      case "triage":
        return client.rpc("global_assign_dispute",{target,item:x.dispute,person:x.person,previous:x.previous||null,proof:x.reference});
      case "resolve_assigned":
        return client.rpc("global_resolve_assigned_dispute",{target,item:x.dispute,outcome:x.outcome,proof:x.reference});
      case "resolve":
        return client.rpc("global_resolve_dispute", {
          target,
          dispute: x.dispute,
          outcome: x.outcome,
          evidence_ref: x.reference,
        });
      case "review_arrival":
        return client.rpc("global_review_arrival", {target, report_id: x.report, outcome: x.outcome, evidence_ref: x.reference});
      case "clearance":
        return client.rpc("global_clearance_result", { target, item: x.item, step: x.step, attempt_id: x.attempt,
          outcome: x.outcome, evidence_ref: x.reference });
      case "assign":
        return client.rpc("global_assign_stage", {
          target, item: x.item, step: x.step, officer: x.officer, prior_officer: x.previous,
          prior_deadline: x.priorDue, deadline: x.deadline + "Z",
        });
      case "close": {
        const closed = await client.rpc("global_case_finish", { target, item: x.item });
        return closed.error?.code === "PGRST202" ? client.rpc("global_case_close", { target, item: x.item }) : closed;
      }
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
  const operationalLabel = useLabel();
  const q = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  const clearances = new Map(q.clearances.map(row => [row.item + ":" + row.step, row]));
  const assignments = new Map(q.assignments.map(a => [a.item + ":" + a.step, a]));
  return (
    <section className="wrap page narrow">
      <Link to="/workspace"><LocalText value={"← My workspaces"} /></Link>
      <h1><LocalText value={"Employment cases"} /></h1>
      <Link to="../appeals" relative="path"><LocalText value={"Complaint appeal reviews"} /></Link>
      {q.hasAssessments && <Link to="../assessments" relative="path"><LocalText value={"Medical and skills appointments"} /></Link>}
      {r && <p role="status">{operationalLabel(r.message ?? "")}</p>}
      {q.manage && q.applications.length > 0 && q.workflows.length > 0 && (
        <Form method="post">
          <input type="hidden" name="intent" value="open" />
          <label>
            <LocalText value={"Shortlisted application"} />
            <select name="application">
              {q.applications.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            <LocalText value={"Approved workflow"} />
            <select name="workflow">
              {q.workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <LocalText value={"Responsible officer"} />
            <select name="officer">
              {q.officers.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            <LocalText value={"Initial deadline (UTC)"} />
            <input name="date" type="date" required />
          </label>
          <button className="button"><LocalText value={"Open case"} /></button>
        </Form>
      )}
      {!q.cases.length && <p><LocalText value={"No accessible cases."} /></p>}
      {q.cases.map((c) => (
        <article className="card" key={c.id}>
          <h2><LocalText value={"Case"} /> {c.id.slice(0, 8)}</h2>
          {(q.manage || c.close) && <Link to={"/employment/"+c.id+"/cancellation?org="+q.org}><LocalText value={"Cancellation and follow-up"} /></Link>}
          {q.reviewIds.includes(c.id) && <Link to={"/employment/"+c.id+"/review"}><LocalText value={"Contract and employment review"} /></Link>}
          <p>
            <WorkflowState value={c.status} /> <LocalText value={"· Application"} /> {c.application}
          </p>
          {c.stages.map((s) => (
            <section key={s.position}>
              <h3>
                {s.position}. {s.label}
              </h3>
              <p>
                {s.verified
                  ? operationalLabel("Verified")
                  : s.evidence
                    ? operationalLabel("Awaiting verification")
                    : operationalLabel("Pending evidence")}{" "}
                <LocalText value={"· Due"} /> {s.due}
              </p>
              <AssignmentForm assignment={assignments.get(c.id + ":" + s.position)} />
              {s.evidence && <p><LocalText value={"Evidence ·"} /> {s.evidence}</p>}
              <ClearanceForm clearance={clearances.get(c.id + ":" + s.position)} />
              {s.verified && s.evidence && clearances.get(c.id + ":" + s.position)?.result === "cleared" && (
                <Link to={c.id + "/clearance/" + s.position}><LocalText value={"Print verified clearance evidence"} /></Link>
              )}
              {((s.canRecord && !clearances.has(c.id + ":" + s.position)) || s.canVerify) && (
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
                    {s.canRecord ? operationalLabel("Record evidence") : operationalLabel("Verify evidence")}
                  </button>
                </Form>
              )}
            </section>
          ))}
          <ArrivalReports reports={q.reports.filter(row => row.item === c.id)} />
          {c.disputes.map((d) => {
            const assignment = q.triage.find(row => row.id === d.id);
            return (
            <section key={d.id}>
              <h3><LocalText value={"Dispute"} /></h3>
              <p>{d.detail}</p>
              {assignment?.choices.length ? <Form method="post"><input type="hidden" name="intent" value="triage"/><input type="hidden" name="dispute" value={d.id}/><input type="hidden" name="previous" value={assignment?.reviewer??""}/><label><LocalText value={"Independent reviewer"} /><select name="person" required defaultValue=""><option disabled value=""><LocalText value={"Select reviewer"} /></option>{assignment?.choices.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label><LocalText value={"Conflict check and assignment reference"} /><input name="reference" minLength={4} maxLength={180} required/></label><button><LocalText value={"Assign complaint reviewer"} /></button></Form> : null}
              {(d.canResolve || assignment?.mine) && (
                <Form method="post">
                  <input type="hidden" name="intent" value={d.canResolve ? "resolve" : "resolve_assigned"} />
                  <input type="hidden" name="dispute" value={d.id} />
                  <label>
                    <LocalText value={"Outcome"} />
                    <select name="outcome">
                      <option value="resolved_without_compensation">
                        <LocalText value={"Resolved without compensation"} />
                      </option>
                      <option value="resolved_with_compensation">
                        <LocalText value={"Resolved with compensation"} />
                      </option>
                    </select>
                  </label>
                  <Reference />
                  <button><LocalText value={"Record resolution"} /></button>
                </Form>
              )}
            </section>
          );})}
          {c.close && (
            <Form method="post">
              <input type="hidden" name="intent" value="close" />
              <input type="hidden" name="item" value={c.id} />
              <button><LocalText value={"Close after verification"} /></button>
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
      <LocalText value={"Evidence reference"} />
      <input name="reference" required minLength={4} maxLength={180} />
    </label>
  );
}
function AssignmentForm({ assignment }: { assignment?: Assignment }) {
  if (!assignment?.choices.length) return null;
  return <details><summary><LocalText value={"Assign officer and deadline"} /></summary>
    <Form method="post">
      <input type="hidden" name="intent" value="assign" />
      <input type="hidden" name="item" value={assignment.item} />
      <input type="hidden" name="step" value={assignment.step} />
      <input type="hidden" name="previous" value={assignment.officer} />
      <input type="hidden" name="priorDue" value={assignment.due} />
      <label><LocalText value={"Responsible officer"} />
        <select name="officer" required defaultValue={assignment.officer}>
          {assignment.choices.map(p => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}
        </select>
      </label>
      <label><LocalText value={"Deadline (UTC)"} />
        <input name="deadline" type="datetime-local" required defaultValue={new Date(assignment.due).toISOString().slice(0,16)} />
      </label>
      <button><LocalText value={"Save stage assignment"} /></button>
    </Form>
  </details>;
}
function ClearanceForm({ clearance }: { clearance?: Clearance & { attempt: string } }) {
  if (!clearance) return null;
  return <>
    {clearance.result && <p><LocalText value={"Last official outcome ·"} /> <WorkflowState value={clearance.result.replaceAll("_", " ")} /></p>}
    {clearance.canRecord && <Form method="post">
      <input type="hidden" name="intent" value="clearance" />
      <input type="hidden" name="item" value={clearance.item} />
      <input type="hidden" name="step" value={clearance.step} />
      <input type="hidden" name="attempt" value={clearance.attempt} />
      <label><LocalText value={"Official clearance outcome"} /><select name="outcome" required defaultValue="">
        <option value="" disabled><LocalText value={"Select an outcome"} /></option>
        <option value="cleared"><LocalText value={"Cleared"} /></option><option value="further_information"><LocalText value={"Further information requested"} /></option>
        <option value="refused"><LocalText value={"Refused"} /></option>
      </select></label>
      <Reference />
      <button><LocalText value={"Record clearance outcome"} /></button>
    </Form>}
  </>;
}
