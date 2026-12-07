import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Desk={manage:boolean;flows:{id:string;country:string;version:string}[];items:{
 id:string;title:string;employer:string;letter:string;seats:number;city:string;flow:string;stages:[number,string,string,string][];decision:string|null;review:boolean}[]};
export async function loader({request,params}:LoaderFunctionArgs){
 const {client,headers}=await member(request);
 const r=await client.rpc("global_demand_desk",{target:params.org});
 if(r.error)throw data("Employer demands unavailable.",{headers,status:r.error.code==="42501"?403:503});
 return data({desk:r.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
const ref=z.string().trim().min(4).max(180);
const commands=z.discriminatedUnion("intent",[
 z.object({intent:z.literal("request"),attempt:z.uuid(),employer:z.string().trim().min(2).max(140),letter:ref,flow:z.uuid(),seats:z.coerce.number().int().min(1).max(100000),
 title:z.string().trim().min(3).max(140),city:z.string().trim().min(2).max(140),description:z.string().trim().min(20).max(3000),closes:z.iso.date()}),
 z.object({intent:z.literal("review"),id:z.uuid(),choice:z.enum(["publish","decline"]),proof:ref})
]);
export async function action({request,params}:ActionFunctionArgs){
 const {client,headers}=await member(request),parsed=commands.safeParse(await posted(request));
 if(!parsed.success)return data({message:"Check the demand details, workflow and closing date."},{headers,status:400});
 const x=parsed.data;
 const r=x.intent==="request"?await client.rpc("global_demand_request",{target:params.org,attempt:x.attempt,employer_name:x.employer,letter:x.letter,flow:x.flow,quantity:x.seats,
 position_name:x.title,city:x.city,description:x.description,closes:x.closes}):
 await client.rpc("global_demand_decide",{target:params.org,item:x.id,choice:x.choice,evidence:x.proof});
 return data({message:r.error?"Unable to save. Check MFA, independent approval, workflow and any required Saudi activation agreement.":"Demand decision or request saved."},{headers,status:r.error?(r.error.code==="42501"?403:409):200});
}
export default function EmployerDemands(){
 const {desk,org,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
 return <section className="wrap page narrow"><Link to={"/organization/"+org}>Organization workspace</Link><h1>Overseas employer demand</h1>
 {result && <p role="status">{result.message}</p>}
 {desk.manage && (desk.flows.length?<Form method="post"><input type="hidden" name="intent" value="request"/><input type="hidden" name="attempt" value={attempt}/>
 <label>Employer name<input name="employer" required minLength={2} maxLength={140}/></label><label>Private demand letter reference<input name="letter" required minLength={4} maxLength={180}/></label>
 <label>Approved country workflow<select name="flow" required>{desk.flows.map(w=><option key={w.id} value={w.id}>{w.country} · {w.version}</option>)}</select></label>
 <label>Approved positions<input name="seats" type="number" min={1} max={100000} required/></label><label>Public job title<input name="title" required minLength={3} maxLength={140}/></label>
 <label>Company location<input name="city" required minLength={2} maxLength={140}/></label><label>Public job description<textarea name="description" minLength={20} maxLength={3000} required/></label>
 <label>Applications close at midnight UTC on<input name="closes" type="date" required/></label><button>Submit demand for independent review</button></Form>:<p>No approved country workflow is available.</p>)}
 {desk.items.map(d=><article key={d.id} className="card"><h2>{d.title}</h2><p>{d.employer} · {d.city} · {d.seats} positions</p><p>{d.letter} · {d.flow} · {d.decision??"awaiting review"}</p>
 <details><summary>Applicable stages</summary><ol>{d.stages.map(s=><li key={s[0]}>{s[2]}</li>)}</ol></details>
 {d.decision==="publish" && <Link to={"/jobs/"+d.id}>View published job</Link>}
 {d.review && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="id" value={d.id}/>
 <label>Employer verification reference<input name="proof" minLength={4} maxLength={180} required/></label><button name="choice" value="publish">Approve and publish demand</button>
 <button name="choice" value="decline">Decline demand</button></Form>}</article>)}</section>;
}
