import { data, Form, Link, isRouteErrorResponse, useRouteError, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { ContractRevision, type Revision } from "../../components/ContractRevision";

type Settlement = {order:string;mandate:string;receipt:string;invoice:string;bill:string;partner:string;due:string;currency:string};
type SettlementDesk = {options:(Settlement & {caseId:string})[];records:(Settlement & {payments:{id:string;reference:string;proof:string|null;state:string;accept:boolean}[]})[]};

export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  if (!z.uuid().safeParse(params.org).success) throw data("Organization unavailable.",{headers,status:404});
  const result=await client.rpc("global_contract_signature_desk",{target:params.org});
  if (result.error) throw data("Agreement signatures unavailable.",{headers,status:result.error.code==="42501"?403:503});
  const settlement=await client.rpc("global_partner_settlement_desk",{target:params.org});
  if(settlement.error) throw data("Partner settlements unavailable.",{headers,status:503});
  return data({rows:result.data as Revision[],org:params.org,settlement:settlement.data as SettlementDesk},{headers});
}

const submission=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("sign"),item:z.uuid(),revision:z.string().regex(/^[a-f0-9]{64}$/),consent:z.literal("yes")}),
  z.object({intent:z.literal("match"),item:z.uuid(),caseId:z.uuid()}),
  z.object({intent:z.literal("receive"),item:z.uuid(),entry:z.uuid(),proof:z.string().trim().min(4).max(140)}),
]);
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const input=submission.safeParse(await posted(request));
  if (!z.uuid().safeParse(params.org).success || !input.success) return data({message:"Review and accept the exact revision."},{headers,status:400});
  const x=input.data;
  if(x.intent!=="sign"){
    const result=x.intent==="match" ? await client.rpc("global_partner_match",{target:params.org,item:x.item,service_case:x.caseId})
      : await client.rpc("global_partner_payment_accept",{target:params.org,item:x.item,payment:x.entry,proof:x.proof});
    return data({message:result.error?"Settlement unavailable. Check the agreement, service receipt, payment and MFA.":"Settlement evidence recorded."},
      {headers,status:result.error?(result.error.code==="42501"?403:409):200});
  }
  const result=await client.rpc("global_contract_sign",{target:params.org,item:x.item,revision:x.revision,consent:true});
  return data({message:result.error?"Signature unavailable. Check MFA, your signing authority and the review deadline.":"Your signature was recorded for this revision."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}

export function ErrorBoundary() {
  const error=useRouteError();
  if (!isRouteErrorResponse(error) || error.status!==403) throw error;
  return <section className="wrap page narrow"><h1>Agreement signing access required</h1>
    <p>This workspace is available to signing representatives of the selected organization.</p>
    <Link to="/workspace">My workspaces</Link></section>;
}

export default function AgreementSignatures() {
  const {rows,org,settlement}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}>Organization workspace</Link>
    <h1>Agreement signatures</h1>{result && <p role="status">{result.message}</p>}
    {rows.length===0 && <p>No agreement revisions in scope.</p>}
    {rows.map(r=><article className="card" key={r.id}><ContractRevision revision={r}/>
      {r.maySign && <Form method="post"><input type="hidden" name="intent" value="sign"/><input type="hidden" name="item" value={r.id}/>
        <input type="hidden" name="revision" value={r.fingerprint}/>
        <label><input type="checkbox" name="consent" value="yes" required/>I have read this revision and sign it on behalf of my organization.</label>
        <button>Sign this revision</button> <Link to="/auth/mfa">Verify MFA</Link></Form>}
    </article>)}
    <Link to={"/organization/"+org+"/commissions"}>Partner commissions</Link>
    <PartnerSettlements desk={settlement}/></section>;
}


function PartnerSettlements({desk}:{desk:SettlementDesk}) {
  return <section aria-labelledby="partner-settlements"><h2 id="partner-settlements">Partner settlements</h2>
    {!desk.options.length && !desk.records.length && <p>No matching services or partner settlements.</p>}
    {desk.options.map(o=><article key={o.order+o.caseId} className="card"><h3>{o.partner} · {o.invoice}</h3>
      <p>Agreement · {o.mandate}</p><p>Returned service receipt · {o.receipt}</p><p>Supplier bill · {o.bill} · {o.currency} {o.due}</p>
      <Form method="post"><input type="hidden" name="intent" value="match"/><input type="hidden" name="item" value={o.order}/>
        <input type="hidden" name="caseId" value={o.caseId}/><button>Match this service to the supplier bill</button></Form>
    </article>)}
    {desk.records.map(r=><article key={r.order} className="card"><h3>{r.partner} · {r.invoice}</h3>
      <p>Agreement · {r.mandate}</p><p>Service receipt · {r.receipt}</p><p>Supplier bill · {r.bill} · {r.currency} {r.due}</p>
      {!r.payments.length && <p>Awaiting financial remittance.</p>}
      {r.payments.map(p=><section key={p.id}><p>{p.reference} · {p.state}</p>{p.proof && <p>Partner receipt · {p.proof}</p>}
        {p.accept && <Form method="post"><input type="hidden" name="intent" value="receive"/><input type="hidden" name="item" value={r.order}/>
          <input type="hidden" name="entry" value={p.id}/><label>Our receipt reference<input name="proof" required minLength={4} maxLength={140}/></label>
          <button>Confirm payment received</button></Form>}
      </section>)}
    </article>)}
  </section>;
}
