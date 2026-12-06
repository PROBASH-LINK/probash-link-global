import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type RecoveryDesk = {
  cases:{id:string;office:string;stage:string;officer:string;people:{id:string;title:string}[]}[];
  records:{id:string;caseId:string;office:string;stage:string;replacingHolder:boolean;former:string;replacement:string;
    evidence:string;approval:string|null;receipt:string|null;expires:string;current:boolean;mayApprove:boolean;mayReceive:boolean}[];
};
function orgOf(request:Request) {
  const org=new URL(request.url).searchParams.get("org");
  if(org!==null && !z.uuid().safeParse(org).success) throw data("Organization unavailable.",{status:404});
  return org;
}
export async function loader({request}:LoaderFunctionArgs) {
  const {client,headers}=await member(request),org=orgOf(request);
  const result=await client.rpc("global_custody_recovery_desk",{target:org});
  if(result.error) throw data("Custody recovery unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({org,desk:result.data as RecoveryDesk,attempt:randomUUID()},{headers});
}
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("propose"),attempt:z.uuid(),item:z.uuid(),person:z.uuid(),proof:z.string().trim().min(10).max(180)}),
  z.object({intent:z.enum(["approve","receive"]),item:z.uuid(),proof:z.string().trim().min(4).max(140)}),
]);
export async function action({request}:ActionFunctionArgs) {
  const {client,headers}=await member(request),org=orgOf(request);
  const parsed=command.safeParse(await posted(request));
  if(!parsed.success || (org===null)===(parsed.data.intent==="receive")) return data({message:"Check your action and evidence."},{headers,status:400});
  const x=parsed.data;
  const result=x.intent==="propose" ? await client.rpc("global_custody_recover_propose",{attempt:x.attempt,item:x.item,person:x.person,proof:x.proof})
    : await client.rpc("global_custody_recover_step",{item:x.item,operation:x.intent,proof:x.proof});
  return data({message:result.error?"Recovery unavailable. Check MFA, the current holder, officer and approval deadline.":"Recovery evidence recorded."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function CustodyRecovery() {
  const {org,desk,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={org?"/organization/"+org+"/processing":"/executive"}>Workspace</Link><h1>Custody recovery</h1>
    {result && <p role="status">{result.message}</p>}
    {desk.cases.filter(c=>c.people.length).map(c=><article className="card" key={c.id}><h2>{c.office} · {c.stage}</h2>
      <p>Case · {c.id}</p><p>Assigned officer · {c.officer}</p>
      <Form method="post"><input type="hidden" name="intent" value="propose"/><input type="hidden" name="item" value={c.id}/>
        <input type="hidden" name="attempt" value={attempt}/><label>Replacement in the same office<select name="person" required defaultValue="">
          <option value="">Select officer</option>{c.people.map(p=><option key={p.id} value={p.id}>{p.title} · {p.id}</option>)}</select></label>
        <label>Reason and independent evidence of unavailability<textarea name="proof" minLength={10} maxLength={180} required/></label>
        <button>Request independent approval</button></Form></article>)}
    {!desk.records.length && <p>No recovery requests in scope.</p>}
    {desk.records.map(r=><article className="card" key={r.id}><h2>{r.office} · {r.stage}</h2><p>Case · {r.caseId}</p>
      <dl><dt>Former officer</dt><dd>{r.former}</dd><dt>Proposed replacement</dt><dd>{r.replacement}</dd>
        <dt>Reason and evidence</dt><dd>{r.evidence}</dd><dt>Independent approval</dt><dd>{r.approval ?? "Awaiting approval"}</dd>
        <dt>Receipt</dt><dd>{r.receipt ?? (r.current?"Awaiting acknowledgment":"Expired or superseded")}</dd></dl>
      {r.current && (r.mayApprove || r.mayReceive) && <Form method="post"><input type="hidden" name="intent" value={r.mayApprove?"approve":"receive"}/>
        <input type="hidden" name="item" value={r.id}/><p>Expires {new Date(r.expires).toUTCString()}</p>
        <label>{r.mayApprove?"Independent verification reference":r.replacingHolder?"Receipt for originals now in your physical custody":"Appointment acknowledgment reference"}
          <input name="proof" required minLength={4} maxLength={140}/></label>
        <button>{r.mayApprove?"Approve replacement":r.replacingHolder?"Confirm physical receipt":"Accept assignment"}</button></Form>}
    </article>)}</section>;
}
