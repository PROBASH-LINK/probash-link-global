import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Task = { id:string; name:string|null; course:string; due:string; state:string; revision:number; proof:string|null; decision:string|null; submit:boolean; review:boolean; certificate:string|null; canIssue:boolean };
type Desk = {learners:{id:string; name:string}[]; tasks:Task[]};
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_training_desk",{target:params.org});
  if(result.error) throw data("Training unavailable",{headers,status:result.error.code==="42501" ? 403 : 503});
  return data({desk:result.data as Desk,org:params.org},{headers});
}
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("certificate"),item:z.uuid(),revision:z.coerce.number().int().nonnegative()}),
  z.object({intent:z.literal("assign"),employee:z.uuid(),course:z.string().trim().min(4).max(100),due:z.iso.date()}),
  z.object({intent:z.literal("step"),item:z.uuid(),revision:z.coerce.number().int().nonnegative(),operation:z.enum(["submit","ready","return"]),proof:z.string().trim().min(4).max(160)}),
]);
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const parsed=command.safeParse(await posted(request));
  if(!parsed.success) return data({message:"Check the assignment or evidence reference."},{headers,status:400});
  const x=parsed.data,target=params.org;
  const result=x.intent==="assign" ? await client.rpc("global_training_assign",{target,person:x.employee,course:x.course,due:x.due}) :
    x.intent==="certificate" ? await client.rpc("global_training_certify",{target,item:x.item,expected:x.revision}) :
    await client.rpc("global_training_step",{target,item:x.item,expected:x.revision,operation:x.operation,proof:x.proof});
  return data({message:result.error ? "Training record unavailable. Refresh before retrying." : "Training record saved."},
    {headers,status:result.error ? (result.error.code==="42501" ? 403 : 409) : 200});
}
export default function StaffTraining() {
  const operationalLabel = useLabel();
  const {desk,org}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"← Organization workspace"} /></Link>
    <h1><LocalText value={"Staff training and readiness"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.learners.length>0 && <Form method="post"><h2><LocalText value={"Assign training"} /></h2>
      <input type="hidden" name="intent" value="assign"/>
      <label><LocalText value={"Employee"} /><select name="employee" required defaultValue=""><option value="" disabled><LocalText value={"Select employee"} /></option>
        {desk.learners.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select></label>
      <label><LocalText value={"Course or training plan reference"} /><input required name="course" minLength={4} maxLength={100}/></label>
      <label><LocalText value={"Due date"} /><input required type="date" name="due"/></label><button className="button"><LocalText value={"Assign training"} /></button>
    </Form>}
    {!desk.tasks.length && <p><LocalText value={"No training assignments available."} /></p>}
    {desk.tasks.map(t=><article className="card" key={t.id}><h2>{t.course}</h2><p>{t.name || operationalLabel("Employee")} <LocalText value={"· Due"} /> {t.due} · <WorkflowState value={t.state} /></p>
      {t.proof && <p><LocalText value={"Completion evidence ·"} /> {t.proof}</p>}{t.decision && <p><LocalText value={"Review reference ·"} /> {t.decision}</p>}
      {t.certificate && <Link to={"/organization/"+org+"/training/certificates/"+t.certificate}><LocalText value={"Verify training certificate"} /></Link>}
      {t.canIssue && <Form method="post"><input type="hidden" name="intent" value="certificate"/>
        <input type="hidden" name="item" value={t.id}/><input type="hidden" name="revision" value={t.revision}/>
        <button><LocalText value={"Issue certificate for passed assessment"} /></button></Form>}
      {(t.submit || t.review) && <Form method="post"><input type="hidden" name="intent" value="step"/>
        <input type="hidden" name="item" value={t.id}/><input type="hidden" name="revision" value={t.revision}/>
        <label>{t.submit ? operationalLabel("Completion evidence reference") : operationalLabel("Assessment reference")}<input required name="proof" minLength={4} maxLength={160}/></label>
        {t.submit && <button className="button" name="operation" value="submit"><LocalText value={"Submit completion"} /></button>}
        {t.review && <><button className="button" name="operation" value="ready"><LocalText value={"Confirm readiness"} /></button>
          <button name="operation" value="return"><LocalText value={"Return for correction"} /></button></>}
      </Form>}</article>)}
  </section>;
}
