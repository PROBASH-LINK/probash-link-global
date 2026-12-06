import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Policy = {id:string;code:string;version:number;destination:string;channel:string;mandate:string;current:boolean;route:boolean;leads:number;
  metrics:{currency:string;spend:string;conversions:number;revenue:string;supplier:string;roi:string|null}[]};
type Desk = {destinations:{id:string;name:string}[];spend:boolean;convert:boolean;policies:Policy[];
  leads:{id:string;title:string;code:string;revision:number}[];invoices:{id:string;label:string}[]};

export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_campaign_desk",{target:params.org});
  if(result.error) throw data("Campaigns unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org,attempt:randomUUID()},{headers});
}
const id=z.uuid(), ref=z.string().trim().min(4).max(140);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("policy"),attempt:id,code:z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/i),previous:z.coerce.number().int().min(0).max(2147483646),
    destination:id,channel:z.enum(["phone","web","facebook","whatsapp"]),proof:ref}),
  z.object({intent:z.literal("intake"),policy:id,source:z.string().trim().min(4).max(100),title:ref,consent:z.literal("yes")}),
  z.object({intent:z.literal("spend"),policy:id,attempt:id,unit:z.string().regex(/^[A-Z]{3}$/),cost:z.string().regex(/^\d{1,14}(\.\d{1,2})?$/),proof:ref}),
  z.object({intent:z.literal("conversion"),lead:id,order:id,proof:ref}),
]);
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const input=command.safeParse(await posted(request));
  if(!input.success) return data({message:"Check the campaign details, consent and evidence."},{headers,status:400});
  const x=input.data,target=params.org;
  const save=()=>{
    switch(x.intent){
      case "policy":return client.rpc("global_campaign_policy",{target,attempt:x.attempt,code_name:x.code,previous:x.previous,destination_id:x.destination,channel_name:x.channel,proof:x.proof});
      case "intake":return client.rpc("global_campaign_route",{target,policy:x.policy,source_ref:x.source,title:x.title,consent:true});
      case "spend":return client.rpc("global_campaign_spend",{target,policy:x.policy,attempt:x.attempt,unit:x.unit,cost:x.cost,proof:x.proof});
      case "conversion":return client.rpc("global_campaign_conversion",{target,lead:x.lead,item:x.order,proof:x.proof});
    }
  };
  const result=await save();
  return data({message:result.error?"Campaign record unavailable. Check the current version, permissions and reference.":"Campaign record saved."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Reference({label}:{label:string}){
  return <label>{label}<input name="proof" minLength={4} maxLength={140} required/></label>;
}
function PolicyForm({desk,attempt,prior}:{desk:Desk;attempt:string;prior?:Policy}) {
  return <details><summary>{prior?"Revise routing policy":"Create campaign"}</summary>
    <Form method="post"><input type="hidden" name="intent" value="policy"/><input type="hidden" name="attempt" value={attempt}/>
      <input type="hidden" name="previous" value={prior?.version ?? 0}/>
      <label>Campaign code<input name="code" defaultValue={prior?.code} readOnly={!!prior} required minLength={2} maxLength={40}/></label>
      <label>Destination organization<select name="destination" required defaultValue=""><option value="">Choose organization</option>
        {desk.destinations.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select></label>
      <label>Source channel<select name="channel" defaultValue={prior?.channel ?? "web"}>
        {["web","phone","facebook","whatsapp"].map(v=><option key={v}>{v}</option>)}</select></label>
      <Reference label="Routing authority reference"/><button>Publish routing policy</button></Form></details>;
}
export default function Campaigns() {
  const {desk,org,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org+"/crm"}>Lead inbox</Link><h1>Campaigns and attribution</h1>
    {result && <p role="status">{result.message}</p>}<PolicyForm desk={desk} attempt={attempt}/>
    {!desk.policies.length && <p>No campaigns for this organization.</p>}
    {desk.policies.map(p=><article className="card" key={p.id}><h2>{p.code} · version {p.version}</h2>
      <p>{p.current?"Current":"Historical"} · {p.channel} · {p.destination}</p><p>Routing authority · {p.mandate}</p><p>Attributed leads · {p.leads}</p>
      {p.current && <PolicyForm desk={desk} attempt={attempt} prior={p}/>}
      {p.current && p.route && <details><summary>Route campaign enquiry</summary><Form method="post"><input type="hidden" name="intent" value="intake"/>
        <input type="hidden" name="policy" value={p.id}/><label>Original channel reference<input name="source" minLength={4} maxLength={100} required/></label>
        <label>Enquiry subject<input name="title" minLength={4} maxLength={140} required/></label>
        <label><input type="checkbox" name="consent" value="yes" required/>Customer consented to referral to {p.destination}.</label><button>Route enquiry</button></Form></details>}
      {desk.spend && <details><summary>Record actual advertising spend</summary><Form method="post">
        <input type="hidden" name="intent" value="spend"/><input type="hidden" name="policy" value={p.id}/><input type="hidden" name="attempt" value={attempt}/>
        <label>Amount<input name="cost" required inputMode="decimal"/></label><label>Currency<input name="unit" pattern="[A-Z]{3}" required/></label>
        <Reference label="Advertising receipt reference"/><button>Record spend</button></Form></details>}
      {p.metrics.map(m=><section aria-label={"Campaign return in "+m.currency} key={m.currency}><h3>{m.currency} return</h3>
        <dl><dt>Advertising spend</dt><dd>{m.spend}</dd><dt>Matched orders</dt><dd>{m.conversions}</dd><dt>Invoiced revenue</dt><dd>{m.revenue}</dd>
          <dt>Supplier costs</dt><dd>{m.supplier}</dd><dt>Return on advertising investment</dt><dd>{m.roi===null?"No spend recorded":m.roi+"%"}</dd></dl>
        <p>Return uses invoiced revenue less supplier costs and advertising spend, divided by advertising spend.</p></section>)}
    </article>)}
    {desk.convert && desk.leads.length>0 && desk.invoices.length>0 && <section><h2>Match a conversion</h2>
      <Form method="post"><input type="hidden" name="intent" value="conversion"/>
        <label>Qualified lead<select name="lead" required>{desk.leads.map(l=><option key={l.id} value={l.id}>{l.code} v{l.revision} · {l.title}</option>)}</select></label>
        <label>Completed order invoice<select name="order" required>{desk.invoices.map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</select></label>
        <Reference label="Evidence linking this enquiry to the invoice"/><button>Record conversion</button></Form></section>}
  </section>;
}
