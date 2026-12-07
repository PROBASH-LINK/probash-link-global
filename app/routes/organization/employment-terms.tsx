import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Terms = {id:string;employee:string;starts:string;due:string;cycle:string;rate:string;overtime:string;currency:string;reference:string;
  offer:string|null;response:string|null;receipt:string|null;respond:boolean;review:boolean;version:number;decisions:{decision:string;proof:string;next:string|null}[]};
type Desk = {candidates:{id:string;employee:string;title:string}[];records:Terms[]};
const proof=z.string().trim().min(4).max(180),money=z.string().regex(/^\d{1,14}(?:\.\d{1,2})?$/);
const form=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("prepare"),employment:z.uuid(),attempt:z.uuid(),starts:z.iso.date(),due:z.iso.date(),cycle:z.enum(["week","month","hour"]),
    base:money,overtime:money,currency:z.string().regex(/^[A-Z]{3}$/),proof}),
  z.object({intent:z.literal("respond"),item:z.uuid(),choice:z.enum(["accepted","returned"]),proof}),
  z.object({intent:z.literal("probation"),item:z.uuid(),attempt:z.uuid(),version:z.coerce.number().int().nonnegative(),
    choice:z.enum(["confirmed","extended","not_confirmed"]),next:z.union([z.iso.date(),z.literal("")]),proof}),
]);
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  headers.set("Cache-Control","private, no-store");
  const result=await client.rpc("global_terms_desk",{target:params.org});
  if(result.error) throw data("Employment terms unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,attempt:randomUUID(),org:params.org},{headers});
}
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request),parsed=form.safeParse(await posted(request));
  if(!parsed.success) return data({message:"Check the dates, contract values and evidence."},{headers,status:400});
  const x=parsed.data,target=params.org;
  let result;
  if(x.intent==="prepare") result=await client.rpc("global_terms_prepare",{target,employment:x.employment,attempt:x.attempt,from_day:x.starts,due_day:x.due,
    cycle:x.cycle,base:x.base,overtime:x.overtime,denomination:x.currency,reference:x.proof});
  else if(x.intent==="respond") result=await client.rpc("global_terms_respond",{target,item:x.item,choice:x.choice,evidence:x.proof});
  else result=await client.rpc("global_probation_decide",{target,item:x.item,attempt:x.attempt,expected:x.version,choice:x.choice,review_on:x.next||null,evidence:x.proof});
  return data({message:result.error?"Unable to save. Check eligibility, dates and review authority.":"Employment record saved."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Evidence({label}:{label:string}) {
  return <label>{label}<input name="proof" minLength={4} maxLength={180} required/></label>;
}
export default function EmploymentTerms(){
  const operationalLabel = useLabel();
  const {desk,attempt,org}=useLoaderData<typeof loader>(),response=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Employment terms and probation"} /></h1>
    {response && <p role="status">{operationalLabel(response.message ?? "")}</p>}
    {desk.candidates.length>0 && <details><summary><LocalText value={"Record initial contract terms"} /></summary><Form method="post">
      <input type="hidden" name="intent" value="prepare"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Onboarded employee"} /><select name="employment" required>{desk.candidates.map(c=><option key={c.id} value={c.id}>{c.title} · {c.employee}</option>)}</select></label>
      <label><LocalText value={"Contract start"} /><input type="date" name="starts" required/></label><label><LocalText value={"Probation review date"} /><input type="date" name="due" required/></label>
      <label><LocalText value={"Base pay period"} /><select name="cycle"><option value="month"><LocalText value={"Month"} /></option><option value="week"><LocalText value={"Week"} /></option><option value="hour"><LocalText value={"Hour"} /></option></select></label>
      <label><LocalText value={"Contractual base rate"} /><input type="number" name="base" min="0.01" step="0.01" required/></label>
      <label><LocalText value={"Contractual overtime rate per hour"} /><input type="number" name="overtime" min="0" step="0.01" required/></label>
      <label><LocalText value={"Currency"} /><input name="currency" minLength={3} maxLength={3} pattern="[A-Z]{3}" required/></label>
      <Evidence label="Signed contract reference"/><button><LocalText value={"Send terms for employee review"} /></button></Form></details>}
    {!desk.records.length && <p><LocalText value={"No employment terms available."} /></p>}
    {desk.records.map(t=><article className="card" key={t.id}><h2><LocalText value={"Employee ·"} /> {t.employee}</h2><p><LocalText value={"Contract"} /> {t.reference} · {t.response ?? operationalLabel("awaiting employee review")}</p>
      <p><LocalText value={"Effective"} /> {t.starts} <LocalText value={"· Probation review"} /> {t.due}</p><p>{t.currency} {t.rate} <LocalText value={"per"} /> {t.cycle} <LocalText value={"· Overtime"} /> {t.currency} {t.overtime} <LocalText value={"per hour"} /></p>
      {t.offer && <details><summary><LocalText value={"Accepted offer"} /></summary><p>{t.offer}</p></details>}{t.receipt && <p><LocalText value={"Employee response ·"} /> {t.receipt}</p>}
      {t.respond && <Form method="post"><input type="hidden" name="intent" value="respond"/><input type="hidden" name="item" value={t.id}/>
        <Evidence label="Confirmation or correction reference"/><button name="choice" value="accepted"><LocalText value={"Confirm contract values"} /></button><button name="choice" value="returned"><LocalText value={"Return for correction"} /></button></Form>}
      {t.decisions.map((d,i)=><p key={i}><LocalText value={"Probation ·"} /> {d.decision.replace("_"," ")} · {d.proof}{d.next && operationalLabel(" · Next review ")+d.next}</p>)}
      {t.review && <Form method="post"><input type="hidden" name="intent" value="probation"/><input type="hidden" name="item" value={t.id}/>
        <input type="hidden" name="attempt" value={attempt}/><input type="hidden" name="version" value={t.version}/>
        <label><LocalText value={"Decision"} /><select name="choice"><option value="confirmed"><LocalText value={"Confirm appointment"} /></option><option value="extended"><LocalText value={"Extend review period"} /></option><option value="not_confirmed"><LocalText value={"Do not confirm"} /></option></select></label>
        <label><LocalText value={"Next review date for an extension"} /><input type="date" name="next"/></label><Evidence label="Probation review evidence"/><button><LocalText value={"Record decision"} /></button></Form>}
    </article>)}</section>;
}
