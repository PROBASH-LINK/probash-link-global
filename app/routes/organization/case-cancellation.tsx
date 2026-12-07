import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useLoaderData, useActionData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Action="consent"|"withdraw"|"finance"|"cancel"|"note";
type Row=Record<Action,boolean> & {id:string;reason:string;state:string;revision:number;history:{operation:string;proof:string;at:string}[]};
const labels:Record<Action,string>={consent:"Confirm my cancellation request",withdraw:"Withdraw cancellation request",finance:"Confirm financial reconciliation",cancel:"Finalize cancellation",note:"Record follow-up"};
function scope(request:Request,item:string|undefined){
  const target=new URL(request.url).searchParams.get("org");
  if(!z.uuid().safeParse(item).success || (target!==null && !z.uuid().safeParse(target).success))throw data("Case unavailable.",{status:404});
  return {target,item};
}
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request),args=scope(request,params.item);
  const result=await client.rpc("global_case_cancellation_desk",args);
  if(result.error)throw data("Cancellation record unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as {caseStatus:string;request:boolean;requests:Row[]},target:args.target,attempt:randomUUID()},{headers});
}
const proof=z.string().trim().min(4).max(180);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("open"),attempt:z.uuid(),reason:z.string().trim().min(10).max(600),proof}),
  z.object({intent:z.literal("step"),id:z.uuid(),revision:z.coerce.number().int().positive(),operation:z.enum(["consent","withdraw","finance","cancel","note"]),proof}),
]);
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),args=scope(request,params.item),parsed=command.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the reason and evidence."},{headers,status:400});
  const x=parsed.data;
  const result=x.intent==="open"?await client.rpc("global_case_cancel_request",{...args,attempt:x.attempt,reason_text:x.reason,proof:x.proof})
    :await client.rpc("global_case_cancel_step",{target:args.target,item:x.id,expected:x.revision,operation:x.operation,proof:x.proof});
  return data({message:result.error?"Cancellation action unavailable. Check the outstanding reviews, financial records and case stage.":"Case record updated."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function CaseCancellation(){
  const operationalLabel = useLabel();
  const {desk,target,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={target?"/organization/"+target:"/track/cases"}><LocalText value={"Workspace"} /></Link><h1><LocalText value={"Case cancellation"} /></h1>
    <p><LocalText value={"Case status ·"} /> <WorkflowState value={desk.caseStatus} /></p>{result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.request && <Form method="post"><input type="hidden" name="intent" value="open"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Reason for cancellation"} /><textarea name="reason" minLength={10} maxLength={600} required/></label>
      <label><LocalText value={"Supporting reference"} /><input name="proof" minLength={4} maxLength={180} required/></label><button><LocalText value={"Request cancellation"} /></button></Form>}
    {!desk.requests.length && <p><LocalText value={"No cancellation requests."} /></p>}
    {desk.requests.map(r=><article key={r.id} className="card"><h2><WorkflowState value={r.state.replaceAll("_"," ")} /></h2><p>{r.reason}</p>
      <ol>{r.history.map((h,i)=><li key={i}>{h.operation} · {h.proof} · {new Date(h.at).toUTCString()}</li>)}</ol>
      {(Object.keys(labels) as Action[]).some(k=>r[k]) && <Form method="post"><input type="hidden" name="intent" value="step"/>
        <input type="hidden" name="id" value={r.id}/><input type="hidden" name="revision" value={r.revision}/>
        <label>{r.finance?operationalLabel("Reconciliation or zero-balance evidence"):operationalLabel("Decision reference or follow-up note")}<input name="proof" minLength={4} maxLength={180} required/></label>
        {(Object.keys(labels) as Action[]).filter(k=>r[k]).map(k=><button key={k} name="operation" value={k}>{operationalLabel(labels[k])}</button>)}</Form>}
    </article>)}</section>;
}
