import { randomUUID } from "node:crypto";
import { useState } from "react";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Party = {id:string;name:string};
type Contract = {id:string;source:string;office:string;agency:string;officer:string;start:string;end:string;
  agreement:string;sourceProof:string;officeProof:string;licenceProof:string;state:string;decisionRef:string|null;decide:boolean};
type Desk = {parties:Party[];officers:{id:string;office:string;name:string;organization:string}[];reviews:Contract[]};

export async function loader({request}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_processing_contract_desk");
  if(result.error) throw data("Processing contracts unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,attempt:randomUUID()},{headers});
}
const reference=z.string().trim().min(4).max(140);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("propose"),attempt:z.uuid(),source:z.uuid(),office:z.uuid(),agency:z.uuid(),officer:z.uuid(),
    start:z.iso.date(),end:z.iso.date(),agreement:reference,sourceProof:reference,officeProof:reference,licenceProof:reference}),
  z.object({intent:z.literal("decide"),item:z.uuid(),choice:z.enum(["approved","declined"]),proof:reference}),
]);
export async function action({request}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const input=command.safeParse(await posted(request));
  if(!input.success)return data({message:"Check the parties, validity period and evidence references."},{headers,status:400});
  const x=input.data;
  if(x.intent==="propose" && (x.source===x.office || x.start>=x.end))
    return data({message:"Choose different organizations and an end date after the start."},{headers,status:400});
  const result=x.intent==="decide"
    ? await client.rpc("global_processing_contract_decide",{item:x.item,choice:x.choice,proof:x.proof})
    : await client.rpc("global_processing_contract_propose",{attempt:x.attempt,source_id:x.source,office_id:x.office,agency_id:x.agency,
      officer_id:x.officer,starts:x.start+"T00:00:00Z",ends:x.end+"T00:00:00Z",agreement:x.agreement,source_proof:x.sourceProof,
      office_proof:x.officeProof,licence_proof:x.licenceProof});
  return data({message:result.error?"Contract update unavailable. Check the agreement version, parties, assignment and review period."
    :x.intent==="propose"?"Contract submitted for independent review.":"Contract decision recorded."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
}

function Evidence({name,label}:{name:string;label:string}) {
  return <label>{label}<input name={name} required minLength={4} maxLength={140}/></label>;
}
export default function ProcessingContracts() {
  const {desk,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  const [office,setOffice]=useState("");
  const options=desk.parties.map(p=><option value={p.id} key={p.id}>{p.name}</option>);
  return <section className="wrap page narrow"><Link to="/executive">← Executive workspace</Link>
    <h1>Processing agreements</h1>{result && <p role="status">{result.message}</p>}
    {desk.parties.length>=2 && desk.officers.length>0 ? <details className="card"><summary>Register a signed agreement</summary>
      <Form method="post"><input type="hidden" name="intent" value="propose"/><input type="hidden" name="attempt" value={attempt}/>
        <label>Sending organization<select name="source" defaultValue="" required><option value="">Select organization</option>{options}</select></label>
        <label>Processing office<select name="office" value={office} onChange={e=>setOffice(e.target.value)} required><option value="">Select office</option>{options}</select></label>
        <label>Licensed recruiting agency<select name="agency" defaultValue="" required><option value="">Select agency</option>{options}</select></label>
        <label>Designated receiving officer<select key={office} name="officer" defaultValue="" required><option value="">Select assigned officer</option>
          {desk.officers.filter(o=>o.office===office).map(o=><option key={o.id} value={o.id}>{o.name} · {o.id}</option>)}</select></label>
        <label>Effective from (00:00 UTC)<input name="start" type="date" required/></label>
        <label>Expires at (00:00 UTC)<input name="end" type="date" required/></label>
        <Evidence name="agreement" label="Signed instrument and version reference"/>
        <Evidence name="sourceProof" label="Sender’s signed authorization reference"/>
        <Evidence name="officeProof" label="Processing office’s signed authorization reference"/>
        <Evidence name="licenceProof" label="Agency licence and authority evidence reference"/>
        <button>Submit for independent review</button>
      </Form></details> : <p>Contract registration requires two active, verified organizations and a designated processing officer.</p>}
    <h2>Contract reviews</h2>{!desk.reviews.length && <p>No processing agreements submitted for review.</p>}
    {desk.reviews.map(r=><article className="card" key={r.id}><h3>{r.source} → {r.office}</h3>
      <p>{r.state} · {r.agreement}</p><p>Licensed agency · {r.agency}<br/>Receiving officer · {r.officer}</p>
      <p>{new Date(r.start).toUTCString()} to {new Date(r.end).toUTCString()}</p>
      <dl><dt>Sending organization evidence</dt><dd>{r.sourceProof}</dd><dt>Processing office evidence</dt><dd>{r.officeProof}</dd>
        <dt>Agency authorization evidence</dt><dd>{r.licenceProof}</dd>{r.decisionRef && <><dt>Decision reference</dt><dd>{r.decisionRef}</dd></>}</dl>
      {r.decide && <Form method="post"><input type="hidden" name="intent" value="decide"/><input type="hidden" name="item" value={r.id}/>
        <Evidence name="proof" label="Independent review reference"/><button name="choice" value="approved">Approve agreement</button>
        <button name="choice" value="declined">Decline agreement</button></Form>}
    </article>)}</section>;
}
