import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { ReceivingArrangements, type ArrivalArrangements } from "../../components/ReceivingArrangements";
import { member, posted } from "../../.server/platform";

type Leg = {arrivalArrangementsEnabled?:boolean;receivingArrangements?:ArrivalArrangements|null;cardName:string|null;cardPhone:string|null;cardVerified:boolean;cardRevision:number;reviewCard:boolean;item:string;step:number;label:string;bmetRequired:boolean;receiverRequired:boolean;plan:boolean;officer:boolean;approve:boolean;released:boolean;
  mine:boolean;receivers:{id:string;label:string}[]|null;leg:string|null;number:string|null;origin:string|null;destination:string|null;departs:string|null;arrives:string|null;
  ticket:string|null;bmet:string|null;contact:boolean;state:string|null;arrival:string|null};
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_flight_contact_desk",{target:params.org});
  if(result.error) throw data("Flight desk unavailable",{headers,status:result.error.code==="42501" ? 403 : 503});
  return data({org:params.org,legs:(result.data as Leg[]).map(l=>({...l,attempt:randomUUID()}))},{headers});
}
const reference=z.string().trim().min(4).max(140), airport=z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const businessPhone=z.string().trim().regex(/^[+][1-9][0-9]{6,14}$/);
const arrangementText=z.union([z.string().trim().min(2).max(240),z.literal("")]).optional();
const commands=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("share"),leg:z.uuid(),revision:z.coerce.number().int().nonnegative(),name:z.string().trim().min(2).max(100),phone:businessPhone,
    pickup:arrangementText,accommodation:arrangementText,emergencyPhone:z.union([businessPhone,z.literal("")]).optional()}),
  z.object({intent:z.literal("verify"),leg:z.uuid(),revision:z.coerce.number().int().positive(),proof:reference}),
  z.object({intent:z.literal("plan"),item:z.uuid(),step:z.coerce.number().int().positive(),attempt:z.uuid(),number:z.string().trim().min(2).max(16),
    from:airport,to:airport,departs:z.iso.datetime({local:true}),arrives:z.iso.datetime({local:true}),ticket:reference,
    bmet:z.union([reference,z.literal("")]),receiver:z.union([z.uuid(),z.literal("")])}),
  z.object({intent:z.literal("control"),leg:z.uuid(),operation:z.enum(["accept","approve","cancel","depart","receive"]),proof:reference}),
]);
const utc=(stamp:string)=>stamp.endsWith("Z") ? stamp : stamp+"Z";
export async function action({request,params}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const form=commands.safeParse(await posted(request));
  if (!form.success) return data({message:"Check the flight details and evidence references."},{headers,status:400});
  const x=form.data,target=params.org;
  if(x.intent==="share" || x.intent==="verify"){
    const args={target,flight_id:x.leg,expected:x.revision,operation:x.intent,
      contact_name:x.intent==="share"?x.name:null,phone:x.intent==="share"?x.phone:null,proof:x.intent==="verify"?x.proof:null};
    const saved=x.intent==="share" && x.pickup!==undefined
      ? await client.rpc("global_receiving_contact_v2",{...args,pickup:x.pickup||null,
        accommodation:x.accommodation||null,emergency_phone:x.emergencyPhone||null})
      : await client.rpc("global_receiving_contact",args);
    return data({message:saved.error?"Contact update unavailable. Refresh the assignment and check the current revision.":
      x.intent==="share"?"Business contact submitted for independent verification.":"Business contact verified."},{headers,status:saved.error?409:200});
  }
  const result=x.intent==="plan" ? await client.rpc("global_flight_plan",{target,item:x.item,step:x.step,attempt:x.attempt,
    number_text:x.number,from_airport:x.from,to_airport:x.to,departure:utc(x.departs),arrival:utc(x.arrives),ticket:x.ticket,bmet:x.bmet||null,receiver:x.receiver||null}) :
    await client.rpc("global_flight_step",{target,leg:x.leg,operation:x.operation,proof:x.proof});
  return data({message:result.error ? "Flight update unavailable. Check the assignment, clearances and current state." : "Flight record saved."},
    {headers,status:result.error ? (result.error.code==="42501" ? 403 : 409) : 200});
}
export default function Departures() {
  const operationalLabel = useLabel();
  const {org,legs}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"← Organization workspace"} /></Link>
    <h1><LocalText value={"Departures and airport receiving"} /></h1>{result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {!legs.length && <p><LocalText value={"No flight assignments available."} /></p>}
    {legs.map(l=><article className="card" key={l.item+":"+l.step}><h2>{l.label}</h2><p><LocalText value={"Traveler case ·"} /> {l.item}</p>
      {l.plan && <Form method="post"><input type="hidden" name="intent" value="plan"/><input type="hidden" name="attempt" value={l.attempt}/>
        <input type="hidden" name="item" value={l.item}/><input type="hidden" name="step" value={l.step}/>
        <label><LocalText value={"Flight number"} /><input name="number" required minLength={2} maxLength={16}/></label>
        <label><LocalText value={"Origin airport code"} /><input name="from" required minLength={3} maxLength={3}/></label>
        <label><LocalText value={"Destination airport code"} /><input name="to" required minLength={3} maxLength={3}/></label>
        <label><LocalText value={"Scheduled departure (UTC)"} /><input type="datetime-local" name="departs" required/></label>
        <label><LocalText value={"Scheduled arrival (UTC)"} /><input type="datetime-local" name="arrives" required/></label>
        <label><LocalText value={"Issued ticket reference"} /><input name="ticket" required minLength={4} maxLength={140}/></label>
        <label><LocalText value={"BMET clearance reference"} /><input name="bmet" required={l.bmetRequired} minLength={4} maxLength={140}/></label>
        <label><LocalText value={"Airport representative"} /><select name="receiver" required={l.receiverRequired} defaultValue=""><option value=""><LocalText value={"Select if applicable"} /></option>
          {l.receivers?.map(p=><option key={p.id} value={p.id}>{p.label} · {p.id}</option>)}</select></label><button className="button"><LocalText value={"Record issued itinerary"} /></button>
      </Form>}
      {l.leg && <><h3>{l.number} · {l.origin} → {l.destination}</h3>
        <p>{l.departs && new Date(l.departs).toUTCString()} → {l.arrives && new Date(l.arrives).toUTCString()}</p>
        {l.ticket && <p><LocalText value={"Ticket ·"} /> {l.ticket}</p>}{l.bmet && <p><LocalText value={"BMET clearance ·"} /> {l.bmet}</p>}
        <p><WorkflowState value={l.state} /> · {l.released ? operationalLabel("Release approved") : operationalLabel("Awaiting release")}</p>
        {l.contact && <p><LocalText value={"Receiver contact confirmed"} /></p>}{l.arrival && <p><LocalText value={"Airport receiving evidence ·"} /> {l.arrival}</p>}
        {l.cardName && <p>{l.cardName} · {l.cardPhone} · {l.cardVerified ? operationalLabel("Verified") : operationalLabel("Awaiting verification")}</p>}
        <ReceivingArrangements details={l.receivingArrangements}/>
        {l.mine && (l.state==="scheduled" || l.state==="departed") && <Form method="post">
          <input type="hidden" name="intent" value="share"/><input type="hidden" name="leg" value={l.leg}/>
          <input type="hidden" name="revision" value={l.cardRevision}/>
          <label><LocalText value={"Receiving name for this traveler"} /><input name="name" defaultValue={l.cardName??""} minLength={2} maxLength={100} required/></label>
          <label><LocalText value={"Business phone with country code"} /><input name="phone" type="tel" autoComplete="off" defaultValue={l.cardPhone??""} pattern="[+][1-9][0-9]{6,14}" required/></label>
          {l.arrivalArrangementsEnabled && <fieldset>
            <legend><LocalText value="Arrival arrangements (optional)" /></legend>
            <label><LocalText value="Airport pickup and transport" /><textarea name="pickup" minLength={2} maxLength={240} defaultValue={l.receivingArrangements?.pickup??""}/></label>
            <label><LocalText value="Arrival accommodation" /><textarea name="accommodation" minLength={2} maxLength={240} defaultValue={l.receivingArrangements?.accommodation??""}/></label>
            <label><LocalText value="Emergency business phone" /><input name="emergencyPhone" type="tel" autoComplete="off" pattern="[+][1-9][0-9]{6,14}" defaultValue={l.receivingArrangements?.emergencyPhone??""}/></label>
          </fieldset>}
          <button><LocalText value={"Submit contact for independent verification"} /></button>
        </Form>}
        {l.reviewCard && <Form method="post"><input type="hidden" name="intent" value="verify"/><input type="hidden" name="leg" value={l.leg}/>
          <input type="hidden" name="revision" value={l.cardRevision}/>
          <label><LocalText value={"Contact verification reference"} /><input name="proof" minLength={4} maxLength={140} required/></label>
          <button><LocalText value={"Verify this business contact"} /></button></Form>}
        {((l.state==="scheduled" && (l.officer || l.approve || (l.mine && !l.contact))) || (l.mine && l.state==="departed")) &&
          <Form method="post"><input type="hidden" name="intent" value="control"/><input type="hidden" name="leg" value={l.leg}/>
            <label><LocalText value={"Evidence or confirmation reference"} /><input name="proof" minLength={4} maxLength={140} required/></label>
            {l.mine && l.state==="scheduled" && !l.contact && <button name="operation" value="accept"><LocalText value={"Confirm my receiving contact"} /></button>}
            {l.approve && (!l.receiverRequired || l.cardVerified) && <button name="operation" value="approve"><LocalText value={"Approve ticket and clearance for departure"} /></button>}
            {l.officer && l.state==="scheduled" && <>{l.released && (!l.receiverRequired || l.cardVerified) && <button name="operation" value="depart"><LocalText value={"Record actual departure"} /></button>}
              <button name="operation" value="cancel"><LocalText value={"Record cancellation"} /></button></>}
            {l.mine && l.state==="departed" && <button name="operation" value="receive"><LocalText value={"Confirm airport receiving"} /></button>}
          </Form>}
      </>}
    </article>)}
  </section>;
}
