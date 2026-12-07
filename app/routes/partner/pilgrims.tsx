import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useLoaderData, useActionData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Check={id:string;revision:number;documents:string|null;visa:string|null;until:string|null;decision:string|null;receipt:string|null;review:boolean};
type Traveler={id:string;ref:string;withdrawn:string|null;group:string|null;cleared:boolean;checks:Check[]};
type Group={id:string;ref:string;flight:string;hotel:string;transport:string;support:string;starts:string;ends:string;decision:string|null;review:boolean};
type Desk={mine:boolean;grouping:boolean;visa:boolean;departs:string;returns:string;conditions:string;open:boolean;travelers:Traveler[];groups:Group[]};
const evidence=z.string().trim().min(4).max(180),reference=z.string().trim().min(3).max(100);
const commands=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("traveler"),person:z.uuid(),attempt:z.uuid(),ref:reference,documents:evidence,visa:evidence,until:z.iso.date()}),
  z.object({intent:z.literal("withdraw"),person:z.uuid(),proof:evidence}),
  z.object({intent:z.literal("check"),id:z.uuid(),choice:z.enum(["cleared","returned"]),proof:evidence}),
  z.object({intent:z.literal("group"),attempt:z.uuid(),ref:reference,flight:evidence,hotel:evidence,transport:evidence,support:evidence,from:z.iso.date(),to:z.iso.date()}),
  z.object({intent:z.literal("review"),id:z.uuid(),choice:z.enum(["approved","returned"]),proof:evidence}),
  z.object({intent:z.literal("assign"),person:z.uuid(),group:z.uuid(),proof:evidence}),
]);
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  headers.set("Cache-Control","private, no-store");
  const result=await client.rpc("global_pilgrim_roster",{target:params.org??null,item:params.order});
  if(result.error)throw data("Pilgrim roster unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({desk:result.data as Desk,org:params.org??null,order:params.order,attempt:randomUUID(),person:randomUUID()},{headers});
}
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request),parsed=commands.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check the traveler, dates and evidence references."},{headers,status:400});
  const x=parsed.data,target=params.org??null,item=params.order;
  let result;
  switch(x.intent){
    case "traveler": result=await client.rpc("global_pilgrim_submit",{item,person:x.person,attempt:x.attempt,traveler:x.ref,doc_ref:x.documents,visa_ref:x.visa,valid_to:x.until});break;
    case "withdraw": result=await client.rpc("global_pilgrim_withdraw",{item,person:x.person,evidence:x.proof});break;
    case "check": result=await client.rpc("global_pilgrim_check",{target,item,record_id:x.id,choice:x.choice,evidence:x.proof});break;
    case "group": result=await client.rpc("global_pilgrim_group",{target,item,attempt:x.attempt,label:x.ref,flight_ref:x.flight,hotel_ref:x.hotel,transfer_ref:x.transport,duty_contact:x.support,from_day:x.from,to_day:x.to});break;
    case "review": result=await client.rpc("global_pilgrim_group_decide",{target,item,group_item:x.id,choice:x.choice,evidence:x.proof});break;
    case "assign": result=await client.rpc("global_pilgrim_allocate",{target,item,person:x.person,group_item:x.group,evidence:x.proof});break;
  }
  return data({message:result.error?"Unable to save. Check the verified package, document validity and independent approval.":"Pilgrim record saved."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
function Evidence({label,name="proof"}:{label:string;name?:string}){
  return <label>{label}<input name={name} minLength={4} maxLength={180} required/></label>;
}
function TravelerForm({id,attempt,visa,refId}:{id:string;attempt:string;visa:boolean;refId?:string}){
  return <Form method="post"><input type="hidden" name="intent" value="traveler"/><input type="hidden" name="person" value={id}/><input type="hidden" name="attempt" value={attempt}/>
    {refId?<input type="hidden" name="ref" value={refId}/>:<label><LocalText value={"Traveler reference within this booking"} /><input name="ref" required minLength={3} maxLength={100}/></label>}
    <Evidence name="documents" label="Private eligibility document set reference"/><Evidence name="visa" label={visa?"Visa evidence reference":"Applicable visa exemption reference"}/>
    <label><LocalText value={"Authorization valid through"} /><input type="date" name="until" required/></label><button><LocalText value={"Submit traveler evidence"} /></button></Form>;
}
export default function Pilgrims(){
  const operationalLabel = useLabel();
  const {desk,org,order,person,attempt}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  const available=desk.groups.filter(g=>g.decision==="approved");
  return <section className="wrap page narrow"><Link to={org?"/organization/"+org:"/track/orders/"+order+"/pilgrimage"}>{org?operationalLabel("Organization workspace"):operationalLabel("My package")}</Link>
    <h1><LocalText value={"Pilgrims and group itinerary"} /></h1>{result && <p role="status">{operationalLabel(result.message ?? "")}</p>}<p>{desk.departs} <LocalText value={"to"} /> {desk.returns}</p><p>{desk.conditions}</p>
    {desk.open && desk.mine && <details><summary><LocalText value={"Add traveler"} /></summary><TravelerForm id={person} attempt={attempt} visa={desk.visa}/></details>}
    {!desk.travelers.length && <p><LocalText value={"No travelers submitted for this booking."} /></p>}
    {desk.travelers.map(t=><article className="card" key={t.id}><h2>{t.ref}</h2>{t.withdrawn && <p><LocalText value={"Withdrawn ·"} /> {t.withdrawn}</p>}{t.group && <p><LocalText value={"Assigned group ·"} /> {t.group}</p>}
      {t.checks.map(c=><section key={c.id}><h3><LocalText value={"Document review"} /> {c.revision} · {c.decision??operationalLabel("pending")}</h3>{c.documents && <p><LocalText value={"Eligibility documents ·"} /> {c.documents}</p>}
        {c.visa && <p>{desk.visa?operationalLabel("Visa"):operationalLabel("Exemption")} · {c.visa} <LocalText value={"· valid through"} /> {c.until}</p>}{c.receipt && <p><LocalText value={"Review ·"} /> {c.receipt}</p>}
        {desk.open && !t.withdrawn && c.review && <Form method="post"><input type="hidden" name="intent" value="check"/><input type="hidden" name="id" value={c.id}/>
          <Evidence label="Independent verification reference"/><button name="choice" value="cleared"><LocalText value={"Confirm eligibility and travel authorization"} /></button>
          <button name="choice" value="returned"><LocalText value={"Return evidence"} /></button></Form>}</section>)}
      {desk.open && !t.withdrawn && desk.mine && !t.group && <details><summary><LocalText value={"Withdraw traveler"} /></summary><Form method="post"><input type="hidden" name="intent" value="withdraw"/>
        <input type="hidden" name="person" value={t.id}/><Evidence label="Withdrawal reference"/><button><LocalText value={"Withdraw this traveler"} /></button></Form></details>}
      {desk.open && !t.withdrawn && desk.mine && t.checks.every(c=>c.decision==="returned") && <TravelerForm id={t.id} refId={t.ref} attempt={attempt} visa={desk.visa}/>}
      {desk.open && !t.withdrawn && desk.grouping && t.cleared && !t.group && available.length>0 && <Form method="post"><input type="hidden" name="intent" value="assign"/>
        <input type="hidden" name="person" value={t.id}/><label><LocalText value={"Verified group"} /><select name="group">{available.map(g=><option key={g.id} value={g.id}>{g.ref}</option>)}</select></label>
        <Evidence label="Assignment reference"/><button><LocalText value={"Assign traveler"} /></button></Form>}</article>)}
    {desk.open && desk.grouping && <details><summary><LocalText value={"Prepare group itinerary"} /></summary><Form method="post"><input type="hidden" name="intent" value="group"/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Group reference"} /><input name="ref" minLength={3} maxLength={100} required/></label>
      <Evidence name="flight" label="Confirmed flights and travel details"/><Evidence name="hotel" label="Hotel and reservation details"/><Evidence name="transport" label="Transport arrangements"/>
      <Evidence name="support" label="Field support contact and coverage reference"/><label><LocalText value={"Coverage starts"} /><input type="date" name="from" required/></label><label><LocalText value={"Coverage ends"} /><input type="date" name="to" required/></label>
      <button><LocalText value={"Send itinerary for verification"} /></button></Form></details>}
    {desk.groups.map(g=><article className="card" key={g.id}><h2><LocalText value={"Group"} /> {g.ref} · {g.decision??operationalLabel("awaiting verification")}</h2>
      <p><LocalText value={"Flights ·"} /> {g.flight}</p><p><LocalText value={"Hotel ·"} /> {g.hotel}</p><p><LocalText value={"Transport ·"} /> {g.transport}</p><p><LocalText value={"Field support ·"} /> {g.support} · {g.starts} <LocalText value={"to"} /> {g.ends}</p>
      {desk.open && g.review && <Form method="post"><input type="hidden" name="intent" value="review"/><input type="hidden" name="id" value={g.id}/>
        <Evidence label="Independent supplier verification reference"/><button name="choice" value="approved"><LocalText value={"Verify itinerary and coverage"} /></button>
        <button name="choice" value="returned"><LocalText value={"Return itinerary"} /></button></Form>}</article>)}</section>;
}
