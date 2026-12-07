import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Assessment = { item:string; step:number; label:string; verified:boolean; book:boolean; record:boolean;
  sites:{id:string;name:string;kind:string}[]; visit:string|null; site:string|null; scheduled:string|null;
  booking:string|null; outcome:string|null; reference:string|null };
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const list=await client.rpc("global_assessment_desk",{target:params.org});
  if(list.error) throw data("Assessment desk unavailable",{headers,status:list.error.code==="42501" ? 403 : 503});
  return data({org:params.org,rows:(list.data as Assessment[]).map(v=>({...v,attempt:randomUUID()}))},{headers});
}
const reference=z.string().trim().min(4).max(140);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("book"),item:z.uuid(),step:z.coerce.number().int().positive(),site:z.uuid(),
    attempt:z.uuid(),scheduled:z.iso.datetime({local:true}),reference}),
  z.object({intent:z.literal("result"),visit:z.uuid(),outcome:z.enum(["cleared","follow_up","cancelled"]),reference}),
]);
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const form=command.safeParse(await posted(request));
  if(!form.success) return data({message:"Check the provider, time and official reference."},{headers,status:400});
  const x=form.data,target=params.org;
  const saved=x.intent==="book" ? await client.rpc("global_assessment_book",{
    target,item:x.item,step:x.step,site:x.site,attempt:x.attempt,scheduled:x.scheduled.endsWith("Z") ? x.scheduled : x.scheduled+"Z",reference:x.reference,
  }) : await client.rpc("global_assessment_result",{target,visit:x.visit,result:x.outcome,reference:x.reference});
  return data({message:saved.error ? "Assessment could not be recorded. Check the current appointment and permissions." : "Assessment record saved."},
    {headers,status:saved.error ? (saved.error.code==="42501" ? 403 : 409) : 200});
}
export default function Assessments() {
  const operationalLabel = useLabel();
  const {org,rows}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org+"/cases"}><LocalText value={"← Employment cases"} /></Link>
    <h1><LocalText value={"Medical and skills assessments"} /></h1>{result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {!rows.length && <p><LocalText value={"No configured assessment stages available."} /></p>}
    {rows.map(v=><article className="card" key={v.item+":"+v.step}><h2>{v.label}</h2><p><LocalText value={"Case"} /> {v.item}</p>
      {v.visit && <><p>{v.site} · {v.scheduled && new Date(v.scheduled).toUTCString()}</p><p><LocalText value={"Booking ·"} /> {v.booking}</p>
        <p>{v.outcome ? <WorkflowState value={v.outcome.replaceAll("_"," ")} /> : operationalLabel("Awaiting provider outcome")}{v.reference && " · "+v.reference}</p></>}
      {v.verified && <p><LocalText value={"Independently verified"} /></p>}
      {v.book && v.sites.length>0 && <Form method="post"><input type="hidden" name="intent" value="book"/><input type="hidden" name="item" value={v.item}/>
        <input type="hidden" name="step" value={v.step}/><input type="hidden" name="attempt" value={v.attempt}/>
        <label><LocalText value={"Authorized provider"} /><select name="site" defaultValue="" required><option value="" disabled><LocalText value={"Select a provider"} /></option>
          {v.sites.map(s=><option key={s.id} value={s.id}>{s.name} · {s.kind}</option>)}</select></label>
        <label><LocalText value={"Confirmed appointment (UTC)"} /><input type="datetime-local" name="scheduled" required/></label>
        <label><LocalText value={"Provider booking reference"} /><input name="reference" required minLength={4} maxLength={140}/></label>
        <button className="button"><LocalText value={"Record booked appointment"} /></button>
      </Form>}
      {v.record && <Form method="post"><input type="hidden" name="intent" value="result"/><input type="hidden" name="visit" value={v.visit ?? ""}/>
        <label><LocalText value={"Provider outcome"} /><select name="outcome" required defaultValue=""><option value="" disabled><LocalText value={"Select the recorded outcome"} /></option>
          <option value="cleared"><LocalText value={"Cleared by provider"} /></option><option value="follow_up"><LocalText value={"Follow-up required"} /></option><option value="cancelled"><LocalText value={"Booking cancelled"} /></option></select></label>
        <label><LocalText value={"Official outcome reference"} /><input name="reference" required minLength={4} maxLength={140}/></label>
        <button className="button"><LocalText value={"Record provider outcome"} /></button></Form>}
    </article>)}
  </section>;
}
