import { Form } from "react-router";

export type Itinerary = {
  order:string; required:boolean; segments:{
    id:string; state?:string; traveler:string; supplier:string; booking:string; ticket:string; flight:string;
    origin:string;destination:string;departs:string;arrives:string;
  }[];
};
export default function TicketItinerary({itinerary,record,attempt}: {itinerary:Itinerary;record:boolean;attempt:string}) {
  return <section aria-label="Ticket itinerary">
    <h4>Ticket itinerary</h4>
    {itinerary.segments.map(s=><article key={s.id}>
      <h5>{s.flight} · {s.origin} → {s.destination}</h5>
      <p>Departure · <time dateTime={s.departs}>{s.departs}</time></p><p>Arrival · <time dateTime={s.arrives}>{s.arrives}</time></p>
      {s.state && <p>Ticket status · {s.state}</p>}<p>{s.traveler} · {s.supplier}</p><p>Booking reference · {s.booking}</p><p>Ticket reference · {s.ticket}</p>
    </article>)}
    {!itinerary.segments.length && <p>{itinerary.required ? "Supplier-issued ticket evidence is required before delivery." : "No ticket segments recorded."}</p>}
    {record && <details><summary>Record a supplier-issued ticket segment</summary><Form method="post">
      <input type="hidden" name="intent" value="ticket"/><input type="hidden" name="id" value={itinerary.order}/><input type="hidden" name="attempt" value={attempt}/>
      <label>Traveler reference<input name="traveler" required minLength={2} maxLength={80}/></label>
      <label>Issuing supplier<input name="supplier" required minLength={2} maxLength={100}/></label>
      <label>Booking reference (PNR)<input name="booking" required pattern="[a-zA-Z0-9]{5,12}"/></label>
      <label>Ticket reference<input name="ticket" required minLength={4} maxLength={60}/></label>
      <label>Flight number<input name="flight" required minLength={3} maxLength={12}/></label>
      <label>Origin airport code<input name="origin" required pattern="[a-zA-Z]{3}"/></label>
      <label>Destination airport code<input name="destination" required pattern="[a-zA-Z]{3}"/></label>
      <label>Departure (UTC)<input type="datetime-local" name="departs" required/></label>
      <label>Arrival (UTC)<input type="datetime-local" name="arrives" required/></label>
      <label>Issuance evidence reference<input name="proof" required minLength={4} maxLength={140}/></label>
      <button>Record issued segment</button>
    </Form></details>}
  </section>;
}
