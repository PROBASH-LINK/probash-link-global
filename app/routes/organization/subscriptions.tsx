import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useLoaderData, useActionData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

import { SubscriptionLimitTerms, type SubscriptionLimits } from "../../components/SubscriptionLimits";

type Offer=SubscriptionLimits & {id:string;label:string;plan:string;version:string;period:string;days:number|null;amount:string;currency:string;modules:string[];proof?:string;publish?:boolean};
type Discount = {gross:string;deduction:string;net:string;currency:string;from:string;until:string;authority:string;decision:string|null;customer:string|null;review:boolean;consent:boolean};
type RequestRow=SubscriptionLimits & {canDiscount?:boolean;discount?:Discount|null;id:string;organization:string;offer:string;version:string;period:string;currency:string;amount:string;modules:string[];
  state:string;agreement:string;start:string|null;end:string|null;financeRef:string|null;proposalRef:string|null;decisionRef:string|null;
  finance:boolean;propose:boolean;activate:boolean;decline:boolean};
type Usage = { seats: number; branches: number; files: number | null; bytes: string | null };
type Desk={executive:boolean;request:boolean;offers:Offer[];drafts:Offer[];requests:RequestRow[]};
const operations=["finance","propose","activate","decline"] as const;
const verbs={finance:"Confirm financial evidence",propose:"Propose activation",activate:"Approve and activate",decline:"Decline request"};
const ref=z.string().trim().min(4).max(160);
const optionalLimit = z.string().trim().regex(/^\d{0,10}$/).optional()
  .transform(value => value ? Number(value) : null)
  .refine(value => value === null || value <= 2147483647);
