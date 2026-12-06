import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Change={id:string;employee:string;kind:string;old:string|null;new:string|null;effective:string;evidence:string;decision:string|null;
  note:string|null;applied:string|null;cancelled:string|null;review:boolean;apply:boolean;cancel:boolean};
type Desk={promote:boolean;transfer:boolean;people:{id:string;name:string|null}[];units:{id:string;name:string}[];changes:Change[]};
const evidence=z.string().trim().min(4).max(180), proposal=z.object({employee:z.uuid(),attempt:z.uuid(),effective:z.iso.date(),proof:evidence});
const commands=z.discriminatedUnion("intent",[
  proposal.extend({intent:z.literal("promotion"),title:z.string().trim().min(2).max(100)}),
  proposal.extend({intent:z.literal("transfer"),unit:z.union([z.uuid(),z.literal("")])}),
  z.object({intent:z.literal("review"),item:z.uuid(),choice:z.enum(["approved","returned","cancel"]),proof:evidence}),
  z.object({intent:z.literal("apply"),item:z.uuid()}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  const result=await client.rpc("global_personnel_desk",{target:params.org});
  if(result.error)throw data("Personnel changes unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=commands.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the employee, date and evidence."},{headers,status:400});
  const x=parsed.data,target=params.org;
  const result=x.intent==="promotion"||x.intent==="transfer"
    ? await client.rpc("global_personnel_propose",{target,person:x.employee,attempt:x.attempt,operation:x.intent,title:x.intent==="promotion"?x.title:null,
        unit:x.intent==="transfer"?x.unit||null:null,from_day:x.effective,evidence:x.proof})
    : await client.rpc("global_personnel_step",{target,item:x.item,choice:x.intent==="apply"?"apply":x.choice,evidence:x.intent==="apply"?null:x.proof});
  return data({message:result.error?"Unable to save. Check the effective date, current placement and independent MFA authority.":"Personnel change recorded."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Propose({kind,desk,attempt}:{kind:"promotion"|"transfer";desk:Desk;attempt:string}){
  const label=kind==="promotion"?"Propose promotion":"Propose transfer";
  return <details><summary>{label}</summary><Form method="post"><input type="hidden" name="intent" value={kind}/><input type="hidden" name="attempt" value={attempt}/>
    <label>Employee<select name="employee" required>{desk.people.map(p=><option key={p.id} value={p.id}>{p.name||"Employee"} · {p.id}</option>)}</select></label>
    {kind==="promotion"?<label>New designation<input name="title" minLength={2} maxLength={100} required/></label>:
      <label>New placement<select name="unit"><option value="">Organization only</option>{desk.units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
    <label>Effective date<input type="date" name="effective" required/></label><label>Change reference<input name="proof" minLength={4} maxLength={180} required/></label>
    <button>{label}</button></Form></details>;
}
export default function PersonnelChanges(){
  const {desk,org,attempt}=useLoaderData<typeof loader>(),response=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}>Organization workspace</Link><h1>Promotions and transfers</h1>
    {response && <p role="status">{response.message}</p>}{desk.promote && desk.people.length>0 && <Propose kind="promotion" desk={desk} attempt={attempt}/>}
    {desk.transfer && desk.people.length>0 && <Propose kind="transfer" desk={desk} attempt={attempt}/>}
    {!desk.changes.length && <p>No personnel changes in scope.</p>}
    {desk.changes.map(c=><article className="card" key={c.id}><h2>{c.kind==="promotion"?"Promotion":"Transfer"} · {c.employee}</h2>
      <p>{c.old??(c.kind==="promotion"?"No designation":"Organization only")} → {c.new??"Organization only"}</p>
      <p>Effective {c.effective} · {c.evidence}</p><p>{c.applied?"Applied "+new Date(c.applied).toUTCString():c.cancelled?"Cancelled":c.decision??"Awaiting review"}</p>
      {c.note && <p>Review · {c.note}</p>}{c.cancelled && <p>Cancellation · {c.cancelled}</p>}
      {(c.review||c.cancel) && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="item" value={c.id}/>
        <label>Decision reference<input name="proof" minLength={4} maxLength={180} required/></label>
        {c.review && <><button name="choice" value="approved">Approve change</button><button name="choice" value="returned">Return proposal</button></>}
        {c.cancel && <button name="choice" value="cancel">Cancel unapplied approval</button>}</Form>}
      {c.apply && <Form method="post"><input type="hidden" name="intent" value="apply"/><input type="hidden" name="item" value={c.id}/>
        <button>Apply approved change</button></Form>}</article>)}</section>;
}
