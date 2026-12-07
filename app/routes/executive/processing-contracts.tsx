import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { useState } from "react";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { ContractRevision, type Revision } from "../../components/ContractRevision";
import { member, posted } from "../../.server/platform";

type Party = {id:string;name:string};
type Contract = {id:string;source:string;office:string;agency:string;officer:string;start:string;end:string;
  agreement:string;sourceProof:string;officeProof:string;licenceProof:string;state:string;decisionRef:string|null;decide:boolean};
type Desk = {parties:Party[];officers:{id:string;office:string;name:string;organization:string}[];reviews:Contract[]};

export async function loader({request}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_processing_contract_desk");
  if(result.error) throw data("Processing contracts unavailable.",{headers,status:result.error.code==="42501"?403:503});
  const digital=await client.rpc("global_contract_signature_desk",{target:null});
  if(digital.error) throw data("Agreement signatures unavailable.",{headers,status:503});
  return data({desk:result.data as Desk,digital:digital.data as Revision[],attempt:randomUUID()},{headers});
}
const reference=z.string().trim().min(4).max(140);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("propose"),attempt:z.uuid(),source:z.uuid(),office:z.uuid(),agency:z.uuid(),officer:z.uuid(),
    start:z.iso.date(),end:z.iso.date(),agreement:reference,sourceProof:reference,officeProof:reference,licenceProof:reference}),
  z.object({intent:z.literal("digital"),attempt:z.uuid(),source:z.uuid(),office:z.uuid(),agency:z.uuid(),officer:z.uuid(),
    start:z.iso.date(),end:z.iso.date(),agreement:reference,licenceProof:reference,terms:z.string().trim().min(20).max(6000)}),
  z.object({intent:z.literal("decide"),item:z.uuid(),choice:z.enum(["approved","declined"]),proof:reference}),
]);
export async function action({request}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const input=command.safeParse(await posted(request));
  if(!input.success)return data({message:"Check the parties, validity period and evidence references."},{headers,status:400});
  const x=input.data;
  if(x.intent!=="decide" && (x.source===x.office || x.start>=x.end))
    return data({message:"Choose different organizations and an end date after the start."},{headers,status:400});
  const result=x.intent==="decide"
    ? await client.rpc("global_processing_contract_decide",{item:x.item,choice:x.choice,proof:x.proof})
    : x.intent==="digital" ? await client.rpc("global_contract_for_signature",{attempt:x.attempt,source_id:x.source,office_id:x.office,
      agency_id:x.agency,officer_id:x.officer,starts:x.start+"T00:00:00Z",ends:x.end+"T00:00:00Z",agreement:x.agreement,licence_proof:x.licenceProof,terms:x.terms})
    : await client.rpc("global_processing_contract_propose",{attempt:x.attempt,source_id:x.source,office_id:x.office,agency_id:x.agency,
      officer_id:x.officer,starts:x.start+"T00:00:00Z",ends:x.end+"T00:00:00Z",agreement:x.agreement,source_proof:x.sourceProof,
      office_proof:x.officeProof,licence_proof:x.licenceProof});
  return data({message:result.error?"Contract update unavailable. Check the agreement version, parties, assignment and review period."
    :x.intent==="digital"?"Revision opened for both parties to sign.":x.intent==="propose"?"Contract submitted for independent review.":"Contract decision recorded."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
}

function Evidence({name,label}:{name:string;label:string}) {
  return <label>{label}<input name={name} required minLength={4} maxLength={140}/></label>;
}
export default function ProcessingContracts() {
  const operationalLabel = useLabel();
  const {desk,attempt,digital}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  const [office,setOffice]=useState("");
  const [mode,setMode]=useState("propose");
  const options=desk.parties.map(p=><option value={p.id} key={p.id}>{p.name}</option>);
  return <section className="wrap page narrow"><Link to="/executive"><LocalText value={"← Executive workspace"} /></Link>
    <h1><LocalText value={"Processing agreements"} /></h1>{result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.parties.length>=2 && desk.officers.length>0 ? <details className="card"><summary><LocalText value={"Register a processing agreement"} /></summary>
      <Form method="post"><label><LocalText value={"Signature method"} /><select name="intent" value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="propose"><LocalText value={"Register existing signed evidence"} /></option><option value="digital"><LocalText value={"Request both signatures in the app"} /></option></select></label><input type="hidden" name="attempt" value={attempt}/>
        <label><LocalText value={"Sending organization"} /><select name="source" defaultValue="" required><option value=""><LocalText value={"Select organization"} /></option>{options}</select></label>
        <label><LocalText value={"Processing office"} /><select name="office" value={office} onChange={e=>setOffice(e.target.value)} required><option value=""><LocalText value={"Select office"} /></option>{options}</select></label>
        <label><LocalText value={"Licensed recruiting agency"} /><select name="agency" defaultValue="" required><option value=""><LocalText value={"Select agency"} /></option>{options}</select></label>
        <label><LocalText value={"Designated receiving officer"} /><select key={office} name="officer" defaultValue="" required><option value=""><LocalText value={"Select assigned officer"} /></option>
          {desk.officers.filter(o=>o.office===office).map(o=><option key={o.id} value={o.id}>{o.name} · {o.id}</option>)}</select></label>
        <label><LocalText value={"Effective from (00:00 UTC)"} /><input name="start" type="date" required/></label>
        <label><LocalText value={"Expires at (00:00 UTC)"} /><input name="end" type="date" required/></label>
        <Evidence name="agreement" label="Signed instrument and version reference"/>
        {mode==="digital" ? <label><LocalText value={"Complete terms of this revision"} /><textarea name="terms" minLength={20} maxLength={6000} required/></label> :
          <><Evidence name="sourceProof" label="Sender’s signed authorization reference"/>
        <Evidence name="officeProof" label="Processing office’s signed authorization reference"/>
        </>}
        <Evidence name="licenceProof" label="Agency licence and authority evidence reference"/>
        <button>{mode==="digital"?operationalLabel("Request both signatures"):operationalLabel("Submit for independent review")}</button>
      </Form></details> : <p><LocalText value={"Contract registration requires two active, verified organizations and a designated processing officer."} /></p>}
    <h2><LocalText value={"Contract reviews"} /></h2>{!desk.reviews.length && <p><LocalText value={"No processing agreements submitted for review."} /></p>}
    {desk.reviews.map(r=><article className="card" key={r.id}><h3>{r.source} → {r.office}</h3>
      <p><WorkflowState value={r.state} /> · {r.agreement}</p><p><LocalText value={"Licensed agency ·"} /> {r.agency}<br/><LocalText value={"Receiving officer ·"} /> {r.officer}</p>
      <p>{new Date(r.start).toUTCString()} <LocalText value={"to"} /> {new Date(r.end).toUTCString()}</p>
      <dl><dt><LocalText value={"Sending organization evidence"} /></dt><dd>{r.sourceProof}</dd><dt><LocalText value={"Processing office evidence"} /></dt><dd>{r.officeProof}</dd>
        <dt><LocalText value={"Agency authorization evidence"} /></dt><dd>{r.licenceProof}</dd>{r.decisionRef && <><dt><LocalText value={"Decision reference"} /></dt><dd>{r.decisionRef}</dd></>}</dl>
      {digital.filter(v=>v.id===r.id).map(v=><ContractRevision key={v.id} revision={v}/>)}
      {r.decide && <Form method="post"><input type="hidden" name="intent" value="decide"/><input type="hidden" name="item" value={r.id}/>
        <Evidence name="proof" label="Independent review reference"/><button name="choice" value="approved" disabled={digital.some(v=>v.id===r.id && (!v.sourceSigned || !v.officeSigned))}><LocalText value={"Approve agreement"} /></button>
        <button name="choice" value="declined"><LocalText value={"Decline agreement"} /></button></Form>}
    </article>)}</section>;
}
