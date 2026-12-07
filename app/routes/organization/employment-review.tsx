import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { data, Form, Link, useActionData, useLoaderData, useNavigation, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

const labels = {
  employer: "Employer", location: "Company location", joining_date: "Joining date", profession: "Profession",
  salary: "Salary amount", currency: "Currency", pay_period: "Pay period", weekly_hours: "Weekly duty hours",
  overtime: "Overtime terms", food: "Food", accommodation: "Accommodation", transport: "Transport", insurance: "Insurance",
  other_benefits: "Other contractual benefits", iqama: "Iqama requirement / verified status", work_authorization: "Work authorization requirement / verified status",
} as const;
type Field = keyof typeof labels;
const fields = Object.keys(labels) as Field[];
const operations = ["contract","approve","report","acknowledge","dispute","verify","correct","fail","propose","accept","decline","settle","resolve"] as const;
type Op = typeof operations[number];
const buttons: Record<Op,string> = {
  contract:"Submit contractual terms",approve:"Approve contractual terms",report:"Submit actual employment evidence",
  acknowledge:"Acknowledge actual terms",dispute:"Dispute actual terms",verify:"Verify successful employment",correct:"Request corrective action",
  fail:"Record failed employment",propose:"Propose a resolution",accept:"Accept proposed resolution",decline:"Decline proposed resolution",
  settle:"Confirm settlement evidence",resolve:"Approve case resolution",
};
const proofLabels: Record<Op,string> = {
  contract:"Signed contract reference",approve:"Independent contract review reference",report:"Employer evidence reference",
  acknowledge:"Client acknowledgement reference",dispute:"Discrepancy or complaint reference",verify:"Independent verification reference",
  correct:"Corrective action and reference",fail:"Failed placement reason and evidence",propose:"Proposed remedy and reference",
  accept:"Client acceptance reference",decline:"Decline reason or reference",settle:"Reconciled settlement evidence reference",resolve:"Independent resolution approval reference",
};
type Review = {state:string; revision:number; caseStatus:string; employment:string; actions:Op[]; differences?:Field[];
  history?:{revision:number;created_at:string;operation:Op;differences:Field[];note:string|null}[]; permits?:Record<string,{status:string;reference:string;expires?:string|null}>; terms?:Record<Field,string>; actual?:Record<Field,string>; joined?:boolean|null; remedy?:string;
  contractRef?:string; employerRef?:string; representativeRef?:string; clientRef?:string; reviewRef?:string; remedyRef?:string; acceptanceRef?:string; financeRef?:string; resolutionRef?:string};
const stateLabels:Record<string,string>={new:"Contract needed",contract:"Awaiting contract approval",approved:"Awaiting actual terms",reported:"Awaiting client response",
  acknowledged:"Client acknowledged",disputed:"Client disputed",correction:"Correction requested",verified:"Employment verified",failed:"Failed employment",
  remedy:"Client decision pending",accepted:"Resolution accepted by client",settled:"Settlement evidence confirmed",replacement:"Replacement contract required",resolved:"Resolution approved"};
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);headers.set("Cache-Control","private, no-store");
  if(!z.uuid().safeParse(params.item).success)throw data("Employment record unavailable",{headers,status:404});
  const r=await client.rpc("global_employment_review",{item:params.item});
  if(r.error)throw data("Employment record unavailable",{headers,status:r.error.code==="42501"?404:503});
  return data({review:r.data as Review},{headers});
}
const base=z.object({operation:z.enum(operations),revision:z.string().regex(/^\d{1,9}$/).transform(Number),evidence:z.string().trim().min(4).max(180)});
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request), values=await posted(request);
  const input=base.safeParse(values);
  if(!input.success||!z.uuid().safeParse(params.item).success)return data({message:"Check the required evidence and selected action."},{headers,status:400});
  const x=input.data, terms=x.operation==="contract"||x.operation==="report";
  const record=terms ? Object.fromEntries(fields.map(k=>[k,String(values[k]??"").trim()])) : null;
  const result=await client.rpc("global_employment_step",{item:params.item,expected:x.revision,operation:x.operation,evidence:x.evidence,
    values_doc:record,has_joined:x.operation==="report"&&["yes","no"].includes(values.joined)?values.joined==="yes":null,
    representative:values.representative||null,remedy_type:values.remedy||null,
    permits:x.operation==="report" ? Object.fromEntries(["iqama","work_authorization"].map(k=>[k,{status:values[k+"_status"],reference:values[k+"_ref"],expires:values[k+"_expires"]||null}])) : null});
  if(result.error)return data({message:result.error.code==="40001"?"This review changed. Refresh before saving.":
    result.error.code==="23514"?"Resolve open complaints and verify financial reconciliation first.":"Check the terms, evidence and authority for this step."},
    {headers,status:result.error.code==="42501"?403:result.error.code==="22023"?400:409});
  return data({message:"Employment review saved."},{headers});
}
function TermEntry({field,actual}:{field:Field;actual:boolean}){
  const operationalLabel = useLabel();
  if(field==="iqama" || field==="work_authorization")return <label>{field==="iqama"?operationalLabel("Iqama"):operationalLabel("Work authorization")} <LocalText value={"applicability"} /><select name={field} required defaultValue=""><option disabled value=""><LocalText value={"Select applicable term"} /></option><option value="required"><LocalText value={"Required"} /></option><option value="not_applicable"><LocalText value={"Not applicable under the contract"} /></option></select></label>;
  if(field==="pay_period")return <label><LocalText value={"Pay period"} /><select name={field} required defaultValue=""><option value="" disabled><LocalText value={"Select period"} /></option>
    {["hour","day","week","month","year"].map(v=><option key={v} value={v}>{operationalLabel(v)}</option>)}</select></label>;
  const number=field==="salary"||field==="weekly_hours";
  return <label>{operationalLabel(labels[field])}{field==="joining_date"&&actual&&operationalLabel(" (YYYY-MM-DD or pending)")}<input name={field} required
    type={number?"number":field==="joining_date"&&!actual?"date":"text"} min={number?0:undefined} max={field==="weekly_hours"?168:undefined}
    step={number?"0.01":undefined} maxLength={field==="currency"?3:240} pattern={field==="currency"?"[A-Z]{3}":undefined}
    placeholder={field==="currency"?operationalLabel("Three-letter code"):undefined}/></label>;
}
export default function EmploymentReview(){
  const operationalLabel = useLabel();
  const {review:r}=useLoaderData<typeof loader>(),result=useActionData<typeof action>(),nav=useNavigation();
  return <section className="wrap page narrow"><Link to="/workspace"><LocalText value={"← Workspace"} /></Link>
    <h1><LocalText value={"Employment verification"} /></h1><p>{operationalLabel(stateLabels[r.state])} <LocalText value={"· Case"} /> <WorkflowState value={r.caseStatus.replaceAll("_"," ")} /></p>
    <p><LocalText value={"Employment outcome ·"} /> {operationalLabel(r.employment)}</p>{r.remedy&&<p><LocalText value={"Case resolution ·"} /> {operationalLabel(r.remedy)}</p>}
    {result&&<p role="status">{operationalLabel(result.message ?? "")}</p>}
    {r.terms&&<section><h2><LocalText value={"Contract and actual employment"} /></h2>
      {r.joined!=null&&<p>{r.joined?operationalLabel("Joining reported"):operationalLabel("Employment pending")}</p>}
      <dl>{fields.map(k=><div key={k}><dt><strong>{operationalLabel(labels[k])}</strong>{r.differences?.includes(k)?operationalLabel(" · Discrepancy"):""}</dt>
        <dd><LocalText value={"Contract ·"} /> {r.terms?.[k]}</dd>{r.actual&&<dd><LocalText value={"Actual ·"} /> {r.actual[k]}</dd>}</div>)}</dl></section>}
    {r.permits&&<section><h2><LocalText value={"Permit evidence"} /></h2>{Object.entries(r.permits).map(([k,v])=><p key={k}>{k==="iqama"?operationalLabel("Iqama"):operationalLabel("Work authorization")} · <WorkflowState value={v.status.replaceAll("_"," ")} /> · {v.reference}{v.expires&&operationalLabel(" · Expires ")+v.expires}</p>)}</section>}
    {([[r.contractRef,"Contract"],[r.employerRef,"Employer evidence"],[r.representativeRef,"Representative evidence"],[r.clientRef,"Client response"],
      [r.reviewRef,"Review / correction"],[r.remedyRef,"Proposed remedy"],[r.acceptanceRef,"Client resolution response"],[r.financeRef,"Settlement evidence"],
      [r.resolutionRef,"Resolution approval"]] as const).map(([v,label])=>v&&<p key={label}>{operationalLabel(label)} · {v}</p>)}
    {!!r.history?.length&&<details><summary><LocalText value={"Review history"} /></summary><ol>{r.history.map(h=><li key={h.revision}>
      <time dateTime={h.created_at}>{new Date(h.created_at).toUTCString()}</time> · {operationalLabel(buttons[h.operation])}
      {h.note&&<p>{h.note}</p>}{!!h.differences?.length&&<p><LocalText value={"Discrepancies ·"} /> {h.differences.map(k=>operationalLabel(labels[k])).join(", ")}</p>}</li>)}</ol></details>}
    {r.actions.map(op=><details key={r.revision+"-"+op} className="card"><summary>{operationalLabel(buttons[op])}</summary>
      <Form method="post"><input type="hidden" name="operation" value={op}/><input type="hidden" name="revision" value={r.revision}/>
        {(op==="contract"||op==="report")&&<fieldset><legend>{op==="report"?operationalLabel("Actual employment terms"):operationalLabel("Contractual terms")}</legend>
          <p><LocalText value={"Use the applicable contract wording. For identity documents, enter verification status and keep document numbers in private evidence."} /></p>
          {fields.map(k=><TermEntry key={k} field={k} actual={op==="report"}/>)}</fieldset>}
        {op==="report"&&<><label><LocalText value={"Actual joining"} /><select name="joined" required defaultValue=""><option value="" disabled><LocalText value={"Select status"} /></option>
          <option value="yes"><LocalText value={"Joined"} /></option><option value="no"><LocalText value={"Employment pending"} /></option></select></label>
          {["iqama","work_authorization"].map(k=><fieldset key={k}><legend>{k==="iqama"?operationalLabel("Iqama evidence"):operationalLabel("Work authorization evidence")}</legend>
            <label><LocalText value={"Verification status"} /><select name={k+"_status"} required defaultValue=""><option value="" disabled><LocalText value={"Select status"} /></option><option value="verified"><LocalText value={"Verified"} /></option><option value="pending"><LocalText value={"Pending"} /></option><option value="not_applicable"><LocalText value={"Not applicable"} /></option></select></label>
            <label><LocalText value={"Evidence or applicability reference"} /><input name={k+"_ref"} required minLength={4} maxLength={180}/></label>
            <label><LocalText value={"Expiry date, if applicable"} /><input type="date" name={k+"_expires"}/></label></fieldset>)}
          <label><LocalText value={"Representative evidence reference"} /><input name="representative" required minLength={4} maxLength={180}/></label></>}
        {op==="propose"&&<label><LocalText value={"Resolution type"} /><select name="remedy" required defaultValue=""><option value="" disabled><LocalText value={"Select resolution"} /></option>
          {["replacement","compensation","refund","alternative"].map(v=><option key={v} value={v}>{operationalLabel(v)}</option>)}</select></label>}
        <label>{operationalLabel(proofLabels[op])}<input name="evidence" required minLength={4} maxLength={180}/></label>
        <button className="button" disabled={nav.state!=="idle"}>{operationalLabel(buttons[op])}</button></Form></details>)}
  </section>;
}
