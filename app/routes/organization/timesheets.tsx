import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Correction={id:string;version:number;starts:string;ends:string;reason:string;decision:string|null;proof:string|null;canReview:boolean};
type Desk={manage:boolean;review:boolean;people:{id:string;label:string}[];shifts:{id:string;employee:string;duty:string;onLeave:boolean;starts:string;ends:string;zone:string}[];
  intervals:{id:string;employee:string;own:boolean;starts:string;ends:string|null;originalStart:string;originalEnd:string|null;corrections:Correction[]}[]};
const stamp=z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).refine(s=>Number.isFinite(Date.parse(s+":00Z")));
const id=z.uuid(),proof=z.string().trim().min(4).max(180);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("shift"),employee:id,attempt:id,starts:stamp,ends:stamp,zone:z.string().trim().min(1).max(80),duty:z.string().trim().min(2).max(140)}),
  z.object({intent:z.literal("correct"),item:id,attempt:id,starts:stamp,ends:stamp,proof}),
  z.object({intent:z.literal("review"),item:id,choice:z.enum(["approved","declined"]),proof}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request),now=new Date();
  now.setUTCDate(now.getUTCDate()-(now.getUTCDay()+6)%7);
  const start=new URL(request.url).searchParams.get("from") ?? now.toISOString().slice(0,10);
  if(!z.iso.date().safeParse(start).success)throw data("Invalid week.",{status:400,headers});
  const result=await client.rpc("global_timesheet_desk",{target:params.org,period_start:start+"T00:00:00Z"});
  if(result.error)throw data("Timesheets unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,start,org:params.org,attempt:randomUUID()},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=command.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the employee, UTC times and evidence."},{headers,status:400});
  const x=parsed.data,target=params.org;
  const result=x.intent==="shift"?await client.rpc("global_shift_schedule",{target,person:x.employee,attempt:x.attempt,starts_at:x.starts+":00Z",ends_at:x.ends+":00Z",business_zone:x.zone,assignment:x.duty}):
    x.intent==="correct"?await client.rpc("global_timesheet_correct",{target,item:x.item,attempt:x.attempt,starts_at:x.starts+":00Z",ends_at:x.ends+":00Z",evidence:x.proof}):
    await client.rpc("global_timesheet_review",{target,item:x.item,choice:x.choice,evidence:x.proof});
  return data({message:result.error?"Unable to save. Check overlap, current access and the independent review.":"Timesheet record saved."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Times({start,end}:{start?:string;end?:string|null}){
  return <><label><LocalText value={"Start (UTC)"} /><input type="datetime-local" name="starts" defaultValue={start?new Date(start).toISOString().slice(0,16):undefined} required/></label>
    <label><LocalText value={"End (UTC)"} /><input type="datetime-local" name="ends" defaultValue={end?new Date(end).toISOString().slice(0,16):undefined} required/></label></>;
}
const utc=(v:string|null)=>v?new Date(v).toUTCString():"Open";
export default function Timesheets(){
  const operationalLabel = useLabel();
  const {desk,org,start,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Shifts and timesheets"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    <Form method="get"><label><LocalText value={"Seven days starting (UTC)"} /><input type="date" name="from" defaultValue={start} required/></label><button><LocalText value={"Show week"} /></button></Form>
    {desk.manage && desk.people.length>0 && <details><summary><LocalText value={"Schedule shift"} /></summary><Form method="post"><input type="hidden" name="intent" value="shift"/>
      <input type="hidden" name="attempt" value={attempt}/><label><LocalText value={"Employee"} /><select name="employee" required>{desk.people.map(p=><option key={p.id} value={p.id}>{p.label} · {p.id}</option>)}</select></label>
      <Times/><label><LocalText value={"Workplace time zone"} /><input name="zone" required placeholder="Asia/Dhaka"/></label><label><LocalText value={"Duty"} /><input name="duty" minLength={2} maxLength={140} required/></label>
      <button><LocalText value={"Schedule shift"} /></button></Form></details>}
    <h2><LocalText value={"Scheduled shifts"} /></h2>{!desk.shifts.length && <p><LocalText value={"No shifts in this period."} /></p>}
    {desk.shifts.map(s=><article className="card" key={s.id}><h3>{s.duty}</h3>{s.onLeave && <strong><LocalText value={"Approved leave"} /></strong>}<p><LocalText value={"Employee ·"} /> {s.employee}</p>
      <p>{new Date(s.starts).toLocaleString("en-GB",{timeZone:s.zone})} <LocalText value={"to"} /> {new Date(s.ends).toLocaleString("en-GB",{timeZone:s.zone})} · {s.zone}</p></article>)}
    <h2><LocalText value={"Attendance and corrections"} /></h2>{!desk.intervals.length && <p><LocalText value={"No intervals in this period."} /></p>}
    {desk.intervals.map(h=><article className="card" key={h.id}><h3><LocalText value={"Employee ·"} /> {h.employee}</h3>
      <p><LocalText value={"Original ·"} /> {utc(h.originalStart)} <LocalText value={"to"} /> {utc(h.originalEnd)}</p><p><LocalText value={"Effective ·"} /> {utc(h.starts)} <LocalText value={"to"} /> {utc(h.ends)}</p>
      {h.corrections.map(c=><section key={c.id}><h4><LocalText value={"Revision"} /> {c.version} · {c.decision ?? operationalLabel("pending")}</h4><p>{utc(c.starts)} <LocalText value={"to"} /> {utc(c.ends)}</p><p>{c.reason}</p>
        {c.proof && <p><LocalText value={"Review reference ·"} /> {c.proof}</p>}{c.canReview && <Form method="post"><input type="hidden" name="intent" value="review"/>
          <input type="hidden" name="item" value={c.id}/><label><LocalText value={"Review evidence"} /><input name="proof" required minLength={4} maxLength={180}/></label>
          <button name="choice" value="approved"><LocalText value={"Approve correction"} /></button><button name="choice" value="declined"><LocalText value={"Decline correction"} /></button></Form>}</section>)}
      {h.own && h.ends && !h.corrections.some(c=>!c.decision) && <details><summary><LocalText value={"Request correction"} /></summary><Form method="post"><input type="hidden" name="intent" value="correct"/>
        <input type="hidden" name="item" value={h.id}/><input type="hidden" name="attempt" value={attempt}/><Times start={h.starts} end={h.ends}/>
        <label><LocalText value={"Correction reason and evidence"} /><input name="proof" required minLength={4} maxLength={180}/></label><button><LocalText value={"Submit correction"} /></button></Form></details>}
    </article>)}</section>;
}