const inputs=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("discount"),id:z.uuid(),deduction:z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),start:z.iso.date(),end:z.iso.date(),proof:ref}),
  z.object({intent:z.literal("discount_decide"),id:z.uuid(),choice:z.enum(["approve","reject","accept","decline"]),proof:ref}),
  z.object({intent:z.literal("draft"),code:z.string().trim().min(2).max(40),version:z.string().trim().min(1).max(60),title:z.string().trim().min(3).max(120),
    period:z.enum(["trial","monthly","annual"]),days:z.string().regex(/^\d{0,6}$/),price:z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),currency:z.string().regex(/^[A-Z]{3}$/),
    seats:optionalLimit,branches:optionalLimit,
    storageBytes:z.string().trim().regex(/^\d{0,16}$/).optional().refine(value => !value || Number.isSafeInteger(Number(value))),
    modules:z.string().trim().min(3).max(160),proof:ref}),
  z.object({intent:z.literal("publish"),id:z.uuid()}),
  z.object({intent:z.literal("request"),id:z.uuid(),attempt:z.uuid(),proof:ref}),
  z.object({intent:z.literal("decision"),id:z.uuid(),operation:z.enum(operations),proof:ref}),
]);
function targetOf(request:Request){
  const org=new URL(request.url).searchParams.get("org");
  if(org!==null&&!z.uuid().safeParse(org).success)throw data("Organization unavailable",{status:404});
  return org;
}
export async function loader({request}:LoaderFunctionArgs){
  const {client,headers}=await member(request),target=targetOf(request);
  const result=await client.rpc("global_subscription_terms_desk",{target});
  if(result.error)throw data("Subscription workspace unavailable",{headers,status:result.error.code==="42501"?403:503});
  const usage = target ? await client.rpc("global_subscription_usage", { target }) : null;
  return data({
    desk: result.data as Desk, target, attempt: randomUUID(),
    usage: (usage?.data ?? null) as Usage | null, usageUnavailable: Boolean(usage?.error),
  }, { headers });
}
export async function action({request}:ActionFunctionArgs){
  const {client,headers}=await member(request),target=targetOf(request),form=inputs.safeParse(await posted(request));
  if(!form.success)return data({message:"Check your plan, term and evidence reference."},{headers,status:400});
  const x=form.data;
  const save=()=>{
    switch(x.intent){
      case "discount":return client.rpc("global_subscription_discount",{item:x.id,reduction:x.deduction,start_at:x.start+"T00:00:00Z",end_at:x.end+"T00:00:00Z",proof:x.proof});
      case "discount_decide":return client.rpc("global_subscription_discount_decide",{item:x.id,operation:x.choice,proof:x.proof});
      case "draft":return client.rpc("global_subscription_offer_with_storage",{code:x.code,revision:x.version,title:x.title,term:x.period,days:x.period==="trial"?Number(x.days):null,
        price:x.price,money:x.currency,package:x.modules.split(/[,\s]+/).filter(Boolean),proof:x.proof,seats:x.seats,branches:x.branches,storage_bytes:x.storageBytes || null});
      case "publish":return client.rpc("global_subscription_publish",{item:x.id});
      case "request":return client.rpc("global_subscription_request",{target,chosen:x.id,attempt:x.attempt,proof:x.proof});
      case "decision":return client.rpc("global_subscription_decide",{item:x.id,operation:x.operation,proof:x.proof});
    }
  };
  const result=await save();
  return data({message:result.error?"Unable to save. Check current terms, trial history and independent approvals.":"Subscription record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Terms({offer:o}:{offer:Offer}){
  const operationalLabel = useLabel();
  return <><h3>{o.label}</h3><p>{o.plan} · {o.version} · {o.period==="trial"?o.days+operationalLabel(" day trial"):o.period} · {o.currency} {o.amount}</p><p><LocalText value={"Modules ·"} /> {o.modules.join(", ")}</p><SubscriptionLimitTerms {...o}/></>;
}
export default function Subscriptions(){
  const operationalLabel = useLabel();
  const {desk:d,target,attempt,usage,usageUnavailable}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={target && !d.executive ? "/organization/" + target : "/executive"}><LocalText value={"← Workspace"} /></Link>
    <h1><LocalText value={"Subscription management"} /></h1>{result&&<p role="status"><LocalText value={result.message} /></p>}
    {usageUnavailable && <p role="status"><LocalText value={"Organization usage is temporarily unavailable."} /></p>}
    {usage && <section aria-labelledby="organization-usage">
      <h2 id="organization-usage"><LocalText value={"Organization usage"} /></h2>
      <dl>
        <dt><LocalText value={"Active memberships"} /></dt><dd>{usage.seats}</dd>
        <dt><LocalText value={"Active branches"} /></dt><dd>{usage.branches}</dd>
        <dt><LocalText value={"Application files"} /></dt><dd>{usage.files ?? <LocalText value="Unavailable" />}</dd>
        <dt><LocalText value={"Application storage"} /></dt><dd>{usage.bytes === null ? operationalLabel("Unavailable") : BigInt(usage.bytes).toLocaleString("en-US") + operationalLabel(" bytes")}</dd>
      </dl>
    </section>}
    {d.executive&&<details className="card"><summary><LocalText value={"Create plan version"} /></summary><Form method="post"><input type="hidden" name="intent" value="draft"/>
      <label><LocalText value={"Plan code"} /><input name="code" required minLength={2} maxLength={40}/></label>
      <label><LocalText value={"Version"} /><input name="version" required maxLength={60}/></label><label><LocalText value={"Public name"} /><input name="title" required minLength={3} maxLength={120}/></label>
      <label><LocalText value={"Term"} /><select name="period"><option value="trial"><LocalText value={"Free trial"} /></option><option value="monthly"><LocalText value={"Monthly"} /></option><option value="annual"><LocalText value={"Annual"} /></option></select></label>
      <label><LocalText value={"Duration in days for a trial"} /><input name="days" type="number" min={1}/></label>
      <label><LocalText value={"Approved price (zero for trials)"} /><input name="price" type="number" required min={0} step="0.01"/></label>
      <label><LocalText value={"Currency"} /><input name="currency" pattern="[A-Z]{3}" maxLength={3} required/></label><label><LocalText value={"Included module codes"} /><input name="modules" required placeholder="M08, M09"/></label>
      <fieldset><legend><LocalText value={"Contract limits for the whole organization"} /></legend>
        <p><LocalText value={"Enter a maximum only when the agreement specifies one. Zero prevents additions."} /></p>
        <label><LocalText value={"Maximum active memberships"} /><input type="number" name="seats" min={0} max={2147483647}/></label>
        <label><LocalText value={"Maximum active branches"} /><input type="number" name="branches" min={0} max={2147483647}/></label>
        <label><LocalText value={"Maximum application storage (bytes)"} /><input type="text" inputMode="numeric" pattern="[0-9]{1,16}" name="storageBytes"/></label>
        <p><LocalText value={"At the storage limit, new intake documents pause. Existing applications and cases in review or processing can still submit evidence."} /></p>
      </fieldset>
      <label><LocalText value={"Commercial policy reference"} /><input required name="proof" minLength={4} maxLength={160}/></label><button className="button"><LocalText value={"Submit for independent publication"} /></button>
    </Form></details>}
    {d.drafts.map(o=><article className="card" key={o.id}><Terms offer={o}/><p><LocalText value={"Draft ·"} /> {o.proof}</p>{o.publish&&<Form method="post">
      <input type="hidden" name="intent" value="publish"/><input type="hidden" name="id" value={o.id}/><button className="button"><LocalText value={"Approve and publish version"} /></button></Form>}</article>)}
    {(d.executive || d.request) && (
      <section aria-labelledby="published-packages">
        <h2 id="published-packages"><LocalText value={"Published packages"} /></h2>
        <Link to="/subscriptions"><LocalText value={"View public subscription catalog"} /></Link>
        {d.offers.length === 0 && <p><LocalText value={"No packages have been published."} /></p>}
        {d.offers.map(offer => (
          <article className="card" key={offer.id}>
            <Terms offer={offer} />
            {target && d.request && (
              <Form method="post">
                <input type="hidden" name="intent" value="request" />
                <input type="hidden" name="id" value={offer.id} />
                <input type="hidden" name="attempt" value={attempt} />
                <label><LocalText value={"Agreement or trial request reference"} />
                  <input name="proof" required minLength={4} maxLength={160} />
                </label>
                <button><LocalText value={"Request package"} /></button>
              </Form>
            )}
          </article>
        ))}
      </section>
    )}
    <h2><LocalText value={"Requests and renewals"} /></h2>{!d.requests.length&&<p><LocalText value={"No subscription requests in scope."} /></p>}
    {d.requests.map(r=><article className="card" key={r.id}><h3>{r.organization} · {r.offer}</h3>
      <p><LocalText value={r.state} /> · <LocalText value={r.period} /> · {r.version} · {r.currency} {r.amount}</p><p><LocalText value={"Modules ·"} /> {r.modules.join(", ")}</p>
      {r.canDiscount && <details><summary><LocalText value={"Propose contract discount"} /></summary><Form method="post">
        <input type="hidden" name="intent" value="discount"/><input type="hidden" name="id" value={r.id}/>
        <label><LocalText value={"Deduction from the published price ("} />{r.currency})<input name="deduction" inputMode="decimal" required/></label>
        <label><LocalText value={"Contract valid from (00:00 UTC)"} /><input name="start" type="date" required/></label>
        <label><LocalText value={"Contract valid until (exclusive, 00:00 UTC)"} /><input name="end" type="date" required/></label>
        <label><LocalText value={"Contract authority reference"} /><input name="proof" required minLength={4} maxLength={160}/></label><button><LocalText value={"Submit discount for independent approval"} /></button>
      </Form></details>}
      {r.discount && <section><h4><LocalText value={"Contract discount"} /></h4><p><LocalText value={"Published price ·"} /> {r.currency} {r.discount.gross}</p>
        <p><LocalText value={"Deduction ·"} /> {r.currency} {r.discount.deduction}</p><p><LocalText value={"Discounted price ·"} /> {r.currency} {r.discount.net}</p>
        <p><LocalText value={"Covered period ·"} /> {r.discount.from} <LocalText value={"to"} /> {r.discount.until}</p><p><LocalText value={"Authority ·"} /> {r.discount.authority}</p>
        <p><LocalText value={"Executive decision ·"} /> <LocalText value={r.discount.decision ?? "pending"} /> <LocalText value={"· Customer decision ·"} /> <LocalText value={r.discount.customer ?? "pending"} /></p>
        {(r.discount.review || r.discount.consent) && <Form method="post"><input type="hidden" name="intent" value="discount_decide"/><input type="hidden" name="id" value={r.id}/>
          <label><LocalText value={"Decision reference"} /><input name="proof" required minLength={4} maxLength={160}/></label>
          {r.discount.review ? <><button name="choice" value="approve"><LocalText value={"Approve discount"} /></button><button name="choice" value="reject"><LocalText value={"Reject discount"} /></button></> :
            <><button name="choice" value="accept"><LocalText value={"Accept discounted price"} /></button><button name="choice" value="decline"><LocalText value={"Keep published price"} /></button></>}
        </Form>}</section>}
      <SubscriptionLimitTerms {...r}/><p><LocalText value={"Agreement ·"} /> {r.agreement}</p>{r.financeRef&&<p><LocalText value={"Finance ·"} /> {r.financeRef}</p>}{r.proposalRef&&<p><LocalText value={"Proposed ·"} /> {r.proposalRef}</p>}
      {r.decisionRef&&<p><LocalText value={"Decision ·"} /> {r.decisionRef}</p>}{r.start&&r.end&&<p>{new Date(r.start).toUTCString()} <LocalText value={"to"} /> {new Date(r.end).toUTCString()}</p>}
      {operations.some(op=>r[op])&&<Form method="post"><input type="hidden" name="intent" value="decision"/><input type="hidden" name="id" value={r.id}/>
        <label><LocalText value={"Decision or reconciled payment reference"} /><input required name="proof" minLength={4} maxLength={160}/></label>
        {operations.filter(op=>r[op]).map(op=><button key={op} name="operation" value={op}><LocalText value={verbs[op]} /></button>)}</Form>}
    </article>)}</section>;
}
