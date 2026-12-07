import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Edition={id:string;title:string;revision:string;departs:string;returns:string;licence:string;until:string;evidence:string|null;receipt:string|null;
  eligibility:string;visa:boolean;status:string;selected:boolean;review:boolean;revoke:boolean;accept:boolean};
type Desk={offer:string;provide:boolean;status:string;price:string|null;currency:string|null;consent:string|null;packages:Edition[]};
const proof=z.string().trim().min(4).max(180);
const form=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("propose"),offer:z.uuid(),attempt:z.uuid(),version:z.string().trim().min(1).max(60),title:z.string().trim().min(3).max(140),
    starts:z.iso.date(),ends:z.iso.date(),licence:z.string().trim().min(4).max(140),expires:z.iso.date(),source:proof,conditions:z.string().trim().min(10).max(1200),visa:z.enum(["yes","no"])}),
  z.object({intent:z.literal("review"),id:z.uuid(),choice:z.enum(["approved","returned","revoke"]),proof}),
  z.object({intent:z.literal("accept"),id:z.uuid(),price:z.string().regex(/^\d+(?:\.\d{1,2})?$/),currency:z.string().regex(/^[A-Z]{3}$/),proof}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  const result=await client.rpc("global_pilgrimage_package_desk",{target:params.org??null,item:params.order});
  if(result.error)throw data("Pilgrimage booking unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,attempt:randomUUID(),org:params.org??null,order:params.order},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=form.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the package, dates, terms and references."},{headers,status:400});
  const x=parsed.data,target=params.org??null;
  let result;
  if(x.intent==="propose")result=await client.rpc("global_pilgrimage_package_propose",{target,offer:x.offer,attempt:x.attempt,version:x.version,package_title:x.title,
    start_day:x.starts,end_day:x.ends,licence_ref:x.licence,expires:x.expires,issuer_ref:x.source,requirements:x.conditions,visa:x.visa==="yes"});
  else if(x.intent==="review")result=await client.rpc("global_pilgrimage_package_review",{target,item:x.id,choice:x.choice,evidence:x.proof});
  else result=await client.rpc("global_pilgrimage_accept",{item:params.order,edition:x.id,price:x.price,money:x.currency,evidence:x.proof});
  return data({message:result.error?"Unable to save. Check the licence, quotation and independent authority.":"Pilgrimage booking updated."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function Pilgrimage(){
  const {desk,org,order,attempt}=useLoaderData<typeof loader>(),response=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={org?"/organization/"+org:"/track/orders"}>{org?"Organization workspace":"My orders"}</Link><h1>Pilgrimage booking</h1>
    {response && <p role="status">{response.message}</p>}{desk.price && <p>Quotation · {desk.currency} {desk.price} · {desk.status}</p>}
    {desk.provide && <details><summary>Submit package and operator licence</summary><Form method="post"><input type="hidden" name="intent" value="propose"/>
      <input type="hidden" name="attempt" value={attempt}/><input type="hidden" name="offer" value={desk.offer}/>
      <label>Package name<input name="title" required minLength={3} maxLength={140}/></label><label>Package version<input name="version" required maxLength={60}/></label>
      <label>Departure date<input type="date" name="starts" required/></label><label>Return date<input type="date" name="ends" required/></label>
      <label>Operator licence reference<input name="licence" required minLength={4} maxLength={140}/></label><label>Licence valid through<input type="date" name="expires" required/></label>
      <label>Issuing authority evidence<input name="source" required minLength={4} maxLength={180}/></label><label>Eligibility and required documents<textarea name="conditions" required minLength={10} maxLength={1200}/></label>
      <label>Visa required for this package<select name="visa" required><option value="yes">Yes</option><option value="no">No, as stated in the verified conditions</option></select></label>
      <button>Submit package for independent verification</button></Form></details>}
    {desk.consent && (!org || desk.provide) && <Link to={(org?"/organization/"+org:"/track")+"/orders/"+order+"/pilgrims"}>Pilgrims and group itinerary</Link>}
    {!desk.packages.length && <p>No package available for this booking.</p>}{desk.packages.map(p=><article className="card" key={p.id}><h2>{p.title} · {p.revision}</h2>
      <p>{p.departs} to {p.returns} · {p.status}</p><p>Operator licence · {p.licence} · valid through {p.until}</p>
      <p>{p.eligibility}</p><p>{p.visa?"Visa verification required":"Visa exemption to be documented"}</p>
      {p.evidence && <p>Issuing authority evidence · {p.evidence}</p>}{p.receipt && <p>Verification · {p.receipt}</p>}
      {(p.review||p.revoke) && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="id" value={p.id}/>
        <label>Independent verification reference<input name="proof" minLength={4} maxLength={180} required/></label>{p.review && <><button name="choice" value="approved">Approve verified operator and package</button>
        <button name="choice" value="returned">Return package</button></>}{p.revoke && <button name="choice" value="revoke">Revoke operator clearance</button>}</Form>}
      {p.selected && <p>Accepted for this booking · {desk.consent}</p>}{p.accept && desk.price && desk.currency && <Form method="post">
        <input type="hidden" name="intent" value="accept"/><input type="hidden" name="id" value={p.id}/><input type="hidden" name="price" value={desk.price}/><input type="hidden" name="currency" value={desk.currency}/>
        <label>My consent reference<input name="proof" minLength={4} maxLength={180} required/></label><button>Accept this package for {desk.currency} {desk.price}</button></Form>}
    </article>)}</section>;
}
