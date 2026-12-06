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
  return <><label>Start (UTC)<input type="datetime-local" name="starts" defaultValue={start?new Date(start).toISOString().slice(0,16):undefined} required/></label>
    <label>End (UTC)<input type="datetime-local" name="ends" defaultValue={end?new Date(end).toISOString().slice(0,16):undefined} required/></label></>;
}
const utc=(v:string|null)=>v?new Date(v).toUTCString():"Open";
export default function Timesheets(){
  const {desk,org,start,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}>Organization workspace</Link><h1>Shifts and timesheets</h1>
    {result && <p role="status">{result.message}</p>}
    <Form method="get"><label>Seven days starting (UTC)<input type="date" name="from" defaultValue={start} required/></label><button>Show week</button></Form>
    {desk.manage && desk.people.length>0 && <details><summary>Schedule shift</summary><Form method="post"><input type="hidden" name="intent" value="shift"/>
      <input type="hidden" name="attempt" value={attempt}/><label>Employee<select name="employee" required>{desk.people.map(p=><option key={p.id} value={p.id}>{p.label} · {p.id}</option>)}</select></label>
      <Times/><label>Workplace time zone<input name="zone" required placeholder="Asia/Dhaka"/></label><label>Duty<input name="duty" minLength={2} maxLength={140} required/></label>
      <button>Schedule shift</button></Form></details>}
    <h2>Scheduled shifts</h2>{!desk.shifts.length && <p>No shifts in this period.</p>}
    {desk.shifts.map(s=><article className="card" key={s.id}><h3>{s.duty}</h3>{s.onLeave && <strong>Approved leave</strong>}<p>Employee · {s.employee}</p>
      <p>{new Date(s.starts).toLocaleString("en-GB",{timeZone:s.zone})} to {new Date(s.ends).toLocaleString("en-GB",{timeZone:s.zone})} · {s.zone}</p></article>)}
    <h2>Attendance and corrections</h2>{!desk.intervals.length && <p>No intervals in this period.</p>}
    {desk.intervals.map(h=><article className="card" key={h.id}><h3>Employee · {h.employee}</h3>
      <p>Original · {utc(h.originalStart)} to {utc(h.originalEnd)}</p><p>Effective · {utc(h.starts)} to {utc(h.ends)}</p>
      {h.corrections.map(c=><section key={c.id}><h4>Revision {c.version} · {c.decision ?? "pending"}</h4><p>{utc(c.starts)} to {utc(c.ends)}</p><p>{c.reason}</p>
        {c.proof && <p>Review reference · {c.proof}</p>}{c.canReview && <Form method="post"><input type="hidden" name="intent" value="review"/>
          <input type="hidden" name="item" value={c.id}/><label>Review evidence<input name="proof" required minLength={4} maxLength={180}/></label>
          <button name="choice" value="approved">Approve correction</button><button name="choice" value="declined">Decline correction</button></Form>}</section>)}
      {h.own && h.ends && !h.corrections.some(c=>!c.decision) && <details><summary>Request correction</summary><Form method="post"><input type="hidden" name="intent" value="correct"/>
        <input type="hidden" name="item" value={h.id}/><input type="hidden" name="attempt" value={attempt}/><Times start={h.starts} end={h.ends}/>
        <label>Correction reason and evidence<input name="proof" required minLength={4} maxLength={180}/></label><button>Submit correction</button></Form></details>}
    </article>)}</section>;
}
