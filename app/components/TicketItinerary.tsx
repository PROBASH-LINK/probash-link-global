import { useLabel, LocalText, WorkflowState } from "./Language";
import { Form } from "react-router";

export type Itinerary = {
  order:string; required:boolean; segments:{
    id:string; state?:string; traveler:string; supplier:string; booking:string; ticket:string; flight:string;
    origin:string;destination:string;departs:string;arrives:string;
  }[];
};
export default function TicketItinerary({itinerary,record,attempt}: {itinerary:Itinerary;record:boolean;attempt:string}) {
  const operationalLabel = useLabel();
  return <section aria-label={operationalLabel("Ticket itinerary")}>
    <h4><LocalText value={"Ticket itinerary"} /></h4>
    {itinerary.segments.map(s=><article key={s.id}>
      <h5>{s.flight} · {s.origin} → {s.destination}</h5>
      <p><LocalText value={"Departure ·"} /> <time dateTime={s.departs}>{s.departs}</time></p><p><LocalText value={"Arrival ·"} /> <time dateTime={s.arrives}>{s.arrives}</time></p>
      {s.state && <p><LocalText value={"Ticket status ·"} /> <WorkflowState value={s.state} /></p>}<p>{s.traveler} · {s.supplier}</p><p><LocalText value={"Booking reference ·"} /> {s.booking}</p><p><LocalText value={"Ticket reference ·"} /> {s.ticket}</p>
    </article>)}
    {!itinerary.segments.length && <p>{itinerary.required ? operationalLabel("Supplier-issued ticket evidence is required before delivery.") : operationalLabel("No ticket segments recorded.")}</p>}
    {record && <details><summary><LocalText value={"Record a supplier-issued ticket segment"} /></summary><Form method="post">
      <input type="hidden" name="intent" value="ticket"/><input type="hidden" name="id" value={itinerary.order}/><input type="hidden" name="attempt" value={attempt}/>
      <label><LocalText value={"Traveler reference"} /><input name="traveler" required minLength={2} maxLength={80}/></label>
      <label><LocalText value={"Issuing supplier"} /><input name="supplier" required minLength={2} maxLength={100}/></label>
      <label><LocalText value={"Booking reference (PNR)"} /><input name="booking" required pattern="[a-zA-Z0-9]{5,12}"/></label>
      <label><LocalText value={"Ticket reference"} /><input name="ticket" required minLength={4} maxLength={60}/></label>
      <label><LocalText value={"Flight number"} /><input name="flight" required minLength={3} maxLength={12}/></label>
      <label><LocalText value={"Origin airport code"} /><input name="origin" required pattern="[a-zA-Z]{3}"/></label>
      <label><LocalText value={"Destination airport code"} /><input name="destination" required pattern="[a-zA-Z]{3}"/></label>
      <label><LocalText value={"Departure (UTC)"} /><input type="datetime-local" name="departs" required/></label>
      <label><LocalText value={"Arrival (UTC)"} /><input type="datetime-local" name="arrives" required/></label>
      <label><LocalText value={"Issuance evidence reference"} /><input name="proof" required minLength={4} maxLength={140}/></label>
      <button><LocalText value={"Record issued segment"} /></button>
    </Form></details>}
  </section>;
}
