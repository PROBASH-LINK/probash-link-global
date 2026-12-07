import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Service={id:string;mandate:string;invoice:string;total:string;currency:string;policies:{id:string;label:string;version:string;amount:string}[]};
type Claim={id:string;contract:string;invoice:string;partner:string;clause:string;currency:string;amount:string;total:string;percentage:string|null;
  status:string|null;receipt:string|null;accept:boolean;enter:boolean;entries:{reference:string;status:string}[]};
type Desk={services:Service[];claims:Claim[]};
const proof=z.string().trim().min(4).max(180);
const commands=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("propose"),service:z.uuid(),attempt:z.uuid(),policy:z.uuid(),percentage:z.union([z.literal(""),z.string().regex(/^\d{1,3}(?:\.\d{1,6})?$/)]),proof}),
  z.object({intent:z.literal("accept"),item:z.uuid(),choice:z.enum(["accepted","returned"]),proof}),
  z.object({intent:z.literal("enter"),item:z.uuid(),attempt:z.uuid(),proof:z.string().trim().min(4).max(140)}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  const result=await client.rpc("global_commission_desk",{target:params.org});
  if(result.error)throw data("Commissions unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=commands.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the agreement reference, policy and evidence."},{headers,status:400});
  const x=parsed.data,target=params.org;
  let result;
  if(x.intent==="propose")result=await client.rpc("global_commission_propose",{target,service:x.service,attempt:x.attempt,rate:x.policy,pct:x.percentage||null,evidence:x.proof});
  else if(x.intent==="accept")result=await client.rpc("global_commission_accept",{target,item:x.item,choice:x.choice,evidence:x.proof});
  else result=await client.rpc("global_commission_enter",{target,item:x.item,attempt_id:x.attempt,evidence:x.proof});
  return data({message:result.error?"Unable to save. Check contract amounts, journal mapping, MFA and signing authority.":"Commission record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function Commissions(){
  const operationalLabel = useLabel();
  const {desk,org,attempt}=useLoaderData<typeof loader>(),response=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Partner commissions"} /></h1>
    {response && <p role="status">{operationalLabel(response.message ?? "")}</p>}
    {!desk.claims.length && !desk.services.length && <p><LocalText value={"No matched services or commissions available."} /></p>}
    {desk.services.map(s=><article className="card" key={s.id}><h2>{s.invoice} · {s.currency} {s.total}</h2><p><LocalText value={"Agreement ·"} /> {s.mandate}</p>
      {s.policies.length ? <Form method="post"><input type="hidden" name="intent" value="propose"/><input type="hidden" name="service" value={s.id}/>
        <input type="hidden" name="attempt" value={attempt}/><label><LocalText value={"Approved commission"} /><select name="policy" required>{s.policies.map(p=><option key={p.id} value={p.id}>
          {p.label} · {p.version} · {s.currency} {p.amount}</option>)}</select></label>
        <label><LocalText value={"Contract percentage, if applicable"} /><input name="percentage" type="number" min="0.000001" max="100" step="any"/></label>
        <label><LocalText value={"Commission clause reference"} /><input name="proof" minLength={4} maxLength={180} required/></label><button><LocalText value={"Send for partner agreement"} /></button></Form> :
        <p><LocalText value={"No approved commission policy in this invoice currency."} /></p>}</article>)}
    {desk.claims.map(c=><article className="card" key={c.id}><h2>{c.partner} · {c.currency} {c.amount}</h2><p>{c.contract} · {c.clause}</p>
      <p><LocalText value={"Invoice"} /> {c.invoice} · {c.currency} {c.total} · {c.percentage===null?operationalLabel("Fixed commission"):c.percentage+"%"}</p><p>{c.status == null ? operationalLabel("Awaiting partner consent") : <WorkflowState value={c.status} />}</p>
      {c.receipt && <p><LocalText value={"Partner reference ·"} /> {c.receipt}</p>}{c.accept && <Form method="post"><input type="hidden" name="intent" value="accept"/><input type="hidden" name="item" value={c.id}/>
        <label><LocalText value={"Decision reference"} /><input name="proof" minLength={4} maxLength={180} required/></label><button name="choice" value="accepted"><LocalText value={"Accept commission"} /></button>
        <button name="choice" value="returned"><LocalText value={"Return for correction"} /></button></Form>}
      {c.entries.map(e=><p key={e.reference}>{e.reference} · <WorkflowState value={e.status} /></p>)}
      {c.enter && c.entries.every(e=>e.status==="reversed") && <Form method="post"><input type="hidden" name="intent" value="enter"/>
        <input type="hidden" name="item" value={c.id}/><input type="hidden" name="attempt" value={attempt}/>
        <label><LocalText value={"Journal reference"} /><input name="proof" minLength={4} maxLength={140} required/></label><button><LocalText value={"Enter commission for independent posting"} /></button></Form>}
    </article>)}</section>;
}
