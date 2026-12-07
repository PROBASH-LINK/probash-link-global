import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { ownsBrandDomain } from "../../.server/brand-domain";

type Claim = { id:string; host:string; label:string; token:string; state:string; until:string|null; review:boolean };
type Desk = { manage:boolean; requests:Claim[] };
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_brand_desk",{target:params.org});
  if(result.error) throw data("Domain management unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("request"),attempt:z.uuid(),host:z.string().trim().toLowerCase().max(253),label:z.string().trim().min(3).max(80)}),
  z.object({intent:z.literal("review"),id:z.uuid(),choice:z.enum(["published","declined","withdraw"]),proof:z.string().trim().min(4).max(180)})
]);
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const parsed=command.safeParse(await posted(request));
  if(!parsed.success) return data({message:"Check the domain, brand name and review reference."},{headers,status:400});
  const x=parsed.data;
  if(x.intent==="review" && x.choice==="published") {
    const result=await client.rpc("global_brand_desk",{target:params.org});
    const row=(result.data as Desk|null)?.requests?.find(r=>r.id===x.id && r.review && r.state==="pending");
    if(!row || !(await ownsBrandDomain(row.host,row.token))) return data({message:"The domain ownership TXT record has not been verified."},{headers,status:409});
  }
  const result=x.intent==="request"
    ? await client.rpc("global_brand_request",{target:params.org,attempt:x.attempt,domain_name:x.host,brand_label:x.label})
    : await client.rpc("global_brand_review",{target:params.org,item:x.id,choice:x.choice,proof:x.proof});
  return data({message:result.error?"Unable to save. Check MFA, review authority and existing domain ownership.":"Domain record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function BrandDomains() {
  const operationalLabel = useLabel();
  const {desk,org,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link><h1><LocalText value={"Verified brand domains"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {desk.manage && <Form method="post"><input type="hidden" name="intent" value="request"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Full custom hostname"} /><input name="host" required maxLength={253}/></label>
      <label><LocalText value={"Public brand name"} /><input name="label" required minLength={3} maxLength={80}/></label><button><LocalText value={"Request domain verification"} /></button></Form>}
    {desk.requests.map(r=><article className="card" key={r.id}><h2>{r.label}</h2><p>{r.host} · <WorkflowState value={r.state} /></p>
      {r.state==="pending" && <p><LocalText value={"Add a DNS TXT record at"} /> <code>{"_probash-link."+r.host}</code> <LocalText value={"with value"} /> <code>{"probash-link="+r.token}</code>.</p>}
      {r.until && <p><LocalText value={"Approval valid through"} /> {r.until}</p>}
      {r.review && ["pending","published"].includes(r.state) && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="id" value={r.id}/>
        <label><LocalText value={"Review evidence reference"} /><input name="proof" required minLength={4} maxLength={180}/></label>
        {r.state==="pending"?<><button name="choice" value="published"><LocalText value={"Verify ownership and approve brand"} /></button><button name="choice" value="declined"><LocalText value={"Decline"} /></button></>:
        <button name="choice" value="withdraw"><LocalText value={"Withdraw brand approval"} /></button>}</Form>}</article>)}</section>;
}
