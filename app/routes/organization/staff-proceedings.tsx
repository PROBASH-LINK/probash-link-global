import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, isRouteErrorResponse, useRouteError, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Examiner={id:string;name:string|null};
type Proceeding={id:string;kind:string;subject:string|null;examiner:string;statement:string;evidence:string;revision:number;closed:boolean;
  respond:boolean;decide:boolean;reassign:boolean;events:{action:string;details:string;proof:string;at:string}[]};
type Desk={grievance:boolean;discipline:boolean;reviewers:Examiner[];cases:Proceeding[]};
const proof=z.string().trim().min(4).max(180),detail=z.string().trim().min(4).max(1600);
const commands=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("open"),category:z.enum(["grievance","discipline"]),attempt:z.uuid(),person:z.union([z.uuid(),z.literal("")]),
    examiner:z.uuid(),detail:z.string().trim().min(10).max(1600),proof}),
  z.object({intent:z.literal("event"),operation:z.enum(["response","decision","reassign"]),attempt:z.uuid(),item:z.uuid(),
    version:z.coerce.number().int().nonnegative(),replacement:z.uuid().optional(),detail,proof}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  headers.set("Cache-Control","private, no-store");
  const result=await client.rpc("global_staff_case_desk",{target:params.org});
  if(result.error)throw data("Confidential staff reviews require assigned access and MFA.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
export function ErrorBoundary(){
  const error=useRouteError();
  if(!isRouteErrorResponse(error)||error.status!==403)throw error;
  return <section className="wrap page narrow"><h1><LocalText value={"Confidential staff reviews"} /></h1><p><LocalText value={"Assigned access and a verified MFA session are required."} /></p><Link to="/auth/mfa"><LocalText value={"Verify MFA"} /></Link></section>;
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=commands.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the people, statement and evidence reference."},{headers,status:400});
  const x=parsed.data,target=params.org;
  const result=x.intent==="open"
    ? await client.rpc("global_staff_case_open",{target,attempt:x.attempt,category:x.category,person:x.person||null,reviewer:x.examiner,details:x.detail,proof:x.proof})
    : await client.rpc("global_staff_case_event",{target,item:x.item,attempt:x.attempt,expected:x.version,action_name:x.operation,details:x.detail,proof:x.proof,replacement:x.replacement??null});
  return data({message:result.error?"Unable to save. Check current access, MFA, the assigned reviewer and the employee response.":"Private review record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function ExaminerSelect({list,name}:{list:Examiner[];name:string}){
  const operationalLabel = useLabel();
  return <label><LocalText value={"Independent examiner"} /><select name={name} required defaultValue=""><option value="" disabled><LocalText value={"Select examiner"} /></option>
    {list.map(r=><option key={r.id} value={r.id}>{r.name||operationalLabel("Reviewer")} · {r.id}</option>)}</select></label>;
}
function Statement({text,min=4}:{text:string;min?:number}){
  return <><label>{text}<textarea name="detail" minLength={min} maxLength={1600} required/></label>
    <label><LocalText value={"Evidence reference"} /><input name="proof" minLength={4} maxLength={180} required/></label></>;
}
export default function StaffProceedings(){
  const operationalLabel = useLabel();
  const {desk,org,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Confidential staff reviews"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {(["grievance","discipline"] as const).filter(k=>desk[k]).map(k=><details key={k}><summary>{k==="grievance"?operationalLabel("Submit a grievance"):operationalLabel("Open a disciplinary proceeding")}</summary>
      {desk.reviewers.length===0?<p><LocalText value={"No eligible independent examiner is available."} /></p>:<Form method="post"><input type="hidden" name="intent" value="open"/>
        <input type="hidden" name="category" value={k}/><input type="hidden" name="attempt" value={attempt}/>
        <label>{k==="grievance"?operationalLabel("Named employee ID, if applicable"):operationalLabel("Employee ID")}<input name="person" required={k==="discipline"}/></label>
        <ExaminerSelect list={desk.reviewers} name="examiner"/><Statement text={k==="grievance"?"Private grievance statement":"Notice to the employee"} min={10}/><button><LocalText value={"Submit private record"} /></button>
      </Form>}</details>)}
    {!desk.cases.length && <p><LocalText value={"No proceedings assigned to you."} /></p>}
    {desk.cases.map(c=><article className="card" key={c.id}><h2>{c.kind==="grievance"?operationalLabel("Grievance"):operationalLabel("Disciplinary proceeding")} · {c.closed?operationalLabel("Closed"):operationalLabel("Open")}</h2>
      <p>{c.statement}</p><p><LocalText value={"Evidence ·"} /> {c.evidence}</p><p><LocalText value={"Assigned examiner ·"} /> {c.examiner}</p>
      {c.events.map((e,i)=><section key={i}><h3>{e.action} · {new Date(e.at).toUTCString()}</h3><p>{e.details}</p><p><LocalText value={"Evidence ·"} /> {e.proof}</p></section>)}
      {(["response","decision","reassign"] as const).filter(op=>op==="response"?c.respond:op==="decision"?c.decide:c.reassign).map(op=>
        <Form method="post" key={op}><input type="hidden" name="intent" value="event"/><input type="hidden" name="item" value={c.id}/>
          <input type="hidden" name="attempt" value={attempt}/><input type="hidden" name="version" value={c.revision}/><input type="hidden" name="operation" value={op}/>
          {op==="reassign" && <ExaminerSelect list={desk.reviewers.filter(p=>p.id!==c.subject)} name="replacement"/>}
          <Statement text={op==="response"?"Your response":op==="decision"?"Independent outcome":"Reason for reassignment"}/>
          <button>{op==="response"?operationalLabel("Record response"):op==="decision"?operationalLabel("Record final outcome"):operationalLabel("Assign replacement examiner")}</button></Form>)}</article>)}</section>;
}
