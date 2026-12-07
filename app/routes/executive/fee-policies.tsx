import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useLoaderData, useActionData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Rate = { id:string; book:string; label:string; version:string; currency:string; amount:string; start:string; end:string|null };
type Proposal = Rate & { previous:string|null; proof:string; receipt:string|null; deadline:string; state:string; review:boolean };
type Desk = { policies:Rate[]; proposals:Proposal[] };
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers} = await member(request);
  const {data:desk,error} = await client.rpc("global_fee_policy_desk",{target:params.org});
  if (error) throw data("Fee policy administration unavailable",{headers,status:error.code==="42501"?403:503});
  return data({desk:desk as Desk,attempt:randomUUID()},{headers});
}

const proof=z.string().trim().min(4).max(160);
const date=z.iso.date().transform(value=>value+"T00:00:00Z");
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("propose"),attempt:z.uuid(),book:z.enum(["partner","recruitment","subscription","payroll","commission","pilgrimage"]),label:z.string().trim().min(2).max(100),
    revision:z.string().trim().min(1).max(60),currency:z.string().regex(/^[A-Z]{3}$/),amount:z.string().regex(/^\d{1,14}(\.\d{1,2})?$/),
    start:date,end:date,previous:z.union([z.uuid(),z.literal("")]),proof}),
  z.object({intent:z.literal("decide"),id:z.uuid(),choice:z.enum(["approved","declined"]),proof})
]);

export async function action({request,params}:ActionFunctionArgs) {
  const fields=await posted(request);
  const {client,headers}=await member(request);
  const input=command.safeParse(fields);
  if (!input.success) return data({message:"Check the policy, amount, dates and evidence."},{headers,status:400});
  const x=input.data;
  const result=x.intent==="propose"
    ? await client.rpc("global_fee_policy_propose",{target:params.org,attempt:x.attempt,book_name:x.book,policy_label:x.label,revision:x.revision,money:x.currency,
      price:x.amount,start_at:x.start,end_at:x.end,prior:x.previous||null,proof:x.proof})
    : await client.rpc("global_fee_policy_decide",{target:params.org,item:x.id,choice:x.choice,proof:x.proof});
  return data({message:result.error?"Action unavailable. Check the approval deadline, effective dates and overlapping rates.":"Policy action recorded."},{headers,status:result.error?409:200});
}

function description(p:Rate) {return p.book+" · "+p.label+" · "+p.version+" · "+p.currency+" "+p.amount;}
export default function FeePolicies() {
  const operationalLabel = useLabel();
  const {desk,attempt}=useLoaderData<typeof loader>();
  const result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to="/executive"><LocalText value={"Executive dashboard"} /></Link><h1><LocalText value={"Fee policy versions"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    <h2><LocalText value={"Approved rates"} /></h2>
    {desk.policies.length?<ul>{desk.policies.map(p=><li key={p.id}>{description(p)} · {p.start} <LocalText value={"to"} /> {p.end??operationalLabel("open-ended")}</li>)}</ul>:<p><LocalText value={"No approved rates."} /></p>}
    <h2><LocalText value={"Propose a rate"} /></h2>
    <Form method="post"><input type="hidden" name="intent" value="propose"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Book"} /><select name="book"><option value="partner"><LocalText value={"Partner"} /></option><option value="recruitment"><LocalText value={"Recruitment"} /></option><option value="subscription"><LocalText value={"Subscription"} /></option><option value="payroll"><LocalText value={"Payroll"} /></option><option value="commission"><LocalText value={"Commission"} /></option><option value="pilgrimage"><LocalText value={"Pilgrimage booking receipts"} /></option></select></label>
      <label><LocalText value={"Policy name"} /><input name="label" required minLength={2} maxLength={100}/></label>
      <label><LocalText value={"Version"} /><input name="revision" required maxLength={60}/></label><label><LocalText value={"Currency"} /><input name="currency" required pattern="[A-Z]{3}"/></label>
      <label><LocalText value={"Amount"} /><input name="amount" inputMode="decimal" required/></label>
      <label><LocalText value={"Effective from (00:00 UTC)"} /><input name="start" type="date" required/></label>
      <label><LocalText value={"Effective until (exclusive, 00:00 UTC)"} /><input name="end" type="date" required/></label>
      <label><LocalText value={"Open-ended rate to end at the new start date"} /><select name="previous" defaultValue=""><option value=""><LocalText value={"Keep existing rate periods"} /></option>
        {desk.policies.filter(p=>!p.end).map(p=><option key={p.id} value={p.id}>{description(p)}</option>)}</select></label>
      <label><LocalText value={"Authority reference"} /><input name="proof" minLength={4} maxLength={160} required/></label><button><LocalText value={"Submit for independent executive approval"} /></button>
    </Form><h2><LocalText value={"Decisions and proposals"} /></h2>
    {desk.proposals.map(d=><article className="card" key={d.id}><h3>{description(d)}</h3>
      <p><WorkflowState value={d.state} /> · {d.start} <LocalText value={"to"} /> {d.end} <LocalText value={"· decision due"} /> {d.deadline}</p><p><LocalText value={"Authority reference ·"} /> {d.proof}</p>
      {d.previous && <p><LocalText value={"Prior rate ends at the new start ·"} /> {desk.policies.find(p=>p.id===d.previous)?.version ?? d.previous}</p>}
      {d.receipt && <p><LocalText value={"Decision reference ·"} /> {d.receipt}</p>}
      {d.review && <Form method="post"><input type="hidden" name="intent" value="decide"/><input type="hidden" name="id" value={d.id}/>
        <label><LocalText value={"Decision reference"} /><input name="proof" required minLength={4} maxLength={160}/></label><button name="choice" value="approved"><LocalText value={"Approve rate"} /></button>
        <button name="choice" value="declined"><LocalText value={"Decline rate"} /></button></Form>}
    </article>)}</section>;
}
