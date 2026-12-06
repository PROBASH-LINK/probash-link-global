import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { ContractRevision, type Revision } from "../../components/ContractRevision";

export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  if (!z.uuid().safeParse(params.org).success) throw data("Organization unavailable.",{headers,status:404});
  const result=await client.rpc("global_contract_signature_desk",{target:params.org});
  if (result.error) throw data("Agreement signatures unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({rows:result.data as Revision[],org:params.org},{headers});
}

const submission=z.object({item:z.uuid(),revision:z.string().regex(/^[a-f0-9]{64}$/),consent:z.literal("yes")});
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const input=submission.safeParse(await posted(request));
  if (!z.uuid().safeParse(params.org).success || !input.success) return data({message:"Review and accept the exact revision."},{headers,status:400});
  const result=await client.rpc("global_contract_sign",{target:params.org,item:input.data.item,revision:input.data.revision,consent:true});
  return data({message:result.error?"Signature unavailable. Check MFA, your signing authority and the review deadline.":"Your signature was recorded for this revision."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}

export default function AgreementSignatures() {
  const {rows,org}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}>Organization workspace</Link>
    <h1>Agreement signatures</h1>{result && <p role="status">{result.message}</p>}
    {rows.length===0 && <p>No agreement revisions in scope.</p>}
    {rows.map(r=><article className="card" key={r.id}><ContractRevision revision={r}/>
      {r.maySign && <Form method="post"><input type="hidden" name="item" value={r.id}/>
        <input type="hidden" name="revision" value={r.fingerprint}/>
        <label><input type="checkbox" name="consent" value="yes" required/>I have read this revision and sign it on behalf of my organization.</label>
        <button>Sign this revision</button> <Link to="/auth/mfa">Verify MFA</Link></Form>}
    </article>)}</section>;
}
