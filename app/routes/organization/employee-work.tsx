import { useLabel, useText, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { Form, Link, data, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Result = {id: string; revision: number; actual: string | null; proof: string; decision: string | null; note: string | null; met: boolean | null; review: boolean};
type Work = {id: string; kind: "task" | "measure"; employee: string; title: string; starts: string; due: string; source: string;
  unit: string | null; target: string | null; direction: string | null; submit: boolean; results: Result[]};
type Desk = {tasks: boolean; measures: boolean; people: {id: string; label: string | null}[]; items: Work[]};
const evidence = z.string().trim().min(4).max(180);
const numberText = z.string().regex(/^-?\d{1,12}(?:\.\d{1,8})?$/);
const assignment = z.object({attempt:z.uuid(), employee:z.uuid(), title:z.string().trim().min(3).max(140), starts:z.iso.date(), due:z.iso.date(), source:evidence});
const command = z.discriminatedUnion("intent", [
  assignment.extend({intent:z.literal("task")}),
  assignment.extend({intent:z.literal("measure"), unit:z.string().trim().min(1).max(48), target:numberText, direction:z.enum(["minimum","maximum"])}),
  z.object({intent:z.literal("submit"), item:z.uuid(), attempt:z.uuid(), actual:numberText.optional(), proof:evidence}),
  z.object({intent:z.literal("review"), item:z.uuid(), choice:z.enum(["accepted","returned"]), proof:evidence}),
]);
export async function loader({request,params}: LoaderFunctionArgs) {
  const {client,headers} = await member(request);
  const result = await client.rpc("global_employee_work_desk", {target:params.org});
  if (result.error) throw data("Employee work unavailable.",{headers,status:result.error.code==="42501"?403:503});
  const desk = result.data as Desk;
  const openOnly = new URL(request.url).searchParams.get("view") === "my-open-work";
  return data({desk:openOnly ? {...desk,items:desk.items.filter(item=>item.submit)} : desk,
    openOnly,org:params.org,attempt:randomUUID()},{headers});
}
export async function action({request,params}: ActionFunctionArgs) {
  const {client,headers} = await member(request);
  const parsed = command.safeParse(await posted(request));
  if (!parsed.success) return data({message:"Check the dates, values and evidence reference."},{headers,status:400});
  const x = parsed.data, target = params.org;
  let result;
  if (x.intent==="task" || x.intent==="measure") {
    result=await client.rpc("global_work_assign",{target,attempt:x.attempt,person:x.employee,category:x.intent,name:x.title,from_day:x.starts,to_day:x.due,
      reference:x.source,metric_unit:x.intent==="measure"?x.unit:null,metric_target:x.intent==="measure"?x.target:null,comparison:x.intent==="measure"?x.direction:null});
  } else if (x.intent==="submit") {
    result=await client.rpc("global_work_submit",{target,item:x.item,attempt:x.attempt,observed:x.actual??null,evidence:x.proof});
  } else {
    result=await client.rpc("global_work_review",{target,item:x.item,choice:x.choice,evidence:x.proof});
  }
  return data({message:result.error?"Unable to save. Check access, dates and the current review.":"Employee work record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Evidence({label,name="proof"}:{label:string;name?:string}) {
  return <label>{label}<input name={name} minLength={4} maxLength={180} required/></label>;
}
function Assign({kind,people,attempt}:{kind:"task"|"measure";people:Desk["people"];attempt:string}) {
  const operationalLabel = useLabel();
  const label=kind==="task"?"Assign task":"Set performance measure";
  return <details><summary>{label}</summary><Form method="post"><input type="hidden" name="intent" value={kind}/>
    <input type="hidden" name="attempt" value={attempt}/><label><LocalText value={"Employee"} /><select name="employee" required>{people.map(p=>
      <option key={p.id} value={p.id}>{p.label || operationalLabel("Employee")} · {p.id}</option>)}</select></label>
    <label><LocalText value={"Title"} /><input name="title" minLength={3} maxLength={140} required/></label>
    <label><LocalText value={"Start date"} /><input type="date" name="starts" required/></label><label><LocalText value={"Due date"} /><input type="date" name="due" required/></label>
    <Evidence name="source" label="Assignment or measurement source"/>
    {kind==="measure" && <><label><LocalText value={"Unit"} /><input name="unit" maxLength={48} required/></label><label><LocalText value={"Target"} /><input name="target" type="number" step="any" required/></label>
      <label><LocalText value={"Target direction"} /><select name="direction"><option value="minimum"><LocalText value={"At least"} /></option><option value="maximum"><LocalText value={"At most"} /></option></select></label></>}
    <button>{label}</button></Form></details>;
}
export default function EmployeeWork() {
  const operationalLabel = useLabel();
  const t = useText();
  const {desk,attempt,org,openOnly}=useLoaderData<typeof loader>(),response=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Employee tasks and performance"} /></h1>
    {response && <p role="status">{operationalLabel(response.message ?? "")}</p>}
    {openOnly && <>
      <h2>{t("Tasks and measures ready to submit", "জমা দেওয়ার জন্য প্রস্তুত কাজ ও সূচক", "مهام ومؤشرات جاهزة للتسليم")}</h2>
      <Link to=".">{t("Show all available employee work", "কর্মীদের উপলভ্য সব কাজ দেখুন", "عرض جميع أعمال الموظفين المتاحة")}</Link>
    </>}
    {!openOnly && desk.tasks && desk.people.length>0 && <Assign kind="task" people={desk.people} attempt={attempt}/>}
    {!openOnly && desk.measures && desk.people.length>0 && <Assign kind="measure" people={desk.people} attempt={attempt}/>}
    {!desk.items.length && <p>{openOnly
      ? t("No work is ready for you to submit.", "আপনার জমা দেওয়ার জন্য কোনো কাজ প্রস্তুত নেই।", "لا يوجد عمل جاهز لتسليمه.")
      : operationalLabel("No assigned tasks or performance measures.")}</p>}
    {desk.items.map(w=><article className="card" key={w.id}><h2>{w.title}</h2><p>{w.starts} <LocalText value={"to"} /> {w.due} <LocalText value={"· Employee"} /> {w.employee}</p>
      <p><LocalText value={"Source ·"} /> {w.source}</p>{w.kind==="measure" && <p><LocalText value={"Target ·"} /> {w.direction==="minimum"?operationalLabel("At least"):operationalLabel("At most")} {w.target} {w.unit}</p>}
      {w.results.map(r=><section key={r.id}><h3><LocalText value={"Submission"} /> {r.revision} · {r.decision ?? operationalLabel("awaiting review")}</h3><p>{r.proof}</p>
        {r.actual!==null && <p><LocalText value={"Observed ·"} /> {r.actual} {w.unit}</p>}{r.note && <p><LocalText value={"Review ·"} /> {r.note}</p>}
        {r.met!==null && <strong>{r.met?operationalLabel("Target met"):operationalLabel("Target missed")}</strong>}
        {r.review && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="item" value={r.id}/>
          <Evidence label="Review evidence"/><button name="choice" value="accepted"><LocalText value={"Accept evidence"} /></button><button name="choice" value="returned"><LocalText value={"Return for revision"} /></button></Form>}</section>)}
      {w.submit && <Form method="post"><input type="hidden" name="intent" value="submit"/><input type="hidden" name="attempt" value={attempt}/><input type="hidden" name="item" value={w.id}/>
        {w.kind==="measure" && <label><LocalText value={"Observed value ("} />{w.unit})<input type="number" step="any" name="actual" required/></label>}
        <Evidence label="Completion evidence"/><button><LocalText value={"Submit for review"} /></button></Form>}
    </article>)}</section>;
}
