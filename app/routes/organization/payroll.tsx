import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Contract = {id:string;employee:string;reference:string;cycle:string;rate:string;currency:string};
type Statement = {id:string;employee:string;starts:string;ends:string;currency:string;base:string;overtime:string;overtimeSeconds:string;
  gross:string;decision:string|null;reference:string;proof:string|null;review:boolean};
type Desk = {terms:Contract[];statements:Statement[]};
const proof=z.string().trim().min(4).max(180);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("prepare"),terms:z.uuid(),attempt:z.uuid(),starts:z.iso.date(),ends:z.iso.date(),proof}),
  z.object({intent:z.literal("decide"),item:z.uuid(),choice:z.enum(["approved","returned"]),proof}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  headers.set("Cache-Control","private, no-store");
  const result=await client.rpc("global_payroll_desk",{target:params.org});
  if(result.error)throw data("Payroll unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=command.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the contract, pay period and evidence."},{headers,status:400});
  const x=parsed.data,target=params.org;
  const result=x.intent==="prepare"
    ? await client.rpc("global_payroll_prepare",{target,terms:x.terms,attempt:x.attempt,from_day:x.starts,to_day:x.ends,evidence:x.proof})
    : await client.rpc("global_payroll_decide",{target,item:x.item,choice:x.choice,evidence:x.proof});
  return data({message:result.error?"Unable to save. Check the pay period, attendance reviews and independent MFA approval.":"Payroll record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function Payroll(){
  const operationalLabel = useLabel();
  const {desk,org,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Gross payroll"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.terms.length>0 && <Form method="post"><h2><LocalText value={"Prepare gross pay"} /></h2><input type="hidden" name="intent" value="prepare"/>
      <input type="hidden" name="attempt" value={attempt}/><label><LocalText value={"Confirmed terms"} /><select name="terms" required>{desk.terms.map(t=>
        <option key={t.id} value={t.id}>{t.employee} · {t.reference} · {t.currency} {t.rate} <LocalText value={"per"} /> {t.cycle}</option>)}</select></label>
      <label><LocalText value={"First day (UTC)"} /><input type="date" name="starts" required/></label><label><LocalText value={"Last day (UTC)"} /><input type="date" name="ends" required/></label>
      <label><LocalText value={"Payroll evidence reference"} /><input name="proof" minLength={4} maxLength={180} required/></label><button><LocalText value={"Prepare statement"} /></button></Form>}
    {!desk.statements.length && <p><LocalText value={"No gross pay statements available."} /></p>}
    {desk.statements.map(p=><article className="card" key={p.id}><h2>{p.starts} <LocalText value={"to"} /> {p.ends}</h2><p><LocalText value={"Employee ·"} /> {p.employee}</p>
      <p><LocalText value={"Base ·"} /> {p.currency} {p.base}</p><p><LocalText value={"Overtime ·"} /> {Number(p.overtimeSeconds)/60} <LocalText value={"minutes ·"} /> {p.currency} {p.overtime}</p>
      <strong><LocalText value={"Gross pay ·"} /> {p.currency} {p.gross}</strong><p>{p.decision ?? operationalLabel("Awaiting independent review")} · {p.reference}</p>{p.proof && <p><LocalText value={"Review ·"} /> {p.proof}</p>}
      {p.review && <Form method="post"><input type="hidden" name="intent" value="decide"/><input type="hidden" name="item" value={p.id}/>
        <label><LocalText value={"Review reference"} /><input required name="proof" minLength={4} maxLength={180}/></label><button name="choice" value="approved"><LocalText value={"Approve gross pay"} /></button>
        <button name="choice" value="returned"><LocalText value={"Return for correction"} /></button></Form>}</article>)}</section>;
}
