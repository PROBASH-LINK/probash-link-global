import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Exit={id:string;employee:string;effective:string;authority:string;handover:string;decision:string|null;proof:string|null;decided:string|null;ended:number|null;review:boolean;due:boolean};
type Desk={people:{id:string;designation:string|null}[];exits:Exit[]};
const evidence=z.string().trim().min(4).max(180);
const form=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("prepare"),person:z.uuid(),attempt:z.uuid(),effective:z.iso.date(),authority:evidence,handover:evidence}),
  z.object({intent:z.literal("review"),item:z.uuid(),choice:z.enum(["completed","returned"]),proof:evidence}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  headers.set("Cache-Control","private, no-store");
  const result=await client.rpc("global_employee_exit_desk",{target:params.org});
  if(result.error)throw data("Offboarding requires assigned access and MFA.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=form.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the employee, effective date and references."},{headers,status:400});
  const x=parsed.data,target=params.org;
  const result=x.intent==="prepare"?await client.rpc("global_employee_exit_prepare",{target,person:x.person,attempt:x.attempt,from_day:x.effective,authority:x.authority,handover:x.handover}):
    await client.rpc("global_employee_exit_decide",{target,item:x.item,choice:x.choice,evidence:x.proof});
  return data({message:result.error?"Unable to record offboarding. Check MFA, authority, employment and effective date.":"Offboarding record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function Offboarding(){
  const operationalLabel = useLabel();
  const {desk,org,attempt}=useLoaderData<typeof loader>(),response=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Employee offboarding"} /></h1>
    {response && <p role="status">{operationalLabel(response.message ?? "")}</p>}
    {desk.people.length>0 && <Form method="post"><h2><LocalText value={"Prepare an employee exit"} /></h2><input type="hidden" name="intent" value="prepare"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Employee"} /><select name="person" required defaultValue=""><option value="" disabled><LocalText value={"Select employee"} /></option>{desk.people.map(p=><option key={p.id} value={p.id}>{p.designation||operationalLabel("Employee")} · {p.id}</option>)}</select></label>
      <label><LocalText value={"Effective date (UTC)"} /><input type="date" name="effective" required/></label><label><LocalText value={"Exit authorization reference"} /><input name="authority" minLength={4} maxLength={180} required/></label>
      <label><LocalText value={"Handover reference"} /><input name="handover" minLength={4} maxLength={180} required/></label><button><LocalText value={"Send for independent review"} /></button></Form>}
    {!desk.exits.length && <p><LocalText value={"No employee exits in scope."} /></p>}
    {desk.exits.map(e=><article className="card" key={e.id}><h2><LocalText value={"Employee ·"} /> {e.employee}</h2><p><LocalText value={"Effective"} /> {e.effective} · {e.decision??operationalLabel("Awaiting review")}</p>
      <p><LocalText value={"Authority ·"} /> {e.authority}</p><p><LocalText value={"Handover ·"} /> {e.handover}</p>{e.proof && <p><LocalText value={"Review ·"} /> {e.proof}</p>}
      {e.decision==="completed" && <p><LocalText value={"Organization access ended"} /> {new Date(e.decided!).toUTCString()} <LocalText value={"· Pending invitations revoked"} /> {e.ended}</p>}
      {e.review && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="item" value={e.id}/>
        <label><LocalText value={"Decision reference"} /><input name="proof" minLength={4} maxLength={180} required/></label>
        {e.due && <button name="choice" value="completed"><LocalText value={"Complete exit and end this organization's access"} /></button>}
        <button name="choice" value="returned"><LocalText value={"Return request"} /></button></Form>}</article>)}</section>;
}
